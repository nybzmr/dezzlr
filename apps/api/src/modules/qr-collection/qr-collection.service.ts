import crypto from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { RowDataPacket } from 'mysql2/promise';
import { VerifyQrScanInput } from '@dezzlr/shared';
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

  async verifyAndCollect(
    user: AuthUser,
    input: VerifyQrScanInput,
    meta?: { ip?: string; requestId?: string },
  ) {
    const actorMerchantId = await this.merchants.resolveMerchantIdForUser(user);

    let decoded: ReturnType<typeof verifyAndDecodeQrToken> = null;
    if (input.qrToken) {
      decoded = verifyAndDecodeQrToken(
        input.qrToken,
        this.config.QR_SIGNING_SECRET,
      );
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
    }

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
          'No matching confirmed order found for this QR or pickup code',
        );
      }

      if (String(order.merchant_id) !== actorMerchantId) {
        throw Errors.forbidden(
          'MERCHANT_ACCESS_DENIED',
          'Cannot verify an order belonging to another merchant',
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
            'QR credential does not match active order token',
          );
        }
      }

      if (order.status === 'COLLECTED') {
        this.obs.inc('dezzlr_qr_conflict_total');
        throw Errors.conflict(
          'ORDER_ALREADY_COLLECTED',
          `Order ${order.order_number} was already collected at ${new Date(order.collected_at).toISOString()}`,
          { orderId: order.id, collectedAt: order.collected_at },
        );
      }

      if (order.status !== 'CONFIRMED') {
        throw Errors.conflict(
          'ORDER_NOT_COLLECTIBLE',
          `Order ${order.order_number} cannot be collected in status ${order.status}`,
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

      if (items.length > 0) {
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

      const collectedAt = new Date();
      await conn.execute(
        `UPDATE orders
         SET status = 'COLLECTED',
             collected_at = ?,
             collected_by_user_id = ?
         WHERE id = ? AND status = 'CONFIRMED'`,
        [collectedAt, user.id, order.id],
      );

      await conn.execute(
        `INSERT INTO order_events (id, order_id, from_status, to_status, actor_type, actor_id, reason)
         VALUES (?, ?, 'CONFIRMED', 'COLLECTED', 'MERCHANT', ?, 'QR credential verified at store counter')`,
        [crypto.randomUUID(), order.id, user.id],
      );

      await this.notifications.create(
        {
          userId: String(order.customer_id),
          type: 'ORDER_COLLECTED',
          title: `Order ${order.order_number} collected!`,
          body: 'Thanks for rescuing surplus food! Share a quick rating for the merchant in your order history.',
          metadata: { orderId: order.id },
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
          before: { status: 'CONFIRMED' },
          after: { status: 'COLLECTED', collectedBy: user.id },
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
        collectedAt: collectedAt.toISOString(),
        customerName: String(order.customer_name),
        totalPaise: Number(order.total_paise),
        items: items.map((i) => ({
          listingId: String(i.listing_id),
          title: String(i.title_snapshot),
          quantity: Number(i.quantity),
        })),
      };
    });
  }
}
