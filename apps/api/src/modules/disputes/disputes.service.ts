import crypto from 'node:crypto';
import { forwardRef, Inject, Injectable } from '@nestjs/common';
import { PoolConnection, RowDataPacket } from 'mysql2/promise';
import {
  CreateOrderDisputeInput,
  evaluateDisputeEligibility,
  ResolveOrderDisputeInput,
} from '@dezzlr/shared';
import { Errors } from '../../common/errors';
import { DatabaseService } from '../../database/database.service';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.types';
import { NotificationsService } from '../notifications/notifications.service';
import { RefundsService } from '../payments/refunds.service';
import { PayoutsService } from '../payouts/payouts.service';

const VALID_DISPUTE_STATUS_FILTERS = new Set([
  'OPEN',
  'RESOLVED_CUSTOMER',
  'RESOLVED_MERCHANT',
]);

export interface WindowNoShowStats {
  decisionsCount: number;
  unsoldCount: number;
  resoldCount: number;
  defaultRefundCount: number;
  unsoldRate: number;
  unsoldRatePercent: number;
  disputesOpened: number;
  disputesLost: number;
}

@Injectable()
export class DisputesService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(PayoutsService) private readonly payouts: PayoutsService,
    @Inject(forwardRef(() => RefundsService))
    private readonly refunds: RefundsService,
    @Inject(NotificationsService)
    private readonly notifications: NotificationsService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  private async notifyAdminsInTx(
    conn: PoolConnection,
    input: {
      type: string;
      title: string;
      body: string;
      metadata?: Record<string, unknown>;
    },
  ): Promise<void> {
    const [admins] = await conn.query<RowDataPacket[]>(
      "SELECT id FROM users WHERE role = 'ADMIN' AND status = 'ACTIVE'",
    );
    for (const adminRow of admins) {
      await this.notifications.create(
        {
          userId: String(adminRow.id),
          type: input.type,
          title: input.title,
          body: input.body,
          metadata: input.metadata,
        },
        conn,
      );
    }
  }

  async openDispute(
    customerId: string,
    orderId: string,
    input: CreateOrderDisputeInput,
    meta?: { ip?: string; requestId?: string },
  ) {
    return this.db.withTransaction(async (conn) => {
      const [orderRows] = await conn.query<RowDataPacket[]>(
        'SELECT * FROM orders WHERE id = ? FOR UPDATE',
        [orderId],
      );
      const order = orderRows[0];
      if (!order) {
        throw Errors.notFound('ORDER_NOT_FOUND', 'Order not found');
      }
      if (String(order.customer_id) !== customerId) {
        throw Errors.forbidden(
          'ORDER_ACCESS_DENIED',
          'Cannot dispute another customer’s order',
        );
      }

      const [existingDisputeRows] = await conn.query<RowDataPacket[]>(
        'SELECT id FROM order_disputes WHERE order_id = ? LIMIT 1 FOR UPDATE',
        [orderId],
      );
      if (
        existingDisputeRows.length > 0 ||
        String(order.dispute_status ?? 'NONE') !== 'NONE'
      ) {
        throw Errors.conflict(
          'DISPUTE_ALREADY_EXISTS',
          'A dispute has already been opened for this order',
        );
      }

      const eligibility = evaluateDisputeEligibility({
        status: String(order.status),
        sellerDecision: order.seller_decision ? String(order.seller_decision) : null,
        sellerDecisionAt: order.seller_decision_at,
        noShowAt: order.no_show_at,
        collectedAt: order.collected_at,
        hasExistingDispute: false,
      });

      if (!eligibility.canDispute) {
        if (eligibility.reasonIfIneligible === 'WINDOW_EXPIRED') {
          throw Errors.conflict(
            'DISPUTE_WINDOW_EXPIRED',
            'The 24-hour dispute window for this order has expired',
            { disputeDeadlineAt: eligibility.disputeDeadlineAt },
          );
        }
        throw Errors.conflict(
          'DISPUTE_NOT_ALLOWED',
          `Order cannot be disputed in status ${order.status}`,
        );
      }

      if (!eligibility.allowedKinds.includes(input.kind)) {
        throw Errors.badRequest(
          'DISPUTE_INVALID_KIND',
          `Dispute kind ${input.kind} is not allowed for status ${order.status}`,
        );
      }

      const disputeId = crypto.randomUUID();
      const ticketId = crypto.randomUUID();
      const orderNumber = String(order.order_number);
      const merchantId = String(order.merchant_id);

      await conn.execute(
        `INSERT INTO order_disputes
          (id, order_id, customer_id, kind, description, status)
         VALUES (?, ?, ?, ?, ?, 'OPEN')`,
        [disputeId, orderId, customerId, input.kind, input.description],
      );

      await conn.execute(
        `UPDATE orders SET dispute_status = 'OPEN' WHERE id = ?`,
        [orderId],
      );

      await this.payouts.holdForDispute(orderId, conn);

      await conn.execute(
        `INSERT INTO support_tickets
          (id, user_id, order_id, merchant_id, category, subject, description, status)
         VALUES (?, ?, ?, ?, 'REFUND_REQUEST', ?, ?, 'OPEN')`,
        [
          ticketId,
          customerId,
          orderId,
          merchantId,
          `Order dispute (${orderNumber}): ${input.kind}`,
          input.description,
        ],
      );

      const [merchantRows] = await conn.query<RowDataPacket[]>(
        'SELECT owner_user_id, business_name FROM merchants WHERE id = ? LIMIT 1',
        [merchantId],
      );
      const merchant = merchantRows[0];
      if (merchant?.owner_user_id) {
        await this.notifications.create(
          {
            userId: String(merchant.owner_user_id),
            type: 'ORDER_DISPUTE_OPENED',
            title: `Customer dispute opened (${orderNumber})`,
            body: `A customer opened a ${input.kind} dispute for order ${orderNumber}. Payout for this order is held pending admin review.`,
            metadata: { disputeId, orderId, orderNumber, kind: input.kind },
          },
          conn,
        );
      }

      await this.notifyAdminsInTx(conn, {
        type: 'ADMIN_DISPUTE_OPENED',
        title: `New order dispute (${orderNumber})`,
        body: `${input.kind} dispute opened by customer for ${merchant?.business_name ?? merchantId}.`,
        metadata: { disputeId, ticketId, orderId, orderNumber, merchantId, kind: input.kind },
      });

      await this.audit.record(
        {
          actorUserId: customerId,
          actorRole: 'CUSTOMER',
          action: 'ORDER_DISPUTE_OPENED',
          entityType: 'order_dispute',
          entityId: disputeId,
          after: {
            disputeId,
            orderId,
            orderNumber,
            ticketId,
            kind: input.kind,
            status: 'OPEN',
          },
          ipAddress: meta?.ip,
          requestId: meta?.requestId,
        },
        conn,
      );

      return {
        id: disputeId,
        orderId,
        orderNumber,
        ticketId,
        kind: input.kind,
        description: input.description,
        status: 'OPEN',
        resolution: null,
        disputeDeadlineAt: eligibility.disputeDeadlineAt,
      };
    });
  }

  async listAdminDisputes(status?: string) {
    const cleanStatus = status?.trim().toUpperCase();
    if (cleanStatus && !VALID_DISPUTE_STATUS_FILTERS.has(cleanStatus)) {
      throw Errors.badRequest(
        'INVALID_DISPUTE_STATUS',
        'status must be OPEN, RESOLVED_CUSTOMER, or RESOLVED_MERCHANT',
      );
    }

    const where = cleanStatus ? 'WHERE d.status = ?' : '';
    const params = cleanStatus ? [cleanStatus] : [];
    const rows = await this.db.query<RowDataPacket[]>(
      `SELECT d.*, o.order_number, o.status AS order_status, o.merchant_id,
              o.amount_charged_paise, o.food_subtotal_paise, o.subtotal_paise, o.refunded_paise,
              o.reservation_fee_paise, o.reservation_fee_tax_paise,
              o.settlement_outcome, o.seller_decision, o.seller_decision_note, o.seller_decision_at,
              o.created_at AS order_created_at, o.confirmed_at, o.pickup_slot_start, o.pickup_slot_end,
              o.collected_at, o.cancelled_at, o.no_show_at,
              (SELECT mp.status FROM merchant_payables mp
               WHERE mp.order_id = o.id AND mp.kind = 'PAYABLE' LIMIT 1) AS payable_status,
              (SELECT mp.amount_paise FROM merchant_payables mp
               WHERE mp.order_id = o.id AND mp.kind = 'PAYABLE' LIMIT 1) AS payable_amount_paise,
              u.full_name AS customer_name, u.email AS customer_email,
              m.business_name
       FROM order_disputes d
       JOIN orders o ON o.id = d.order_id
       JOIN users u ON u.id = d.customer_id
       JOIN merchants m ON m.id = o.merchant_id
       ${where}
       ORDER BY FIELD(d.status, 'OPEN', 'RESOLVED_CUSTOMER', 'RESOLVED_MERCHANT'), d.created_at DESC
       LIMIT 200`,
      params,
    );

    return {
      disputes: rows.map((r) => ({
        id: String(r.id),
        orderId: String(r.order_id),
        orderNumber: String(r.order_number),
        orderStatus: String(r.order_status),
        customerId: String(r.customer_id),
        customerName: String(r.customer_name),
        customerEmail: String(r.customer_email),
        merchantId: String(r.merchant_id),
        businessName: String(r.business_name),
        kind: String(r.kind),
        description: String(r.description),
        status: String(r.status),
        resolution: r.resolution ? String(r.resolution) : null,
        adminNote: r.admin_note ? String(r.admin_note) : null,
        resolvedByAdminId: r.resolved_by_admin_id ? String(r.resolved_by_admin_id) : null,
        amountChargedPaise: Number(r.amount_charged_paise ?? 0),
        foodSubtotalPaise: Number(r.food_subtotal_paise || r.subtotal_paise || 0),
        platformFeePaise: Number(r.reservation_fee_paise ?? 0),
        platformFeeTaxPaise: Number(r.reservation_fee_tax_paise ?? 0),
        refundedPaise: Number(r.refunded_paise ?? 0),
        settlementOutcome: r.settlement_outcome ? String(r.settlement_outcome) : null,
        sellerDecision: r.seller_decision ? String(r.seller_decision) : null,
        sellerDecisionNote: r.seller_decision_note ? String(r.seller_decision_note) : null,
        sellerDecisionAt: r.seller_decision_at
          ? new Date(r.seller_decision_at).toISOString()
          : null,
        payableStatus: r.payable_status ? String(r.payable_status) : null,
        payableAmountPaise:
          r.payable_amount_paise !== null && r.payable_amount_paise !== undefined
            ? Number(r.payable_amount_paise)
            : null,
        timeline: {
          orderCreatedAt: r.order_created_at
            ? new Date(r.order_created_at).toISOString()
            : null,
          confirmedAt: r.confirmed_at ? new Date(r.confirmed_at).toISOString() : null,
          pickupSlotStart: r.pickup_slot_start
            ? new Date(r.pickup_slot_start).toISOString()
            : null,
          pickupSlotEnd: r.pickup_slot_end
            ? new Date(r.pickup_slot_end).toISOString()
            : null,
          collectedAt: r.collected_at ? new Date(r.collected_at).toISOString() : null,
          cancelledAt: r.cancelled_at ? new Date(r.cancelled_at).toISOString() : null,
          noShowAt: r.no_show_at ? new Date(r.no_show_at).toISOString() : null,
          sellerDecisionAt: r.seller_decision_at
            ? new Date(r.seller_decision_at).toISOString()
            : null,
          disputeOpenedAt: new Date(r.created_at).toISOString(),
          disputeResolvedAt: r.resolved_at
            ? new Date(r.resolved_at).toISOString()
            : null,
        },
        createdAt: new Date(r.created_at).toISOString(),
        resolvedAt: r.resolved_at ? new Date(r.resolved_at).toISOString() : null,
      })),
    };
  }

  async resolveDispute(
    admin: AuthUser,
    disputeId: string,
    input: ResolveOrderDisputeInput,
    meta?: { ip?: string; requestId?: string },
  ) {
    const lookupRows = await this.db.query<RowDataPacket[]>(
      'SELECT id, order_id FROM order_disputes WHERE id = ? LIMIT 1',
      [disputeId],
    );
    const lookup = lookupRows[0];
    if (!lookup) {
      throw Errors.notFound('DISPUTE_NOT_FOUND', 'Dispute not found');
    }
    const orderId = String(lookup.order_id);

    const txOutcome = await this.db.withTransaction(async (conn) => {
      // Lock order first to respect global lock order (orders -> ...).
      const [orderRows] = await conn.query<RowDataPacket[]>(
        'SELECT * FROM orders WHERE id = ? FOR UPDATE',
        [orderId],
      );
      const order = orderRows[0];
      if (!order) {
        throw Errors.notFound('ORDER_NOT_FOUND', 'Order not found');
      }

      const [disputeRows] = await conn.query<RowDataPacket[]>(
        'SELECT * FROM order_disputes WHERE id = ? FOR UPDATE',
        [disputeId],
      );
      const dispute = disputeRows[0];
      if (!dispute) {
        throw Errors.notFound('DISPUTE_NOT_FOUND', 'Dispute not found');
      }
      if (String(dispute.status) !== 'OPEN') {
        throw Errors.conflict(
          'DISPUTE_ALREADY_RESOLVED',
          `Dispute is already ${dispute.status}`,
        );
      }

      const merchantId = String(order.merchant_id);
      const customerId = String(dispute.customer_id);
      const orderNumber = String(order.order_number);
      const [merchantRows] = await conn.query<RowDataPacket[]>(
        'SELECT owner_user_id, business_name FROM merchants WHERE id = ? LIMIT 1',
        [merchantId],
      );
      const ownerUserId = merchantRows[0]?.owner_user_id
        ? String(merchantRows[0].owner_user_id)
        : null;

      let nextDisputeStatus: 'RESOLVED_CUSTOMER' | 'RESOLVED_MERCHANT';
      let refundId: string | null = null;
      let negativeAdjustmentPaise = 0;

      if (input.resolution === 'UPHELD') {
        nextDisputeStatus = 'RESOLVED_MERCHANT';
        await conn.execute(
          `UPDATE order_disputes
           SET status = 'RESOLVED_MERCHANT',
               resolution = 'UPHELD',
               admin_note = ?,
               resolved_by_admin_id = ?,
               resolved_at = NOW(3)
           WHERE id = ?`,
          [input.note, admin.id, disputeId],
        );
        await conn.execute(
          `UPDATE orders SET dispute_status = 'RESOLVED_MERCHANT' WHERE id = ?`,
          [orderId],
        );
        await this.payouts.releaseAfterDispute(orderId, 'RESOLVED_MERCHANT', conn);
      } else {
        nextDisputeStatus = 'RESOLVED_CUSTOMER';
        const refundKind = input.resolution === 'REFUND_FULL' ? 'FULL' : 'FOOD_ONLY';
        const foodSubtotal = Number(order.food_subtotal_paise || order.subtotal_paise);
        if (
          refundKind === 'FOOD_ONLY' &&
          Number(order.refunded_paise ?? 0) >= foodSubtotal
        ) {
          throw Errors.conflict(
            'ALREADY_FOOD_REFUNDED',
            'Food subtotal has already been refunded for this order',
          );
        }

        const reqRefund = await this.refunds.requestRefundInTx(conn, {
          orderId,
          kind: refundKind,
          reason: `Dispute ${input.resolution}: ${input.note}`,
          actor: { id: admin.id, role: admin.role },
        });
        refundId = reqRefund.refundId;

        await conn.execute(
          `UPDATE order_disputes
           SET status = 'RESOLVED_CUSTOMER',
               resolution = ?,
               admin_note = ?,
               resolved_by_admin_id = ?,
               resolved_at = NOW(3)
           WHERE id = ?`,
          [input.resolution, input.note, admin.id, disputeId],
        );
        await conn.execute(
          `UPDATE orders SET dispute_status = 'RESOLVED_CUSTOMER' WHERE id = ?`,
          [orderId],
        );

        const voided = await this.payouts.releaseAfterDispute(
          orderId,
          'RESOLVED_CUSTOMER',
          conn,
        );
        if (!voided) {
          const adj = await this.payouts.createPostPayoutAdjustmentInTx(conn, orderId);
          negativeAdjustmentPaise = adj.amountPaise;
        }

        await this.evaluateMerchantFairnessFlagsInTx(conn, merchantId);
      }

      await conn.execute(
        `UPDATE support_tickets
         SET status = 'RESOLVED',
             resolution_notes = ?,
             resolved_by_admin_id = ?
         WHERE order_id = ?
           AND category = 'REFUND_REQUEST'
           AND status IN ('OPEN', 'IN_REVIEW')`,
        [input.note, admin.id, orderId],
      );

      await this.notifications.create(
        {
          userId: customerId,
          type: 'ORDER_DISPUTE_RESOLVED',
          title: `Dispute resolved (${orderNumber})`,
          body:
            nextDisputeStatus === 'RESOLVED_CUSTOMER'
              ? `Your dispute for order ${orderNumber} was resolved in your favour (${input.resolution}). ${input.note}`
              : `Your dispute for order ${orderNumber} was upheld for the store. ${input.note}`,
          metadata: {
            disputeId,
            orderId,
            orderNumber,
            status: nextDisputeStatus,
            resolution: input.resolution,
          },
        },
        conn,
      );

      if (ownerUserId) {
        await this.notifications.create(
          {
            userId: ownerUserId,
            type: 'ORDER_DISPUTE_RESOLVED',
            title: `Dispute resolved (${orderNumber})`,
            body:
              nextDisputeStatus === 'RESOLVED_CUSTOMER'
                ? `Admin resolved dispute for ${orderNumber} in customer favour (${input.resolution}). ${input.note}`
                : `Admin upheld order ${orderNumber} in your favour; payout hold released. ${input.note}`,
            metadata: {
              disputeId,
              orderId,
              orderNumber,
              status: nextDisputeStatus,
              resolution: input.resolution,
              negativeAdjustmentPaise,
            },
          },
          conn,
        );
      }

      await this.audit.record(
        {
          actorUserId: admin.id,
          actorRole: admin.role,
          action: 'ADMIN_DISPUTE_RESOLVED',
          entityType: 'order_dispute',
          entityId: disputeId,
          before: { status: 'OPEN', disputeStatus: String(order.dispute_status) },
          after: {
            status: nextDisputeStatus,
            resolution: input.resolution,
            note: input.note,
            orderId,
            refundId,
            negativeAdjustmentPaise,
          },
          ipAddress: meta?.ip,
          requestId: meta?.requestId,
        },
        conn,
      );

      return {
        disputeId,
        orderId,
        orderNumber,
        status: nextDisputeStatus,
        resolution: input.resolution,
        adminNote: input.note,
        refundId,
        negativeAdjustmentPaise,
      };
    });

    let refundResult: Awaited<ReturnType<RefundsService['processRefund']>> | null = null;
    if (txOutcome.refundId) {
      refundResult = await this.refunds.processRefund(txOutcome.refundId);
    }

    return {
      id: txOutcome.disputeId,
      orderId: txOutcome.orderId,
      orderNumber: txOutcome.orderNumber,
      status: txOutcome.status,
      resolution: txOutcome.resolution,
      adminNote: txOutcome.adminNote,
      negativeAdjustmentPaise: txOutcome.negativeAdjustmentPaise,
      refund: refundResult,
    };
  }

  private async queryWindowNoShowStats(
    merchantId: string,
    days: number,
  ): Promise<WindowNoShowStats> {
    const [decisionRows, disputeRows] = await Promise.all([
      this.db.query<RowDataPacket[]>(
        `SELECT
           SUM(CASE WHEN seller_decision IN ('RESOLD', 'UNSOLD', 'DEFAULT_REFUND') THEN 1 ELSE 0 END) AS decisions_count,
           SUM(CASE WHEN seller_decision = 'UNSOLD' THEN 1 ELSE 0 END) AS unsold_count,
           SUM(CASE WHEN seller_decision = 'RESOLD' THEN 1 ELSE 0 END) AS resold_count,
           SUM(CASE WHEN seller_decision = 'DEFAULT_REFUND' THEN 1 ELSE 0 END) AS default_refund_count
         FROM orders
         WHERE merchant_id = ?
           AND seller_decision IN ('RESOLD', 'UNSOLD', 'DEFAULT_REFUND')
           AND seller_decision_at >= DATE_SUB(NOW(3), INTERVAL ? DAY)`,
        [merchantId, days],
      ),
      this.db.query<RowDataPacket[]>(
        `SELECT
           COUNT(*) AS disputes_opened,
           SUM(CASE WHEN d.status = 'RESOLVED_CUSTOMER' THEN 1 ELSE 0 END) AS disputes_lost
         FROM order_disputes d
         JOIN orders o ON o.id = d.order_id
         WHERE o.merchant_id = ?
           AND d.created_at >= DATE_SUB(NOW(3), INTERVAL ? DAY)`,
        [merchantId, days],
      ),
    ]);

    const d = decisionRows[0];
    const disp = disputeRows[0];
    const decisionsCount = Number(d?.decisions_count ?? 0);
    const unsoldCount = Number(d?.unsold_count ?? 0);
    const resoldCount = Number(d?.resold_count ?? 0);
    const defaultRefundCount = Number(d?.default_refund_count ?? 0);
    const unsoldRate =
      decisionsCount > 0 ? Number((unsoldCount / decisionsCount).toFixed(4)) : 0;
    const unsoldRatePercent =
      decisionsCount > 0 ? Number(((unsoldCount / decisionsCount) * 100).toFixed(1)) : 0;

    return {
      decisionsCount,
      unsoldCount,
      resoldCount,
      defaultRefundCount,
      unsoldRate,
      unsoldRatePercent,
      disputesOpened: Number(disp?.disputes_opened ?? 0),
      disputesLost: Number(disp?.disputes_lost ?? 0),
    };
  }

  async getMerchantNoShowStats(merchantId: string) {
    const rows = await this.db.query<RowDataPacket[]>(
      `SELECT id, business_name, review_flag, review_flag_reason
       FROM merchants WHERE id = ? LIMIT 1`,
      [merchantId],
    );
    const merchant = rows[0];
    if (!merchant) {
      throw Errors.notFound('MERCHANT_NOT_FOUND', 'Merchant not found');
    }

    const [last30Days, last90Days] = await Promise.all([
      this.queryWindowNoShowStats(merchantId, 30),
      this.queryWindowNoShowStats(merchantId, 90),
    ]);

    return {
      merchantId: String(merchant.id),
      businessName: String(merchant.business_name),
      reviewFlag: Boolean(merchant.review_flag),
      reviewFlagReason: merchant.review_flag_reason
        ? String(merchant.review_flag_reason)
        : null,
      last30Days,
      last90Days,
    };
  }

  /**
   * Evaluates 30-day fairness thresholds inside an active transaction:
   * - >= 10 decisions in 30d AND unsold rate strictly > 70%
   * - OR >= 2 disputes lost by the merchant in 30d
   */
  async evaluateMerchantFairnessFlagsInTx(
    conn: PoolConnection,
    merchantId: string,
  ): Promise<{ flagged: boolean; reason: string | null }> {
    const [merchantRows] = await conn.query<RowDataPacket[]>(
      'SELECT id, business_name, review_flag, review_flag_reason FROM merchants WHERE id = ? FOR UPDATE',
      [merchantId],
    );
    const merchant = merchantRows[0];
    if (!merchant) {
      return { flagged: false, reason: null };
    }

    const [decisionRows] = await conn.query<RowDataPacket[]>(
      `SELECT
         SUM(CASE WHEN seller_decision IN ('RESOLD', 'UNSOLD', 'DEFAULT_REFUND') THEN 1 ELSE 0 END) AS decisions_count,
         SUM(CASE WHEN seller_decision = 'UNSOLD' THEN 1 ELSE 0 END) AS unsold_count
       FROM orders
       WHERE merchant_id = ?
         AND seller_decision IN ('RESOLD', 'UNSOLD', 'DEFAULT_REFUND')
         AND seller_decision_at >= DATE_SUB(NOW(3), INTERVAL 30 DAY)`,
      [merchantId],
    );
    const [disputeRows] = await conn.query<RowDataPacket[]>(
      `SELECT COUNT(*) AS disputes_lost
       FROM order_disputes d
       JOIN orders o ON o.id = d.order_id
       WHERE o.merchant_id = ?
         AND d.status = 'RESOLVED_CUSTOMER'
         AND COALESCE(d.resolved_at, d.created_at) >= DATE_SUB(NOW(3), INTERVAL 30 DAY)`,
      [merchantId],
    );

    const decisionsCount = Number(decisionRows[0]?.decisions_count ?? 0);
    const unsoldCount = Number(decisionRows[0]?.unsold_count ?? 0);
    const disputesLost = Number(disputeRows[0]?.disputes_lost ?? 0);

    const highUnsold =
      decisionsCount >= 10 && unsoldCount * 100 > decisionsCount * 70;
    const highDisputeLosses = disputesLost >= 2;

    if (!highUnsold && !highDisputeLosses) {
      return {
        flagged: Boolean(merchant.review_flag),
        reason: merchant.review_flag_reason
          ? String(merchant.review_flag_reason)
          : null,
      };
    }

    const parts: string[] = [];
    if (highUnsold) {
      const pct = Math.round((unsoldCount * 100) / decisionsCount);
      parts.push(`30d unsold rate ${unsoldCount}/${decisionsCount} (${pct}%) > 70%`);
    }
    if (highDisputeLosses) {
      parts.push(`Lost ${disputesLost} disputes in last 30 days`);
    }
    const reason = parts.join('; ').slice(0, 200);
    const wasFlagged = Boolean(merchant.review_flag);
    const prevReason = merchant.review_flag_reason
      ? String(merchant.review_flag_reason)
      : null;

    await conn.execute(
      'UPDATE merchants SET review_flag = 1, review_flag_reason = ? WHERE id = ?',
      [reason, merchantId],
    );

    if (!wasFlagged || prevReason !== reason) {
      await this.notifyAdminsInTx(conn, {
        type: 'MERCHANT_REVIEW_FLAGGED',
        title: `Merchant flagged for review: ${String(merchant.business_name)}`,
        body: reason,
        metadata: {
          merchantId,
          decisionsCount,
          unsoldCount,
          disputesLost,
          reason,
        },
      });

      await this.audit.record(
        {
          actorUserId: null,
          actorRole: 'SYSTEM',
          action: 'MERCHANT_REVIEW_FLAGGED',
          entityType: 'merchant',
          entityId: merchantId,
          before: { reviewFlag: wasFlagged, reviewFlagReason: prevReason },
          after: { reviewFlag: true, reviewFlagReason: reason },
        },
        conn,
      );
    }

    return { flagged: true, reason };
  }
}
