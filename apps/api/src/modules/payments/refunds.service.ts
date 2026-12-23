import { insertId, insertOnce } from '../../database/identifiers';
import { forwardRef, Inject, Injectable } from '@nestjs/common';
import { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { OrderStatus, RefundKind, SettlementOutcome } from '@dezzlr/shared';
import { Errors } from '../../common/errors';
import { DatabaseService } from '../../database/database.service';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.types';
import { NotificationsService } from '../notifications/notifications.service';
import { ObservabilityService } from '../observability/observability.service';
import { PayoutsService } from '../payouts/payouts.service';
import { ReservationsService } from '../reservations/reservations.service';
import { PAYMENT_GATEWAY, PaymentGateway } from './payment-gateway.interface';

interface RequestRefundInput {
  orderId: string;
  kind: RefundKind;
  amountPaise?: number;
  reason: string;
  actor?: {
    id?: string | null;
    role: string;
  } | null;
  keepOrderStatus?: boolean;
}

interface RequestedRefundResult {
  refundId: string;
  orderId: string;
  paymentAttemptId: string;
  amountPaise: number;
  kind: RefundKind;
  status: string;
  idempotencyKey: string;
  deduplicated: boolean;
}

function toOrderEventActorType(
  role?: string | null,
): 'CUSTOMER' | 'MERCHANT' | 'ADMIN' | 'SYSTEM' | 'WEBHOOK' {
  if (role === 'CUSTOMER') return 'CUSTOMER';
  if (role === 'ADMIN') return 'ADMIN';
  if (role === 'WEBHOOK') return 'WEBHOOK';
  if (role === 'MERCHANT' || role === 'MERCHANT_OWNER' || role === 'MERCHANT_STAFF') {
    return 'MERCHANT';
  }
  return 'SYSTEM';
}

function formatRupees(paise: number): string {
  return paise % 100 === 0 ? `₹${paise / 100}` : `₹${(paise / 100).toFixed(2)}`;
}

@Injectable()
export class RefundsService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(PAYMENT_GATEWAY) private readonly gateway: PaymentGateway,
    @Inject(forwardRef(() => ReservationsService))
    private readonly reservations: ReservationsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(ObservabilityService) private readonly obs: ObservabilityService,
    @Inject(PayoutsService) private readonly payouts: PayoutsService,
  ) {}

  async requestRefundInTx(
    conn: PoolConnection,
    input: RequestRefundInput,
  ): Promise<RequestedRefundResult> {
    const [orderRows] = await conn.query<RowDataPacket[]>(
      'SELECT * FROM orders WHERE id = ? FOR UPDATE',
      [input.orderId],
    );
    const order = orderRows[0];
    if (!order) {
      throw Errors.notFound('ORDER_NOT_FOUND', 'Order not found');
    }

    const [attemptRows] = await conn.query<RowDataPacket[]>(
      `SELECT * FROM payment_attempts
       WHERE order_id = ?
         AND status IN ('CAPTURED', 'PARTIALLY_REFUNDED', 'REFUND_PENDING', 'REFUNDED')
       ORDER BY created_at DESC
       LIMIT 1
       FOR UPDATE`,
      [input.orderId],
    );
    const attempt = attemptRows[0];
    if (!attempt || !attempt.gateway_payment_id) {
      throw Errors.conflict(
        'NO_CAPTURED_PAYMENT',
        'No captured payment found for refund',
      );
    }

    const idempotencyKey = `refund:${input.orderId}:${input.kind}`;
    const [existingRows] = await conn.query<RowDataPacket[]>(
      'SELECT * FROM refunds WHERE idempotency_key = ? LIMIT 1 FOR UPDATE',
      [idempotencyKey],
    );
    if (existingRows[0]) {
      const existing = existingRows[0];
      return {
        refundId: String(existing.id),
        orderId: input.orderId,
        paymentAttemptId: String(existing.payment_attempt_id),
        amountPaise: Number(existing.amount_paise),
        kind: String(existing.kind) as RefundKind,
        status: String(existing.status),
        idempotencyKey,
        deduplicated: true,
      };
    }

    // FAILED requests can still be retried by AUTO_REFUND. They retain their claim.
    const [outstanding] = await conn.query<RowDataPacket[]>(
      "SELECT id FROM refunds WHERE order_id = ? AND status IN ('PENDING', 'FAILED') LIMIT 1 FOR UPDATE",
      [input.orderId],
    );
    if (outstanding.length) {
      throw Errors.conflict('REFUND_IN_PROGRESS', 'Resolve the outstanding refund before requesting another');
    }

    const attemptAmount = Number(attempt.amount_paise);
    const attemptRefunded = Number(attempt.refunded_paise ?? 0);
    const remainingRefundable = attemptAmount - attemptRefunded;

    let amountPaise: number;
    switch (input.kind) {
      case 'FULL':
        amountPaise = remainingRefundable;
        break;
      case 'FOOD_ONLY':
        amountPaise = Number(order.food_subtotal_paise || order.subtotal_paise);
        break;
      case 'FEE_ONLY':
        amountPaise =
          Number(order.reservation_fee_paise || 0) +
          Number(order.reservation_fee_tax_paise || 0);
        break;
      case 'PARTIAL':
        if (
          input.amountPaise === undefined ||
          !Number.isInteger(input.amountPaise) ||
          input.amountPaise <= 0
        ) {
          throw Errors.badRequest(
            'INVALID_REFUND_AMOUNT',
            'PARTIAL refund requires a positive integer amountPaise',
          );
        }
        amountPaise = input.amountPaise;
        break;
    }

    if (!Number.isInteger(amountPaise) || amountPaise <= 0) {
      throw Errors.conflict(
        'REFUND_EXCEEDS_REMAINING',
        'Refund amount must be positive and within remaining refundable balance',
      );
    }
    if (amountPaise > remainingRefundable) {
      throw Errors.conflict(
        'REFUND_EXCEEDS_REMAINING',
        `Requested refund (${amountPaise} paise) exceeds remaining refundable amount (${remainingRefundable} paise)`,
      );
    }

    const refundId = await insertId('refunds', refundId => conn.execute(
      `INSERT INTO refunds
        (id, order_id, payment_attempt_id, amount_paise, kind, reason, idempotency_key, initiated_by_user_id, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'PENDING')`,
      [
        refundId,
        input.orderId,
        attempt.id,
        amountPaise,
        input.kind,
        input.reason,
        idempotencyKey,
        input.actor?.id ?? null,
      ],
    ));

    if (!input.keepOrderStatus) {
      await conn.execute(
        `UPDATE orders
         SET status = 'REFUND_REQUIRED',
             reservation_fee_payment_status = 'REFUND_PENDING'
         WHERE id = ?`,
        [input.orderId],
      );
    }

    await insertOnce('background_jobs', 'dedupe_key', rowId => conn.execute(
      `INSERT INTO background_jobs (id, job_type, dedupe_key, payload_json, status, run_at)
       VALUES (?, 'AUTO_REFUND', ?, ?, 'PENDING', NOW(3))`,
      [
        rowId,
        `autorefund:${refundId}`,
        JSON.stringify({
          refundId,
          orderId: input.orderId,
          kind: input.kind,
          reason: input.reason,
        }),
      ],
    ));

    return {
      refundId,
      orderId: input.orderId,
      paymentAttemptId: String(attempt.id),
      amountPaise,
      kind: input.kind,
      status: 'PENDING',
      idempotencyKey,
      deduplicated: false,
    };
  }

  private async submitOrFindRefund(refund: RowDataPacket, gatewayPaymentId: string, refundId: string) {
    let gatewayRefundId: string;
    let pending: boolean;
    const existingGwRefunds = await this.gateway.fetchRefunds(gatewayPaymentId);
    const reused = existingGwRefunds.find(
      (r) => r.notes?.ref === refundId && r.status !== 'failed',
    );
    if (reused) {
      if (
        !reused.id || reused.paymentId !== gatewayPaymentId ||
        reused.amountPaise !== Number(refund.amount_paise) ||
        !['pending', 'processed'].includes(reused.status)
      ) {
        throw new Error('Gateway refund does not match the requested refund');
      }
      gatewayRefundId = reused.id;
      pending = reused.status === 'pending';
    } else {
      if (refund.status === 'PENDING' && refund.gateway_refund_id) {
        throw new Error('Pending refund not found at gateway');
      }
      const gwRefund = await this.gateway.refundPayment({
        gatewayPaymentId,
        amountPaise: Number(refund.amount_paise),
        reason: String(refund.reason),
        ref: refundId,
      });
      gatewayRefundId = gwRefund.gatewayRefundId;
      pending = gwRefund.status === 'PENDING';
    }
    return { gatewayRefundId, pending };
  }

  async processDuplicateRefund(id: string) {
    const [row] = await this.db.query<RowDataPacket[]>(
      "SELECT *, 'Duplicate payment' AS reason FROM duplicate_payment_refunds WHERE id = ?", [id],
    );
    if (!row) throw Errors.notFound('REFUND_NOT_FOUND', 'Duplicate payment refund not found');
    if (row.status === 'PROCESSED') return { status: 'PROCESSED' };
    const { gatewayRefundId, pending } = await this.submitOrFindRefund(row, String(row.gateway_payment_id), id);
    const status = pending ? 'PENDING' : 'PROCESSED';
    await this.db.execute(
      `UPDATE duplicate_payment_refunds SET gateway_refund_id = ?, status = ?
       WHERE id = ? AND status <> 'PROCESSED'`, [gatewayRefundId, status, id],
    );
    return { status };
  }

  async processRefund(refundId: string) {
    const rows = await this.db.query<RowDataPacket[]>(
      `SELECT r.*, pa.gateway_payment_id
       FROM refunds r
       JOIN payment_attempts pa ON pa.id = r.payment_attempt_id
       WHERE r.id = ?
       LIMIT 1`,
      [refundId],
    );
    const refund = rows[0];
    if (!refund) {
      throw Errors.notFound('REFUND_NOT_FOUND', `Refund ${refundId} not found`);
    }
    if (String(refund.status) === 'PROCESSED') {
      return {
        refundId,
        orderId: String(refund.order_id),
        status: 'PROCESSED',
        gatewayRefundId: refund.gateway_refund_id
          ? String(refund.gateway_refund_id)
          : null,
        amountPaise: Number(refund.amount_paise),
        kind: String(refund.kind) as RefundKind,
        skipped: true,
      };
    }

    const gatewayPaymentId = refund.gateway_payment_id
      ? String(refund.gateway_payment_id)
      : '';
    if (!gatewayPaymentId) {
      throw Errors.conflict(
        'NO_GATEWAY_PAYMENT_ID',
        `Refund ${refundId} cannot execute without gateway_payment_id`,
      );
    }

    let gatewayRefundId: string;
    let pending: boolean;
    try {
      ({ gatewayRefundId, pending } = await this.submitOrFindRefund(refund, gatewayPaymentId, refundId));
      if (pending) {
        await this.db.execute(
          `UPDATE refunds SET gateway_refund_id = ?, status = 'PENDING'
           WHERE id = ? AND status <> 'PROCESSED'`,
          [gatewayRefundId, refundId],
        );
        return { refundId, orderId: String(refund.order_id), status: 'PENDING', gatewayRefundId };
      }
    } catch (err) {
      const message = (err instanceof Error ? err.message : String(err)).slice(
        0,
        300,
      );
      await this.db.execute(
        `UPDATE refunds
         SET attempts = attempts + 1,
             last_error = ?
         WHERE id = ?`,
        [message, refundId],
      );
      throw err;
    }

    return this.db.withTransaction((conn) =>
      this.markRefundProcessedInTx(conn, refundId, gatewayRefundId),
    );
  }

  async markRefundProcessedInTx(
    conn: PoolConnection,
    refundId: string,
    gatewayRefundId: string,
    actorOverride?: { id?: string | null; role: string } | null,
  ) {
    const [lookupRows] = await conn.query<RowDataPacket[]>(
      'SELECT id, order_id, payment_attempt_id FROM refunds WHERE id = ? LIMIT 1',
      [refundId],
    );
    const lookup = lookupRows[0];
    if (!lookup) {
      throw Errors.notFound('REFUND_NOT_FOUND', `Refund ${refundId} not found`);
    }

    const orderId = String(lookup.order_id);
    const attemptId = String(lookup.payment_attempt_id);

    // Lock order: orders -> payment_attempts -> refunds
    const [orderRows] = await conn.query<RowDataPacket[]>(
      'SELECT * FROM orders WHERE id = ? FOR UPDATE',
      [orderId],
    );
    const order = orderRows[0];
    if (!order) {
      throw Errors.notFound('ORDER_NOT_FOUND', 'Order not found');
    }

    const [attemptRows] = await conn.query<RowDataPacket[]>(
      'SELECT * FROM payment_attempts WHERE id = ? FOR UPDATE',
      [attemptId],
    );
    const attempt = attemptRows[0];
    if (!attempt) {
      throw Errors.notFound('PAYMENT_ATTEMPT_NOT_FOUND', 'Payment attempt not found');
    }

    const [refundRows] = await conn.query<RowDataPacket[]>(
      'SELECT * FROM refunds WHERE id = ? FOR UPDATE',
      [refundId],
    );
    const lockedRefund = refundRows[0];
    if (!lockedRefund) {
      throw Errors.notFound('REFUND_NOT_FOUND', `Refund ${refundId} not found`);
    }

    if (String(lockedRefund.status) === 'PROCESSED') {
      return {
        refundId,
        orderId,
        status: 'PROCESSED',
        gatewayRefundId: lockedRefund.gateway_refund_id
          ? String(lockedRefund.gateway_refund_id)
          : gatewayRefundId,
        amountPaise: Number(lockedRefund.amount_paise),
        kind: String(lockedRefund.kind) as RefundKind,
        skipped: true,
      };
    }

    const refundAmount = Number(lockedRefund.amount_paise);
    const kind = String(lockedRefund.kind) as RefundKind;
    const previousOrderStatus = String(order.status) as OrderStatus;

    await conn.execute(
      `UPDATE refunds
       SET gateway_refund_id = ?,
           status = 'PROCESSED',
           last_error = NULL
       WHERE id = ?`,
      [gatewayRefundId, refundId],
    );

    const attemptAmount = Number(attempt.amount_paise);
    const newAttemptRefunded = Number(attempt.refunded_paise ?? 0) + refundAmount;
    const nextAttemptStatus =
      newAttemptRefunded >= attemptAmount ? 'REFUNDED' : 'PARTIALLY_REFUNDED';

    await conn.execute(
      `UPDATE payment_attempts
       SET refunded_paise = ?,
           status = ?
       WHERE id = ?`,
      [newAttemptRefunded, nextAttemptStatus, attemptId],
    );

    const amountCharged = Number(
      order.amount_charged_paise || order.total_paise,
    );
    const foodSubtotal = Number(
      order.food_subtotal_paise || order.subtotal_paise,
    );
    const feeAndTax =
      Number(order.reservation_fee_paise || 0) +
      Number(order.reservation_fee_tax_paise || 0);
    const newOrderRefunded = Number(order.refunded_paise ?? 0) + refundAmount;

    let settlementOutcome: SettlementOutcome | null = order.settlement_outcome
      ? (String(order.settlement_outcome) as SettlementOutcome)
      : null;
    if (kind === 'FULL' || newOrderRefunded >= amountCharged) {
      settlementOutcome = 'REFUNDED_FULL';
    } else if (kind === 'FOOD_ONLY') {
      settlementOutcome = 'REFUNDED_FOOD';
    } else if (kind === 'PARTIAL' && newOrderRefunded === foodSubtotal) {
      settlementOutcome = 'REFUNDED_FOOD';
    }

    const nextFeePaymentStatus =
      kind === 'FULL' ||
      kind === 'FEE_ONLY' ||
      newOrderRefunded >= amountCharged
        ? 'REFUNDED'
        : 'PAID';

    let nextMerchantPayoutPaise = Number(order.merchant_payout_paise ?? 0);
    if (
      kind === 'FULL' ||
      kind === 'FOOD_ONLY' ||
      newOrderRefunded >= amountCharged
    ) {
      nextMerchantPayoutPaise = 0;
    } else if (kind === 'PARTIAL') {
      nextMerchantPayoutPaise = Math.max(
        0,
        Math.min(foodSubtotal, amountCharged - newOrderRefunded - feeAndTax),
      );
    }

    await conn.execute(
      `UPDATE orders
       SET status = 'REFUNDED',
           refunded_paise = ?,
           settlement_outcome = ?,
           reservation_fee_payment_status = ?,
           merchant_payout_paise = ?,
           cancellation_reason = COALESCE(cancellation_reason, ?)
       WHERE id = ?`,
      [
        newOrderRefunded,
        settlementOutcome,
        nextFeePaymentStatus,
        nextMerchantPayoutPaise,
        String(lockedRefund.reason),
        orderId,
      ],
    );

    if (kind === 'FULL' || kind === 'FOOD_ONLY' || newOrderRefunded >= amountCharged) {
      await this.payouts.releaseAfterDispute(orderId, 'RESOLVED_CUSTOMER', conn);
      await this.payouts.createPostPayoutAdjustmentInTx(conn, orderId);
    }

    const eventActorRole = actorOverride?.role
      ? toOrderEventActorType(actorOverride.role)
      : lockedRefund.initiated_by_user_id
        ? 'ADMIN'
        : 'SYSTEM';

    await insertId('order_events', rowId => conn.execute(
      `INSERT INTO order_events (id, order_id, from_status, to_status, actor_type, actor_id, reason, metadata_json)
       VALUES (?, ?, ?, 'REFUNDED', ?, ?, ?, ?)`,
      [
        rowId,
        orderId,
        previousOrderStatus,
        eventActorRole,
        actorOverride?.id ??
          (lockedRefund.initiated_by_user_id
            ? String(lockedRefund.initiated_by_user_id)
            : null),
        String(lockedRefund.reason),
        JSON.stringify({
          refundId,
          kind,
          refundAmountPaise: refundAmount,
          totalRefundedPaise: newOrderRefunded,
          settlementOutcome,
        }),
      ],
    ));

    if (order.safety_cancelled_at && newOrderRefunded < amountCharged) {
      await this.requestRefundInTx(conn,{orderId,kind:'FULL',reason:'Food safety recall balance'});
    }

    const amountDisplay = formatRupees(refundAmount);
    const orderNumber = String(order.order_number);
    const customerId = String(order.customer_id);

    const [existingCancelNotif] = await conn.query<RowDataPacket[]>(
      `SELECT id FROM notifications
       WHERE user_id = ?
         AND type = 'MERCHANT_CANCELLED_REFUND'
         AND JSON_UNQUOTE(JSON_EXTRACT(metadata_json, '$.orderId')) = ?
       ORDER BY created_at DESC
       LIMIT 1`,
      [customerId, orderId],
    );

    if (existingCancelNotif[0]?.id) {
      await conn.execute(
        `UPDATE notifications
         SET body = ?, is_read = 0
         WHERE id = ?`,
        [
          `The store cancelled this order. Your full refund of ${amountDisplay} has been processed automatically.`,
          String(existingCancelNotif[0].id),
        ],
      );
    } else {
      const refundNotifId = await this.notifications.create(
        {
          userId: customerId,
          type: 'ORDER_REFUNDED',
          title: `Refund processed (${orderNumber})`,
          body: `Your refund of ${amountDisplay} has been processed (${String(lockedRefund.reason)}).`,
          metadata: { orderId, refundId, amountPaise: refundAmount, kind },
        },
        conn,
      );

      await this.notifications.enqueueNotifyUserJob(
        {
          userId: customerId,
          type: 'ORDER_REFUNDED',
          title: `Refund processed (${orderNumber})`,
          body: `Your refund of ${amountDisplay} has been processed.`,
          metadata: { orderId, refundId, amountPaise: refundAmount, kind },
          dedupeKey: `notify:refunded:${refundId}`,
          notificationId: refundNotifId,
        },
        conn,
      );
    }

    await this.audit.record(
      {
        actorUserId:
          actorOverride?.id ??
          (lockedRefund.initiated_by_user_id
            ? String(lockedRefund.initiated_by_user_id)
            : null),
        actorRole: actorOverride?.role ?? 'SYSTEM',
        action: 'ORDER_REFUNDED',
        entityType: 'order',
        entityId: orderId,
        before: {
          status: previousOrderStatus,
          refundedPaise: Number(order.refunded_paise ?? 0),
        },
        after: {
          status: 'REFUNDED',
          kind,
          refundId,
          refundedAmountPaise: refundAmount,
          totalRefundedPaise: newOrderRefunded,
          settlementOutcome,
          gatewayRefundId,
        },
      },
      conn,
    );

    this.obs.inc('dezzlr_refunds_processed_total', { kind });

    return {
      orderId,
      status: 'REFUNDED',
      reservationFeePaymentStatus: nextFeePaymentStatus,
      settlementOutcome,
      refundId,
      kind,
      refundedPaise: refundAmount,
      totalRefundedPaise: newOrderRefunded,
      gatewayRefundId,
    };
  }

  async markRefundFailedInTx(
    conn: PoolConnection,
    refundId: string,
    gatewayRefundId: string | null,
    errorReason: string,
  ): Promise<void> {
    const [lookupRows] = await conn.query<RowDataPacket[]>(
      'SELECT id, order_id, payment_attempt_id FROM refunds WHERE id = ? LIMIT 1',
      [refundId],
    );
    const lookup = lookupRows[0];
    if (!lookup) return;

    const orderId = String(lookup.order_id);
    const attemptId = String(lookup.payment_attempt_id);

    await conn.query('SELECT id FROM orders WHERE id = ? FOR UPDATE', [orderId]);
    await conn.query('SELECT id FROM payment_attempts WHERE id = ? FOR UPDATE', [
      attemptId,
    ]);
    const [refundRows] = await conn.query<RowDataPacket[]>(
      'SELECT * FROM refunds WHERE id = ? FOR UPDATE',
      [refundId],
    );
    const lockedRefund = refundRows[0];
    if (!lockedRefund || String(lockedRefund.status) === 'PROCESSED') {
      return;
    }

    const truncated = errorReason.slice(0, 300);
    await conn.execute(
      `UPDATE refunds
       SET status = 'FAILED',
           gateway_refund_id = COALESCE(gateway_refund_id, ?),
           last_error = ?
       WHERE id = ?`,
      [gatewayRefundId, truncated, refundId],
    );

    await this.audit.record(
      {
        actorUserId: null,
        actorRole: 'WEBHOOK',
        action: 'REFUND_FAILED',
        entityType: 'order',
        entityId: orderId,
        before: { refundId, status: String(lockedRefund.status) },
        after: {
          refundId,
          status: 'FAILED',
          gatewayRefundId,
          error: truncated,
        },
      },
      conn,
    );

    const [activeJobs] = await conn.query<RowDataPacket[]>(
      `SELECT id FROM background_jobs
       WHERE job_type = 'AUTO_REFUND'
         AND status IN ('PENDING', 'PROCESSING')
         AND JSON_UNQUOTE(JSON_EXTRACT(payload_json, '$.refundId')) = ?
       LIMIT 1`,
      [refundId],
    );
    if (activeJobs.length === 0) {
      await conn.execute(
        `UPDATE background_jobs
         SET dedupe_key = NULL
         WHERE dedupe_key = ? AND status NOT IN ('PENDING', 'PROCESSING')`,
        [`autorefund:${refundId}`],
      );
      await insertOnce('background_jobs', 'dedupe_key', rowId => conn.execute(
        `INSERT INTO background_jobs (id, job_type, dedupe_key, payload_json, status, run_at)
         VALUES (?, 'AUTO_REFUND', ?, ?, 'PENDING', DATE_ADD(NOW(3), INTERVAL 1 MINUTE))`,
        [
          rowId,
          `autorefund:${refundId}`,
          JSON.stringify({
            refundId,
            orderId,
            kind: String(lockedRefund.kind),
            reason: String(lockedRefund.reason),
          }),
        ],
      ));
    }
  }

  async adminIssueRefund(
    admin: AuthUser,
    orderId: string,
    input: { reason: string; kind: RefundKind; amountPaise?: number },
  ) {
    const req = await this.db.withTransaction(async (conn) => {
      const [orderRows] = await conn.query<RowDataPacket[]>(
        'SELECT status, dispute_status, no_show_at FROM orders WHERE id = ? FOR UPDATE',
        [orderId],
      );
      const order = orderRows[0];
      if (!order) {
        throw Errors.notFound('ORDER_NOT_FOUND', 'Order not found');
      }

      const status = String(order.status);
      if (order.dispute_status === 'OPEN' || order.dispute_status === 'RESOLVED_MERCHANT' ||
          (order.no_show_at && order.dispute_status !== 'RESOLVED_CUSTOMER')) {
        throw Errors.conflict('DISPUTE_REQUIRED', 'Use dispute review to resolve contested pickups');
      }
      if (order.dispute_status === 'RESOLVED_CUSTOMER' && input.kind !== 'FULL') {
        throw Errors.conflict('FULL_REFUND_REQUIRED', 'Customer resolutions include the platform fee');
      }
      if (
        status === 'FEE_PENDING' ||
        status === 'RESERVED' ||
        status === 'PAYMENT_PENDING'
      ) {
        throw Errors.conflict(
          'ORDER_NOT_REFUNDABLE',
          `Cannot refund order in status ${status}`,
        );
      }

      if (
        status === 'CONFIRMED' &&
        (input.kind === 'FULL' || input.kind === 'FOOD_ONLY')
      ) {
        await this.reservations.restoreListingInventoryInTx(conn, orderId, false);
      }

      return this.requestRefundInTx(conn, {
        orderId,
        kind: input.kind,
        amountPaise: input.amountPaise,
        reason: input.reason,
        actor: { id: admin.id, role: admin.role },
      });
    });

    return this.processRefund(req.refundId);
  }
}
