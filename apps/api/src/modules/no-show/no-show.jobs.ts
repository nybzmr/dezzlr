import crypto from 'node:crypto';
import { SqlExecutor } from '../../database/database.service';

export const DETECT_NO_SHOWS_DEDUPE_KEY = 'detect-no-shows';

export async function scheduleSellerDecisionJobsInTx(
  conn: SqlExecutor,
  params: {
    orderId: string;
    deadlineAt: Date;
  },
): Promise<void> {
  const reminderAt = new Date(params.deadlineAt.getTime() - 2 * 3600_000);
  if (reminderAt.getTime() > Date.now()) {
    await conn.execute(
      `INSERT IGNORE INTO background_jobs (id, job_type, payload_json, run_at, dedupe_key)
       VALUES (?, 'SELLER_DECISION_REMINDER', ?, ?, ?)`,
      [
        crypto.randomUUID(),
        JSON.stringify({ orderId: params.orderId }),
        reminderAt,
        `noshow_rem:${params.orderId}`,
      ],
    );
  }

  await conn.execute(
    `INSERT IGNORE INTO background_jobs (id, job_type, payload_json, run_at, dedupe_key)
     VALUES (?, 'SELLER_DECISION_TIMEOUT', ?, ?, ?)`,
    [
      crypto.randomUUID(),
      JSON.stringify({ orderId: params.orderId }),
      params.deadlineAt,
      `noshow_timeout:${params.orderId}`,
    ],
  );
}
