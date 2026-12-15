import fs from 'node:fs/promises';
import path from 'node:path';
import mysql, { RowDataPacket } from 'mysql2/promise';
import { getAppConfig } from '../config/env';
import { runMigrations } from './migrator';
import { runSeed } from './seed';

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);
const SYSTEM_DATABASES = new Set([
  'mysql',
  'sys',
  'information_schema',
  'performance_schema',
]);

function assertSafeDevDatabase(config: ReturnType<typeof getAppConfig>): void {
  if (config.NODE_ENV !== 'development' && config.NODE_ENV !== 'test') {
    throw new Error(
      `Refusing db:reset:dev when NODE_ENV="${config.NODE_ENV}". Only development/test allowed.`,
    );
  }
  if (!LOCAL_HOSTS.has(config.DB_HOST.trim().toLowerCase())) {
    throw new Error(
      `Refusing db:reset:dev against non-local DB_HOST="${config.DB_HOST}".`,
    );
  }
  const dbName = config.DB_NAME.trim();
  const lowerDb = dbName.toLowerCase();
  if (
    SYSTEM_DATABASES.has(lowerDb) ||
    lowerDb.includes('prod') ||
    lowerDb.includes('live') ||
    !/^dezzlr(_dev|_test)?$/i.test(dbName)
  ) {
    throw new Error(
      `Refusing db:reset:dev: DB_NAME="${dbName}" does not match an allowed local dev database name (dezzlr / dezzlr_dev / dezzlr_test).`,
    );
  }
}

async function cleanDirectorySafe(targetDir: string, expectedBase: string): Promise<number> {
  const resolvedBase = path.resolve(expectedBase);
  const resolvedTarget = path.resolve(targetDir);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    throw new Error(`Refusing cleanup outside safe dev folder: ${resolvedTarget}`);
  }
  try {
    const entries = await fs.readdir(resolvedTarget, { withFileTypes: true });
    let removed = 0;
    for (const entry of entries) {
      const fullPath = path.join(resolvedTarget, entry.name);
      await fs.rm(fullPath, { recursive: true, force: true });
      removed += 1;
    }
    return removed;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return 0;
    }
    throw err;
  }
}

