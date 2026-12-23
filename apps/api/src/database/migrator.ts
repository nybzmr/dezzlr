import { databaseTls } from './database-tls';
import fs from 'node:fs';
import path from 'node:path';
import mysql, { RowDataPacket } from 'mysql2/promise';
import { AppConfig } from '../config/env';

export async function runMigrations(
  config: AppConfig,
  migrationsDir = path.resolve(__dirname, '../../migrations'),
): Promise<string[]> {
  const conn = await mysql.createConnection({
    host: config.DB_HOST,
    port: config.DB_PORT,
    user: config.DB_USER,
    password: config.DB_PASSWORD,
    database: config.DB_NAME,
    ssl: databaseTls(config.DB_SSL_MODE),
    multipleStatements: true,
    timezone: 'Z',
    allowPublicKeyRetrieval: true,
  });

  const applied: string[] = [];
  try {
    // MySQL releases the session lock on disconnect, including a crashed runner.
    const [lock] = await conn.query<RowDataPacket[]>(
      "SELECT GET_LOCK(SHA2(CONCAT('dezzlr:',DATABASE()),256), 90) AS acquired",
    );
    if (Number(lock[0]?.acquired) !== 1) throw new Error('Migration lock unavailable');
    await conn.query("SET time_zone = '+00:00'");
    await conn.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        id VARCHAR(120) PRIMARY KEY,
        applied_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
      ) ENGINE=InnoDB;
    `);

    await conn.query(`CREATE TABLE IF NOT EXISTS migration_in_progress (
      slot TINYINT PRIMARY KEY, filename VARCHAR(120) NOT NULL,
      started_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
    ) ENGINE=InnoDB`);
    const [dirty] = await conn.query<RowDataPacket[]>('SELECT filename FROM migration_in_progress');
    if (dirty.length) throw new Error(
      'Incomplete migration ' + dirty[0]!.filename + '. Stop writers and reconcile the schema before retry.',
    );
    const [existingRows] = await conn.query<RowDataPacket[]>(
      'SELECT id FROM schema_migrations',
    );
    const existing = new Set(existingRows.map((r) => String(r.id)));

    const files = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();

    for (const file of files) {
      if (existing.has(file)) continue;
      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      // Persist intent before any implicitly committed DDL. Never guess what survived.
      await conn.execute('INSERT INTO migration_in_progress (slot,filename) VALUES (1,?)',[file]);
      await conn.query(sql);
      await conn.beginTransaction();
      await conn.execute('INSERT INTO schema_migrations (id) VALUES (?)', [
        file,
      ]);
      await conn.execute('DELETE FROM migration_in_progress WHERE slot=1');
      await conn.commit();
      applied.push(file);
    }

    return applied;
  } finally {
    await conn.end();
  }
}
