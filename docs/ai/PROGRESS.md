# Progress ledger

## Phase 0: Launch plumbing and hygiene
- New tables/columns: none.
- New endpoints: none (guarded `GET /metrics` and `GET /ready` with `X-Metrics-Token` when `METRICS_TOKEN` is set; `GET /health` remains open).
- New env vars: `METRICS_TOKEN` (optional string in `apps/api/src/config/env.ts` and `.env.example`), `RUN_MIGRATIONS_ON_START` (`apps/api/Dockerfile`, default `true`), `ADMIN_EMAIL`/`ADMIN_PASSWORD`/`ADMIN_FULL_NAME`/`ADMIN_PHONE` (CLI-only).
- New helpers/scripts: `createAdminUser`, `parseAdminInputFromEnv`, `AdminAlreadyExistsError` in `apps/api/src/database/cli-create-admin.ts`; `db:create-admin` script in `apps/api/package.json`.
- Config/infra: `RateLimitMiddleware` exempts paths containing `/payments/webhooks`; `apps/api/Dockerfile` uses `npm ci` + non-root `node` user; added `.dockerignore` and `.github/workflows/ci.yml`.
- Deviations: `cli-create-admin.ts` validates DB env vars directly after loading `.env` (rather than full `getAppConfig`) so `NODE_ENV=production` works without unrelated API secrets; `ADMIN_PHONE` is optional (`null` when omitted).

## Phase 1: Schema and shared domain for prepay + no-show
- New columns/enums: `004_prepay_noshow.sql` extends `orders` (`status` + `NO_SHOW`/`NO_SHOW_FORFEITED`, `amount_charged_paise`, `refunded_paise`, `no_show_at`, `seller_decision*`, `settlement_outcome`, `dispute_status`, 2 indexes, backfill `amount_charged_paise = total_paise`), `payment_attempts` (`refunded_paise`, `captured_at`, `PARTIALLY_REFUNDED`), `refunds` (`kind`, `idempotency_key` UNIQUE, `attempts`, `last_error`), `platform_settings` (`refund_fee_on_early_cancel`, `seller_decision_hours`, `no_show_default_outcome`, `payout_hold_hours`, `max_open_holds_per_user`, policy texts), and `background_jobs.job_type` (+ 5 prepay/no-show/payout job types).
- Updated endpoints: `GET /api/v1/platform/config` exposes the 5 new policy settings under `policies`; `PATCH /api/v1/admin/platform/settings` accepts them via `updatePlatformSettingsSchema`.
- New helpers/constants: `SELLER_DECISIONS`, `SETTLEMENT_OUTCOMES`, `NO_SHOW_DEFAULT_OUTCOMES`, `DISPUTE_STATUSES`, `REFUND_KINDS`, updated `ALLOWED_ORDER_TRANSITIONS`, `calculateOrderTotals`, `calculateSettlement`, `sellerNoShowDecisionSchema` in `@dezzlr/shared`; `PlatformSettingsService` reads/writes new columns.
- Deviations: none (`PAYMENT_STATUSES`, `DISPUTE_STATUSES`, and `REFUND_KINDS` also added/aligned in `packages/shared/src/constants.ts`).

## Phase 2: Charge food + platform fee at checkout
- New tables/columns: none (persists into `004_prepay_noshow.sql` columns).
- Updated services: `ReservationsService.createReservation` & `serializeOrder` compute via `calculateOrderTotals`, set `total_paise = amount_charged_paise = totalPayablePaise`, `platform_fee_paise = fee + tax`, `merchant_payout_paise = foodSubtotal`, and expose `foodSubtotalPaise`, `platformFeePaise`, `platformFeeTaxPaise`, `totalPayablePaise`, `amountChargedPaise`, `refundedPaise`, `payAtPickupPaise: 0`. `PaymentsService.initiatePayment` charges `orders.total_paise` with `notes.purpose = 'DEZZLR_ORDER_PREPAY'`.
- Changed env default: `RESERVATION_TTL_SECONDS` default changed from `300` to `600` in `apps/api/src/config/env.ts` and `.env.example`.
- Notifications: `confirmCapturedPaymentInTx` emits prepaid customer/merchant messages without pay-at-pickup copy.
- Deviations: `confirmCapturedPaymentInTx` return payload also sets `payAtPickupPaise: 0` for consistency with `createReservation`, `serializeOrder`, and `initiatePayment`.
