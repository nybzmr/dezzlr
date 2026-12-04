import { Inject, Injectable, OnModuleDestroy, Optional } from '@nestjs/common';
import mysql, { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { AppConfig, getAppConfig } from '../config/env';

export type SqlExecutor = Pick<PoolConnection, 'query' | 'execute'>;

export const APP_CONFIG = Symbol('APP_CONFIG');

@Injectable()
export class DatabaseService implements OnModuleDestroy {
  private readonly pool: Pool;

  constructor(@Optional() @Inject(APP_CONFIG) config?: AppConfig) {
    const cfg = config ?? getAppConfig();
    this.pool = mysql.createPool({
      host: cfg.DB_HOST,
      port: cfg.DB_PORT,
      user: cfg.DB_USER,
      password: cfg.DB_PASSWORD,
      database: cfg.DB_NAME,
      waitForConnections: true,
      connectionLimit: cfg.DB_POOL_SIZE,
      queueLimit: 0,
      timezone: 'Z',
      dateStrings: false,
      multipleStatements: false,
      allowPublicKeyRetrieval: true,
      ssl:
        cfg.DB_SSL_MODE === 'required'
          ? { rejectUnauthorized: true }
          : cfg.DB_SSL_MODE === 'preferred'
            ? { rejectUnauthorized: false }
            : undefined,
    });
    this.pool.on('connection', (connection) => {
      connection.query("SET time_zone = '+00:00'");
    });
  }

  getPool(): Pool {
    return this.pool;
  }

  async query<T extends RowDataPacket[]>(
    sql: string,
    params: any[] = [],
  ): Promise<T> {
    const [rows] = await this.pool.query<T>(sql, params);
    return rows;
  }

  async execute(
    sql: string,
    params: any[] = [],
  ): Promise<ResultSetHeader> {
    const [res] = await this.pool.execute<ResultSetHeader>(sql, params);
    return res;
  }

  async withTransaction<T>(
    fn: (conn: PoolConnection) => Promise<T>,
  ): Promise<T> {
    const conn = await this.pool.getConnection();
    try {
      await conn.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
      await conn.beginTransaction();
      const result = await fn(conn);
      await conn.commit();
      return result;
    } catch (err) {
      try {
        await conn.rollback();
      } catch {
        // Ignore rollback failure when connection already dropped
      }
      throw err;
    } finally {
      conn.release();
    }
  }

  async ping(): Promise<boolean> {
    const [rows] = await this.pool.query<RowDataPacket[]>('SELECT 1 AS ok');
    return rows[0]?.ok === 1;
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }
}

/**
 * Helper to create a MySQL POINT(lng, lat) with SRID 4326 using explicit long-lat axis order.
 */
export function pointWkt(lng: number, lat: number): string {
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) {
    throw new Error('Invalid coordinates');
  }
  return `POINT(${lng} ${lat})`;
}
