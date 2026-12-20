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
    await conn.query("SET time_zone = '+00:00'");
    await conn.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        id VARCHAR(120) PRIMARY KEY,
        applied_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
      ) ENGINE=InnoDB;
    `);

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
      await conn.query(sql);
      await conn.execute('INSERT INTO schema_migrations (id) VALUES (?)', [
        file,
      ]);
      applied.push(file);
    }

    return applied;
  } finally {
    await conn.end();
  }
}
