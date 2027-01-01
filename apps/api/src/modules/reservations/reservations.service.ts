import { canBook, PAYMENT_BUFFER_MS } from '@dezzlr/shared';
import { lockPilot, countReservation, checkShopLimit } from '../platform/pilot';
import { insertId, retryUnique } from '../../database/identifiers';
import { parseDateRange } from '../../common/date-range';
import crypto from 'node:crypto';
import { forwardRef, Inject, Injectable } from '@nestjs/common';
import { PoolConnection, RowDataPacket } from 'mysql2/promise';
import {
  PRIVACY_NOTICE_VERSION,
  calculateOrderTotals,
  canOrderTransition,
  CreateReservationInput,
  evaluateDisputeEligibility,
  OrderStatus,
  ReservationFeeConfig,
  resolveOrderDisplayMeta,
} from '@dezzlr/shared';
import { Errors } from '../../common/errors';
import { AppConfig } from '../../config/env';
import { APP_CONFIG, DatabaseService } from '../../database/database.service';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.types';
import { MerchantsService } from '../merchants/merchants.service';
import { NotificationsService } from '../notifications/notifications.service';
import { ObservabilityService } from '../observability/observability.service';
import { PayoutsService } from '../payouts/payouts.service';
import { RefundsService } from '../payments/refunds.service';
import { PlatformSettingsService } from '../platform/platform-settings.service';
import { signQrToken } from '../qr-collection/qr-token.util';

function formatOrderNumber(): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `DZ-${datePart}-${rand}`;
}

