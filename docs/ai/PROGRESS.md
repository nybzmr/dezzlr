# Progress ledger

## Phase 0: Launch plumbing and hygiene
- New tables/columns: none.
- New endpoints: none (guarded `GET /metrics` and `GET /ready` with `X-Metrics-Token` when `METRICS_TOKEN` is set; `GET /health` remains open).
- New env vars: `METRICS_TOKEN` (optional string in `apps/api/src/config/env.ts` and `.env.example`), `RUN_MIGRATIONS_ON_START` (`apps/api/Dockerfile`, default `true`), `ADMIN_EMAIL`/`ADMIN_PASSWORD`/`ADMIN_FULL_NAME`/`ADMIN_PHONE` (CLI-only).
- New helpers/scripts: `createAdminUser`, `parseAdminInputFromEnv`, `AdminAlreadyExistsError` in `apps/api/src/database/cli-create-admin.ts`; `db:create-admin` script in `apps/api/package.json`.
- Config/infra: `RateLimitMiddleware` exempts paths containing `/payments/webhooks`; `apps/api/Dockerfile` uses `npm ci` + non-root `node` user; added `.dockerignore` and `.github/workflows/ci.yml`.
- Deviations: `cli-create-admin.ts` validates DB env vars directly after loading `.env` (rather than full `getAppConfig`) so `NODE_ENV=production` works without unrelated API secrets; `ADMIN_PHONE` is optional (`null` when omitted).
