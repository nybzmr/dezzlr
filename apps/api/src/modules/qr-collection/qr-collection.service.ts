import crypto from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { RowDataPacket } from 'mysql2/promise';
import {
  ConfirmQrCollectionInput,
  InspectQrInput,
} from '@dezzlr/shared';
import { Errors } from '../../common/errors';
import { AppConfig } from '../../config/env';
import { APP_CONFIG, DatabaseService } from '../../database/database.service';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.types';
import { MerchantsService } from '../merchants/merchants.service';
import { NotificationsService } from '../notifications/notifications.service';
import { ObservabilityService } from '../observability/observability.service';
import { hashQrToken, verifyAndDecodeQrToken } from './qr-token.util';

@Injectable()
export class QrCollectionService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(MerchantsService) private readonly merchants: MerchantsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(ObservabilityService) private readonly obs: ObservabilityService,
  ) {}

  private decodeAndCheckMerchant(actorMerchantId: string, qrToken?: string) {
    if (!qrToken) return null;
    const decoded = verifyAndDecodeQrToken(qrToken, this.config.QR_SIGNING_SECRET);
    if (!decoded) {
      throw Errors.badRequest(
        'INVALID_QR_TOKEN',
        'QR credential signature is invalid or malformed',
      );
    }
    if (decoded.mid !== actorMerchantId) {
      throw Errors.forbidden(
        'MERCHANT_ACCESS_DENIED',
        'This QR ticket belongs to a different merchant',
      );
    }
    return decoded;
  }

  private assertPickupWindowValid(items: RowDataPacket[]): void {
    if (items.length === 0) return;
    const minPickupStartMs = Math.min(
      ...items.map((i) => new Date(i.pickup_start).getTime()),
    );
    const maxPickupEndMs = Math.max(
      ...items.map((i) => new Date(i.pickup_end).getTime()),
    );
    const nowMs = Date.now();
    const earliestAllowed =
      minPickupStartMs - this.config.QR_EARLY_PICKUP_MINUTES * 60_000;
    const latestAllowed =
      maxPickupEndMs + this.config.QR_LATE_GRACE_MINUTES * 60_000;
    if (nowMs < earliestAllowed || nowMs > latestAllowed) {
      throw Errors.conflict(
        'OUTSIDE_PICKUP_WINDOW',
        'Current time is outside the allowed pickup collection window',
        {
          earliestAllowed: new Date(earliestAllowed).toISOString(),
          latestAllowed: new Date(latestAllowed).toISOString(),
        },
      );
    }
  }

  /**
   * Step 1 at counter: inspect QR / pickup code and display food due, items, allergens
   * before merchant confirms offline payment and handover.
   */
  async inspectQr(user: AuthUser, input: InspectQrInput) {
    const actorMerchantId = await this.merchants.resolveMerchantIdForUser(user);
    const decoded = this.decodeAndCheckMerchant(actorMerchantId, input.qrToken);

    const lookupSql = decoded
      ? `SELECT o.*, u.full_name AS customer_name, u.phone AS customer_phone, ml.name AS location_name
         FROM orders o
         JOIN users u ON u.id = o.customer_id
         JOIN merchant_locations ml ON ml.id = o.location_id
         WHERE o.id = ? LIMIT 1`
      : `SELECT o.*, u.full_name AS customer_name, u.phone AS customer_phone, ml.name AS location_name
         FROM orders o
         JOIN users u ON u.id = o.customer_id
         JOIN merchant_locations ml ON ml.id = o.location_id
         WHERE o.merchant_id = ? AND o.pickup_code = ?
         ORDER BY o.created_at DESC LIMIT 1`;

    const params = decoded
      ? [decoded.oid]
      : [actorMerchantId, input.pickupCode!.toUpperCase().trim()];

    const rows = await this.db.query<RowDataPacket[]>(lookupSql, params);
    const order = rows[0];
    if (!order) {
      throw Errors.notFound(
        'ORDER_NOT_FOUND',
        'No matching reservation found for this QR or pickup code',
      );
    }
    if (String(order.merchant_id) !== actorMerchantId) {
      throw Errors.forbidden(
        'MERCHANT_ACCESS_DENIED',
        'Cannot inspect a reservation belonging to another merchant',
      );
    }
    await this.merchants.assertStaffCanOperateLocation(
      user,
      actorMerchantId,
      String(order.location_id),
    );

    if (decoded) {
      if (
        order.qr_nonce !== decoded.nonce ||
        order.qr_token_hash !== hashQrToken(input.qrToken!)
      ) {
        throw Errors.unauthorized(
          'QR_CREDENTIAL_MISMATCH',
          'QR credential does not match active reservation token',
        );
      }
    }

    if (order.status === 'COLLECTED') {
      throw Errors.conflict(
        'ORDER_ALREADY_COLLECTED',
        `Reservation ${order.order_number} was already collected at ${new Date(order.collected_at).toISOString()}`,
      );
    }
    if (order.status !== 'CONFIRMED') {
      throw Errors.conflict(
        'ORDER_NOT_COLLECTIBLE',
        `Reservation ${order.order_number} cannot be collected in status ${order.status}`,
      );
    }

    const items = await this.db.query<RowDataPacket[]>(
      `SELECT oi.listing_id, oi.title_snapshot, oi.quantity, oi.line_total_paise, oi.food_safety_snapshot_json,
              fl.pickup_start, fl.pickup_end
       FROM order_items oi
       JOIN food_listings fl ON fl.id = oi.listing_id
       WHERE oi.order_id = ?`,
      [order.id],
    );

    this.assertPickupWindowValid(items);

    const foodDuePaise = Number(order.food_subtotal_paise || order.subtotal_paise);

    return {
      orderId: String(order.id),
      orderNumber: String(order.order_number),
      status: String(order.status),
      locationName: String(order.location_name),
      customerName: String(order.customer_name),
      customerPhone: order.customer_phone ? String(order.customer_phone) : null,
      foodPayableAtMerchantPaise: foodDuePaise,
      reservationFeePaidPaise: Number(order.reservation_fee_paise) + Number(order.reservation_fee_tax_paise),
      dezzlrReceiptNumber: order.dezzlr_receipt_number,
      pickupCode: order.pickup_code,
      items: items.map((i) => ({
        listingId: String(i.listing_id),
        title: String(i.title_snapshot),
        quantity: Number(i.quantity),
        lineTotalPaise: Number(i.line_total_paise),
        foodSafety:
          typeof i.food_safety_snapshot_json === 'string'
            ? JSON.parse(i.food_safety_snapshot_json)
            : i.food_safety_snapshot_json,
      })),
    };
  }

  /**
   * Step 2 at counter: atomically verify QR + record merchant-confirmed direct food payment & handover.
   */
  async verifyAndCollect(
    user: AuthUser,
    input: ConfirmQrCollectionInput,
    meta?: { ip?: string; requestId?: string },
  ) {
    const actorMerchantId = await this.merchants.resolveMerchantIdForUser(user);
    const decoded = this.decodeAndCheckMerchant(actorMerchantId, input.qrToken);

    return this.db.withTransaction(async (conn) => {
      const lookupSql = decoded
        ? `SELECT o.*, u.full_name AS customer_name
           FROM orders o
           JOIN users u ON u.id = o.customer_id
           WHERE o.id = ?
           FOR UPDATE`
        : `SELECT o.*, u.full_name AS customer_name
           FROM orders o
           JOIN users u ON u.id = o.customer_id
           WHERE o.merchant_id = ? AND o.pickup_code = ? AND o.status IN ('CONFIRMED', 'COLLECTED')
           ORDER BY o.created_at DESC
           LIMIT 1
           FOR UPDATE`;

      const lookupParams = decoded
        ? [decoded.oid]
        : [actorMerchantId, input.pickupCode!.toUpperCase().trim()];

      const [orderRows] = await conn.query<RowDataPacket[]>(lookupSql, lookupParams);
      const order = orderRows[0];
      if (!order) {
        throw Errors.notFound(
          'ORDER_NOT_FOUND',
          'No matching confirmed reservation found for this QR or pickup code',
        );
      }

      if (String(order.merchant_id) !== actorMerchantId) {
        throw Errors.forbidden(
          'MERCHANT_ACCESS_DENIED',
          'Cannot verify a reservation belonging to another merchant',
        );
      }

      await this.merchants.assertStaffCanOperateLocation(
        user,
        actorMerchantId,
        String(order.location_id),
      );

      if (decoded) {
        if (
          order.qr_nonce !== decoded.nonce ||
          order.qr_token_hash !== hashQrToken(input.qrToken!)
        ) {
          throw Errors.unauthorized(
            'QR_CREDENTIAL_MISMATCH',
            'QR credential does not match active reservation token',
          );
        }
      }

      if (order.status === 'COLLECTED') {
        this.obs.inc('dezzlr_qr_conflict_total');
        throw Errors.conflict(
          'ORDER_ALREADY_COLLECTED',
          `Reservation ${order.order_number} was already collected at ${new Date(order.collected_at).toISOString()}`,
          { orderId: order.id, collectedAt: order.collected_at },
        );
      }

      if (order.status !== 'CONFIRMED') {
        throw Errors.conflict(
          'ORDER_NOT_COLLECTIBLE',
          `Reservation ${order.order_number} cannot be collected in status ${order.status}`,
        );
      }

      if (order.reservation_fee_payment_status !== 'PAID') {
        throw Errors.conflict(
          'RESERVATION_FEE_UNPAID',
          'Reservation fee must be verified PAID before collection',
        );
      }

      const [items] = await conn.query<RowDataPacket[]>(
        `SELECT oi.listing_id, oi.title_snapshot, oi.quantity, fl.pickup_start, fl.pickup_end
         FROM order_items oi
         JOIN food_listings fl ON fl.id = oi.listing_id
         WHERE oi.order_id = ?
         ORDER BY oi.listing_id ASC`,
        [order.id],
      );

      this.assertPickupWindowValid(items);

      if (items.length > 0) {
        const listingIds = items.map((i) => String(i.listing_id));
        const placeholders = listingIds.map(() => '?').join(',');
        await conn.query(
          `SELECT id FROM food_listings WHERE id IN (${placeholders}) ORDER BY id ASC FOR UPDATE`,
          listingIds,
        );

        for (const item of items) {
          await conn.execute(
            `UPDATE food_listings
             SET reserved_qty = GREATEST(0, reserved_qty - ?),
                 collected_qty = collected_qty + ?,
                 version = version + 1
             WHERE id = ?`,
            [Number(item.quantity), Number(item.quantity), item.listing_id],
          );
        }
      }

      const now = new Date();
      await conn.execute(
        `UPDATE orders
         SET status = 'COLLECTED',
             merchant_payment_status = 'CONFIRMED_BY_MERCHANT',
             merchant_confirmed_amount_paise = ?,
             merchant_confirmed_payment_method = ?,
             merchant_payment_ref = ?,
             merchant_payment_confirmed_at = ?,
             merchant_payment_confirmed_by = ?,
             food_handed_over_at = ?,
             collected_at = ?,
             collected_by_user_id = ?
         WHERE id = ? AND status = 'CONFIRMED'`,
        [
          input.confirmedAmountPaise,
          input.offlinePaymentMethod,
          input.paymentReference ?? null,
          now,
          user.id,
          now,
          now,
          user.id,
          order.id,
        ],
      );

      await conn.execute(
        `INSERT INTO order_events (id, order_id, from_status, to_status, actor_type, actor_id, reason, metadata_json)
         VALUES (?, ?, 'CONFIRMED', 'COLLECTED', 'MERCHANT', ?, 'QR verified, merchant confirmed offline food payment & handover', ?)`,
        [
          crypto.randomUUID(),
          order.id,
          user.id,
          JSON.stringify({
            offlinePaymentMethod: input.offlinePaymentMethod,
            confirmedAmountPaise: input.confirmedAmountPaise,
            paymentReference: input.paymentReference ?? null,
          }),
        ],
      );

      await this.notifications.create(
        {
          userId: String(order.customer_id),
          type: 'ORDER_COLLECTED',
          title: `Pickup complete (${order.order_number})!`,
          body: 'Enjoy your rescued food! Merchant confirmed direct pickup payment. Rate your experience in Orders.',
          metadata: { orderId: order.id },
        },
        conn,
      );

      await this.notifications.enqueueNotifyUserJob(
        {
          userId: String(order.customer_id),
          type: 'ORDER_COLLECTED',
          title: `Pickup complete (${order.order_number})`,
          body: 'Thanks for rescuing surplus food! Share a quick review in your order history.',
          metadata: { orderId: order.id },
          dedupeKey: `notify:collected:${order.id}`,
        },
        conn,
      );

      await this.audit.record(
        {
          actorUserId: user.id,
          actorRole: user.role,
          action: 'ORDER_QR_COLLECTED',
          entityType: 'order',
          entityId: String(order.id),
          before: { status: 'CONFIRMED', merchantPaymentStatus: 'UNPAID' },
          after: {
            status: 'COLLECTED',
            merchantPaymentStatus: 'CONFIRMED_BY_MERCHANT',
            offlinePaymentMethod: input.offlinePaymentMethod,
            confirmedAmountPaise: input.confirmedAmountPaise,
            collectedBy: user.id,
          },
          ipAddress: meta?.ip,
          requestId: meta?.requestId,
        },
        conn,
      );

      this.obs.inc('dezzlr_qr_collected_total');

      return {
        orderId: String(order.id),
        orderNumber: String(order.order_number),
        status: 'COLLECTED',
        merchantPaymentStatus: 'CONFIRMED_BY_MERCHANT',
        offlinePaymentMethod: input.offlinePaymentMethod,
        merchantConfirmedAmountPaise: input.confirmedAmountPaise,
        paymentVerificationNote:
          'Payment confirmation recorded by authorized merchant staff (offline direct settlement; not independently bank-verified by Dezzlr).',
        collectedAt: now.toISOString(),
        customerName: String(order.customer_name),
        foodPayableAtMerchantPaise: Number(order.food_subtotal_paise || order.subtotal_paise),
        reservationFeePaidPaise:
          Number(order.reservation_fee_paise) + Number(order.reservation_fee_tax_paise),
        items: items.map((i) => ({
          listingId: String(i.listing_id),
          title: String(i.title_snapshot),
          quantity: Number(i.quantity),
        })),
      };
    });
  }
}
