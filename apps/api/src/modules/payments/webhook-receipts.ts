import { setTimeout as delay } from 'node:timers/promises';
import { Errors } from '../../common/errors';
import crypto from 'node:crypto';
import { RowDataPacket } from 'mysql2/promise';
import { DatabaseService, SqlExecutor } from '../../database/database.service';

interface Receipt {
  provider: string;
  providerEventId: string;
  eventType: string;
  gatewayOrderId: string | null;
  gatewayPaymentId: string | null;
  payload: unknown;
}

// Local-only effects share the insert transaction. A capture may need an external call.
export async function insertReceipt(conn: SqlExecutor, receipt: Receipt, claimId?: string) {
  try {
    await conn.execute(
      `INSERT INTO payment_webhook_events
        (id, provider, provider_event_id, event_type, gateway_order_id, gateway_payment_id,
         signature_valid, processing_status, payload_json, claim_id)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
      [
        crypto.randomUUID(), receipt.provider, receipt.providerEventId, receipt.eventType,
        receipt.gatewayOrderId, receipt.gatewayPaymentId, claimId ? 'PROCESSING' : 'PROCESSED',
        JSON.stringify(receipt.payload), claimId ?? null,
      ],
    );
    return true;
  } catch (error) {
    if ((error as { code?: string }).code === 'ER_DUP_ENTRY') return false;
    throw error;
  }
}

export async function claimCaptureEvent(db: DatabaseService, receipt: Receipt) {
  const claimId = crypto.randomUUID();
  const key = [receipt.provider, receipt.providerEventId];
  if (!await insertReceipt(db.getPool(), receipt, claimId)) {
    // Recover a crashed worker on redelivery. Settlement itself checks for a prior capture.
    const claimed = await db.execute(
      `UPDATE payment_webhook_events
       SET processing_status = 'PROCESSING', processed_at = NOW(3), claim_id = ?
       WHERE provider = ? AND provider_event_id = ? AND signature_valid = 1
         AND event_type = ? AND gateway_order_id = ? AND gateway_payment_id = ?
         AND (processing_status = 'RETRYABLE' OR
              (processing_status = 'PROCESSING' AND processed_at < DATE_SUB(NOW(3), INTERVAL 1 MINUTE)))`,
      [claimId, ...key, receipt.eventType, receipt.gatewayOrderId, receipt.gatewayPaymentId],
    );
    if (!claimed.affectedRows) {
      // Concurrent deliveries can share the first result. Never acknowledge a crashed or
      // still-running handler as successful just because its unique key exists.
      for (const wait of [0, 25, 75, 150, 250]) {
        if (wait) await delay(wait);
        const [row] = await db.query<RowDataPacket[]>(
          'SELECT processing_status FROM payment_webhook_events WHERE provider = ? AND provider_event_id = ?',
          key,
        );
        if (row?.processing_status === 'PROCESSED' || row?.processing_status === 'FAILED') return null;
        if (row?.processing_status !== 'PROCESSING') break;
      }
      throw Errors.conflict('WEBHOOK_IN_PROGRESS', 'Payment event has not finished processing');
    }
  }
  return {
    async finish(status: 'PROCESSED' | 'RETRYABLE' | 'FAILED') {
      await db.execute(
        `UPDATE payment_webhook_events SET processing_status = ?, processed_at = NOW(3), claim_id = NULL
         WHERE provider = ? AND provider_event_id = ? AND claim_id = ?`,
        [status, ...key, claimId],
      );
    },
  };
}

export async function matchRefundEvent(
  conn: SqlExecutor,
  entity: { id?: string; payment_id?: string; amount?: number; notes?: { ref?: string } },
) {
  if (!entity.id || !entity.payment_id) return null;
  const ref = entity.notes?.ref;
  const [rows] = await conn.query<RowDataPacket[]>(
    `SELECT r.id, r.amount_paise, r.gateway_refund_id, 0 AS is_duplicate
     FROM refunds r JOIN payment_attempts pa ON pa.id = r.payment_attempt_id
     WHERE pa.gateway_payment_id = ? AND ${ref ? 'r.id' : 'r.gateway_refund_id'} = ?
     UNION ALL
     SELECT r.id, r.amount_paise, r.gateway_refund_id, 1 AS is_duplicate
     FROM duplicate_payment_refunds r
     WHERE r.gateway_payment_id = ? AND ${ref ? 'r.id' : 'r.gateway_refund_id'} = ?`,
    [entity.payment_id, ref || entity.id, entity.payment_id, ref || entity.id],
  );
  const refund = rows[0];
  if (!refund || (refund.gateway_refund_id && refund.gateway_refund_id !== entity.id)) return null;
  if (entity.amount !== undefined && entity.amount !== refund.amount_paise) return null;
  return refund;
}
