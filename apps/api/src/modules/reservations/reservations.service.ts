import crypto from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { PoolConnection, RowDataPacket } from 'mysql2/promise';
import {
  calculatePlatformSplit,
  CreateReservationInput,
  OrderStatus,
} from '@dezzlr/shared';
import { Errors } from '../../common/errors';
import { AppConfig } from '../../config/env';
import { APP_CONFIG, DatabaseService } from '../../database/database.service';
import { AuthUser } from '../auth/auth.types';
import { MerchantsService } from '../merchants/merchants.service';
import { NotificationsService } from '../notifications/notifications.service';
import { ObservabilityService } from '../observability/observability.service';
import { signQrToken } from '../qr-collection/qr-token.util';

function formatOrderNumber(): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `DZ-${datePart}-${rand}`;
}

@Injectable()
export class ReservationsService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(MerchantsService) private readonly merchants: MerchantsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(ObservabilityService) private readonly obs: ObservabilityService,
  ) {}

  async createReservation(customerId: string, input: CreateReservationInput) {
    // Coalesce duplicate listing IDs and sort ascending to prevent InnoDB lock deadlocks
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

    try {
      const created = await this.db.withTransaction(async (conn) => {
        const [locRows] = await conn.query<RowDataPacket[]>(
          `SELECT ml.id, ml.merchant_id, ml.name, ml.is_active, m.verification_status, m.commission_bps, m.business_name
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
        if (location.verification_status !== 'VERIFIED') {
          throw Errors.forbidden(
            'MERCHANT_NOT_VERIFIED',
            'Merchant is not verified to accept reservations',
          );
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

        const listingMap = new Map(
          listingRows.map((row) => [String(row.id), row]),
        );

        const nowMs = Date.now();
        let subtotalPaise = 0;
        let maxPickupEndMs = 0;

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
              'All items in an order must belong to the same merchant pickup location',
            );
          }
          if (listing.status !== 'ACTIVE') {
            throw Errors.conflict(
              'LISTING_UNAVAILABLE',
              `Listing "${listing.title}" is currently ${listing.status}`,
            );
          }
          const pickupEndMs = new Date(listing.pickup_end).getTime();
          if (pickupEndMs <= nowMs) {
            throw Errors.conflict(
              'PICKUP_WINDOW_ENDED',
              `Pickup window for "${listing.title}" has already ended`,
            );
          }
          maxPickupEndMs = Math.max(maxPickupEndMs, pickupEndMs);

          const maxPerOrder = Number(listing.max_per_order);
          if (reqItem.quantity > maxPerOrder) {
            throw Errors.badRequest(
              'MAX_PER_ORDER_EXCEEDED',
              `Maximum ${maxPerOrder} units allowed per order for "${listing.title}"`,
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
          subtotalPaise += lineTotal;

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
              storageInstructions: listing.storage_instructions,
              collectionInstructions: listing.collection_instructions,
              preparedAt: listing.prepared_at,
              bestBefore: listing.best_before,
            },
          });
        }

        const split = calculatePlatformSplit(
          subtotalPaise,
          Number(location.commission_bps),
        );

        const orderId = crypto.randomUUID();
        const orderNumber = formatOrderNumber();
        const expiresAt = new Date(
          nowMs + this.config.RESERVATION_TTL_SECONDS * 1000,
        );
        const expiryJobRunAt = new Date(
          expiresAt.getTime() + this.config.RESERVATION_EXPIRY_GRACE_SECONDS * 1000,
        );

        await conn.execute(
          `INSERT INTO orders
            (id, order_number, customer_id, merchant_id, location_id, status,
             subtotal_paise, platform_fee_paise, merchant_payout_paise, total_paise,
             reservation_expires_at)
           VALUES (?, ?, ?, ?, ?, 'RESERVED', ?, ?, ?, ?, ?)`,
          [
            orderId,
            orderNumber,
            customerId,
            location.merchant_id,
            input.locationId,
            split.subtotalPaise,
            split.platformFeePaise,
            split.merchantPayoutPaise,
            split.totalPaise,
            expiresAt,
          ],
        );

        for (const line of preparedLines) {
          await conn.execute(
            `INSERT INTO order_items
              (id, order_id, listing_id, title_snapshot, unit_original_price_paise, unit_discounted_price_paise,
               quantity, line_total_paise, food_safety_snapshot_json)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              crypto.randomUUID(),
              orderId,
              line.listingId,
              line.title,
              line.originalPricePaise,
              line.discountedPricePaise,
              line.quantity,
              line.lineTotalPaise,
              JSON.stringify(line.foodSafetySnapshot),
            ],
          );
        }

        await conn.execute(
          `INSERT INTO order_events (id, order_id, from_status, to_status, actor_type, actor_id, reason, metadata_json)
           VALUES (?, ?, NULL, 'RESERVED', 'CUSTOMER', ?, 'Inventory reserved for checkout', ?)`,
          [
            crypto.randomUUID(),
            orderId,
            customerId,
            JSON.stringify({ ttlSeconds: this.config.RESERVATION_TTL_SECONDS }),
          ],
        );

        // Atomic transactional job scheduling — zero SQL/Redis dual-write race
        await conn.execute(
          `INSERT INTO background_jobs (id, job_type, dedupe_key, payload_json, status, run_at)
           VALUES (?, 'EXPIRE_RESERVATION', ?, ?, 'PENDING', ?)`,
          [
            crypto.randomUUID(),
            `expire:${orderId}`,
            JSON.stringify({ orderId }),
            expiryJobRunAt,
          ],
        );

        this.obs.inc('dezzlr_reservations_created_total');

        return {
          id: orderId,
          orderNumber,
          status: 'RESERVED' as OrderStatus,
          merchantId: String(location.merchant_id),
          businessName: String(location.business_name),
          locationId: input.locationId,
          locationName: String(location.name),
          subtotalPaise: split.subtotalPaise,
          totalPaise: split.totalPaise,
          currency: 'INR',
          reservationExpiresAt: expiresAt.toISOString(),
          ttlSeconds: this.config.RESERVATION_TTL_SECONDS,
          items: preparedLines,
        };
      });

      return created;
    } catch (err) {
      this.obs.inc('dezzlr_reservations_conflict_total');
      throw err;
    }
  }

  /**
   * Releases held inventory when a reservation expires or is cancelled.
   * Safe to invoke multiple times (idempotent under row lock).
   */
  async releaseReservationInTx(
    conn: PoolConnection,
    orderId: string,
    targetStatus: 'EXPIRED' | 'CANCELLED',
    actorType: 'CUSTOMER' | 'SYSTEM' | 'WEBHOOK',
    actorId: string | null,
    reason: string,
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
    if (currentStatus !== 'RESERVED' && currentStatus !== 'PAYMENT_PENDING') {
      return { released: false, orderStatus: currentStatus };
    }

    const [items] = await conn.query<RowDataPacket[]>(
      'SELECT listing_id, quantity FROM order_items WHERE order_id = ? ORDER BY listing_id ASC',
      [orderId],
    );

    if (items.length > 0) {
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
        const restoreQty = Math.min(qty, Number(listing.reserved_qty));
        const pickupOpen = new Date(listing.pickup_end).getTime() > Date.now();
        const nextListingStatus =
          listing.status === 'SOLD_OUT' && pickupOpen && restoreQty > 0
            ? 'ACTIVE'
            : String(listing.status);

        await conn.execute(
          `UPDATE food_listings
           SET available_qty = available_qty + ?,
               reserved_qty = reserved_qty - ?,
               status = ?,
               version = version + 1
           WHERE id = ?`,
          [restoreQty, restoreQty, nextListingStatus, lid],
        );
      }
    }

    await conn.execute(
      `UPDATE orders
       SET status = ?,
           cancelled_at = CASE WHEN ? = 'CANCELLED' THEN NOW(3) ELSE cancelled_at END,
           cancellation_reason = ?
       WHERE id = ?`,
      [targetStatus, targetStatus, reason, orderId],
    );

    await conn.execute(
      `INSERT INTO order_events (id, order_id, from_status, to_status, actor_type, actor_id, reason)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        crypto.randomUUID(),
        orderId,
        currentStatus,
        targetStatus,
        actorType,
        actorId,
        reason,
      ],
    );

    if (targetStatus === 'EXPIRED') {
      this.obs.inc('dezzlr_reservations_expired_total');
      await this.notifications.create(
        {
          userId: String(order.customer_id),
          type: 'RESERVATION_EXPIRED',
          title: `Reservation ${order.order_number} expired`,
          body: 'Your 5-minute reservation window timed out and held items were released back to the store.',
          metadata: { orderId },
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
      if (row.status !== 'RESERVED' && row.status !== 'PAYMENT_PENDING') {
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
        'Reservation TTL elapsed',
      );
      return res.released;
    });
  }

  async cancelCustomerReservation(customerId: string, orderId: string) {
    return this.db.withTransaction(async (conn) => {
      const [rows] = await conn.query<RowDataPacket[]>(
        'SELECT customer_id, status FROM orders WHERE id = ? FOR UPDATE',
        [orderId],
      );
      const order = rows[0];
      if (!order) throw Errors.notFound('ORDER_NOT_FOUND', 'Order not found');
      if (String(order.customer_id) !== customerId) {
        throw Errors.forbidden('ORDER_ACCESS_DENIED', 'Cannot cancel another customer’s order');
      }
      if (order.status !== 'RESERVED' && order.status !== 'PAYMENT_PENDING') {
        throw Errors.conflict(
          'ORDER_CANNOT_CANCEL',
          `Cannot cancel order in status ${order.status}`,
        );
      }
      const res = await this.releaseReservationInTx(
        conn,
        orderId,
        'CANCELLED',
        'CUSTOMER',
        customerId,
        'Cancelled by customer prior to payment',
      );
      return { id: orderId, status: res.orderStatus };
    });
  }

  async listCustomerOrders(customerId: string) {
    // Reap any stale unpaid holds for this customer before rendering
    const staleRows = await this.db.query<RowDataPacket[]>(
      `SELECT id FROM orders
       WHERE customer_id = ?
         AND status IN ('RESERVED', 'PAYMENT_PENDING')
         AND reservation_expires_at < DATE_SUB(NOW(3), INTERVAL ? SECOND)`,
      [customerId, this.config.RESERVATION_EXPIRY_GRACE_SECONDS],
    );
    for (const row of staleRows) {
      await this.expireOrderIfPastDeadline(String(row.id));
    }

    const orders = await this.db.query<RowDataPacket[]>(
      `SELECT o.*, m.business_name, ml.name AS location_name, ml.address_line1, ml.neighborhood, ml.pickup_instructions,
              (SELECT COUNT(*) FROM reviews rv WHERE rv.order_id = o.id) AS has_review
       FROM orders o
       JOIN merchants m ON m.id = o.merchant_id
       JOIN merchant_locations ml ON ml.id = o.location_id
       WHERE o.customer_id = ?
       ORDER BY o.created_at DESC
       LIMIT 50`,
      [customerId],
    );

    if (orders.length === 0) return [];

    const orderIds = orders.map((o) => String(o.id));
    const placeholders = orderIds.map(() => '?').join(',');
    const itemRows = await this.db.query<RowDataPacket[]>(
      `SELECT oi.*, fl.pickup_start, fl.pickup_end, fl.image_url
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

    return orders.map((o) => this.serializeOrder(o, itemsByOrder.get(String(o.id)) ?? [], true));
  }

  async getCustomerOrderDetail(customerId: string, orderId: string) {
    await this.expireOrderIfPastDeadline(orderId);

    const rows = await this.db.query<RowDataPacket[]>(
      `SELECT o.*, m.business_name, ml.name AS location_name, ml.address_line1, ml.neighborhood, ml.pickup_instructions,
              CAST(ml.lat AS DOUBLE) AS lat, CAST(ml.lng AS DOUBLE) AS lng,
              (SELECT COUNT(*) FROM reviews rv WHERE rv.order_id = o.id) AS has_review
       FROM orders o
       JOIN merchants m ON m.id = o.merchant_id
       JOIN merchant_locations ml ON ml.id = o.location_id
       WHERE o.id = ? AND o.customer_id = ?
       LIMIT 1`,
      [orderId, customerId],
    );
    const order = rows[0];
    if (!order) throw Errors.notFound('ORDER_NOT_FOUND', 'Order not found');

    const [items, events] = await Promise.all([
      this.db.query<RowDataPacket[]>(
        `SELECT oi.*, fl.pickup_start, fl.pickup_end, fl.image_url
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
    filters: { status?: string; locationId?: string; q?: string },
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

    // If counter staff is location-scoped, enforce location filter
    if (user.role === 'MERCHANT_STAFF') {
      const staffRows = await this.db.query<RowDataPacket[]>(
        'SELECT location_id FROM merchant_staff WHERE user_id = ? AND merchant_id = ? AND is_active = 1 LIMIT 1',
        [user.id, merchantId],
      );
      if (staffRows[0]?.location_id) {
        where.push('o.location_id = ?');
        params.push(String(staffRows[0].location_id));
      }
    }

    if (filters.status) {
      where.push('o.status = ?');
      params.push(filters.status);
    }
    if (filters.locationId) {
      where.push('o.location_id = ?');
      params.push(filters.locationId);
    }
    if (filters.q) {
      const like = `%${filters.q}%`;
      where.push('(o.order_number LIKE ? OR o.pickup_code LIKE ? OR u.full_name LIKE ?)');
      params.push(like, like, like);
    }

    const orders = await this.db.query<RowDataPacket[]>(
      `SELECT o.*, m.business_name, ml.name AS location_name, ml.address_line1, ml.neighborhood, ml.pickup_instructions,
              u.full_name AS customer_name, u.phone AS customer_phone
       FROM orders o
       JOIN merchants m ON m.id = o.merchant_id
       JOIN merchant_locations ml ON ml.id = o.location_id
       JOIN users u ON u.id = o.customer_id
       WHERE ${where.join(' AND ')}
       ORDER BY o.created_at DESC
       LIMIT 100`,
      params,
    );

    if (orders.length === 0) return [];
    const orderIds = orders.map((o) => String(o.id));
    const placeholders = orderIds.map(() => '?').join(',');
    const itemRows = await this.db.query<RowDataPacket[]>(
      `SELECT oi.*, fl.pickup_start, fl.pickup_end, fl.image_url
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
      customerName: String(o.customer_name),
      customerPhone: o.customer_phone ? String(o.customer_phone) : null,
    }));
  }

  private serializeOrder(
    o: RowDataPacket,
    items: RowDataPacket[],
    includeQrForCustomer: boolean,
  ) {
    const status = String(o.status) as OrderStatus;
    const maxPickupEndMs =
      items.length > 0
        ? Math.max(...items.map((i) => new Date(i.pickup_end).getTime()))
        : Date.now() + 3600_000;

    let qrToken: string | null = null;
    if (includeQrForCustomer && status === 'CONFIRMED' && o.qr_nonce) {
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

    return {
      id: String(o.id),
      orderNumber: String(o.order_number),
      customerId: String(o.customer_id),
      merchantId: String(o.merchant_id),
      businessName: String(o.business_name),
      locationId: String(o.location_id),
      locationName: String(o.location_name),
      addressLine1: String(o.address_line1),
      neighborhood: String(o.neighborhood),
      pickupInstructions: String(o.pickup_instructions),
      status,
      subtotalPaise: Number(o.subtotal_paise),
      platformFeePaise: Number(o.platform_fee_paise),
      merchantPayoutPaise: Number(o.merchant_payout_paise),
      totalPaise: Number(o.total_paise),
      currency: String(o.currency),
      reservationExpiresAt: o.reservation_expires_at,
      confirmedAt: o.confirmed_at,
      collectedAt: o.collected_at,
      cancelledAt: o.cancelled_at,
      cancellationReason: o.cancellation_reason,
      pickupCode:
        includeQrForCustomer && status === 'CONFIRMED' ? o.pickup_code : null,
      qrToken,
      hasReview: Boolean(Number(o.has_review ?? 0)),
      createdAt: o.created_at,
      items: items.map((i) => ({
        id: String(i.id),
        listingId: String(i.listing_id),
        title: String(i.title_snapshot),
        imageUrl: i.image_url ? String(i.image_url) : null,
        unitOriginalPricePaise: Number(i.unit_original_price_paise),
        unitDiscountedPricePaise: Number(i.unit_discounted_price_paise),
        quantity: Number(i.quantity),
        lineTotalPaise: Number(i.line_total_paise),
        pickupStart: i.pickup_start,
        pickupEnd: i.pickup_end,
        foodSafety:
          typeof i.food_safety_snapshot_json === 'string'
            ? JSON.parse(i.food_safety_snapshot_json)
            : i.food_safety_snapshot_json,
      })),
    };
  }
}
