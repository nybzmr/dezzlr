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

## Phase 3: Payment hardening
- New tables/columns: none (populates `payment_attempts.captured_at` and `refunds.kind`/`idempotency_key`).
- Gateway (`payment-gateway.interface.ts`, `razorpay.gateway.ts`): added `fetchPayment(paymentId)` and `fetchOrderPayments(gatewayOrderId)` (Basic Auth in `razorpay` mode; `payment_attempts`-backed in `simulated_razorpay`); `createOrder` sends `payment_capture: 1`.
- Payment verification & failure (`payments.service.ts`): `verifyCheckoutPayment` calls `fetchPayment`; `confirmCapturedPaymentInTx` locks `orders -> payment_attempts`, enforces exact amount/currency (`PAYMENT_AMOUNT_MISMATCH` audit + 409; webhooks log `FAILED` + return 200), and queues refunds on late captures for all non-confirmable statuses (preserving terminal statuses like `NO_SHOW_FORFEITED`/`FOOD_SAFETY_BLOCKED`). `payment.failed` keeps attempt `CREATED` + order `PAYMENT_PENDING` + retry notification.
- Reconciliation & sweep (`payments.service.ts`, `jobs-worker.service.ts`): `initiatePayment` schedules `RECONCILE_PAYMENT` at `+2m` and `TTL+1m`; `reconcileOrderPayment` calls `fetchOrderPayments`; `RECONCILE_GATEWAY` sweep (`dedupe_key='reconcile-gateway'`, 5m cadence, max 50 `CREATED` attempts >3m and <24h) seeds on startup.
- Deviations: `simulateCheckoutOutcome('success')` and `marketplace.spec.ts` Test 1 record simulated capture state on `payment_attempts` so `fetchPayment` answers strictly from `payment_attempts`.

## Phase 4: Refund engine
- New tables/columns: none (populates `refunds.kind`/`idempotency_key`/`attempts`/`last_error`, `payment_attempts.refunded_paise`/`PARTIALLY_REFUNDED`, `orders.refunded_paise`/`settlement_outcome`).
- New service (`apps/api/src/modules/payments/refunds.service.ts`): `RefundsService` with `requestRefundInTx(conn, { orderId, kind, amountPaise?, reason, actor, keepOrderStatus? })`, `processRefund(refundId)` (reuses gateway refund matching `notes.ref === refundId`, logs `attempts`/`last_error` on failure), `markRefundProcessedInTx`, `markRefundFailedInTx`, and `adminIssueRefund`.
- Gateway & webhooks (`payment-gateway.interface.ts`, `razorpay.gateway.ts`, `payments.service.ts`): `refundPayment` sends `notes.ref`, added `fetchRefunds(paymentId)` (simulated memory + DB fallback); webhooks handle `refund.processed` and `refund.failed` (`REFUND_FAILED` audit + keeps `AUTO_REFUND` retrying).
- Rewired callers & endpoints: `cancelCustomerReservation` (`FULL` when `refundFeeOnEarlyCancel` else `FOOD_ONLY`), `merchantCancelReservation` (`FULL`), delayed capture (`FULL`), `AUTO_REFUND` worker -> `RefundsService.processRefund`; deleted old `issueRefund` and `queueFeeRefundInTx`. `POST /orders/:orderId/refund` is `ADMIN`-only with `{ reason, kind, amountPaise? }`.
- Deviations: none (`forwardRef` added between `PaymentsModule` and `ReservationsModule`).

## Phase 5: No-show lifecycle and seller decision
- New tables/columns: none (populates `orders.no_show_at`, `seller_decision*`, `settlement_outcome`).
- New module & endpoints (`apps/api/src/modules/no-show/`): `NoShowService`, `NoShowController` (`GET /api/v1/merchant/no-shows?state=pending|decided`, location-scoped for staff, first-name only; `POST /api/v1/merchant/no-shows/:orderId/decision` for `MERCHANT_OWNER` or staff `MANAGER`, `403` for `COUNTER_STAFF`, idempotent replay / `409` on conflict), and `scheduleSellerDecisionJobsInTx` (`no-show.jobs.ts`).
- Collection & catalog updates (`qr-collection.service.ts`, `catalog.service.ts`, `@dezzlr/shared`): `confirmQrCollectionSchema` and `verifyAndCollect` require `{ qrToken | pickupCode, foodHandedOverConfirmed: true }` without `merchant_payment_*` writes and set `settlement_outcome='COLLECTED'`; `assertPickupWindowValid` uses order `pickup_slot_start`/`pickup_slot_end` snapshots; `inspectQr` returns `paymentStatusLabel: 'Prepaid, hand over'` without `foodPayableAtMerchantPaise`; `updateListing`/`changeStatus(WITHDRAWN)` block narrowing terms or withdrawing under `CONFIRMED` orders (`409 LISTING_HAS_PAID_ORDERS`).
- Lifecycle, late cancel & jobs (`reservations.service.ts`, `jobs-worker.service.ts`): `DETECT_NO_SHOWS` (60s self-rescheduling, seeded on startup) marks overdue `CONFIRMED` orders `NO_SHOW`, decrements `reserved_qty` without restocking `available_qty`, and enqueues `SELLER_DECISION_REMINDER` / `SELLER_DECISION_TIMEOUT`; late customer cancel sets `no_show_at` + `seller_decision='PENDING'` on `CANCELLED`; `serializeOrder` adds `noShow`; `SELLER_DECISION_TIMEOUT` applies `platform_settings.no_show_default_outcome` (`seller_decision='DEFAULT_REFUND'`).
- Deviations: none (`GET /api/v1/orders/my`, `POST /api/v1/orders/:id/cancel`, and `POST /api/v1/merchant/listings/:id/withdraw` match existing route paths).
