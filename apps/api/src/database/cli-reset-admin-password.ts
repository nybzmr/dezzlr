import crypto from 'node:crypto';
import mysql, { Connection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { hashPassword } from '../common/crypto';
import '../config/env';

export interface ResetAdminPasswordInput {
  email: string;
  newPassword: string;
}

export type AdminResetDbConnection = Pick<
  Connection,
  'query' | 'execute' | 'beginTransaction' | 'commit' | 'rollback'
>;

const resetAdminInputSchema = z.object({
  email: z
    .string({ required_error: 'ADMIN_EMAIL is required' })
    .trim()
    .email('ADMIN_EMAIL must be a valid email address')
    .max(190)
    .transform((v) => v.toLowerCase()),
  newPassword: z
    .string({ required_error: 'ADMIN_NEW_PASSWORD is required' })
    .min(12, 'ADMIN_NEW_PASSWORD must be at least 12 characters')
    .max(128),
});

const dbEnvSchema = z.object({
  DB_HOST: z.string().default('127.0.0.1'),
  DB_PORT: z.coerce.number().int().min(1).max(65535).default(3307),
  DB_USER: z.string().default('dezzlr'),
  DB_PASSWORD: z.string().default('dezzlr_dev_password'),
  DB_NAME: z.string().default('dezzlr'),
  DB_SSL_MODE: z.enum(['disabled', 'preferred', 'required']).default('disabled'),
});

export function parseResetAdminInputFromEnv(
  env: Record<string, string | undefined> = process.env,
): ResetAdminPasswordInput {
  const result = resetAdminInputSchema.safeParse({
    email: env.ADMIN_EMAIL,
    newPassword: env.ADMIN_NEW_PASSWORD ?? env.ADMIN_PASSWORD,
  });
  if (!result.success) {
    const details = result.error.issues.map((i) => i.message).join('; ');
    throw new Error(`Invalid admin password reset input: ${details}`);
  }
  return result.data;
}

export async function resetAdminPassword(
  conn: AdminResetDbConnection,
  input: ResetAdminPasswordInput,
): Promise<{ userId: string; email: string }> {
  const parsed = resetAdminInputSchema.safeParse(input);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => i.message).join('; ');
    throw new Error(`Invalid admin password reset input: ${details}`);
  }
  const { email, newPassword } = parsed.data;

  await conn.beginTransaction();
  try {
    const [rows] = await conn.query<RowDataPacket[]>(
      "SELECT id, role, status FROM users WHERE LOWER(email) = ? AND role = 'ADMIN' LIMIT 1 FOR UPDATE",
      [email],
    );
    const admin = rows[0];
    if (!admin) {
      throw new Error(`No ADMIN user found with email "${email}".`);
    }

    const userId = String(admin.id);
    const passwordHash = hashPassword(newPassword);

    await conn.execute<ResultSetHeader>(
      'UPDATE users SET password_hash = ?, has_password_set = 1, password_updated_at = NOW(3) WHERE id = ?',
      [passwordHash, userId],
    );
    await conn.execute<ResultSetHeader>(
      'UPDATE refresh_tokens SET revoked_at = NOW(3) WHERE user_id = ? AND revoked_at IS NULL',
      [userId],
    );
    await conn.execute<ResultSetHeader>(
      `INSERT INTO audit_logs (id, actor_user_id, actor_role, action, entity_type, entity_id, after_json, request_id)
       VALUES (?, NULL, 'SYSTEM', 'ADMIN_PASSWORD_RESET_CLI', 'user', ?, ?, 'cli-reset-admin-password')`,
      [crypto.randomUUID(), userId, JSON.stringify({ email })],
    );

    await conn.commit();
    return { userId, email };
  } catch (err) {
    try {
      await conn.rollback();
    } catch {
      // Ignore rollback errors if connection dropped
    }
    throw err;
  }
}

async function main(): Promise<void> {
  const dbCfg = dbEnvSchema.parse(process.env);
  const input = parseResetAdminInputFromEnv(process.env);

  const conn = await mysql.createConnection({
    host: dbCfg.DB_HOST,
    port: dbCfg.DB_PORT,
    user: dbCfg.DB_USER,
    password: dbCfg.DB_PASSWORD,
    database: dbCfg.DB_NAME,
    timezone: 'Z',
    allowPublicKeyRetrieval: true,
    ssl:
      dbCfg.DB_SSL_MODE === 'required'
        ? { rejectUnauthorized: true }
        : dbCfg.DB_SSL_MODE === 'preferred'
          ? { rejectUnauthorized: false }
          : undefined,
  });

  try {
    await conn.query("SET time_zone = '+00:00'");
    const res = await resetAdminPassword(conn, input);
    console.log(`Reset ADMIN password for ${res.email} (id=${res.userId}) and revoked active sessions.`);
  } finally {
    await conn.end();
  }
}

if (require.main === module) {
  main().catch((err) => {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`Admin password reset failed: ${message}`);
    process.exit(1);
  });
}
