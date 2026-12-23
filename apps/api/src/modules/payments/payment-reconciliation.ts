import { RowDataPacket } from 'mysql2/promise';
import { DatabaseService } from '../../database/database.service';
import { ObservabilityService } from '../observability/observability.service';
import { ReservationsService } from '../reservations/reservations.service';
import { GatewayPaymentDetails, PaymentGateway } from './payment-gateway.interface';
import type { PaymentsService } from './payments.service';

export class PaymentReconciliation {
  // Rotate the bounded sweep so unresolved attempts cannot monopolize every pass.
  private cursor = '';

  constructor(
    private readonly db: DatabaseService,
    private readonly gateway: PaymentGateway,
    private readonly reservations: ReservationsService,
    private readonly obs: ObservabilityService,
    private readonly settle: PaymentsService['settleGatewayPayment'],
  ) {}

  async reconcileOrderPayment(orderId: string): Promise<{ action: string }> {
    const expired = await this.reservations.expireOrderIfPastDeadline(orderId);
    const [order] = await this.db.query<RowDataPacket[]>('SELECT status FROM orders WHERE id = ?', [orderId]);
    if (!order) return { action: 'ORDER_MISSING' };

    const attempts = await this.db.query<RowDataPacket[]>(
      'SELECT gateway_order_id, gateway_payment_id, settled FROM payment_attempts WHERE order_id = ? ORDER BY created_at DESC',
      [orderId],
    );
    const original = attempts.find(a => a.settled);
    const captures = new Map<string, GatewayPaymentDetails>();
    let authorization: GatewayPaymentDetails | undefined;
    for (const attempt of attempts) {
      const payments = await this.gateway.fetchOrderPayments(String(attempt.gateway_order_id));
      for (const payment of payments) {
        if (!payment.id || payment.orderId !== attempt.gateway_order_id) continue;
        if (payment.captured && payment.status === 'captured') captures.set(payment.id, payment);
        else if (!payment.captured && payment.status === 'authorized') authorization ??= payment;
      }
    }

    // Never capture a new authorization when any attempt already succeeded.
    const candidates = [...captures.values()];
    if (!original && !candidates.length && authorization) candidates.push(authorization);
    const tracked = original && candidates.some(p => p.id !== original.gateway_payment_id)
      ? await this.db.query<RowDataPacket[]>(
          'SELECT gateway_payment_id FROM duplicate_payment_refunds WHERE order_id = ?', [orderId],
        )
      : [];
    let action = expired ? 'EXPIRED_STALE_HOLD' : `CHECKED_${order.status}`;
    for (const payment of candidates) {
      if (payment.id === original?.gateway_payment_id || tracked.some(r => r.gateway_payment_id === payment.id)) continue;
      const result = await this.settle({
        gatewayOrderId: payment.orderId, gatewayPaymentId: payment.id,
        alreadyCaptured: payment.captured, capturedAmountPaise: payment.amountPaise,
        capturedCurrency: payment.currency, actorType: 'SYSTEM', actorId: null,
        rawPayload: { reconciledFromGateway: true, payment },
      });
      if ('duplicateRefundId' in result) action = 'RECONCILED_DUPLICATE';
      else if ('uncapturedAutoRelease' in result) action = 'RECONCILED_UNCAPTURED_RELEASED';
      else if ('refundId' in result) action = 'RECONCILED_LATE_CAPTURE_REFUND';
      else if ('alreadyRefunded' in result) action = 'ALREADY_REFUNDED';
      else action = 'RECONCILED_CONFIRMED';
    }
    return { action };
  }

  async reconcileStaleGatewayAttempts(limit = 50): Promise<{
    checked: number;
    reconciled: number;
  }> {
    const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
    const rows = await this.db.query<RowDataPacket[]>(
      `SELECT order_id
       FROM payment_attempts
       WHERE created_at >= DATE_SUB(NOW(3), INTERVAL 24 HOUR)
         AND created_at <= DATE_SUB(NOW(3), INTERVAL 3 MINUTE)
       GROUP BY order_id
       ORDER BY (order_id > ?) DESC, order_id ASC
       LIMIT ?`,
      [this.cursor, safeLimit],
    );

    let reconciled = 0;
    for (const row of rows) {
      const orderId = String(row.order_id);
      this.cursor = orderId;
      try {
        const res = await this.reconcileOrderPayment(orderId);
        if (
          res.action === 'RECONCILED_CONFIRMED' ||
          res.action === 'RECONCILED_DUPLICATE' ||
          res.action === 'RECONCILED_LATE_CAPTURE_REFUND' ||
          res.action === 'RECONCILED_UNCAPTURED_RELEASED'
        ) {
          reconciled++;
        }
      } catch {
        this.obs.log('warn', 'reconcile_gateway_order_failed');
      }
    }

    return { checked: rows.length, reconciled };
  }
}
