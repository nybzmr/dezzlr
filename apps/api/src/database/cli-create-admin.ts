import crypto from 'node:crypto';
import mysql, { Connection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { hashPassword } from '../common/crypto';
import '../config/env';

export interface CreateAdminInput {
  email: string;
  password: string;
  fullName: string;
  phone?: string | null;
}

export interface CreatedAdminResult {
  userId: string;
  email: string;
  fullName: string;
  phone: string | null;
}

export type AdminDbConnection = Pick<
  Connection,
  'query' | 'execute' | 'beginTransaction' | 'commit' | 'rollback'
>;

export class AdminAlreadyExistsError extends Error {
  constructor(email: string) {
    super(`Admin bootstrap aborted: a user with email "${email}" already exists.`);
    this.name = 'AdminAlreadyExistsError';
  }
}

const createAdminInputSchema = z.object({
  email: z
    .string({ required_error: 'ADMIN_EMAIL is required' })
    .trim()
    .email('ADMIN_EMAIL must be a valid email address')
    .max(190, 'ADMIN_EMAIL must be at most 190 characters')
    .transform((v) => v.toLowerCase()),
  password: z
    .string({ required_error: 'ADMIN_PASSWORD is required' })
    .min(12, 'ADMIN_PASSWORD must be at least 12 characters'),
  fullName: z
    .string({ required_error: 'ADMIN_FULL_NAME is required' })
    .trim()
    .min(1, 'ADMIN_FULL_NAME is required')
    .max(120, 'ADMIN_FULL_NAME must be at most 120 characters'),
  phone: z
    .string()
    .trim()
    .max(30, 'ADMIN_PHONE must be at most 30 characters')
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null)),
});

const dbEnvSchema = z.object({
  DB_HOST: z.string().default('127.0.0.1'),
  DB_PORT: z.coerce.number().int().min(1).max(65535).default(3307),
  DB_USER: z.string().default('dezzlr'),
  DB_PASSWORD: z.string().default('dezzlr_dev_password'),
  DB_NAME: z.string().default('dezzlr'),
  DB_SSL_MODE: z.enum(['disabled', 'preferred', 'required']).default('disabled'),
});

export function parseAdminInputFromEnv(
  env: Record<string, string | undefined> = process.env,
): CreateAdminInput {
  const result = createAdminInputSchema.safeParse({
    email: env.ADMIN_EMAIL,
    password: env.ADMIN_PASSWORD,
    fullName: env.ADMIN_FULL_NAME,
    phone: env.ADMIN_PHONE,
  });
  if (!result.success) {
    const details = result.error.issues.map((i) => i.message).join('; ');
    throw new Error(`Invalid admin bootstrap input: ${details}`);
  }
  return result.data;
}

export async function createAdminUser(
  conn: AdminDbConnection,
  input: CreateAdminInput,
): Promise<CreatedAdminResult> {
  const parsedResult = createAdminInputSchema.safeParse(input);
  if (!parsedResult.success) {
    const details = parsedResult.error.issues.map((i) => i.message).join('; ');
    throw new Error(`Invalid admin bootstrap input: ${details}`);
  }
  const { email, password, fullName, phone } = parsedResult.data;

  await conn.beginTransaction();
  try {
    const [existing] = await conn.query<RowDataPacket[]>(
      'SELECT id FROM users WHERE email = ? LIMIT 1',
      [email],
    );
    if (existing.length > 0) {
      throw new AdminAlreadyExistsError(email);
    }

    const userId = crypto.randomUUID();
    const passwordHash = hashPassword(password);
    const phoneVerifiedAt = phone ? new Date() : null;

    await conn.execute<ResultSetHeader>(
      `INSERT INTO users (id, email, phone, phone_verified_at, password_hash, full_name, role, status, preferred_locale)
       VALUES (?, ?, ?, ?, ?, ?, 'ADMIN', 'ACTIVE', 'en')`,
      [userId, email, phone, phoneVerifiedAt, passwordHash, fullName],
    );

    await conn.execute<ResultSetHeader>(
      `INSERT INTO audit_logs (id, actor_user_id, actor_role, action, entity_type, entity_id, after_json, request_id)
       VALUES (?, NULL, 'SYSTEM', 'ADMIN_BOOTSTRAPPED', 'user', ?, ?, 'cli-create-admin')`,
      [
        crypto.randomUUID(),
        userId,
        JSON.stringify({ email, fullName, phone, role: 'ADMIN' }),
      ],
    );

    await conn.commit();
    return { userId, email, fullName, phone };
  } catch (err) {
    try {
      await conn.rollback();
    } catch {
      // Ignore rollback errors when connection already dropped
    }
    if (
      err &&
      typeof err === 'object' &&
      'code' in err &&
      (err as { code?: string }).code === 'ER_DUP_ENTRY'
    ) {
      throw new AdminAlreadyExistsError(email);
    }
    throw err;
  }
}

async function main(): Promise<void> {
  const dbCfg = dbEnvSchema.parse(process.env);
  const input = parseAdminInputFromEnv(process.env);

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
    const created = await createAdminUser(conn, input);
    console.log(`Created ADMIN user ${created.email} (id=${created.userId}).`);
  } finally {
    await conn.end();
  }
}

if (require.main === module) {
  main().catch((err) => {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`Admin bootstrap failed: ${message}`);
    process.exit(1);
  });
}
