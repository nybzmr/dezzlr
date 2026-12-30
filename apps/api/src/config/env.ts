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

const PLACEHOLDER_TOKENS = [
  'dev-only-',
  'prod-override-',
  'change-in-production',
  'change_me',
  'simulated',
  'dezzlr_dev_password',
  'placeholder',
];

const DEV_DEFAULT_PAYOUT_DATA_KEY = Buffer.from(
  'dev-only-payout-key-change-prod!',
  'utf8',
).toString('base64');

function isValidBase64Key32(val: string): boolean {
  const trimmed = val.trim();
  if (!trimmed || !/^[A-Za-z0-9+/=]+$/.test(trimmed)) return false;
  return Buffer.from(trimmed, 'base64').length === 32;
}

function looksLikePlaceholder(val: string): boolean {
  const lower = val.toLowerCase();
  return PLACEHOLDER_TOKENS.some((tok) => lower.includes(tok));
}

const boolString = (defaultVal: 'true' | 'false') =>
  z
    .union([z.boolean(), z.string()])
    .default(defaultVal)
    .transform((v) => v === true || v === 'true' || v === '1');

const envSchema = z
  .object({
    NODE_ENV: z
      .enum(['development', 'test', 'staging', 'production'])
      .default('development'),
    ADMIN_TOTP_USER_ID: z.string().optional(),
    ADMIN_TOTP_SECRET: z.string().regex(/^(?:[A-Z2-7]{32})?$/).optional(),
    API_HOST: z.string().default('0.0.0.0'),
    API_PORT: z.coerce.number().int().min(1).max(65535).default(3001),
    API_PREFIX: z.string().default('api/v1'),
    TRUST_PROXY: boolString('false'),
    CORS_ORIGINS: z
      .string()
      .default('http://localhost:5173,http://localhost:5174,http://localhost:5175'),

    DB_HOST: z.string().default('127.0.0.1'),
    DB_PORT: z.coerce.number().int().min(1).max(65535).default(3307),
    DB_USER: z.string().default('dezzlr'),
    DB_PASSWORD: z.string().default('dezzlr_dev_password'),
    DB_NAME: z.string().default('dezzlr'),
    DB_POOL_SIZE: z.coerce.number().int().min(2).max(200).default(20),
    DB_SSL_MODE: z.enum(['disabled', 'preferred', 'required']).default('disabled'),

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
    COOKIE_SECURE: boolString('false'),

    QR_SIGNING_SECRET: z
      .string()
      .min(24)
      .default('dev-only-qr-hmac-secret-change-in-production-min-32-chars'),
    QR_EARLY_PICKUP_MINUTES: z.coerce.number().int().min(0).max(120).default(15),
    QR_LATE_GRACE_MINUTES: z.coerce.number().int().min(0).max(180).default(30),

    PRIVATE_UPLOAD_DIR: z.string().default('.dev/private-uploads'),
    DOCUMENT_SIGNING_SECRET: z
      .string()
      .min(24)
      .default('dev-only-doc-signing-secret-change-in-production'),
    CHECKOUT_TOKEN_SECRET: z
      .string()
      .min(24)
      .default('dev-only-checkout-token-secret-change-in-production-32c'),
    MAX_UPLOAD_BYTES: z.coerce.number().int().min(10240).max(20_971_520).default(5_242_880),

    RESERVATION_TTL_SECONDS: z.coerce.number().int().min(5).max(3600).default(600),
    RESERVATION_EXPIRY_GRACE_SECONDS: z.coerce.number().int().min(0).max(120).default(10),

    JOB_WORKER_ENABLED: boolString('true'),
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

    DEFAULT_CITY: z.string().default('Lakhimpur'),
    DEFAULT_STATE: z.string().default('Uttar Pradesh'),
    DEFAULT_LAT: z.coerce.number().min(-90).max(90).default(27.9462),
    DEFAULT_LNG: z.coerce.number().min(-180).max(180).default(80.7787),
    DEFAULT_RADIUS_KM: z.coerce.number().min(1).max(50).default(8),

    EXPO_PUSH_ENDPOINT: z
      .string()
      .url()
      .default('https://exp.host/--/api/v2/push/send'),
    PUSH_DELIVERY_ENABLED: boolString('true'),

    RATE_LIMIT_AUTH_PER_MIN: z.coerce.number().int().min(3).max(500).default(15),
    RATE_LIMIT_PAYMENT_PER_MIN: z.coerce.number().int().min(5).max(500).default(30),
    RATE_LIMIT_QR_PER_MIN: z.coerce.number().int().min(5).max(500).default(40),
    RATE_LIMIT_GLOBAL_PER_MIN: z.coerce.number().int().min(20).max(5000).default(180),
    RATE_LIMIT_USER_CHECKOUT_PER_MIN: z.coerce.number().int().min(1).max(500).default(10),

    SMS_PROVIDER: z.enum(['console', 'msg91', 'disabled']).default('console'),
    SMS_ALERT_WEBHOOK_URL: z.string().trim().optional(),
    SMS_AUTH_KEY: z
      .string()
      .optional()
      .transform((v) => (v && v.trim().length > 0 ? v.trim() : undefined)),
    SMS_TEMPLATE_ID: z
      .string()
      .optional()
      .transform((v) => (v && v.trim().length > 0 ? v.trim() : undefined)),
    SMS_SENDER_ID: z
      .string()
      .optional()
      .transform((v) => (v && v.trim().length > 0 ? v.trim() : undefined)),
    OTP_HMAC_SECRET: z
      .string()
      .optional()
      .transform((v) => (v && v.trim().length > 0 ? v.trim() : undefined)),

    METRICS_TOKEN: z
      .string()
      .optional()
      .transform((v) => (v && v.trim().length > 0 ? v : undefined)),

    PAYOUT_DATA_KEY: z
      .string()
      .default(DEV_DEFAULT_PAYOUT_DATA_KEY)
      .refine(isValidBase64Key32, {
        message: 'PAYOUT_DATA_KEY must be base64 encoding of 32 bytes',
      }),

    GOOGLE_CLIENT_ID: z
      .string()
      .optional()
      .transform((v) => (v && v.trim().length > 0 ? v.trim() : undefined)),
    GOOGLE_IOS_CLIENT_ID: z
      .string()
      .optional()
      .transform((v) => (v && v.trim().length > 0 ? v.trim() : undefined)),
    GOOGLE_ANDROID_CLIENT_ID: z
      .string()
      .optional()
      .transform((v) => (v && v.trim().length > 0 ? v.trim() : undefined)),
    GOOGLE_AUTH_MODE: z.enum(['auto', 'google', 'simulated']).default('auto'),

    EMAIL_PROVIDER: z
      .enum(['auto', 'console', 'resend', 'smtp', 'disabled'])
      .default('auto'),
    EMAIL_FROM: z.string().trim().min(3).default('Dezzlr <no-reply@dezzlr.local>'),
    RESEND_API_KEY: z
      .string()
      .optional()
      .transform((v) => (v && v.trim().length > 0 ? v.trim() : undefined)),
    SMTP_HOST: z
      .string()
      .optional()
      .transform((v) => (v && v.trim().length > 0 ? v.trim() : undefined)),
    SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
    SMTP_USER: z
      .string()
      .optional()
      .transform((v) => (v && v.trim().length > 0 ? v.trim() : undefined)),
    SMTP_PASS: z
      .string()
      .optional()
      .transform((v) => (v && v.trim().length > 0 ? v.trim() : undefined)),
    SMTP_SECURE: boolString('false'),
  })
  .superRefine((cfg, ctx) => {
    // Public staging keeps production cookie, auth and secret checks.
    const stagingDb = cfg.DB_NAME === 'dezzlr_staging';
    const stagingOrigins = [
      'https://staging.dezzlr.com',
      'https://staging-merchant.dezzlr.com',
      'https://staging-admin.dezzlr.com',
    ];
    const stagingHost = stagingOrigins.some((origin) => cfg.CORS_ORIGINS.includes(origin));
    const publicStaging = cfg.NODE_ENV === 'production' && stagingDb && cfg.CORS_ORIGINS === stagingOrigins.join(',');
    if ((cfg.NODE_ENV === 'production' && stagingDb) || stagingHost || cfg.SMS_PROVIDER === 'disabled') {
      const reject = (key: keyof typeof cfg) =>
        ctx.addIssue({ code: 'custom', path: [key], message: `${key} is unsafe for public staging` });
      if (!publicStaging) reject('DB_NAME');
      if (!/^rzp_test_[a-zA-Z0-9]+$/.test(cfg.RAZORPAY_KEY_ID)) reject('RAZORPAY_KEY_ID');
      if (cfg.SMS_PROVIDER !== 'disabled') reject('SMS_PROVIDER');
      for (const key of ['SMS_AUTH_KEY', 'SMS_TEMPLATE_ID', 'SMS_SENDER_ID', 'SMS_ALERT_WEBHOOK_URL'] as const) {
        if (cfg[key]) reject(key);
      }
      if (cfg.PUSH_DELIVERY_ENABLED) reject('PUSH_DELIVERY_ENABLED');
      if (cfg.EMAIL_PROVIDER !== 'disabled') reject('EMAIL_PROVIDER');
    }
    if (cfg.NODE_ENV === 'production') {
      const secretFields: Array<[keyof typeof cfg, string]> = [
        ['JWT_ACCESS_SECRET', cfg.JWT_ACCESS_SECRET],
        ['JWT_REFRESH_SECRET', cfg.JWT_REFRESH_SECRET],
        ['QR_SIGNING_SECRET', cfg.QR_SIGNING_SECRET],
        ['DOCUMENT_SIGNING_SECRET', cfg.DOCUMENT_SIGNING_SECRET],
        ['CHECKOUT_TOKEN_SECRET', cfg.CHECKOUT_TOKEN_SECRET],
        ['DB_PASSWORD', cfg.DB_PASSWORD],
      ];
      for (const [key, val] of secretFields) {
        if (looksLikePlaceholder(val) || (key !== 'DB_PASSWORD' && val.length < 32)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [key],
            message: `${key} must be a strong non-placeholder secret (>= 32 chars) in production`,
          });
        }
      }

      if (cfg.PAYMENT_PROVIDER === 'simulated_razorpay') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['PAYMENT_PROVIDER'],
          message: 'PAYMENT_PROVIDER=simulated_razorpay is strictly forbidden in production',
        });
      }
      if (
        looksLikePlaceholder(cfg.RAZORPAY_KEY_ID) ||
        looksLikePlaceholder(cfg.RAZORPAY_KEY_SECRET) ||
        looksLikePlaceholder(cfg.RAZORPAY_WEBHOOK_SECRET)
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['RAZORPAY_KEY_ID'],
          message: 'Configure environment-specific Razorpay credentials',
        });
      }
      if (cfg.PAYOUT_DATA_KEY === DEV_DEFAULT_PAYOUT_DATA_KEY) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['PAYOUT_DATA_KEY'],
          message: 'PAYOUT_DATA_KEY (base64 of 32 random bytes) must be set in production',
        });
      }
      if (cfg.CORS_ORIGINS.trim() === '*') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['CORS_ORIGINS'],
          message: 'Wildcard CORS_ORIGINS=* is forbidden in production',
        });
      }
      if (cfg.SMS_PROVIDER === 'console') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['SMS_PROVIDER'],
          message: 'SMS_PROVIDER=console is forbidden in production; configure SMS_PROVIDER=msg91',
        });
      }
      if (!publicStaging && (!cfg.SMS_AUTH_KEY || looksLikePlaceholder(cfg.SMS_AUTH_KEY))) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['SMS_AUTH_KEY'],
          message: 'SMS_AUTH_KEY must be configured in production',
        });
      }
      if (!publicStaging && (!cfg.SMS_TEMPLATE_ID || looksLikePlaceholder(cfg.SMS_TEMPLATE_ID))) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['SMS_TEMPLATE_ID'],
          message: 'SMS_TEMPLATE_ID must be configured in production',
        });
      }
      if (!publicStaging && (!cfg.SMS_SENDER_ID || looksLikePlaceholder(cfg.SMS_SENDER_ID))) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['SMS_SENDER_ID'],
          message: 'SMS_SENDER_ID must be configured in production',
        });
      }
      if (
        cfg.OTP_HMAC_SECRET &&
        (looksLikePlaceholder(cfg.OTP_HMAC_SECRET) || cfg.OTP_HMAC_SECRET.length < 32)
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['OTP_HMAC_SECRET'],
          message: 'OTP_HMAC_SECRET must be a strong non-placeholder secret (>= 32 chars) in production',
        });
      }
      if (cfg.GOOGLE_AUTH_MODE === 'simulated') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['GOOGLE_AUTH_MODE'],
          message: 'GOOGLE_AUTH_MODE=simulated is forbidden in production',
        });
      }
      if (cfg.EMAIL_PROVIDER === 'console') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['EMAIL_PROVIDER'],
          message: 'EMAIL_PROVIDER=console is forbidden in production',
        });
      }
    }

    if (cfg.EMAIL_PROVIDER === 'resend' && !cfg.RESEND_API_KEY) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['RESEND_API_KEY'],
        message: 'RESEND_API_KEY is required when EMAIL_PROVIDER=resend',
      });
    }
    if (cfg.EMAIL_PROVIDER === 'smtp') {
      if (!cfg.SMTP_HOST || !cfg.SMTP_USER || !cfg.SMTP_PASS) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['SMTP_HOST'],
          message: 'SMTP_HOST, SMTP_USER, and SMTP_PASS are required when EMAIL_PROVIDER=smtp',
        });
      }
    }

    if (cfg.SMS_PROVIDER === 'msg91' && cfg.NODE_ENV !== 'production') {
      if (!cfg.SMS_AUTH_KEY) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['SMS_AUTH_KEY'],
          message: 'SMS_AUTH_KEY is required when SMS_PROVIDER=msg91',
        });
      }
      if (!cfg.SMS_TEMPLATE_ID) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['SMS_TEMPLATE_ID'],
          message: 'SMS_TEMPLATE_ID is required when SMS_PROVIDER=msg91',
        });
      }
      if (!cfg.SMS_SENDER_ID) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['SMS_SENDER_ID'],
          message: 'SMS_SENDER_ID is required when SMS_PROVIDER=msg91',
        });
      }
    }
  });

export type AppConfig = z.infer<typeof envSchema>;

let cachedConfig: AppConfig | null = null;

export function getAppConfig(forceReload = false): AppConfig {
  if (!cachedConfig || forceReload) {
    cachedConfig = envSchema.parse(process.env);
  }
  return cachedConfig;
}

export function validateEnvObject(env: Record<string, string | undefined>): AppConfig {
  return envSchema.parse(env);
}