async function main(): Promise<void> {
  const config = getAppConfig(true);
  assertSafeDevDatabase(config);

  console.log(
    `[db:reset:dev] Verified target local dev DB: ${config.DB_USER}@${config.DB_HOST}:${config.DB_PORT}/${config.DB_NAME} (NODE_ENV=${config.NODE_ENV})`,
  );

  // 1. Drop all existing tables in the verified dev schema so migrations rebuild schema, indexes & constraints cleanly
  const conn = await mysql.createConnection({
    host: config.DB_HOST,
    port: config.DB_PORT,
    user: config.DB_USER,
    password: config.DB_PASSWORD,
    database: config.DB_NAME,
    timezone: 'Z',
    allowPublicKeyRetrieval: true,
  });

  try {
    const [tables] = await conn.query<RowDataPacket[]>(
      `SELECT table_name
       FROM information_schema.tables
       WHERE table_schema = ? AND table_type = 'BASE TABLE'
       ORDER BY table_name ASC`,
      [config.DB_NAME],
    );

    if (tables.length > 0) {
      console.log(`[db:reset:dev] Dropping ${tables.length} existing tables in ${config.DB_NAME}...`);
      await conn.query('SET FOREIGN_KEY_CHECKS = 0');
      for (const row of tables) {
        const tableName = String(row.table_name ?? row.TABLE_NAME ?? '');
        if (!/^[a-zA-Z0-9_]+$/.test(tableName)) {
          throw new Error(`Unexpected table name: ${tableName}`);
        }
        await conn.query(`DROP TABLE IF EXISTS \`${tableName}\``);
      }
      await conn.query('SET FOREIGN_KEY_CHECKS = 1');
    } else {
      console.log(`[db:reset:dev] Schema ${config.DB_NAME} has no existing tables.`);
    }
  } finally {
    await conn.end();
  }

  // 2. Clean obsolete dev uploaded files (strictly confined inside apps/api/.dev/{private-uploads,public-media})
  const apiRoot = path.resolve(__dirname, '../..');
  const devRoot = path.resolve(apiRoot, '.dev');
  const privateUploadsDir = path.isAbsolute(config.PRIVATE_UPLOAD_DIR)
    ? config.PRIVATE_UPLOAD_DIR
    : path.resolve(apiRoot, config.PRIVATE_UPLOAD_DIR);
  const publicMediaDir = path.resolve(privateUploadsDir, '../public-media');

  if (privateUploadsDir.startsWith(devRoot + path.sep)) {
    const n = await cleanDirectorySafe(privateUploadsDir, devRoot);
    if (n > 0) console.log(`[db:reset:dev] Cleaned ${n} old item(s) from .dev/private-uploads.`);
  }
  if (publicMediaDir.startsWith(devRoot + path.sep)) {
    const n = await cleanDirectorySafe(publicMediaDir, devRoot);
    if (n > 0) console.log(`[db:reset:dev] Cleaned ${n} old item(s) from .dev/public-media.`);
  }

  // 3. Reapply all repository SQL migrations from scratch
  const applied = await runMigrations(config);
  console.log(`[db:reset:dev] Applied ${applied.length} migration(s): ${applied.join(', ')}`);

  // 4. Populate realistic idempotent dev seed data
  await runSeed(config);

  // 5. Verify key row counts and strict financial conservation invariant (checkPaise === 0)
  const verifyConn = await mysql.createConnection({
    host: config.DB_HOST,
    port: config.DB_PORT,
    user: config.DB_USER,
    password: config.DB_PASSWORD,
    database: config.DB_NAME,
    timezone: 'Z',
    allowPublicKeyRetrieval: true,
  });

  try {
    const [countsRows] = await verifyConn.query<RowDataPacket[]>(
      `SELECT
         (SELECT COUNT(*) FROM users) AS users_cnt,
         (SELECT COUNT(*) FROM merchants) AS merchants_cnt,
         (SELECT COUNT(*) FROM merchant_locations) AS locations_cnt,
         (SELECT COUNT(*) FROM products) AS products_cnt,
         (SELECT COUNT(*) FROM food_listings) AS listings_cnt,
         (SELECT COUNT(*) FROM orders) AS orders_cnt,
         (SELECT COUNT(*) FROM merchant_payables) AS payables_cnt,
         (SELECT COUNT(*) FROM payout_batches) AS batches_cnt,
         (SELECT COUNT(*) FROM order_disputes) AS disputes_cnt,
         (SELECT COUNT(*) FROM support_tickets) AS tickets_cnt,
         (SELECT COUNT(*) FROM food_safety_incidents) AS incidents_cnt,
         (SELECT COUNT(*) FROM background_jobs) AS jobs_cnt`,
    );

    const [finOrderRows] = await verifyConn.query<RowDataPacket[]>(
      `SELECT
         COALESCE(SUM(o.amount_charged_paise), 0) AS gross_charged_paise,
         COALESCE(SUM(o.refunded_paise), 0) AS refunded_paise,
         COALESCE(SUM(
           CASE
             WHEN o.settlement_outcome = 'REFUNDED_FULL' THEN 0
             ELSE LEAST(
               o.reservation_fee_paise + o.reservation_fee_tax_paise,
               GREATEST(0, o.amount_charged_paise - o.refunded_paise)
             )
           END
         ), 0) AS platform_fee_retained_paise
       FROM orders o
       WHERE o.settlement_outcome IS NOT NULL
         AND EXISTS (
           SELECT 1 FROM payment_attempts pa
           WHERE pa.order_id = o.id
             AND pa.status IN ('CAPTURED', 'PARTIALLY_REFUNDED', 'REFUNDED')
         )`,
    );

    const [finPayableRows] = await verifyConn.query<RowDataPacket[]>(
      `SELECT COALESCE(SUM(mp.amount_paise), 0) AS merchant_share_paise
       FROM merchant_payables mp
       JOIN orders o ON o.id = mp.order_id
       WHERE o.settlement_outcome IS NOT NULL
         AND mp.status IN ('PENDING_HOLD', 'ELIGIBLE', 'HELD_DISPUTE', 'BATCHED', 'PAID')`,
    );

    const gross = Number(finOrderRows[0]?.gross_charged_paise ?? 0);
    const refunded = Number(finOrderRows[0]?.refunded_paise ?? 0);
    const feeRetained = Number(finOrderRows[0]?.platform_fee_retained_paise ?? 0);
    const merchantShare = Number(finPayableRows[0]?.merchant_share_paise ?? 0);
    const checkPaise = gross - refunded - feeRetained - merchantShare;

    const c: Record<string, number | string> = (countsRows[0] as Record<string, number | string> | undefined) ?? {};
    console.log(
      `[db:reset:dev] Summary: users=${c.users_cnt}, merchants=${c.merchants_cnt}, locations=${c.locations_cnt}, products=${c.products_cnt}, listings=${c.listings_cnt}, orders=${c.orders_cnt}, payables=${c.payables_cnt}, batches=${c.batches_cnt}, disputes=${c.disputes_cnt}, tickets=${c.tickets_cnt}, incidents=${c.incidents_cnt}, jobs=${c.jobs_cnt}`,
    );
    console.log(
      `[db:reset:dev] Finance invariant check: gross=${gross} - refunded=${refunded} - fee=${feeRetained} - merchantShare=${merchantShare} => checkPaise=${checkPaise}`,
    );

    if (checkPaise !== 0) {
      throw new Error(`Finance conservation invariant violated! checkPaise=${checkPaise}`);
    }
    console.log('[db:reset:dev] Complete development database reset and seeding succeeded cleanly.');
  } finally {
    await verifyConn.end();
  }
}

main().catch((err) => {
  console.error('[db:reset:dev] Failed:', err);
  process.exit(1);
});
