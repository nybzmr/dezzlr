import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

const candidateEnvPaths = [
  path.resolve(process.cwd(), '.env'),
  path.resolve(process.cwd(), '../../.env'),
  path.resolve(__dirname, '../../../../.env'),
];

for (const envPath of candidateEnvPaths) {
  if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath, override: false });
    break;
  }
}

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  API_PREFIX: z.string().default('api/v1'),
  CORS_ORIGINS: z
    .string()
    .default('http://localhost:5173,http://localhost:5174,http://localhost:5175'),

  DB_HOST: z.string().default('127.0.0.1'),
  DB_PORT: z.coerce.number().int().min(1).max(65535).default(3307),
  DB_USER: z.string().default('dezzlr'),
  DB_PASSWORD: z.string().default('dezzlr_dev_password'),
  DB_NAME: z.string().default('dezzlr'),
  DB_POOL_SIZE: z.coerce.number().int().min(2).max(200).default(20),

  JWT_ACCESS_SECRET: z
    .string()
    .min(24)
    .default('dev-only-access-secret-change-in-production-min-32-chars'),
  JWT_REFRESH_SECRET: z
    .string()
    .min(24)
    .default('dev-only-refresh-secret-change-in-production-min-32-chars'),
  JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().min(60).default(900),
  JWT_REFRESH_TTL_SECONDS: z.coerce.number().int().min(300).default(604800),

  QR_SIGNING_SECRET: z
    .string()
    .min(24)
    .default('dev-only-qr-hmac-secret-change-in-production-min-32-chars'),
  QR_EARLY_PICKUP_MINUTES: z.coerce.number().int().min(0).max(120).default(15),
  QR_LATE_GRACE_MINUTES: z.coerce.number().int().min(0).max(180).default(30),

  RESERVATION_TTL_SECONDS: z.coerce.number().int().min(5).max(3600).default(300),
  RESERVATION_EXPIRY_GRACE_SECONDS: z.coerce.number().int().min(0).max(120).default(10),

  JOB_WORKER_ENABLED: z
    .string()
    .transform((v) => v === 'true' || v === '1')
    .default('true'),
  JOB_POLL_INTERVAL_MS: z.coerce.number().int().min(100).max(60000).default(2000),
  JOB_LEASE_TIMEOUT_SECONDS: z.coerce.number().int().min(10).max(600).default(60),

  PAYMENT_PROVIDER: z
    .enum(['simulated_razorpay', 'razorpay'])
    .default('simulated_razorpay'),
  RAZORPAY_KEY_ID: z.string().default('rzp_test_simulated_key'),
  RAZORPAY_KEY_SECRET: z
    .string()
    .min(12)
    .default('rzp_test_simulated_secret_change_me'),
  RAZORPAY_WEBHOOK_SECRET: z
    .string()
    .min(12)
    .default('whsec_simulated_razorpay_secret_change_me'),

  PLATFORM_COMMISSION_BPS: z.coerce.number().int().min(0).max(5000).default(1500),
});

export type AppConfig = z.infer<typeof envSchema>;

let cachedConfig: AppConfig | null = null;

export function getAppConfig(forceReload = false): AppConfig {
  if (!cachedConfig || forceReload) {
    cachedConfig = envSchema.parse(process.env);
  }
  return cachedConfig;
}
