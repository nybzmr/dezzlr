import crypto from 'node:crypto';
import { forwardRef, Inject, Injectable } from '@nestjs/common';
import { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { SellerNoShowDecisionInput } from '@dezzlr/shared';
import { Errors } from '../../common/errors';
import { AppConfig } from '../../config/env';
import { APP_CONFIG, DatabaseService } from '../../database/database.service';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.types';
import { DisputesService } from '../disputes/disputes.service';
import { MerchantsService } from '../merchants/merchants.service';
import { NotificationsService } from '../notifications/notifications.service';
import { ObservabilityService } from '../observability/observability.service';
import { RefundsService } from '../payments/refunds.service';
import { PayoutsService } from '../payouts/payouts.service';
import { PlatformSettingsService } from '../platform/platform-settings.service';
import { scheduleSellerDecisionJobsInTx } from './no-show.jobs';

function formatRupees(paise: number): string {
  return `Rs ${(paise / 100).toFixed(2)}`;
}

function resolveDecidedOutcome(order: RowDataPacket): 'RESOLD' | 'UNSOLD' | null {
  const decision = order.seller_decision ? String(order.seller_decision) : null;
  if (!decision || decision === 'PENDING') return null;
  if (decision === 'RESOLD' || decision === 'UNSOLD') return decision;
  const settlement = order.settlement_outcome ? String(order.settlement_outcome) : null;
  if (settlement === 'FORFEITED_TO_MERCHANT') return 'UNSOLD';
  return 'RESOLD';
}

@Injectable()
export class NoShowService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(MerchantsService) private readonly merchants: MerchantsService,
    @Inject(forwardRef(() => RefundsService))
    private readonly refunds: RefundsService,
    @Inject(PayoutsService) private readonly payouts: PayoutsService,
    @Inject(PlatformSettingsService)
    private readonly platformSettings: PlatformSettingsService,
    @Inject(NotificationsService)
    private readonly notifications: NotificationsService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(ObservabilityService) private readonly obs: ObservabilityService,
    @Inject(DisputesService) private readonly disputes: DisputesService,
  ) {}

  async recomputeUsersNoShowCount30d(): Promise<void> {
    await this.db.execute(
      `UPDATE users u
       LEFT JOIN (
         SELECT customer_id, COUNT(*) AS cnt
         FROM orders
         WHERE seller_decision IN ('RESOLD', 'UNSOLD', 'DEFAULT_REFUND')
           AND COALESCE(no_show_at, seller_decision_at, created_at) >= DATE_SUB(NOW(3), INTERVAL 30 DAY)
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
          settings.sellerDecisionHours,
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
    sellerDecisionHours: number,
  ): Promise<boolean> {
    const currentSettings = await this.platformSettings.getSettings();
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
        await conn.query(
          `SELECT id FROM food_listings WHERE id IN (${placeholders}) ORDER BY id ASC FOR UPDATE`,
          listingIds,
        );

        for (const item of items) {
          await conn.execute(
            `UPDATE food_listings
             SET reserved_qty = GREATEST(0, reserved_qty - ?),
                 version = version + 1
             WHERE id = ?`,
            [Number(item.quantity), item.listing_id],
          );
        }
      }

      const now = new Date();
      const deadline = new Date(now.getTime() + sellerDecisionHours * 3600_000);
      const [updateRes] = await conn.execute<ResultSetHeader>(
        `UPDATE orders
         SET status = 'NO_SHOW',
             no_show_at = ?,
             seller_decision = 'PENDING',
             seller_decision_deadline_at = ?
         WHERE id = ? AND status = 'CONFIRMED'`,
        [now, deadline, orderId],
      );
      if (updateRes.affectedRows === 0) {
        return false;
      }

      await conn.execute(
        `INSERT INTO order_events (id, order_id, from_status, to_status, actor_type, actor_id, reason, metadata_json)
         VALUES (?, ?, 'CONFIRMED', 'NO_SHOW', 'SYSTEM', NULL, ?, ?)`,
        [
          crypto.randomUUID(),
          orderId,
          'Pickup slot and grace period elapsed without collection',
          JSON.stringify({
            noShowAt: now.toISOString(),
            sellerDecisionDeadlineAt: deadline.toISOString(),
          }),
        ],
      );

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
            body: `Customer did not collect order ${orderNumber}. Tell us if you resold it. Decide by ${deadline.toISOString()}.`,
            metadata: { orderId, deadlineAt: deadline.toISOString() },
          },
          conn,
        );
      }

      await this.notifications.create(
        {
          userId: String(order.customer_id),
          type: 'ORDER_NO_SHOW',
          title: `Pickup missed (${orderNumber})`,
          body: `You missed pickup. The store will decide about a refund of the food price within ${sellerDecisionHours} hours. The platform fee is not refundable.`,
          metadata: { orderId, deadlineAt: deadline.toISOString() },
        },
        conn,
      );

      await scheduleSellerDecisionJobsInTx(conn, { orderId, deadlineAt: deadline });

      await this.audit.record(
        {
          actorUserId: null,
          actorRole: 'SYSTEM',
          action: 'ORDER_MARKED_NO_SHOW',
          entityType: 'order',
          entityId: orderId,
          before: { status: 'CONFIRMED' },
          after: {
            status: 'NO_SHOW',
            sellerDecision: 'PENDING',
            sellerDecisionDeadlineAt: deadline.toISOString(),
          },
        },
        conn,
      );

      this.obs.inc('dezzlr_orders_no_show_total');
      return true;
    });
  }

  async listMerchantNoShows(
    user: AuthUser,
    state?: 'pending' | 'decided',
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

    let filterSql = 'o.merchant_id = ? AND o.seller_decision IS NOT NULL';
    const params: unknown[] = [merchantId];

    if (scopedLocationId) {
      filterSql += ' AND o.location_id = ?';
      params.push(scopedLocationId);
    }

    if (state === 'pending') {
      filterSql += " AND o.seller_decision = 'PENDING'";
    } else if (state === 'decided') {
      filterSql += " AND o.seller_decision IN ('RESOLD', 'UNSOLD', 'DEFAULT_REFUND')";
    }

    const orderRows = await this.db.query<RowDataPacket[]>(
      `SELECT o.*, u.full_name AS customer_name, ml.name AS location_name
       FROM orders o
       JOIN users u ON u.id = o.customer_id
       JOIN merchant_locations ml ON ml.id = o.location_id
       WHERE ${filterSql}
       ORDER BY o.seller_decision_deadline_at ASC, o.created_at DESC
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
          sellerDecision: String(o.seller_decision),
          sellerDecisionAt: o.seller_decision_at
            ? new Date(o.seller_decision_at).toISOString()
            : null,
          deadlineAt: o.seller_decision_deadline_at
            ? new Date(o.seller_decision_deadline_at).toISOString()
            : null,
          sellerDecisionNote: o.seller_decision_note
            ? String(o.seller_decision_note)
            : null,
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

  async submitSellerDecision(
    user: AuthUser,
    orderId: string,
    input: SellerNoShowDecisionInput,
    meta?: { ip?: string; requestId?: string },
  ) {
    const merchantId = await this.merchants.resolveMerchantIdForUser(user);

    if (user.role === 'MERCHANT_STAFF') {
      const staffRows = await this.db.query<RowDataPacket[]>(
        `SELECT staff_role, location_id FROM merchant_staff
         WHERE user_id = ? AND merchant_id = ? AND is_active = 1
         LIMIT 1`,
        [user.id, merchantId],
      );
      const staff = staffRows[0];
      if (!staff || String(staff.staff_role) !== 'MANAGER') {
        throw Errors.forbidden(
          'MANAGER_ROLE_REQUIRED',
          'Only merchant owners or store managers can submit no-show decisions',
        );
      }
    }

    const currentSettings = await this.platformSettings.getSettings();
    return this.db.withTransaction(async (conn) => {
      const [rows] = await conn.query<RowDataPacket[]>(
        'SELECT * FROM orders WHERE id = ? FOR UPDATE',
        [orderId],
      );
      const order = rows[0];
      if (!order) {
        throw Errors.notFound('ORDER_NOT_FOUND', 'Order not found');
      }
      if (String(order.merchant_id) !== merchantId) {
        throw Errors.forbidden(
          'MERCHANT_ACCESS_DENIED',
          'Order belongs to a different merchant',
        );
      }

      await this.merchants.assertStaffCanOperateLocation(
        user,
        merchantId,
        String(order.location_id),
      );

      if (!order.seller_decision) {
        throw Errors.conflict(
          'NO_SHOW_NOT_PENDING',
          'This order is not in the no-show decision flow',
        );
      }

      const existingOutcome = resolveDecidedOutcome(order);
      if (existingOutcome) {
        if (existingOutcome === input.outcome) {
          return {
            orderId: String(order.id),
            orderNumber: String(order.order_number),
            status: String(order.status),
            sellerDecision: String(order.seller_decision),
            sellerDecisionAt: order.seller_decision_at
              ? new Date(order.seller_decision_at).toISOString()
              : null,
            settlementOutcome: order.settlement_outcome
              ? String(order.settlement_outcome)
              : null,
            refundedPaise: Number(order.refunded_paise ?? 0),
            idempotentReplay: true,
          };
        }
        throw Errors.conflict(
          'SELLER_DECISION_ALREADY_FINALIZED',
          `Order already finalized as ${existingOutcome}`,
        );
      }

      const status = String(order.status);
      if (status !== 'NO_SHOW' && status !== 'CANCELLED') {
        throw Errors.conflict(
          'INVALID_ORDER_STATE',
          `Cannot apply no-show decision in status ${status}`,
        );
      }

      return this.applyNoShowOutcomeInTx(
        conn,
        order,
        input.outcome,
        input.outcome,
        input.note ?? null,
        {
          id: user.id,
          role: user.role,
          eventActorType: 'MERCHANT',
        },
        currentSettings.payoutHoldHours,
        meta,
      );
    });
  }

  async processDecisionReminder(orderId: string) {
    const rows = await this.db.query<RowDataPacket[]>(
      `SELECT o.id, o.order_number, o.seller_decision, o.seller_decision_deadline_at, m.owner_user_id
       FROM orders o
       JOIN merchants m ON m.id = o.merchant_id
       WHERE o.id = ? LIMIT 1`,
      [orderId],
    );
    const order = rows[0];
    if (!order || String(order.seller_decision) !== 'PENDING') {
      return { skipped: true };
    }

    const ownerUserId = order.owner_user_id ? String(order.owner_user_id) : null;
    if (!ownerUserId) {
      return { skipped: true };
    }

    const deadlineIso = order.seller_decision_deadline_at
      ? new Date(order.seller_decision_deadline_at).toISOString()
      : 'deadline';

    await this.notifications.create({
      userId: ownerUserId,
      type: 'ORDER_NO_SHOW_REMINDER',
      title: `Reminder: no-show decision (${order.order_number})`,
      body: `Please submit whether missed order ${order.order_number} was resold or unsold before ${deadlineIso}.`,
      metadata: { orderId, deadlineAt: deadlineIso },
    });

    return { skipped: false, notifiedUserId: ownerUserId };
  }

  async processDecisionTimeout(orderId: string) {
    const settings = await this.platformSettings.getSettings();
    const defaultOutcome: 'RESOLD' | 'UNSOLD' =
      settings.noShowDefaultOutcome === 'KEEP_FOR_MERCHANT' ? 'UNSOLD' : 'RESOLD';

    const currentSettings = await this.platformSettings.getSettings();
    return this.db.withTransaction(async (conn) => {
      const [rows] = await conn.query<RowDataPacket[]>(
        'SELECT * FROM orders WHERE id = ? FOR UPDATE',
        [orderId],
      );
      const order = rows[0];
      if (!order || String(order.seller_decision) !== 'PENDING') {
        return {
          skipped: true,
          sellerDecision: order?.seller_decision ? String(order.seller_decision) : null,
        };
      }

      const status = String(order.status);
      if (status !== 'NO_SHOW' && status !== 'CANCELLED') {
        return { skipped: true, status };
      }

      const result = await this.applyNoShowOutcomeInTx(
        conn,
        order,
        defaultOutcome,
        'DEFAULT_REFUND',
        `Seller decision window expired; applied default (${settings.noShowDefaultOutcome})`,
        {
          id: null,
          role: 'SYSTEM',
          eventActorType: 'SYSTEM',
        },
        settings.payoutHoldHours,
      );

      return { skipped: false, ...result };
    });
  }

  private async applyNoShowOutcomeInTx(
    conn: PoolConnection,
    order: RowDataPacket,
    outcome: 'RESOLD' | 'UNSOLD',
    sellerDecisionValue: 'RESOLD' | 'UNSOLD' | 'DEFAULT_REFUND',
    note: string | null,
    actor: {
      id: string | null;
      role: string;
      eventActorType: 'MERCHANT' | 'SYSTEM';
    },
    payoutHoldHours: number,
    meta?: { ip?: string; requestId?: string },
  ) {
    const now = new Date();
    const orderId = String(order.id);
    const orderNumber = String(order.order_number);
    const previousStatus = String(order.status);
    const foodSubtotalPaise = Number(order.food_subtotal_paise || order.subtotal_paise);
    const platformFeePaise =
      Number(order.reservation_fee_paise || 0) +
      Number(order.reservation_fee_tax_paise || 0);

    if (outcome === 'RESOLD') {
      await conn.execute(
        `UPDATE orders
         SET seller_decision = ?,
             seller_decision_at = ?,
             seller_decision_note = ?,
             merchant_payout_paise = 0
         WHERE id = ?`,
        [sellerDecisionValue, now, note, orderId],
      );

      await conn.execute(
        `UPDATE users
         SET no_show_count_30d = (
           SELECT COUNT(*)
           FROM orders
           WHERE customer_id = ?
             AND seller_decision IN ('RESOLD', 'UNSOLD', 'DEFAULT_REFUND')
             AND COALESCE(no_show_at, seller_decision_at, created_at) >= DATE_SUB(NOW(3), INTERVAL 30 DAY)
         )
         WHERE id = ?`,
        [String(order.customer_id), String(order.customer_id)],
      );

      const refundReq = await this.refunds.requestRefundInTx(conn, {
        orderId,
        kind: 'FOOD_ONLY',
        reason:
          sellerDecisionValue === 'DEFAULT_REFUND'
            ? 'No-show decision timeout default: food price refunded'
            : 'Merchant reported missed order resold: food price refunded',
        actor: { id: actor.id, role: actor.role },
      });

      await conn.execute(
        `INSERT INTO order_events (id, order_id, from_status, to_status, actor_type, actor_id, reason, metadata_json)
         VALUES (?, ?, ?, 'REFUND_REQUIRED', ?, ?, ?, ?)`,
        [
          crypto.randomUUID(),
          orderId,
          previousStatus,
          actor.eventActorType,
          actor.id,
          sellerDecisionValue === 'DEFAULT_REFUND'
            ? 'No-show deadline expired; default food-only refund initiated'
            : 'Merchant reported missed order RESOLD; food-only refund initiated',
          JSON.stringify({
            sellerDecision: sellerDecisionValue,
            refundId: refundReq.refundId,
            refundAmountPaise: refundReq.amountPaise,
            platformFeeRetainedPaise: platformFeePaise,
            note,
          }),
        ],
      );

      await this.notifications.create(
        {
          userId: String(order.customer_id),
          type: 'ORDER_NO_SHOW_DECISION',
          title: `Food refund initiated (${orderNumber})`,
          body:
            sellerDecisionValue === 'DEFAULT_REFUND'
              ? `No-show decision window elapsed for order ${orderNumber}. Default policy applied: refunding ${formatRupees(foodSubtotalPaise)} (food price); platform fee ${formatRupees(platformFeePaise)} is not refundable.`
              : `Good news: the store resold your missed order (${orderNumber}). Refunding ${formatRupees(foodSubtotalPaise)} (food price); platform fee ${formatRupees(platformFeePaise)} is not refundable.`,
          metadata: {
            orderId,
            sellerDecision: sellerDecisionValue,
            outcome: 'RESOLD',
            refundId: refundReq.refundId,
            refundPaise: foodSubtotalPaise,
            platformFeeRetainedPaise: platformFeePaise,
          },
        },
        conn,
      );

      await this.audit.record(
        {
          actorUserId: actor.id,
          actorRole: actor.role,
          action: 'ORDER_NO_SHOW_DECISION',
          entityType: 'order',
          entityId: orderId,
          before: { status: previousStatus, sellerDecision: 'PENDING' },
          after: {
            status: 'REFUND_REQUIRED',
            sellerDecision: sellerDecisionValue,
            outcome: 'RESOLD',
            refundId: refundReq.refundId,
            foodRefundPaise: foodSubtotalPaise,
            platformFeeRetainedPaise: platformFeePaise,
          },
          ipAddress: meta?.ip,
          requestId: meta?.requestId,
        },
        conn,
      );

      return {
        orderId,
        orderNumber,
        status: 'REFUND_REQUIRED',
        sellerDecision: sellerDecisionValue,
        sellerDecisionAt: now.toISOString(),
        settlementOutcome: null,
        refundId: refundReq.refundId,
        foodRefundPaise: foodSubtotalPaise,
        platformFeeRetainedPaise: platformFeePaise,
        idempotentReplay: false,
      };
    }

    const nextStatus = previousStatus === 'NO_SHOW' ? 'NO_SHOW_FORFEITED' : previousStatus;
    await conn.execute(
      `UPDATE orders
       SET status = ?,
           settlement_outcome = 'FORFEITED_TO_MERCHANT',
           seller_decision = ?,
           seller_decision_at = ?,
           seller_decision_note = ?,
           merchant_payout_paise = ?
       WHERE id = ?`,
      [nextStatus, sellerDecisionValue, now, note, foodSubtotalPaise, orderId],
    );

    await conn.execute(
      `UPDATE users
       SET no_show_count_30d = (
         SELECT COUNT(*)
         FROM orders
         WHERE customer_id = ?
           AND seller_decision IN ('RESOLD', 'UNSOLD', 'DEFAULT_REFUND')
           AND COALESCE(no_show_at, seller_decision_at, created_at) >= DATE_SUB(NOW(3), INTERVAL 30 DAY)
       )
       WHERE id = ?`,
      [String(order.customer_id), String(order.customer_id)],
    );

    await this.payouts.createPayableInTx(conn, {
      orderId,
      merchantId: String(order.merchant_id),
      amountPaise: foodSubtotalPaise,
      refundedPaise: Number(order.refunded_paise ?? 0),
      disputeStatus: order.dispute_status ? String(order.dispute_status) : 'NONE',
      payoutHoldHours,
      now,
    });

    await this.disputes.evaluateMerchantFairnessFlagsInTx(
      conn,
      String(order.merchant_id),
    );

    await conn.execute(
      `INSERT INTO order_events (id, order_id, from_status, to_status, actor_type, actor_id, reason, metadata_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        crypto.randomUUID(),
        orderId,
        previousStatus,
        nextStatus,
        actor.eventActorType,
        actor.id,
        sellerDecisionValue === 'DEFAULT_REFUND'
          ? 'No-show deadline expired; default merchant forfeit applied'
          : 'Merchant reported missed order UNSOLD; food amount forfeited to store',
        JSON.stringify({
          sellerDecision: sellerDecisionValue,
          settlementOutcome: 'FORFEITED_TO_MERCHANT',
          forfeitedFoodPaise: foodSubtotalPaise,
          platformFeeRetainedPaise: platformFeePaise,
          note,
        }),
      ],
    );

    await this.notifications.create(
      {
        userId: String(order.customer_id),
        type: 'ORDER_NO_SHOW_DECISION',
        title: `No-show outcome (${orderNumber})`,
        body: `Missed order ${orderNumber} remained unsold before expiry. Food amount ${formatRupees(foodSubtotalPaise)} goes to the store and platform fee ${formatRupees(platformFeePaise)} is retained; refund ${formatRupees(0)}.`,
        metadata: {
          orderId,
          sellerDecision: sellerDecisionValue,
          outcome: 'UNSOLD',
          settlementOutcome: 'FORFEITED_TO_MERCHANT',
          refundPaise: 0,
          merchantSharePaise: foodSubtotalPaise,
          platformFeeRetainedPaise: platformFeePaise,
        },
      },
      conn,
    );

    await this.audit.record(
      {
        actorUserId: actor.id,
        actorRole: actor.role,
        action: 'ORDER_NO_SHOW_DECISION',
        entityType: 'order',
        entityId: orderId,
        before: { status: previousStatus, sellerDecision: 'PENDING' },
        after: {
          status: nextStatus,
          sellerDecision: sellerDecisionValue,
          outcome: 'UNSOLD',
          settlementOutcome: 'FORFEITED_TO_MERCHANT',
          forfeitedFoodPaise: foodSubtotalPaise,
          platformFeeRetainedPaise: platformFeePaise,
        },
        ipAddress: meta?.ip,
        requestId: meta?.requestId,
      },
      conn,
    );

    return {
      orderId,
      orderNumber,
      status: nextStatus,
      sellerDecision: sellerDecisionValue,
      sellerDecisionAt: now.toISOString(),
      settlementOutcome: 'FORFEITED_TO_MERCHANT',
      refundedPaise: 0,
      merchantSharePaise: foodSubtotalPaise,
      platformFeeRetainedPaise: platformFeePaise,
      idempotentReplay: false,
    };
  }
}
