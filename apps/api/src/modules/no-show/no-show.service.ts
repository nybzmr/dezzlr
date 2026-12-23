import { insertId } from '../../database/identifiers';
import { Inject, Injectable } from '@nestjs/common';
import { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { calculateSettlement } from '@dezzlr/shared';
import { Errors } from '../../common/errors';
import { AppConfig } from '../../config/env';
import { APP_CONFIG, DatabaseService } from '../../database/database.service';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.types';
import { MerchantsService } from '../merchants/merchants.service';
import { NotificationsService } from '../notifications/notifications.service';
import { ObservabilityService } from '../observability/observability.service';
import { PayoutsService } from '../payouts/payouts.service';
import { PlatformSettingsService } from '../platform/platform-settings.service';

@Injectable()
export class NoShowService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(MerchantsService) private readonly merchants: MerchantsService,
    @Inject(PayoutsService) private readonly payouts: PayoutsService,
    @Inject(PlatformSettingsService)
    private readonly platformSettings: PlatformSettingsService,
    @Inject(NotificationsService)
    private readonly notifications: NotificationsService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(ObservabilityService) private readonly obs: ObservabilityService,
  ) {}

  async recomputeUsersNoShowCount30d(): Promise<void> {
    await this.db.execute(
      `UPDATE users u
       LEFT JOIN (
         SELECT customer_id, COUNT(*) AS cnt
         FROM orders
         WHERE no_show_at >= DATE_SUB(NOW(3), INTERVAL 30 DAY)
         GROUP BY customer_id
       ) ns ON ns.customer_id = u.id
       SET u.no_show_count_30d = COALESCE(ns.cnt, 0)
       WHERE u.no_show_count_30d <> COALESCE(ns.cnt, 0)`,
    );
  }

  async detectAndMarkNoShows(limit = 50): Promise<number> {
    const candidates = await this.db.query<RowDataPacket[]>(
      `SELECT id
       FROM orders
       WHERE status = 'CONFIRMED'
         AND pickup_slot_end IS NOT NULL
         AND DATE_ADD(pickup_slot_end, INTERVAL ? MINUTE) < NOW(3)
       ORDER BY pickup_slot_end ASC
       LIMIT ?`,
      [this.config.QR_LATE_GRACE_MINUTES, limit],
    );

    let marked = 0;
    if (candidates.length > 0) {
      const settings = await this.platformSettings.getSettings();
      for (const candidate of candidates) {
        const changed = await this.markSingleOrderNoShow(
          String(candidate.id),
          settings.payoutHoldHours,
        );
        if (changed) marked += 1;
      }
    }

    const dailyRecomputeClaim = await this.db.execute(
      `UPDATE platform_settings
       SET last_noshow_recompute_at = NOW(3)
       WHERE id = 'default'
         AND last_noshow_recompute_at <= DATE_SUB(NOW(3), INTERVAL 24 HOUR)`,
    );
    if (dailyRecomputeClaim.affectedRows > 0) {
      await this.recomputeUsersNoShowCount30d();
    }

    return marked;
  }

  private async markSingleOrderNoShow(
    orderId: string,
    payoutHoldHours: number,
  ): Promise<boolean> {

    return this.db.withTransaction(async (conn) => {
      const [orderRows] = await conn.query<RowDataPacket[]>(
        'SELECT * FROM orders WHERE id = ? FOR UPDATE SKIP LOCKED',
        [orderId],
      );
      const order = orderRows[0];
      if (!order || String(order.status) !== 'CONFIRMED' || !order.pickup_slot_end) {
        return false;
      }

      const endWithGraceMs =
        new Date(order.pickup_slot_end).getTime() +
        this.config.QR_LATE_GRACE_MINUTES * 60_000;
      if (endWithGraceMs >= Date.now()) {
        return false;
      }

      await conn.query('SELECT id FROM users WHERE id = ? FOR UPDATE', [order.customer_id]);
      const [items] = await conn.query<RowDataPacket[]>(
        `SELECT listing_id, quantity
         FROM order_items
         WHERE order_id = ?
         ORDER BY listing_id ASC`,
        [orderId],
      );

      if (items.length > 0) {
        const listingIds = [...new Set(items.map((i) => String(i.listing_id)))].sort();
        const placeholders = listingIds.map(() => '?').join(',');
        const [locked] = await conn.query<RowDataPacket[]>(
          `SELECT id,status,safety_blocked_at FROM food_listings WHERE id IN (${placeholders}) ORDER BY id ASC FOR UPDATE`,
          listingIds,
        );
        if (locked.some(row => row.safety_blocked_at || row.status === 'MODERATED_BLOCKED')) return false;

        for (const item of items) {
          const [stock] = await conn.execute<ResultSetHeader>(
            `UPDATE food_listings
             SET reserved_qty = reserved_qty - ?,
                 version = version + 1
             WHERE id = ? AND reserved_qty >= ?`,
            [item.quantity, item.listing_id, item.quantity],
          );
          if (!stock.affectedRows) throw Errors.conflict('STOCK_MISMATCH', 'Missing reserved stock');
        }
      }

      const now = new Date();
      const { merchantShareLiabilityPaise } = calculateSettlement({
        foodSubtotalPaise: Number(order.food_subtotal_paise),
        amountChargedPaise: Number(order.amount_charged_paise),
        platformFeePaise: Number(order.reservation_fee_paise),
        platformFeeTaxPaise: Number(order.reservation_fee_tax_paise),
      }, 'MISSED_PICKUP');
      await conn.execute(
        `UPDATE orders SET status = 'NO_SHOW_FORFEITED', no_show_at = ?,
           settlement_outcome = 'FORFEITED_TO_MERCHANT', merchant_payout_paise = ?
         WHERE id = ?`,
        [now, merchantShareLiabilityPaise, orderId],
      );
      const payable = await this.payouts.createPayableInTx(conn, {
        orderId, merchantId: order.merchant_id, amountPaise: merchantShareLiabilityPaise,
        refundedPaise: Number(order.refunded_paise), disputeStatus: order.dispute_status, payoutHoldHours, now,
      });
      if (!payable) throw Errors.conflict('PAYABLE_MISSING', 'Missed pickup could not be settled');
      await conn.execute(
        `UPDATE users SET no_show_count_30d = (SELECT COUNT(*) FROM orders
         WHERE customer_id = ? AND no_show_at >= DATE_SUB(NOW(3), INTERVAL 30 DAY)) WHERE id = ?`,
        [order.customer_id, order.customer_id],
      );
      await insertId('order_events', rowId => conn.execute(
        `INSERT INTO order_events (id, order_id, from_status, to_status, actor_type, reason)
         VALUES (?, ?, 'CONFIRMED', 'NO_SHOW_FORFEITED', 'SYSTEM', 'Pickup window and grace period elapsed')`,
        [rowId, orderId],
      ));

      const [merchantRows] = await conn.query<RowDataPacket[]>(
        'SELECT owner_user_id FROM merchants WHERE id = ? LIMIT 1',
        [order.merchant_id],
      );
      const ownerUserId = merchantRows[0]?.owner_user_id
        ? String(merchantRows[0].owner_user_id)
        : null;
      const orderNumber = String(order.order_number);

      if (ownerUserId) {
        await this.notifications.create(
          {
            userId: ownerUserId,
            type: 'ORDER_NO_SHOW',
            title: `Missed pickup (${orderNumber})`,
            body: `Customer did not collect order ${orderNumber}. The food amount is included in your payouts.`,
            metadata: { orderId, missedAt: now.toISOString() },
          },
          conn,
        );
      }

      await this.notifications.create(
        {
          userId: String(order.customer_id),
          type: 'ORDER_NO_SHOW',
          title: `Pickup missed (${orderNumber})`,
          body: `Missed pickups are not refunded. If the store could not fulfil your order, open a dispute within 24 hours.`,
          metadata: { orderId, missedAt: now.toISOString() },
        },
        conn,
      );

      await this.audit.record({
        actorUserId: null, actorRole: 'SYSTEM', action: 'ORDER_MARKED_NO_SHOW',
        entityType: 'order', entityId: orderId, before: { status: 'CONFIRMED' },
        after: { status: 'NO_SHOW_FORFEITED', payableId: payable.payableId },
      }, conn);

      this.obs.inc('dezzlr_orders_no_show_total');
      return true;
    });
  }

  async listMerchantNoShows(
    user: AuthUser,
  ) {
    const merchantId = await this.merchants.resolveMerchantIdForUser(user);

    let scopedLocationId: string | null = null;
    if (user.role === 'MERCHANT_STAFF') {
      const staffRows = await this.db.query<RowDataPacket[]>(
        `SELECT location_id FROM merchant_staff
         WHERE user_id = ? AND merchant_id = ? AND is_active = 1
         LIMIT 1`,
        [user.id, merchantId],
      );
      const staff = staffRows[0];
      if (!staff) {
        throw Errors.forbidden('STAFF_ACCESS_DENIED', 'Inactive or missing staff membership');
      }
      scopedLocationId = staff.location_id ? String(staff.location_id) : null;
    }

    let filterSql = 'o.merchant_id = ? AND o.no_show_at IS NOT NULL';
    const params: unknown[] = [merchantId];

    if (scopedLocationId) {
      filterSql += ' AND o.location_id = ?';
      params.push(scopedLocationId);
    }

    const orderRows = await this.db.query<RowDataPacket[]>(
      `SELECT o.*, u.full_name AS customer_name, ml.name AS location_name
       FROM orders o
       JOIN users u ON u.id = o.customer_id
       JOIN merchant_locations ml ON ml.id = o.location_id
       WHERE ${filterSql}
       ORDER BY o.no_show_at DESC, o.created_at DESC
       LIMIT 100`,
      params,
    );

    if (orderRows.length === 0) {
      return { orders: [] };
    }

    const orderIds = orderRows.map((o) => String(o.id));
    const placeholders = orderIds.map(() => '?').join(',');
    const itemRows = await this.db.query<RowDataPacket[]>(
      `SELECT order_id, listing_id, title_snapshot, quantity, unit_discounted_price_paise, line_total_paise
       FROM order_items
       WHERE order_id IN (${placeholders})`,
      orderIds,
    );

    const itemsByOrder = new Map<string, RowDataPacket[]>();
    for (const item of itemRows) {
      const oid = String(item.order_id);
      const list = itemsByOrder.get(oid) ?? [];
      list.push(item);
      itemsByOrder.set(oid, list);
    }

    return {
      orders: orderRows.map((o) => {
        const oid = String(o.id);
        const firstName =
          String(o.customer_name || '')
            .trim()
            .split(/\s+/)[0] || 'Customer';
        const foodSubtotalPaise = Number(o.food_subtotal_paise || o.subtotal_paise);
        const platformFeePaise =
          Number(o.reservation_fee_paise || 0) +
          Number(o.reservation_fee_tax_paise || 0);
        const chargedPaise = Number(o.amount_charged_paise || o.total_paise);

        return {
          orderId: oid,
          orderNumber: String(o.order_number),
          status: String(o.status),
          locationId: String(o.location_id),
          locationName: String(o.location_name),
          customerFirstName: firstName,
          noShowAt: o.no_show_at ? new Date(o.no_show_at).toISOString() : null,
          settlementOutcome: o.settlement_outcome
            ? String(o.settlement_outcome)
            : null,
          amounts: {
            chargedPaise,
            foodSubtotalPaise,
            platformFeePaise,
            refundedPaise: Number(o.refunded_paise ?? 0),
          },
          items: (itemsByOrder.get(oid) ?? []).map((i) => ({
            listingId: String(i.listing_id),
            title: String(i.title_snapshot),
            quantity: Number(i.quantity),
            unitPricePaise: Number(i.unit_discounted_price_paise),
            lineTotalPaise: Number(i.line_total_paise),
          })),
        };
      }),
    };
  }

}
