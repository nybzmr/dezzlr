import { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { Errors } from '../../common/errors';

// The caller holds the batch lock. Include signed adjustments in each transfer.
export async function checkPayoutLedger(conn: PoolConnection, batch: RowDataPacket, items: RowDataPacket[]) {
  const [rows] = await conn.query<RowDataPacket[]>(
    'SELECT merchant_id, amount_paise, status FROM merchant_payables WHERE batch_id = ? ORDER BY id FOR UPDATE',
    [batch.id],
  );
  const lines = new Map(items.map(item => [item.merchant_id, {
    balance: Number(item.amount_paise),
    count: Number(item.payable_count),
    status: item.paid_at ? 'PAID' : 'BATCHED',
  }]));
  const mismatch = () => Errors.conflict('PAYOUT_LEDGER_MISMATCH', 'Batch does not match its merchant payables');
  const total = items.reduce((sum, item) => sum + Number(item.amount_paise), 0);
  if (!items.length || items.length !== lines.size || !Number.isSafeInteger(total) ||
      total !== Number(batch.total_paise) || items.length !== Number(batch.merchant_count)) throw mismatch();
  for (const row of rows) {
    const line = lines.get(row.merchant_id);
    if (!line || row.status !== line.status) throw mismatch();
    line.balance -= Number(row.amount_paise);
    line.count--;
  }
  for (const line of lines.values()) {
    if (line.balance !== 0 || line.count !== 0) throw mismatch();
  }
}
