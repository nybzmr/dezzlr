import { insertId } from '../../database/identifiers';
import { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { OrderStatus } from '@dezzlr/shared';
import { Errors } from '../../common/errors';
import { AuditService } from '../audit/audit.service';

export interface SettlementInput {
  gatewayOrderId: string;
  gatewayPaymentId: string;
  expectedCustomerId?: string;
  capturedAmountPaise?: number | null;
  capturedCurrency?: string | null;
  actorType: 'CUSTOMER' | 'WEBHOOK' | 'SYSTEM';
  actorId: string | null;
}

// Recheck under the same lock order both before and after the external capture.
export async function lockSettlement(
  conn: PoolConnection,
  audit: AuditService,
  input: SettlementInput,
  captured: boolean,
) {
  const [attemptLookup] = await conn.query<RowDataPacket[]>(
    'SELECT id, order_id FROM payment_attempts WHERE gateway_order_id = ? LIMIT 1',
    [input.gatewayOrderId],
  );
  const lookupRow = attemptLookup[0];
  if (!lookupRow) {
    throw Errors.notFound(
      'PAYMENT_ATTEMPT_NOT_FOUND',
      `No payment attempt found for gatewayOrderId ${input.gatewayOrderId}`,
    );
  }

  const orderId = String(lookupRow.order_id);
  const [orderRows] = await conn.query<RowDataPacket[]>(
    `SELECT o.*, m.owner_user_id
     FROM orders o
     JOIN merchants m ON m.id = o.merchant_id
     WHERE o.id = ? FOR UPDATE`,
    [orderId],
  );
  const order = orderRows[0];
  if (!order) throw Errors.notFound('ORDER_NOT_FOUND', 'Order not found');
  if (input.expectedCustomerId && String(order.customer_id) !== input.expectedCustomerId) {
    throw Errors.forbidden(
      'ORDER_ACCESS_DENIED',
      'Reservation belongs to a different user',
    );
  }

  const [attemptRows] = await conn.query<RowDataPacket[]>(
    `SELECT * FROM payment_attempts WHERE order_id = ? AND
      (id = ? OR status IN ('CAPTURED', 'REFUND_PENDING', 'PARTIALLY_REFUNDED', 'REFUNDED'))
     FOR UPDATE`,
    [orderId, lookupRow.id],
  );
  const attempt = attemptRows.find(row => row.id === lookupRow.id);
  if (!attempt) {
    throw Errors.notFound(
      'PAYMENT_ATTEMPT_NOT_FOUND',
      `No payment attempt found for gatewayOrderId ${input.gatewayOrderId}`,
    );
  }

  const expectedAmountPaise = Number(attempt.amount_paise);
  const expectedCurrency = String(order.currency).toUpperCase();
  const capturedAmount = input.capturedAmountPaise;
  const capturedCurrency = input.capturedCurrency
    ? String(input.capturedCurrency).toUpperCase()
    : '';

  if (
    typeof capturedAmount !== 'number' ||
    !Number.isSafeInteger(capturedAmount) ||
    expectedAmountPaise !== Number(order.total_paise) ||
    String(attempt.currency).toUpperCase() !== expectedCurrency ||
    capturedAmount !== expectedAmountPaise ||
    capturedCurrency !== expectedCurrency
  ) {
    await audit.record({
      actorUserId: input.actorId,
      actorRole: input.actorType,
      action: 'PAYMENT_AMOUNT_MISMATCH',
      entityType: 'order',
      entityId: orderId,
      after: {
        source: input.actorType,
        gatewayOrderId: input.gatewayOrderId,
        gatewayPaymentId: input.gatewayPaymentId,
        expectedAmountPaise,
        capturedAmountPaise: capturedAmount ?? null,
        expectedCurrency,
        capturedCurrency: input.capturedCurrency ?? null,
      },
    });
    throw Errors.conflict(
      'PAYMENT_AMOUNT_MISMATCH',
      `Captured payment (${capturedAmount ?? 'unknown'} ${input.capturedCurrency ?? ''}) does not match expected (${expectedAmountPaise} ${expectedCurrency})`,
    );
  }

  const settled = attemptRows.find(row => row.status !== 'CREATED' && row.status !== 'FAILED');
  let duplicate = null;
  if (settled && (settled.id !== attempt.id || settled.gateway_payment_id !== input.gatewayPaymentId)) {
    if (!captured || settled.gateway_payment_id === input.gatewayPaymentId) {
      throw Errors.conflict('PAYMENT_SETTLEMENT_CONFLICT', 'A different payment already settled this order');
    }
    duplicate = await queueDuplicateRefund(conn, orderId, String(attempt.id), input.gatewayPaymentId, expectedAmountPaise);
  }
  return {
    orderId, order, attempt, expectedAmountPaise, expectedCurrency,
    currentStatus: order.status as OrderStatus,
    duplicate, replay: Boolean(settled),
  };
}

// Called with the order locked, after verifying the gateway order, currency and full amount.
async function queueDuplicateRefund(
  conn: PoolConnection, orderId: string, attemptId: string, paymentId: string, amount: number,
) {
  const [primary] = await conn.query<RowDataPacket[]>(
    'SELECT id FROM payment_attempts WHERE gateway_payment_id = ? FOR UPDATE', [paymentId],
  );
  const [rows] = await conn.query<RowDataPacket[]>(
    'SELECT * FROM duplicate_payment_refunds WHERE gateway_payment_id = ? FOR UPDATE', [paymentId],
  );
  const row = rows[0];
  if (primary.length || (row && (row.payment_attempt_id !== attemptId || row.amount_paise !== amount))) {
    throw Errors.conflict('PAYMENT_SETTLEMENT_CONFLICT', 'Payment belongs to a different attempt');
  }
  let duplicateRefundId: string;
  if (row) {
    duplicateRefundId = String(row.id);
  } else {
    duplicateRefundId = await insertId('duplicate_payment_refunds', duplicateRefundId => conn.execute(
      `INSERT INTO duplicate_payment_refunds (id, order_id, payment_attempt_id, gateway_payment_id, amount_paise)
       VALUES (?, ?, ?, ?, ?)`, [duplicateRefundId, orderId, attemptId, paymentId, amount],
    ));
    await insertId('background_jobs', rowId => conn.execute(
      `INSERT INTO background_jobs (id, job_type, dedupe_key, payload_json, status, run_at)
       VALUES (?, 'AUTO_REFUND', ?, ?, 'PENDING', NOW(3))`,
      [rowId, 'duplicate:' + duplicateRefundId, JSON.stringify({ duplicateRefundId, orderId })],
    ));
  }
  return { orderId, duplicateRefundId, status: row?.status === 'PROCESSED' ? 'DUPLICATE_REFUNDED' : 'DUPLICATE_REFUND_REQUIRED' };
}
