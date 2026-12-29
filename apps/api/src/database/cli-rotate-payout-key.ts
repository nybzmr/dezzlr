import { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { decryptField, encryptField } from '../common/crypto';
import { getAppConfig, validateEnvObject } from '../config/env';
import { DatabaseService } from './database.service';

// Offline only. Stop all writers until PAYOUT_DATA_KEY matches the committed data.
export async function rotatePayoutKey(
  db: DatabaseService,
  current: string,
  next: string,
  mode: 'check' | 'apply',
): Promise<number> {
  if (Buffer.from(current, 'base64').equals(Buffer.from(next, 'base64'))) {
    throw new Error('The replacement key must be different');
  }
  return db.withTransaction(async conn => {
    const [accounts] = await conn.query<RowDataPacket[]>(
      `SELECT id, bank_account_enc FROM merchant_payout_accounts
       WHERE bank_account_enc IS NOT NULL ORDER BY id FOR UPDATE`,
    );
    for (const account of accounts) {
      const number = decryptField(account.bank_account_enc, current);
      const replacement = encryptField(number, next);
      if (decryptField(replacement, next) !== number) {
        throw new Error('Rotation verification failed');
      }
      if (mode === 'apply') {
        const [result] = await conn.execute<ResultSetHeader>(
          `UPDATE merchant_payout_accounts
           SET bank_account_enc = ?, updated_at = updated_at WHERE id = ?`,
          [replacement, account.id],
        );
        if (result.affectedRows !== 1) throw new Error('Payout account update failed');
      }
    }
    return accounts.length;
  });
}

async function main(): Promise<void> {
  const [flag, ...rest] = process.argv.slice(2);
  const next = process.env.PAYOUT_DATA_KEY_NEXT;
  if (!next || rest.length || (flag !== '--check' && flag !== '--apply')) {
    throw new Error('Expected PAYOUT_DATA_KEY_NEXT and --check or --apply');
  }
  const config = getAppConfig();
  validateEnvObject({ ...process.env, PAYOUT_DATA_KEY: next });
  const db = new DatabaseService(config);
  try {
    const mode = flag === '--apply' ? 'apply' : 'check';
    const count = await rotatePayoutKey(db, config.PAYOUT_DATA_KEY, next, mode);
    console.log(`Payout encryption ${mode} completed for ${count} bank accounts.`);
  } finally {
    await db.onModuleDestroy();
  }
}

if (require.main === module) {
  main().catch(() => {
    console.error('Rotation could not be confirmed. Keep writers stopped and check keys, database and mode.');
    process.exitCode = 1;
  });
}
