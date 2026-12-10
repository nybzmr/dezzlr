# Production Deployment & Operations Guide

## 1. Topology Overview

Dezzlr deploys cleanly as a single stateless HTTP + worker API container paired with a managed/TLS MySQL 8.4 LTS primary + read/backup storage behind an HTTPS reverse proxy (Nginx / Caddy / Cloud Load Balancer).

```text
Internet (HTTPS :443)
  └── Reverse Proxy (TLS termination + strict security headers, sets TRUST_PROXY=true)
        ├── /api/v1/* , /docs, /health, /ready  -->  dezzlr-api (:3001)
        ├── merchant.dezzlr.in                  -->  apps/merchant static dist
        └── admin.dezzlr.in                     -->  apps/admin static dist
              (Customer traffic uses native apps/customer-mobile)
```

## 2. Production Docker Compose vs Development Compose

- **Development (`docker-compose.dev.yml`)**: Exposes local MySQL port (`3307`), allows `simulated_razorpay`, uses dev credentials.
- **Production (`docker-compose.yml`)**:
  - Does **NOT** publish MySQL port (`3306`) to the host network (accessible only on internal Docker network).
  - Requires **all secrets via environment variables** (`DB_PASSWORD`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `QR_SIGNING_SECRET`, `DOCUMENT_SIGNING_SECRET`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`) — no fallback placeholder defaults.
  - Enforces `NODE_ENV=production`, `PAYMENT_PROVIDER=razorpay`, explicit `CORS_ORIGINS`, `COOKIE_SECURE=true`, `TRUST_PROXY=true`, `API_HOST=0.0.0.0`, and persists private KYC documents on dedicated volume `/var/lib/dezzlr/private-uploads`.

Start production stack (after populating real `.env.prod` secrets):

```bash
docker compose --env-file .env.prod up -d --build
```

## 3. Fail-Closed Production Guards (`apps/api/src/config/env.ts`)

When `NODE_ENV=production`, startup aborts with Zod validation errors if any of the following hold:
- Any secret or DB password contains placeholder tokens (`change-me`, `dev-only`, `simulated`, `placeholder`) or is `< 32` characters.
- `PAYMENT_PROVIDER=simulated_razorpay`.
- `CORS_ORIGINS=*`.
- Missing live Razorpay key ID / key secret / webhook secret.

## 4. Database TLS, Migrations & Backup / Restore Drills

- Set `DB_SSL_MODE=REQUIRED` (or `VERIFY_IDENTITY` with CA bundle) when connecting to managed MySQL over non-localhost networks.
- Run forward-only SQL migrations before rolling API containers:
  ```bash
  node apps/api/dist/database/cli-migrate.js
  ```
  (Set `RUN_MIGRATIONS_ON_START=false` on the API container to skip running `cli-migrate.js` on container startup; it defaults to `true`.)
- Never run `cli-seed.js` in production (`runSeed` explicitly throws if `NODE_ENV === 'production'`).
- Bootstrap an initial `ADMIN` user (works when `NODE_ENV=production`; exits non-zero if the email already exists):
  ```bash
  ADMIN_EMAIL=admin@dezzlr.in \
  ADMIN_PASSWORD='replace-with-strong-12plus-char-password' \
  ADMIN_FULL_NAME='Dezzlr Ops Admin' \
  ADMIN_PHONE='+919800000001' \
  node apps/api/dist/database/cli-create-admin.js
  ```
  (In local development, run `npm run db:create-admin --workspace=@dezzlr/api`.)
- **Automated Backups**: Schedule `scripts/db-backup.sh` via cron/systemd every 6–24 hours writing encrypted off-host copies (`gzip -9` + `.sha256` checksum):
  ```bash
  BACKUP_DIR=/var/backups/dezzlr DB_HOST=mysql DB_PORT=3306 DB_PASSWORD=... bash scripts/db-backup.sh
  ```
- **Restore Drill**: Verify checksum & restore into a staging database monthly:
  ```bash
  DB_HOST=staging-mysql DB_PORT=3306 bash scripts/db-restore.sh /var/backups/dezzlr/dezzlr_YYYYMMDDTHHMMSSZ.sql.gz dezzlr_staging
  ```

## 5. Health Checks & Monitoring

- `GET /health`: Liveness check (`200 OK` if Nest process is responsive).
- `GET /ready`: Executes live `SELECT 1` probe against MySQL pool; configure orchestrator readiness probes here. When `METRICS_TOKEN` is set, requires header `X-Metrics-Token`.
- `GET /metrics`: Prometheus counters (`dezzlr_reservations_created_total`, `dezzlr_payments_captured_total`, `dezzlr_qr_collected_total`, `dezzlr_jobs_failed_total`, HTTP latency histogram). Alert immediately if `background_jobs` `DEAD_LETTER` count > 0 or `/ready` fails. When `METRICS_TOKEN` is set, requires header `X-Metrics-Token`.