@Injectable()
export class ReservationsService {
  @Inject(PayoutsService) private readonly payouts!: PayoutsService;
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(MerchantsService) private readonly merchants: MerchantsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(PlatformSettingsService) private readonly settings: PlatformSettingsService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(ObservabilityService) private readonly obs: ObservabilityService,
    @Inject(forwardRef(() => RefundsService))
    private readonly refunds: RefundsService,
  ) {}

  // 024 quarantines previously blocked listings. Reconcile their outstanding
  // tickets before listening, using the same transaction and refund keys.
  async onModuleInit() {
    const blocked = await this.db.query<RowDataPacket[]>(`SELECT DISTINCT fl.id
      FROM food_listings fl JOIN order_items i ON i.listing_id=fl.id JOIN orders o ON o.id=i.order_id
      WHERE fl.safety_blocked_at IS NOT NULL AND o.safety_cancelled_at IS NULL
      AND o.collected_at IS NULL AND o.status <> 'COLLECTED'`);
    for (const row of blocked) {
      await this.db.withTransaction(conn=>this.recallListing(conn,row.id,null,'Food safety stop before upgrade'));
    }
  }

  async createReservation(customerId: string, input: CreateReservationInput) {
    const qtyByListing = new Map<string, number>();
    for (const item of input.items) {
      qtyByListing.set(
        item.listingId,
        (qtyByListing.get(item.listingId) ?? 0) + item.quantity,
      );
    }
    const sortedItems = [...qtyByListing.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([listingId, quantity]) => ({ listingId, quantity }));

    const currentSettings = await this.settings.getSettings();
    const feeConfig: ReservationFeeConfig = {
      feePercentBps: currentSettings.feePercentBps,
      feeMinPaise: currentSettings.feeMinPaise,
      feeMaxPaise: currentSettings.feeMaxPaise,
      feeRoundingMode: currentSettings.feeRoundingMode,
      taxMode: currentSettings.taxMode,
      taxRateBps: currentSettings.taxRateBps,
    };

    try {
      const created = await this.db.withTransaction(async (conn) => {
        const limits = await lockPilot(conn);
        if (limits.reservations_paused) throw Errors.conflict('RESERVATIONS_PAUSED', 'New reservations are paused. Existing orders are still available.');
        await checkShopLimit(conn, Number(limits.max_active_shops));
        // Lock customer row first (global lock order: orders -> payment_attempts -> users -> food_listings)
        // to serialize concurrent reservations from the same user and enforce phone/hold gates before listing locks.
        const [userRows] = await conn.query<RowDataPacket[]>(
          'SELECT verified_phone, pilot_invited, reservation_blocked_until FROM users WHERE id = ? FOR UPDATE',
          [customerId],
        );
        const customer = userRows[0];
        if (!customer || !customer.verified_phone) {
          throw Errors.forbidden(
            'PHONE_NOT_VERIFIED',
            'Verify your phone number via OTP before making a reservation',
          );
        }
        const [notice] = await conn.query<RowDataPacket[]>(
          "SELECT granted,version FROM consent_events WHERE user_id=? AND purpose='PRIVACY_NOTICE' ORDER BY id DESC LIMIT 1",[customerId]);
        if (!notice[0]?.granted || notice[0].version !== PRIVACY_NOTICE_VERSION)
          throw Errors.forbidden('NOTICE_REQUIRED','Review the privacy notice in Account before ordering.');
        if (limits.invite_only && !customer.pilot_invited) {
          throw Errors.forbidden('PILOT_INVITE_REQUIRED', 'This pilot is invite only. Ask support for an invitation.');
        }
        if (
          customer.reservation_blocked_until &&
          new Date(customer.reservation_blocked_until).getTime() > Date.now()
        ) {
          throw Errors.tooManyRequests(
            'RESERVATION_TEMPORARILY_BLOCKED',
            'Reservations are temporarily blocked for 24 hours due to repeated expired holds',
            {
              blockedUntil: new Date(customer.reservation_blocked_until).toISOString(),
            },
          );
        }

        const [holdRows] = await conn.query<RowDataPacket[]>(
          `SELECT COUNT(*) AS open_holds
           FROM orders
           WHERE customer_id = ?
             AND status IN ('FEE_PENDING', 'PAYMENT_PENDING')`,
          [customerId],
        );
        const openHolds = Number(holdRows[0]?.open_holds ?? 0);
        if (openHolds >= currentSettings.maxOpenHoldsPerUser) {
          throw Errors.conflict(
            'TOO_MANY_OPEN_HOLDS',
            `Maximum ${currentSettings.maxOpenHoldsPerUser} open hold(s) allowed per user; complete or cancel an existing reservation first`,
            {
              openHolds,
              maxOpenHoldsPerUser: currentSettings.maxOpenHoldsPerUser,
            },
          );
        }

        const [locRows] = await conn.query<RowDataPacket[]>(
          `SELECT ml.id, ml.merchant_id, ml.name, ml.address_line1, ml.neighborhood, ml.city, ml.phone AS location_phone, ml.is_active,
                  m.verification_status, m.fssai_status, m.fssai_valid_until, m.fssai_license_no, m.business_name, m.contact_phone
           FROM merchant_locations ml
           JOIN merchants m ON m.id = ml.merchant_id
           WHERE ml.id = ?
           LIMIT 1`,
          [input.locationId],
        );
        const location = locRows[0];
        if (!location || !location.is_active) {
          throw Errors.notFound('LOCATION_NOT_FOUND', 'Pickup location not found or inactive');
        }
        if (location.verification_status !== 'VERIFIED' || location.fssai_status !== 'VERIFIED') {
          throw Errors.forbidden(
            'MERCHANT_NOT_VERIFIED',
            'Merchant verification and valid FSSAI status are required to accept reservations',
          );
        }
        if (
          location.fssai_valid_until &&
          new Date(location.fssai_valid_until).getTime() < Date.now() - 86400_000
        ) {
          throw Errors.forbidden('FSSAI_EXPIRED', 'Merchant FSSAI licence has expired');
        }

        const listingIds = sortedItems.map((i) => i.listingId);
        const placeholders = listingIds.map(() => '?').join(',');
        const [listingRows] = await conn.query<RowDataPacket[]>(
          `SELECT * FROM food_listings
           WHERE id IN (${placeholders})
           ORDER BY id ASC
           FOR UPDATE`,
          listingIds,
        );

        const listingMap = new Map(listingRows.map((row) => [String(row.id), row]));
        const nowMs = Date.now();
        let foodSubtotalPaise = 0;
        let slotStartMs = 0;
        let slotEndMs = Number.MAX_SAFE_INTEGER;

        const preparedLines: Array<{
          listingId: string;
          title: string;
          originalPricePaise: number;
          discountedPricePaise: number;
          quantity: number;
          lineTotalPaise: number;
          foodSafetySnapshot: Record<string, unknown>;
        }> = [];

        for (const reqItem of sortedItems) {
          const listing = listingMap.get(reqItem.listingId);
          if (!listing) {
            throw Errors.notFound(
              'LISTING_NOT_FOUND',
              `Listing ${reqItem.listingId} does not exist`,
            );
          }
          if (String(listing.location_id) !== input.locationId) {
            throw Errors.badRequest(
              'SINGLE_LOCATION_ORDER_ONLY',
              'All items in a reservation must belong to the same merchant pickup location',
            );
          }
          if (listing.archived_at) {
            throw Errors.conflict(
              'LISTING_ARCHIVED',
              `Listing "${listing.title}" is archived and no longer available`,
            );
          }
          if (listing.status !== 'ACTIVE') {
            throw Errors.conflict(
              'LISTING_UNAVAILABLE',
              `Listing "${listing.title}" is currently ${listing.status}`,
            );
          }
          const pickupStartMs = new Date(listing.pickup_start).getTime();
          const pickupEndMs = new Date(listing.pickup_end).getTime();
          const bestBeforeMs = new Date(listing.best_before).getTime();
          if (pickupEndMs <= nowMs || bestBeforeMs <= nowMs) {
            throw Errors.conflict(
              'PICKUP_WINDOW_ENDED',
              `Pickup window or freshness validity for "${listing.title}" has ended`,
            );
          }
          if (!canBook(pickupEndMs, nowMs)) {
            throw Errors.conflict('BOOKING_CLOSED', 'Booking closes 10 minutes before pickup ends. Choose a later window.');
          }
          slotStartMs = Math.max(slotStartMs, pickupStartMs);
          slotEndMs = Math.min(slotEndMs, pickupEndMs);

          const maxPerOrder = Number(listing.max_per_order);
          if (reqItem.quantity > maxPerOrder) {
            throw Errors.badRequest(
              'MAX_PER_ORDER_EXCEEDED',
              `Maximum ${maxPerOrder} units allowed per reservation for "${listing.title}"`,
            );
          }
          const availableQty = Number(listing.available_qty);
          if (availableQty < reqItem.quantity) {
            throw Errors.conflict(
              'INSUFFICIENT_INVENTORY',
              `Only ${availableQty} remaining for "${listing.title}"`,
              { listingId: reqItem.listingId, availableQty, requestedQty: reqItem.quantity },
            );
          }

          const newAvailable = availableQty - reqItem.quantity;
          const nextStatus = newAvailable === 0 ? 'SOLD_OUT' : 'ACTIVE';
          await conn.execute(
            `UPDATE food_listings
             SET available_qty = available_qty - ?,
                 reserved_qty = reserved_qty + ?,
                 status = ?,
                 version = version + 1
             WHERE id = ?`,
            [reqItem.quantity, reqItem.quantity, nextStatus, reqItem.listingId],
          );

          const unitOrig = Number(listing.original_price_paise);
          const unitDisc = Number(listing.discounted_price_paise);
          const lineTotal = unitDisc * reqItem.quantity;
          foodSubtotalPaise += lineTotal;

          preparedLines.push({
            listingId: reqItem.listingId,
            title: String(listing.title),
            originalPricePaise: unitOrig,
            discountedPricePaise: unitDisc,
            quantity: reqItem.quantity,
            lineTotalPaise: lineTotal,
            foodSafetySnapshot: {
              allergens:
                typeof listing.allergens_json === 'string'
                  ? JSON.parse(listing.allergens_json)
                  : listing.allergens_json,
              dietaryTags:
                typeof listing.dietary_tags_json === 'string'
                  ? JSON.parse(listing.dietary_tags_json)
                  : listing.dietary_tags_json,
              dietaryType: String(listing.dietary_type || 'VEG'),
              listingType: String(listing.listing_type || 'ITEM'),
              portionLabel: listing.portion_label ? String(listing.portion_label) : null,
              imageUrl: listing.image_url ? String(listing.image_url) : null,
              pickupStart: listing.pickup_start,
              pickupEnd: listing.pickup_end,
              storageInstructions: listing.storage_instructions,
              collectionInstructions: listing.collection_instructions,
              batchCode: listing.batch_code ?? null,
              preparedAt: listing.prepared_at,
              bestBefore: listing.best_before,
            },
          });
        }

        if (slotEndMs <= slotStartMs) {
          throw Errors.badRequest('INVALID_PICKUP_SLOT', 'Items must have an overlapping pickup window');
        }

        let chosenStart = new Date(slotStartMs);
        let chosenEnd = new Date(slotEndMs);
        if (input.pickupSlotStart && input.pickupSlotEnd) {
          const reqStart = new Date(input.pickupSlotStart);
          const reqEnd = new Date(input.pickupSlotEnd);
          if (
            reqEnd.getTime() <= reqStart.getTime() ||
            reqStart.getTime() < slotStartMs ||
            reqEnd.getTime() > slotEndMs
          ) {
            throw Errors.badRequest(
              'INVALID_PICKUP_SLOT',
              'Requested pickup slot falls outside the listing pickup window',
            );
          }
          chosenStart = reqStart;
          chosenEnd = reqEnd;
        }

        const totals = calculateOrderTotals(foodSubtotalPaise, feeConfig);
        // MySQL INT is signed. The sum of 20 individually valid cart lines can exceed it.
        if (totals.totalPayablePaise > 2_147_483_647) {
          throw Errors.badRequest('ORDER_TOTAL_OUT_OF_RANGE', 'Order total exceeds the supported amount');
        }
        if (totals.totalPayablePaise > Number(limits.max_order_value_paise)) {
          throw Errors.conflict('ORDER_VALUE_LIMIT', 'Pilot orders are limited to ₹' +
            (Number(limits.max_order_value_paise)/100).toFixed(2) + ' including fees and tax. Reduce your basket.');
        }
        const platformFeeAndTaxPaise =
          totals.platformFeePaise + totals.platformFeeTaxPaise;

        const expiresAt = new Date(
          Math.min(nowMs + this.config.RESERVATION_TTL_SECONDS * 1000, slotEndMs - PAYMENT_BUFFER_MS),
        );
        const expiryJobRunAt = new Date(
          expiresAt.getTime() + this.config.RESERVATION_EXPIRY_GRACE_SECONDS * 1000,
        );

        const { orderId, orderNumber } = await retryUnique(['orders.PRIMARY', 'orders.order_number'], async () => {
          const orderId = crypto.randomUUID();
          const orderNumber = formatOrderNumber();
          await conn.execute(
            `INSERT INTO orders
              (id, order_number, customer_id, merchant_id, location_id,
               status, reservation_fee_payment_status, merchant_payment_status,
               subtotal_paise, food_subtotal_paise, reservation_fee_paise, reservation_fee_tax_paise,
               fee_config_snapshot_json, platform_fee_paise, merchant_payout_paise, total_paise,
               amount_charged_paise, refunded_paise,
               reservation_expires_at, pickup_slot_start, pickup_slot_end, cancellation_policy_snapshot)
             VALUES (?, ?, ?, ?, ?, 'FEE_PENDING', 'UNPAID', 'UNPAID', ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`,
            [
              orderId,
              orderNumber,
              customerId,
              location.merchant_id,
              input.locationId,
              totals.foodSubtotalPaise,
              totals.foodSubtotalPaise,
              totals.platformFeePaise,
              totals.platformFeeTaxPaise,
              JSON.stringify(feeConfig),
              platformFeeAndTaxPaise,
              totals.foodSubtotalPaise,
              totals.totalPayablePaise,
              totals.totalPayablePaise,
              expiresAt,
              chosenStart,
              chosenEnd,
              currentSettings.cancellationPolicyText,
            ],
          );
          return { orderId, orderNumber };
        });

        for (const line of preparedLines) {
          await insertId('order_items', rowId => conn.execute(
            `INSERT INTO order_items
              (id, order_id, listing_id, title_snapshot, unit_original_price_paise, unit_discounted_price_paise,
               quantity, line_total_paise, food_safety_snapshot_json)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              rowId,
              orderId,
              line.listingId,
              line.title,
              line.originalPricePaise,
              line.discountedPricePaise,
              line.quantity,
              line.lineTotalPaise,
              JSON.stringify(line.foodSafetySnapshot),
            ],
          ));
        }

        await insertId('order_events', rowId => conn.execute(
          `INSERT INTO order_events (id, order_id, from_status, to_status, actor_type, actor_id, reason, metadata_json)
           VALUES (?, ?, NULL, 'FEE_PENDING', 'CUSTOMER', ?, 'Inventory held awaiting prepay checkout', ?)`,
          [
            rowId,
            orderId,
            customerId,
            JSON.stringify({
              ttlSeconds: this.config.RESERVATION_TTL_SECONDS,
              foodSubtotalPaise: totals.foodSubtotalPaise,
              platformFeePaise: totals.platformFeePaise,
              platformFeeTaxPaise: totals.platformFeeTaxPaise,
              totalPayablePaise: totals.totalPayablePaise,
              reservationFeePaise: totals.platformFeePaise,
              reservationFeeTaxPaise: totals.platformFeeTaxPaise,
              payNowPaise: totals.totalPayablePaise,
            }),
          ],
        ));

        await insertId('background_jobs', rowId => conn.execute(
          `INSERT INTO background_jobs (id, job_type, dedupe_key, payload_json, status, run_at)
           VALUES (?, 'EXPIRE_RESERVATION', ?, ?, 'PENDING', ?)`,
          [
            rowId,
            `expire:${orderId}`,
            JSON.stringify({ orderId }),
            expiryJobRunAt,
          ],
        ));

        await countReservation(conn, orderId, Number(limits.max_daily_orders));
        this.obs.inc('dezzlr_reservations_created_total');

        return {
          id: orderId,
          orderNumber,
          status: 'FEE_PENDING' as OrderStatus,
          reservationFeePaymentStatus: 'UNPAID',
          merchantPaymentStatus: 'UNPAID',
          merchantId: String(location.merchant_id),
          businessName: String(location.business_name),
          locationId: input.locationId,
          locationName: String(location.name),
          foodSubtotalPaise: totals.foodSubtotalPaise,
          platformFeePaise: totals.platformFeePaise,
          platformFeeTaxPaise: totals.platformFeeTaxPaise,
          totalPayablePaise: totals.totalPayablePaise,
          amountChargedPaise: totals.totalPayablePaise,
          refundedPaise: 0,
          payAtPickupPaise: 0,
          reservationFeePaise: totals.platformFeePaise,
          reservationFeeTaxPaise: totals.platformFeeTaxPaise,
          amountCollectedByDezzlrPaise: totals.totalPayablePaise,
          payNowPaise: totals.totalPayablePaise,
          totalPaise: totals.totalPayablePaise,
          feeConfigSnapshot: feeConfig,
          currency: 'INR',
          reservationExpiresAt: expiresAt.toISOString(),
          pickupSlotStart: chosenStart.toISOString(),
          pickupSlotEnd: chosenEnd.toISOString(),
          ttlSeconds: this.config.RESERVATION_TTL_SECONDS,
          cancellationPolicySnapshot: currentSettings.cancellationPolicyText,
          items: preparedLines,
        };
      });

      return created;
    } catch (err) {
      this.obs.inc('dezzlr_reservations_conflict_total');
      throw err;
    }
  }

  async restoreListingInventoryInTx(
    conn: PoolConnection,
    orderId: string,
    skipRestock = false,
  ): Promise<void> {
    const [items] = await conn.query<RowDataPacket[]>(
      'SELECT listing_id, quantity FROM order_items WHERE order_id = ? ORDER BY listing_id ASC',
      [orderId],
    );
    if (items.length === 0) return;

    const listingIds = items.map((i) => String(i.listing_id));
    const placeholders = listingIds.map(() => '?').join(',');
    const [listingRows] = await conn.query<RowDataPacket[]>(
      `SELECT id, status, pickup_end, reserved_qty FROM food_listings WHERE id IN (${placeholders}) ORDER BY id ASC FOR UPDATE`,
      listingIds,
    );
    const listingMap = new Map(listingRows.map((r) => [String(r.id), r]));

    for (const item of items) {
      const lid = String(item.listing_id);
      const qty = Number(item.quantity);
      const listing = listingMap.get(lid);
      if (!listing) continue;
      const releaseQty = Math.min(qty, Number(listing.reserved_qty));
      const pickupOpen = new Date(listing.pickup_end).getTime() > Date.now();
      const canReturnToPool = !skipRestock && listing.status !== 'MODERATED_BLOCKED';
      const nextListingStatus =
        canReturnToPool && listing.status === 'SOLD_OUT' && pickupOpen && releaseQty > 0
          ? 'ACTIVE'
          : String(listing.status);

      await conn.execute(
        `UPDATE food_listings
         SET available_qty = available_qty + ?,
             reserved_qty = reserved_qty - ?,
             status = ?,
             version = version + 1
         WHERE id = ?`,
        [canReturnToPool ? releaseQty : 0, releaseQty, nextListingStatus, lid],
      );
    }
  }

  async releaseReservationInTx(
    conn: PoolConnection,
    orderId: string,
    targetStatus: 'EXPIRED' | 'CANCELLED' | 'MERCHANT_CANCELLED' | 'FOOD_SAFETY_BLOCKED',
    actorType: 'CUSTOMER' | 'MERCHANT' | 'ADMIN' | 'SYSTEM' | 'WEBHOOK',
    actorId: string | null,
    reason: string,
    skipRestock = false,
  ): Promise<{ released: boolean; orderStatus: OrderStatus }> {
    const [orderRows] = await conn.query<RowDataPacket[]>(
      'SELECT * FROM orders WHERE id = ? FOR UPDATE',
      [orderId],
    );
    const order = orderRows[0];
    if (!order) {
      throw Errors.notFound('ORDER_NOT_FOUND', 'Order not found');
    }

    const currentStatus = String(order.status) as OrderStatus;
    const isUnpaidHold =
      currentStatus === 'FEE_PENDING' ||
      currentStatus === 'RESERVED' ||
      currentStatus === 'PAYMENT_PENDING';

    if (!canOrderTransition(currentStatus, targetStatus)) {
      return { released: false, orderStatus: currentStatus };
    }

    if (targetStatus === 'EXPIRED' && isUnpaidHold) {
      // Lock users before food_listings to preserve global lock order (orders -> users -> food_listings).
      const [userRows] = await conn.query<RowDataPacket[]>(
        'SELECT expired_holds_24h_count, reservation_blocked_until FROM users WHERE id = ? FOR UPDATE',
        [String(order.customer_id)],
      );
      const userRow = userRows[0];
      if (userRow) {
        const blockExpired =
          userRow.reservation_blocked_until !== null &&
          userRow.reservation_blocked_until !== undefined &&
          new Date(userRow.reservation_blocked_until).getTime() <= Date.now();
        const baseCount = blockExpired ? 0 : Number(userRow.expired_holds_24h_count ?? 0);
        const nextCount = baseCount + 1;
        await conn.execute(
          `UPDATE users
           SET expired_holds_24h_count = ?,
               reservation_blocked_until = CASE
                 WHEN ? >= 5 THEN DATE_ADD(NOW(3), INTERVAL 24 HOUR)
                 WHEN ? = 1 THEN NULL
                 ELSE reservation_blocked_until
               END
           WHERE id = ?`,
          [nextCount, nextCount, blockExpired ? 1 : 0, String(order.customer_id)],
        );
      }
    }

    await this.restoreListingInventoryInTx(conn, orderId, skipRestock);

    await conn.execute(
      `UPDATE orders
       SET status = ?,
           cancelled_at = CASE WHEN ? IN ('CANCELLED', 'MERCHANT_CANCELLED', 'FOOD_SAFETY_BLOCKED') THEN NOW(3) ELSE cancelled_at END,
           cancellation_reason = ?
       WHERE id = ?`,
      [targetStatus, targetStatus, reason, orderId],
    );

    await insertId('order_events', rowId => conn.execute(
      `INSERT INTO order_events (id, order_id, from_status, to_status, actor_type, actor_id, reason)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        rowId,
        orderId,
        currentStatus,
        targetStatus,
        actorType,
        actorId,
        reason,
      ],
    ));

    if (targetStatus === 'EXPIRED') {
      this.obs.inc('dezzlr_reservations_expired_total');
      const expiryNotifId = await this.notifications.create(
        {
          userId: String(order.customer_id),
          type: 'RESERVATION_EXPIRED',
          title: `Order ${order.order_number} expired`,
          body: 'The hold expired before payment was confirmed. The reserved items were released.',
          metadata: { orderId },
        },
        conn,
      );
      await this.notifications.enqueueNotifyUserJob(
        {
          userId: String(order.customer_id),
          type: 'RESERVATION_EXPIRED',
          title: `Order ${order.order_number} expired`,
          body: 'The hold expired before payment was confirmed. The reserved items were released.',
          metadata: { orderId },
          dedupeKey: `notify:expired:${orderId}`,
          notificationId: expiryNotifId,
        },
        conn,
      );
    }

    return { released: true, orderStatus: targetStatus };
  }

  async expireOrderIfPastDeadline(orderId: string): Promise<boolean> {
    return this.db.withTransaction(async (conn) => {
      const [rows] = await conn.query<RowDataPacket[]>(
        'SELECT status, reservation_expires_at FROM orders WHERE id = ? FOR UPDATE',
        [orderId],
      );
      const row = rows[0];
      if (!row) return false;
      if (
        row.status !== 'FEE_PENDING' &&
        row.status !== 'RESERVED' &&
        row.status !== 'PAYMENT_PENDING'
      ) {
        return false;
      }
      const deadlineMs =
        new Date(row.reservation_expires_at).getTime() +
        this.config.RESERVATION_EXPIRY_GRACE_SECONDS * 1000;
      if (Date.now() < deadlineMs) {
        return false;
      }
      const res = await this.releaseReservationInTx(
        conn,
        orderId,
        'EXPIRED',
        'SYSTEM',
        null,
        'Online payment hold window elapsed before checkout completed',
      );
      return res.released;
    });
  }

  async cancelCustomerReservation(customerId: string, orderId: string) {
    return this.db.withTransaction(async conn => {
      const [rows] = await conn.query<RowDataPacket[]>(
        'SELECT customer_id, status, reservation_fee_payment_status FROM orders WHERE id = ? FOR UPDATE',
        [orderId],
      );
      const order = rows[0];
      if (!order) throw Errors.notFound('ORDER_NOT_FOUND', 'Order not found');
      if (order.customer_id !== customerId) {
        throw Errors.forbidden('ORDER_ACCESS_DENIED', 'Cannot release another customer’s reservation');
      }
      if (order.status === 'CONFIRMED' || order.reservation_fee_payment_status === 'PAID') {
        throw Errors.conflict('PAID_ORDER_CANNOT_CANCEL', 'No cancellation after payment');
      }
      if (!['RESERVED', 'FEE_PENDING', 'PAYMENT_PENDING'].includes(order.status)) {
        throw Errors.conflict('ORDER_CANNOT_CANCEL', 'Only unpaid holds can be released');
      }
      const result = await this.releaseReservationInTx(
        conn, orderId, 'CANCELLED', 'CUSTOMER', customerId, 'Customer released unpaid hold',
      );
      return { id: orderId, status: result.orderStatus, refundEligible: false };
    });
  }

  // Freeze new admissions while enumerating the affected orders. Take their
  // locks before listing locks, like settlement and handover. No provider I/O.
  async recallListing(conn: PoolConnection, listingId: string, actor: AuthUser | null, reason: string) {
    await lockPilot(conn, true);
    const [orders] = await conn.query<RowDataPacket[]>(
      `SELECT o.* FROM orders o JOIN order_items i ON i.order_id=o.id
       WHERE i.listing_id=? AND o.collected_at IS NULL AND o.status <> 'COLLECTED'
       ORDER BY o.id FOR UPDATE OF o`, [listingId],
    );
    for (const order of orders) {
      if (!order.no_show_at || order.safety_cancelled_at) continue;
      // A no-show may have won the lock just before the recall. Its original
      // timestamp remains in order_events, but it must no longer penalize the buyer.
      await conn.query('SELECT id FROM users WHERE id=? FOR UPDATE',[order.customer_id]);
      await conn.execute('UPDATE orders SET no_show_at=NULL,merchant_payout_paise=0 WHERE id=?',[order.id]);
      await conn.execute(`UPDATE users SET no_show_count_30d=(SELECT COUNT(*) FROM orders
        WHERE customer_id=? AND no_show_at>=NOW(3)-INTERVAL 30 DAY) WHERE id=?`,
        [order.customer_id,order.customer_id]);
      await this.payouts.releaseAfterDispute(order.id,'RESOLVED_CUSTOMER',conn);
    }
    await conn.execute(
      `UPDATE food_listings SET status='MODERATED_BLOCKED', moderation_reason=?,
       safety_blocked_at=COALESCE(safety_blocked_at,NOW(3)), version=version+1 WHERE id=?`,
      [reason, listingId],
    );
    const role = !actor ? 'SYSTEM' : actor.role === 'ADMIN' ? 'ADMIN' : 'MERCHANT';
    for (const order of orders) {
      const id = String(order.id);
      if (order.safety_cancelled_at) continue;
      const paid = ['PAID','REFUND_PENDING','REFUNDED'].includes(order.reservation_fee_payment_status);
      const live = ['CONFIRMED','RESERVED','FEE_PENDING','PAYMENT_PENDING'].includes(order.status);
      await conn.execute('UPDATE orders SET safety_cancelled_at=NOW(3) WHERE id=?',[id]);
      if (live) {
        // Already blocked inventory cannot return to sale. Other basket lines can.
        await this.releaseReservationInTx(conn,id,'FOOD_SAFETY_BLOCKED',role,actor?.id ?? null,reason);
      } else {
        // Expiry and no-show already consumed/released stock. Never release it twice.
        await conn.execute(`UPDATE orders SET cancelled_at=COALESCE(cancelled_at,NOW(3)),
          cancellation_reason=?, status=IF(status IN ('EXPIRED','CANCELLED','MERCHANT_CANCELLED'),'FOOD_SAFETY_BLOCKED',status) WHERE id=?`,[reason,id]);
        await insertId('order_events', eventId => conn.execute(
          `INSERT INTO order_events (id,order_id,from_status,to_status,actor_type,actor_id,reason)
           VALUES (?,?,?,'FOOD_SAFETY_BLOCKED',?,?,?)`,[eventId,id,order.status,role,actor?.id ?? null,reason],
        ));
      }
      if (paid && Number(order.refunded_paise)<Number(order.amount_charged_paise || order.total_paise)) {
        const [pending] = await conn.query<RowDataPacket[]>(
          "SELECT id FROM refunds WHERE order_id=? AND status IN ('PENDING','FAILED')",[id],
        );
        // The processed callback finishes any remaining balance after a partial.
        if (!pending.length) await this.refunds.requestRefundInTx(conn,{orderId:id,kind:'FULL',reason,actor});
      }
      const notice = {
        userId:String(order.customer_id), type:'MERCHANT_CANCELLED_REFUND',
        title:'Food safety stop ('+order.order_number+')',
        body:'Do not collect this order. Any charge will be refunded in full.',
        metadata:{orderId:id},
      };
      const notificationId = await this.notifications.create(notice,conn);
      await this.notifications.enqueueNotifyUserJob({...notice,notificationId,dedupeKey:'notify:safety:'+id},conn);
    }
  }

  async merchantCancelReservation(
    user: AuthUser,
    orderId: string,
    input: { reason: string; unsafeFood: boolean; listingId?: string },
    meta?: { ip?: string; requestId?: string },
  ) {
    const actorMerchantId = await this.merchants.resolveMerchantIdForUser(user);

    return this.db.withTransaction(async (conn) => {
      if (input.unsafeFood) await lockPilot(conn,true);
      const [rows] = await conn.query<RowDataPacket[]>(
        'SELECT * FROM orders WHERE id = ? FOR UPDATE',
        [orderId],
      );
      const order = rows[0];
      if (!order) throw Errors.notFound('ORDER_NOT_FOUND', 'Order not found');
      if (String(order.merchant_id) !== actorMerchantId) {
        throw Errors.forbidden('MERCHANT_ACCESS_DENIED', 'Order belongs to a different merchant');
      }
      await this.merchants.assertStaffCanOperateLocation(
        user,
        actorMerchantId,
        String(order.location_id),
      );

      if (input.unsafeFood) {
        const [lines] = await conn.query<RowDataPacket[]>('SELECT listing_id FROM order_items WHERE order_id=?',[orderId]);
        const target = input.listingId ?? (lines.length === 1 ? String(lines[0]!.listing_id) : null);
        if (!target || !lines.some(line => line.listing_id === target)) {
          throw Errors.badRequest('SAFETY_LISTING_REQUIRED','Select the unsafe item in this order.');
        }
        await this.recallListing(conn,target,user,input.reason);
        await this.audit.record({actorUserId:user.id,actorRole:user.role,action:'RESERVATION_STOPPED_FOOD_SAFETY',
          entityType:'food_listing',entityId:target,after:{orderId},requestId:meta?.requestId},conn);
        const [updated] = await conn.query<RowDataPacket[]>('SELECT status FROM orders WHERE id=?',[orderId]);
        const status = String(updated[0]!.status);
        return {id:orderId,status,displayStatus:status==='COLLECTED'?status:'FOOD_SAFETY_BLOCKED',
          refundQueued:status==='REFUND_REQUIRED'};
      }
      if (
        order.status !== 'CONFIRMED' &&
        order.status !== 'FEE_PENDING' &&
        order.status !== 'PAYMENT_PENDING' &&
        order.status !== 'RESERVED'
      ) {
        throw Errors.conflict(
          'ORDER_CANNOT_CANCEL',
          `Cannot cancel reservation in status ${order.status}`,
        );
      }

      const wasPaid = order.reservation_fee_payment_status === 'PAID';
      const targetStatus = 'MERCHANT_CANCELLED';
      await this.releaseReservationInTx(conn,orderId,targetStatus,'MERCHANT',user.id,input.reason);
      if (wasPaid) {
        await this.refunds.requestRefundInTx(conn, {
          orderId,
          kind: 'FULL',
          reason: input.reason,
          actor: { id: user.id, role: user.role },
        });
      }

      const cancelNotifTitle = `Order ${order.order_number} cancelled by partner`;
      const cancelNotifBody = wasPaid
        ? `The store cancelled this order (${input.reason}). A full refund of your payment has been initiated automatically.`
        : `The store cancelled this order (${input.reason}). No payment was charged.`;

      const cancelNotifId = await this.notifications.create(
        {
          userId: String(order.customer_id),
          type: 'MERCHANT_CANCELLED_REFUND',
          title: cancelNotifTitle,
          body: cancelNotifBody,
          metadata: { orderId },
        },
        conn,
      );

      await this.notifications.enqueueNotifyUserJob(
        {
          userId: String(order.customer_id),
          type: 'MERCHANT_CANCELLED_REFUND',
          title: cancelNotifTitle,
          body: cancelNotifBody,
          metadata: { orderId },
          dedupeKey: `notify:m_cancel_cust:${orderId}`,
          notificationId: cancelNotifId,
        },
        conn,
      );

      await this.audit.record(
        {
          actorUserId: user.id,
          actorRole: user.role,
          action: 'RESERVATION_MERCHANT_CANCELLED',
          entityType: 'order',
          entityId: orderId,
          after: { targetStatus, reason: input.reason, refundQueued: wasPaid },
          ipAddress: meta?.ip,
          requestId: meta?.requestId,
        },
        conn,
      );

      return {
        id: orderId,
        status: wasPaid ? 'REFUND_REQUIRED' : targetStatus,
        displayStatus: targetStatus,
        refundQueued: wasPaid,
      };
    });
  }

  async listCustomerOrders(customerId: string) {
    const staleRows = await this.db.query<RowDataPacket[]>(
      `SELECT id FROM orders
       WHERE customer_id = ?
         AND status IN ('FEE_PENDING', 'RESERVED', 'PAYMENT_PENDING')
         AND reservation_expires_at < DATE_SUB(NOW(3), INTERVAL ? SECOND)`,
      [customerId, this.config.RESERVATION_EXPIRY_GRACE_SECONDS],
    );
    for (const row of staleRows) {
      await this.expireOrderIfPastDeadline(String(row.id));
    }

    const orders = await this.db.query<RowDataPacket[]>(
      `SELECT o.*, m.business_name, m.contact_phone, m.fssai_license_no,
              EXISTS (SELECT 1 FROM payment_attempts pa WHERE pa.order_id = o.id
                      AND pa.status = 'FAILED' AND pa.failure_code = 'UNCAPTURED_HOLD_CLOSED') AS uncaptured_auth,
              ml.name AS location_name, ml.address_line1, ml.neighborhood, ml.city, ml.phone AS location_phone, ml.pickup_instructions,
              od.id AS dispute_id, od.status AS dispute_row_status, od.kind AS dispute_kind,
              od.resolution AS dispute_resolution, od.description AS dispute_description,
              od.admin_note AS dispute_admin_note, od.created_at AS dispute_created_at, od.resolved_at AS dispute_resolved_at,
              (SELECT oe.to_status
               FROM order_events oe
               WHERE oe.order_id = o.id
                 AND oe.to_status IN ('MERCHANT_CANCELLED', 'FOOD_SAFETY_BLOCKED', 'CANCELLED')
               ORDER BY oe.created_at DESC
               LIMIT 1) AS origin_status,
              (SELECT COUNT(*) FROM reviews rv WHERE rv.order_id = o.id) AS has_review
       FROM orders o
       JOIN merchants m ON m.id = o.merchant_id
       JOIN merchant_locations ml ON ml.id = o.location_id
       LEFT JOIN order_disputes od ON od.order_id = o.id
       WHERE o.customer_id = ?
       ORDER BY o.created_at DESC
       LIMIT 50`,
      [customerId],
    );

    if (orders.length === 0) return [];

    const orderIds = orders.map((o) => String(o.id));
    const placeholders = orderIds.map(() => '?').join(',');
    const itemRows = await this.db.query<RowDataPacket[]>(
      `SELECT oi.*, fl.pickup_start, fl.pickup_end, fl.image_url, fl.dietary_type, fl.portion_label, fl.listing_type
       FROM order_items oi
       JOIN food_listings fl ON fl.id = oi.listing_id
       WHERE oi.order_id IN (${placeholders})`,
      orderIds,
    );

    const itemsByOrder = new Map<string, RowDataPacket[]>();
    for (const item of itemRows) {
      const oid = String(item.order_id);
      const arr = itemsByOrder.get(oid) ?? [];
      arr.push(item);
      itemsByOrder.set(oid, arr);
    }

    return orders.map((o) =>
      this.serializeOrder(o, itemsByOrder.get(String(o.id)) ?? [], true),
    );
  }

  async getCustomerOrderDetail(customerId: string, orderId: string) {
    await this.expireOrderIfPastDeadline(orderId);

    const rows = await this.db.query<RowDataPacket[]>(
      `SELECT o.*, m.business_name, m.contact_phone, m.fssai_license_no,
              EXISTS (SELECT 1 FROM payment_attempts pa WHERE pa.order_id = o.id
                      AND pa.status = 'FAILED' AND pa.failure_code = 'UNCAPTURED_HOLD_CLOSED') AS uncaptured_auth,
              ml.name AS location_name, ml.address_line1, ml.neighborhood, ml.city, ml.phone AS location_phone, ml.pickup_instructions,
              CAST(ml.lat AS DOUBLE) AS lat, CAST(ml.lng AS DOUBLE) AS lng,
              od.id AS dispute_id, od.status AS dispute_row_status, od.kind AS dispute_kind,
              od.resolution AS dispute_resolution, od.description AS dispute_description,
              od.admin_note AS dispute_admin_note, od.created_at AS dispute_created_at, od.resolved_at AS dispute_resolved_at,
              (SELECT oe.to_status
               FROM order_events oe
               WHERE oe.order_id = o.id
                 AND oe.to_status IN ('MERCHANT_CANCELLED', 'FOOD_SAFETY_BLOCKED', 'CANCELLED')
               ORDER BY oe.created_at DESC
               LIMIT 1) AS origin_status,
              (SELECT COUNT(*) FROM reviews rv WHERE rv.order_id = o.id) AS has_review
       FROM orders o
       JOIN merchants m ON m.id = o.merchant_id
       JOIN merchant_locations ml ON ml.id = o.location_id
       LEFT JOIN order_disputes od ON od.order_id = o.id
       WHERE o.id = ? AND o.customer_id = ?
       LIMIT 1`,
      [orderId, customerId],
    );
    const order = rows[0];
    if (!order) throw Errors.notFound('ORDER_NOT_FOUND', 'Order not found');

    const [items, events] = await Promise.all([
      this.db.query<RowDataPacket[]>(
        `SELECT oi.*, fl.pickup_start, fl.pickup_end, fl.image_url, fl.dietary_type, fl.portion_label, fl.listing_type
         FROM order_items oi
         JOIN food_listings fl ON fl.id = oi.listing_id
         WHERE oi.order_id = ?`,
        [orderId],
      ),
      this.db.query<RowDataPacket[]>(
        'SELECT * FROM order_events WHERE order_id = ? ORDER BY created_at ASC',
        [orderId],
      ),
    ]);

    return {
      ...this.serializeOrder(order, items, true),
      locationLat: Number(order.lat),
      locationLng: Number(order.lng),
      events: events.map((e) => ({
        id: String(e.id),
        fromStatus: e.from_status,
        toStatus: String(e.to_status),
        actorType: String(e.actor_type),
        reason: e.reason,
        createdAt: e.created_at,
      })),
    };
  }

  async listMerchantOrders(
    user: AuthUser,
    filters: {
      status?: string;
      locationId?: string;
      q?: string;
      fromDate?: string;
      toDate?: string;
    },
  ) {
    const merchantId = await this.merchants.resolveMerchantIdForUser(user);
    if (filters.locationId) {
      await this.merchants.assertStaffCanOperateLocation(
        user,
        merchantId,
        filters.locationId,
      );
    }

    const where: string[] = ['o.merchant_id = ?'];
    const params: unknown[] = [merchantId];

    if (user.role === 'MERCHANT_STAFF') {
      const staffRows = await this.db.query<RowDataPacket[]>(
        'SELECT location_id FROM merchant_staff WHERE user_id = ? AND merchant_id = ? AND is_active = 1 LIMIT 1',
        [user.id, merchantId],
      );
      if (!staffRows[0]) throw Errors.forbidden('STAFF_ACCESS_DENIED','Inactive staff membership');
      if (staffRows[0].location_id) {
        where.push('o.location_id = ?');
        params.push(String(staffRows[0].location_id));
      }
    }

    if (filters.status) {
      const requested = filters.status
        .split(',')
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean);
      if (requested.length > 0) {
        const originCandidates = requested.filter(
          (s) =>
            s === 'MERCHANT_CANCELLED' ||
            s === 'FOOD_SAFETY_BLOCKED' ||
            s === 'CANCELLED',
        );
        const statusPlaceholders = requested.map(() => '?').join(',');
        if (originCandidates.length > 0) {
          const originPlaceholders = originCandidates.map(() => '?').join(',');
          where.push(
            `(o.status IN (${statusPlaceholders}) OR (o.status IN ('REFUND_REQUIRED', 'REFUNDED') AND EXISTS (SELECT 1 FROM order_events oe WHERE oe.order_id = o.id AND oe.to_status IN (${originPlaceholders}))))`,
          );
          params.push(...requested, ...originCandidates);
        } else {
          where.push(`o.status IN (${statusPlaceholders})`);
          params.push(...requested);
        }
      }
    }
    if (filters.locationId) {
      where.push('o.location_id = ?');
      params.push(filters.locationId);
    }
    if (filters.q && filters.q.trim()) {
      const like = `%${filters.q.trim()}%`;
      where.push(" (o.order_number LIKE ? OR SUBSTRING_INDEX(TRIM(u.full_name),' ',1) LIKE ?)");
      params.push(like, like);
    }
    const { start: fromBoundary, end: toBoundary } = parseDateRange(filters.fromDate, filters.toDate);
    if (fromBoundary) {
      where.push('o.created_at >= ?');
      params.push(fromBoundary);
    }
    if (toBoundary) {
      where.push('o.created_at <= ?');
      params.push(toBoundary);
    }

    const orders = await this.db.query<RowDataPacket[]>(
      `SELECT o.*, m.business_name, m.contact_phone, m.fssai_license_no,
              ml.name AS location_name, ml.address_line1, ml.neighborhood, ml.city, ml.phone AS location_phone, ml.pickup_instructions,
              od.id AS dispute_id, od.status AS dispute_row_status, od.kind AS dispute_kind,
              od.resolution AS dispute_resolution, od.description AS dispute_description,
              od.admin_note AS dispute_admin_note, od.created_at AS dispute_created_at, od.resolved_at AS dispute_resolved_at,
              (SELECT oe.to_status
               FROM order_events oe
               WHERE oe.order_id = o.id
                 AND oe.to_status IN ('MERCHANT_CANCELLED', 'FOOD_SAFETY_BLOCKED', 'CANCELLED')
               ORDER BY oe.created_at DESC
               LIMIT 1) AS origin_status,
              u.full_name AS customer_name
       FROM orders o
       JOIN merchants m ON m.id = o.merchant_id
       JOIN merchant_locations ml ON ml.id = o.location_id
       JOIN users u ON u.id = o.customer_id
       LEFT JOIN order_disputes od ON od.order_id = o.id
       WHERE ${where.join(' AND ')}
       ORDER BY o.created_at DESC
       LIMIT 200`,
      params,
    );

    if (orders.length === 0) return [];
    const orderIds = orders.map((o) => String(o.id));
    const placeholders = orderIds.map(() => '?').join(',');
    const itemRows = await this.db.query<RowDataPacket[]>(
      `SELECT oi.*, fl.pickup_start, fl.pickup_end, fl.image_url, fl.dietary_type, fl.portion_label, fl.listing_type
       FROM order_items oi
       JOIN food_listings fl ON fl.id = oi.listing_id
       WHERE oi.order_id IN (${placeholders})`,
      orderIds,
    );
    const itemsByOrder = new Map<string, RowDataPacket[]>();
    for (const item of itemRows) {
      const oid = String(item.order_id);
      const arr = itemsByOrder.get(oid) ?? [];
      arr.push(item);
      itemsByOrder.set(oid, arr);
    }

    return orders.map((o) => ({
      ...this.serializeOrder(o, itemsByOrder.get(String(o.id)) ?? [], false),
      customerName: String(o.customer_name).trim().split(/\s+/)[0],
    }));
  }

  private serializeOrder(
    o: RowDataPacket,
    items: RowDataPacket[],
    includeQrForCustomer: boolean,
  ) {
    const status = String(o.status) as OrderStatus;
    const maxPickupEndMs = o.pickup_slot_end
      ? new Date(o.pickup_slot_end).getTime()
      : items.length > 0
        ? Math.max(...items.map((i) => new Date(i.pickup_end).getTime()))
        : Date.now() + 3600_000;

    let qrToken: string | null = null;
    if (includeQrForCustomer && status === 'CONFIRMED' && maxPickupEndMs > Date.now() && o.qr_nonce) {
      qrToken = signQrToken(
        {
          v: 1,
          oid: String(o.id),
          mid: String(o.merchant_id),
          lid: String(o.location_id),
          uid: String(o.customer_id),
          nonce: String(o.qr_nonce),
          exp: Math.floor(maxPickupEndMs / 1000),
        },
        this.config.QR_SIGNING_SECRET,
      );
    }

    const foodSubtotalPaise = Number(o.food_subtotal_paise || o.subtotal_paise);
    const platformFeePaise = Number(o.reservation_fee_paise || 0);
    const platformFeeTaxPaise = Number(o.reservation_fee_tax_paise || 0);
    const computedTotalPaise =
      foodSubtotalPaise + platformFeePaise + platformFeeTaxPaise;
    const totalPayablePaise =
      o.total_paise !== null && o.total_paise !== undefined
        ? Number(o.total_paise)
        : computedTotalPaise;
    const amountChargedPaise =
      o.amount_charged_paise !== null && o.amount_charged_paise !== undefined
        ? Number(o.amount_charged_paise)
        : totalPayablePaise;
    const refundedPaise = Number(o.refunded_paise ?? 0);
    const feeTotalPaise = platformFeePaise + platformFeeTaxPaise;
    const settlementOutcome = o.settlement_outcome
      ? String(o.settlement_outcome)
      : null;
    const hasNoShow = Boolean(
      o.no_show_at ||
        status === 'NO_SHOW_FORFEITED' ||
        settlementOutcome === 'FORFEITED_TO_MERCHANT',
    );
    const noShow = hasNoShow
      ? {
          state: status,
          missedAt: o.no_show_at ? new Date(o.no_show_at).toISOString() : null,
          refundedPaise,
          settlementOutcome,
          platformFeeRetainedPaise:
            settlementOutcome === 'REFUNDED_FULL' || refundedPaise >= amountChargedPaise
              ? 0
              : Math.min(feeTotalPaise, Math.max(0, amountChargedPaise - refundedPaise)),
        }
      : null;

    const hasExistingDispute = Boolean(
      o.dispute_id || (o.dispute_status && String(o.dispute_status) !== 'NONE'),
    );
    const dispute = o.dispute_id
      ? {
          id: String(o.dispute_id),
          status: String(o.dispute_row_status),
          kind: String(o.dispute_kind),
          resolution: o.dispute_resolution ? String(o.dispute_resolution) : null,
          description: o.dispute_description ? String(o.dispute_description) : '',
          adminNote: o.dispute_admin_note ? String(o.dispute_admin_note) : null,
          createdAt: o.dispute_created_at
            ? new Date(o.dispute_created_at).toISOString()
            : null,
          resolvedAt: o.dispute_resolved_at
            ? new Date(o.dispute_resolved_at).toISOString()
            : null,
        }
      : null;
    const disputeEligibility = evaluateDisputeEligibility({
      status,
      noShowAt: o.no_show_at,
      collectedAt: o.collected_at,
      hasExistingDispute,
    });

    const originStatus = o.origin_status ? String(o.origin_status) : null;
    const displayMeta = resolveOrderDisplayMeta({
      status,
      originStatus,
      paymentStatus: o.reservation_fee_payment_status
        ? String(o.reservation_fee_payment_status)
        : null,
      refundedPaise: Number(o.refunded_paise ?? 0),
    });

    return {
      id: String(o.id),
      orderNumber: String(o.order_number),
      ...(includeQrForCustomer ? {customerId: String(o.customer_id)} : {}),
      merchantId: String(o.merchant_id),
      businessName: String(o.business_name),
      fssaiLicenseNo: o.fssai_license_no ? String(o.fssai_license_no) : null,
      merchantContactPhone: o.location_phone
        ? String(o.location_phone)
        : o.contact_phone
          ? String(o.contact_phone)
          : null,
      locationId: String(o.location_id),
      locationName: String(o.location_name),
      addressLine1: String(o.address_line1),
      neighborhood: String(o.neighborhood),
      city: o.city ? String(o.city) : '',
      pickupInstructions: String(o.pickup_instructions),
      status,
      originStatus,
      displayStatus: displayMeta.displayStatus,
      displayStatusLabel: displayMeta.label,
      refundBadge: displayMeta.refundBadge,
      statusSummaryNote: displayMeta.summaryNote,
      ...(includeQrForCustomer ? {
        authorizationNotCaptured: Boolean(Number(o.uncaptured_auth)) && ['EXPIRED', 'CANCELLED'].includes(status),
      } : {}),
      reservationFeePaymentStatus: String(o.reservation_fee_payment_status ?? 'UNPAID'),
      merchantPaymentStatus: String(o.merchant_payment_status ?? 'UNPAID'),
      merchantConfirmedAmountPaise:
        o.merchant_confirmed_amount_paise !== null && o.merchant_confirmed_amount_paise !== undefined
          ? Number(o.merchant_confirmed_amount_paise)
          : null,
      merchantConfirmedPaymentMethod: o.merchant_confirmed_payment_method
        ? String(o.merchant_confirmed_payment_method)
        : null,
      merchantPaymentRef: o.merchant_payment_ref ? String(o.merchant_payment_ref) : null,
      merchantPaymentConfirmedAt: o.merchant_payment_confirmed_at ?? null,
      foodHandedOverAt: o.food_handed_over_at ?? null,
      foodSubtotalPaise,
      platformFeePaise,
      platformFeeTaxPaise,
      totalPayablePaise,
      amountChargedPaise,
      refundedPaise,
      payAtPickupPaise: 0,
      reservationFeePaise: platformFeePaise,
      reservationFeeTaxPaise: platformFeeTaxPaise,
      amountCollectedByDezzlrPaise: totalPayablePaise,
      payNowPaise: totalPayablePaise,
      totalPaise: totalPayablePaise,
      feeConfigSnapshot:
        typeof o.fee_config_snapshot_json === 'string'
          ? JSON.parse(o.fee_config_snapshot_json)
          : o.fee_config_snapshot_json ?? null,
      dezzlrReceiptNumber: o.dezzlr_receipt_number
        ? String(o.dezzlr_receipt_number)
        : null,
      cancellationPolicySnapshot: o.cancellation_policy_snapshot
        ? String(o.cancellation_policy_snapshot)
        : null,
      currency: String(o.currency),
      reservationExpiresAt: o.reservation_expires_at,
      pickupSlotStart:
        o.pickup_slot_start ??
        (items.length > 0
          ? new Date(Math.min(...items.map((i) => new Date(i.pickup_start).getTime()))).toISOString()
          : null),
      pickupSlotEnd:
        o.pickup_slot_end ??
        (items.length > 0
          ? new Date(Math.max(...items.map((i) => new Date(i.pickup_end).getTime()))).toISOString()
          : null),
      confirmedAt: o.confirmed_at,
      collectedAt: o.collected_at,
      cancelledAt: o.cancelled_at,
      cancellationReason: o.cancellation_reason,
      noShow,
      dispute,
      canDispute: disputeEligibility.canDispute,
      disputeDeadlineAt: disputeEligibility.disputeDeadlineAt,
      disputeAllowedKinds: disputeEligibility.allowedKinds,
      ...(includeQrForCustomer ? {pickupCode:qrToken ? o.pickup_code : null, qrToken} : {}),
      hasReview: Boolean(Number(o.has_review ?? 0)),
      createdAt: o.created_at,
      items: items.map((i) => {
        const foodSafety =
          typeof i.food_safety_snapshot_json === 'string'
            ? JSON.parse(i.food_safety_snapshot_json)
            : i.food_safety_snapshot_json;
        return {
          id: String(i.id),
          listingId: String(i.listing_id),
          title: String(i.title_snapshot),
          imageUrl: (foodSafety?.imageUrl ?? (i.image_url ? String(i.image_url) : null)) as string | null,
          dietaryType: String(foodSafety?.dietaryType ?? i.dietary_type ?? 'VEG'),
          listingType: String(foodSafety?.listingType ?? i.listing_type ?? 'ITEM'),
          portionLabel: (foodSafety?.portionLabel ?? i.portion_label ?? null) as string | null,
          unitOriginalPricePaise: Number(i.unit_original_price_paise),
          unitDiscountedPricePaise: Number(i.unit_discounted_price_paise),
          quantity: Number(i.quantity),
          lineTotalPaise: Number(i.line_total_paise),
          pickupStart: foodSafety?.pickupStart ?? o.pickup_slot_start ?? i.pickup_start,
          pickupEnd: foodSafety?.pickupEnd ?? o.pickup_slot_end ?? i.pickup_end,
          foodSafety,
        };
      }),
    };
  }

  async getCustomerImpact(customerId: string) {
    const [orderCounts, itemAgg, recentRows, communityRows] = await Promise.all([
      this.db.query<RowDataPacket[]>(
        `SELECT COUNT(*) AS total_orders,
                SUM(CASE WHEN status = 'COLLECTED' THEN 1 ELSE 0 END) AS collected_orders,
                SUM(CASE WHEN status IN ('FEE_PENDING', 'RESERVED', 'PAYMENT_PENDING', 'CONFIRMED', 'REFUND_REQUIRED') THEN 1 ELSE 0 END) AS active_orders
         FROM orders
         WHERE customer_id = ?`,
        [customerId],
      ),
      this.db.query<RowDataPacket[]>(
        `SELECT COALESCE(SUM(oi.quantity), 0) AS total_items_rescued,
                COALESCE(SUM(oi.unit_original_price_paise * oi.quantity), 0) AS total_original_paise,
                COALESCE(SUM(oi.line_total_paise), 0) AS total_paid_food_paise
         FROM order_items oi
         JOIN orders o ON o.id = oi.order_id
         WHERE o.customer_id = ? AND o.status = 'COLLECTED'`,
        [customerId],
      ),
      this.db.query<RowDataPacket[]>(
        `SELECT o.id, o.order_number, o.collected_at, o.food_subtotal_paise,
                m.business_name, ml.name AS location_name,
                COALESCE(SUM(oi.quantity), 0) AS items_count,
                COALESCE(SUM(oi.unit_original_price_paise * oi.quantity), 0) AS orig_paise
         FROM orders o
         JOIN merchants m ON m.id = o.merchant_id
         JOIN merchant_locations ml ON ml.id = o.location_id
         JOIN order_items oi ON oi.order_id = o.id
         WHERE o.customer_id = ? AND o.status = 'COLLECTED'
         GROUP BY o.id
         ORDER BY o.collected_at DESC
         LIMIT 10`,
        [customerId],
      ),
      this.db.query<RowDataPacket[]>(
        `SELECT COALESCE(SUM(oi.quantity), 0) AS community_units,
                COUNT(DISTINCT o.id) AS community_orders
         FROM order_items oi
         JOIN orders o ON o.id = oi.order_id
         WHERE o.status = 'COLLECTED'`,
      ),
    ]);

    const totalItemsRescued = Number(itemAgg[0]?.total_items_rescued ?? 0);
    const totalOriginalValuePaise = Number(itemAgg[0]?.total_original_paise ?? 0);
    const totalPaidFoodPaise = Number(itemAgg[0]?.total_paid_food_paise ?? 0);
    const totalMoneySavedPaise = Math.max(0, totalOriginalValuePaise - totalPaidFoodPaise);
    const communityUnits = Number(communityRows[0]?.community_units ?? 0);

    return {
      totalOrdersCount: Number(orderCounts[0]?.total_orders ?? 0),
      activeOrdersCount: Number(orderCounts[0]?.active_orders ?? 0),
      collectedOrdersCount: Number(orderCounts[0]?.collected_orders ?? 0),
      totalItemsRescued,
      totalOriginalValuePaise,
      totalPaidFoodPaise,
      totalMoneySavedPaise,
      estimatedFoodSavedKg: Number((totalItemsRescued * 0.65).toFixed(1)),
      communityStats: {
        totalOrdersCollected: Number(communityRows[0]?.community_orders ?? 0),
        totalItemsRescued: communityUnits,
        estimatedFoodSavedKg: Number((communityUnits * 0.65).toFixed(1)),
      },
      recentRescues: recentRows.map((r) => {
        const itemsCount = Number(r.items_count ?? 0);
        const origPaise = Number(r.orig_paise ?? 0);
        const paidPaise = Number(r.food_subtotal_paise ?? 0);
        return {
          orderId: String(r.id),
          orderNumber: String(r.order_number),
          businessName: String(r.business_name),
          locationName: String(r.location_name),
          itemsCount,
          savedPaise: Math.max(0, origPaise - paidPaise),
          foodSavedKg: Number((itemsCount * 0.65).toFixed(1)),
          collectedAt: r.collected_at,
        };
      }),
    };
  }
}
