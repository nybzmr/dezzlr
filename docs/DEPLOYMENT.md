# Dezzlr Production Deployment Guide

---

## 1. Environment Configuration

Copy [`.env.example`](../.env.example) and supply production secrets before starting the API. Schema validation in [`apps/api/src/config/env.ts`](../apps/api/src/config/env.ts) fails fast in `NODE_ENV=production` if placeholder or insecure values are present:

| Variable | Production Requirement |
| --- | --- |
| `NODE_ENV` | `production` (`COOKIE_SECURE=true`, `TRUST_PROXY=true` behind TLS reverse proxy) |
| `DB_*` | MySQL 8.4 host, port, user, password, database name (`DB_SSL_MODE=required` for managed cloud DBs) |
| `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` | Distinct random secrets, 32+ characters each |
| `QR_SIGNING_SECRET` / `DOCUMENT_SIGNING_SECRET` / `CHECKOUT_TOKEN_SECRET` | Distinct random secrets, 32+ characters each |
| `PAYOUT_DATA_KEY` | Base64-encoded 32-byte key for AES-256-GCM encryption of merchant bank account numbers |
| `PAYMENT_PROVIDER` | `razorpay` (`simulated_razorpay` is rejected at startup in production) with `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` |
| `SMS_PROVIDER` | `msg91` (`console` is rejected in production) with `SMS_AUTH_KEY`, `SMS_TEMPLATE_ID`, `SMS_SENDER_ID`, and optional `OTP_HMAC_SECRET` |
| `GOOGLE_AUTH_MODE` / `GOOGLE_CLIENT_ID` | `GOOGLE_AUTH_MODE=simulated` is rejected in production; set `GOOGLE_CLIENT_ID` (and optional `GOOGLE_IOS_CLIENT_ID`, `GOOGLE_ANDROID_CLIENT_ID`) |
| `CORS_ORIGINS` | Comma-separated origin allowlist for `customer-web`, `merchant`, and `admin` HTTPS domains (wildcard `*` rejected in production) |
| `METRICS_TOKEN` | Recommended header token (`X-Metrics-Token`) protecting `/api/v1/metrics` and `/api/v1/ready` |

---

## 2. Build & Database Migration Sequence

```bash
npm ci
npm run build
npm run db:migrate --workspace=@dezzlr/api
```

- Forward-only SQL migrations (`001` through `009`) execute idempotently in lexicographical order and record applied filenames (`id`, `applied_at`) in `schema_migrations`.
- Never execute `db:seed` in production (`runSeed` aborts when `NODE_ENV=production`).

---

## 3. Process & Surface Topology

- **API + Job Worker (`apps/api`)**:
  - Run replicated or single NestJS 11 processes (`node apps/api/dist/main.js`).
  - Keep `JOB_WORKER_ENABLED=true` so MySQL `FOR UPDATE SKIP LOCKED` jobs process `EXPIRE_RESERVATION`, `AUTO_REFUND`, `NOTIFY_USER`, `RECONCILE_PAYMENT`, `RECONCILE_GATEWAY`, `PICKUP_REMINDER`, `DETECT_NO_SHOWS`, `SELLER_DECISION_REMINDER`, `SELLER_DECISION_TIMEOUT`, and `PAYOUT_ELIGIBILITY`.
  - Point Razorpay webhooks to `POST https://<api-domain>/api/v1/payments/webhooks/razorpay`.
- **Static Web Frontends (`apps/customer-web`, `apps/merchant`, `apps/admin`)**:
  - Serve `apps/*/dist/` behind CDN/Nginx with `/api/*` proxied to `apps/api` and SPA history fallback (`try_files $uri /index.html`).
  - Note that developer quick-login buttons in the Merchant and Admin portals are gated behind `import.meta.env.DEV` and excluded from production `vite build` bundles.
- **Mobile App (`apps/customer-mobile`)**:
  - Built and submitted via Expo EAS (see [MOBILE_BUILD.md](MOBILE_BUILD.md)).
