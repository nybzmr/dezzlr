# Dezzlr Progress & Payout Reference

## 1. Customer (`apps/customer-web`, `apps/customer-mobile`)
- **Web pages (`src/pages/`)**: `DiscoverPage` (`/`), `OrdersPage` (`/orders`), `ImpactPage` (`/impact`), `InboxSupportPage` (`/help`, `/inbox`), `AuthPage` (`/account`).
- **Web components (`src/components/`)**: `DietaryBadge`, `DisputeModal`, `EmailVerificationGate`, `OrderStatusBadge`, `PasswordRecoveryModal`, `PhoneVerificationGate`, `PickupSlotBanner`, `PolicyNotice`, `PricingBreakdown`, `QrCanvas`.
- **Mobile screens (`app/`)**: tabs `(tabs)/index`, `orders`, `impact`, `help`, `account` (`inbox` redirects to `help`); stack `listing/[id]`, `orders/[id]`.
- **Mobile components (`src/components/`)**: `DietaryBadge`, `DisputeModal`, `EmailVerificationGate`, `OrderStatusBadge`, `PasswordRecoveryModal`, `PhoneVerificationGate`, `PickupSlotBanner`, `PolicyNotice`, `PricingBreakdownCard`.
- **Public & checkout APIs (`/api/v1/...`)**:
  - `GET /config/public`, `GET /discovery/listings`, `GET /discovery/listings/:id`
  - `GET /checkout/:attemptId`, `POST /checkout/:attemptId/complete`, `POST /payments/webhooks/razorpay`
  - Root (no prefix): `GET /health`, `GET /ready`, `GET /metrics`
- **Auth & account APIs (shared across apps)**:
  - `POST /auth/register/customer`, `POST /auth/login`, `POST /auth/google`, `POST /auth/refresh`, `POST /auth/logout`
  - `GET|PATCH|DELETE /auth/me`, `PATCH /auth/preferences`, `POST /auth/referral/redeem`
  - `POST /auth/email/request-otp|verify-otp`, `POST /auth/phone/request-otp|verify-otp`
  - `POST /auth/password/forgot/request-otp|verify-otp|google`, `POST /auth/password/reset`, `POST /auth/password/change/request-otp|change`
- **Customer order & support APIs**:
  - `GET /favorites`, `POST|DELETE /favorites/:locationId`, `POST /reservations`, `GET /orders/my`, `GET /orders/impact`, `GET /orders/:id`
  - `POST /orders/:id/cancel`, `POST /orders/:id/dispute`, `POST /orders/:id/payment/initiate|verify|simulate`, `POST /reviews`
  - `GET /notifications`, `PATCH /notifications/:id/read`, `POST|DELETE /notifications/push-tokens`
  - `POST /support/tickets`, `GET /support/tickets/my`, `POST /incidents`

## 2. Merchant (`apps/merchant`)
- **Pages (`src/pages/`)**: `AuthMerchantPage`, `OverviewAnalyticsPage` (`/`), `ScannerOrdersPage` (`/scan`), `ListingsPage` (`/listings`), `NoShowsPage` (`/no-shows`, Owner/Manager), `PayoutsPage` (`/payouts`, Owner/Manager; payout account edit Owner-only), `StoreSettingsPage` (`/store`, Owner-only).
- **Components (`src/components/`)**: `MerchantAccountSecurityCard` (modal).
- **Merchant APIs (`/api/v1/...`)**:
  - Store & team: `POST /auth/register/merchant`, `GET|PATCH /merchant/me`, `POST /merchant/documents/upload`, `POST /merchant/documents` (disabled stub), `GET /merchant/documents/:docId/file`, `POST /merchant/locations`, `PATCH /merchant/locations/:locationId/status`, `POST /merchant/staff`, `GET /merchant/analytics`.
  - Listings & orders: `GET|POST /merchant/listings`, `PATCH /merchant/listings/:id`, `POST /merchant/listings/:id/pause|resume|withdraw`, `GET /merchant/orders`, `POST /merchant/orders/:id/cancel`.
  - Handover, no-shows & payouts: `POST /merchant/qr/inspect|collect|verify`, `GET /merchant/no-shows`, `POST /merchant/no-shows/:orderId/decision`, `GET|PUT /merchant/payout-account`, `GET /merchant/payouts` (legacy alias `GET /merchant/settlements`).

## 3. Admin (`apps/admin`)
- **Pages (`src/pages/` + tabs in `App.tsx`)**: `AdminLoginPage`; tabs `PayoutsPage`, `DisputesPage`, `MerchantsPage`, `FinancePage`, `JobsPage`, `SettingsPage`; inline tabs in `App.tsx` for `Analytics`, `Moderation`, `Orders & Refunds`, `Food Safety`, `Support Desk`, `Users`, `Audit Logs`.
- **Components**: none in a separate folder; all UI is in `src/pages/` and `src/App.tsx`.
- **Admin APIs (`/api/v1/...`)**:
  - Platform & moderation: `GET /admin/analytics`, `GET /admin/merchants`, `GET /admin/merchants/:id/no-show-stats`, `POST /admin/merchants/:id/verify`, `GET /admin/documents/:docId/file`, `GET /admin/listings`, `POST /admin/listings/:id/moderate`, `GET /admin/orders`, `POST /orders/:orderId/refund`.
  - Governance & ops: `GET /admin/users`, `PATCH /admin/users/:id/status`, `GET /admin/tickets`, `PATCH /admin/tickets/:id`, `GET /admin/incidents`, `PATCH /admin/incidents/:id`, `GET|PATCH /admin/settings`, `GET /admin/jobs`, `POST /admin/jobs/:id/retry`, `GET /admin/audit-logs`.
  - Disputes & payouts: `GET /admin/disputes`, `POST /admin/disputes/:id/resolve`, `POST /admin/merchants/:id/payout-account/verify`, `GET /admin/payouts/eligible-preview`, `POST|GET /admin/payouts/batches`, `GET /admin/payouts/batches/:id`, `GET /admin/payouts/batches/:id/export.csv`, `POST /admin/payouts/batches/:id/mark-paid`, `GET /admin/finance/summary`.

## 4. Collected Order to Merchant Payout Trace
1. **Collection creates payable**: Customer prepays online (food subtotal + platform fee + tax). At pickup, `POST /merchant/qr/collect` (`QrCollectionService.verifyAndCollect`) sets the order to `COLLECTED` and calls `PayoutsService.createPayableInTx`. That inserts one `merchant_payables` row (`kind = PAYABLE`, `amount_paise = food_subtotal_paise`) in `PENDING_HOLD` (or `HELD_DISPUTE` if `dispute_status = OPEN`). Platform fee and tax stay with Dezzlr.
2. **Hold period**: `eligible_at = now + payout_hold_hours`. Default is **24 hours** (configurable `0–720` in `platform_settings` via Admin Settings). If a customer opens a dispute within 24h (`POST /orders/:id/dispute`), `holdForDispute` moves the row to `HELD_DISPUTE` until Admin resolves it (`UPHELD` restores hold/eligibility; refund sets `VOID`).
3. **What releases it**: The `PAYOUT_ELIGIBILITY` job calls `PayoutsService.processPayoutEligibilityPass()`. It promotes `PENDING_HOLD` rows to `ELIGIBLE` when `eligible_at <= NOW(3)`, `dispute_status != 'OPEN'`, and `refunded_paise = 0`, then schedules the next run 10 minutes later.
4. **Is the job running?**:
   - In code: `JobsWorkerService.onModuleInit` runs inside the NestJS API process (no separate worker binary) when `JOB_WORKER_ENABLED=true` (set in `.env`) and `NODE_ENV !== 'test'`. It queues `PAYOUT_ELIGIBILITY` on boot and polls `background_jobs` every 2s (`JOB_POLL_INTERVAL_MS=2000`).
   - Current workspace state: `scripts/dev-db.sh status` reports `STOPPED`, so the local MySQL DB and API worker are not running right now. If `PAYOUT_ELIGIBILITY` fails 5 times (`DEAD_LETTER`), Admin must retry it on the Jobs tab.
5. **Where Admin sees it**:
   - **Limit during hold**: Admin has no per-order `PENDING_HOLD` table. While held, Admin only sees the `COLLECTED` order on **Orders & Refunds** and the combined `PENDING_HOLD` total on **Finance** (`GET /admin/finance/summary`). (Merchant sees per-order `PENDING_HOLD` lines and `eligibleAt` on Merchant -> Payouts.)
   - **Once `ELIGIBLE`**: Admin sees the merchant's payable on **Payouts -> Eligible Payables Preview** (`GET /admin/payouts/eligible-preview`), or in the excluded warning box if the merchant payout account is missing or unverified. After batching, individual order rows appear in **Included Order Payables** (`GET /admin/payouts/batches/:id`).
6. **How money is sent**:
   - Merchant owner saves UPI or bank details (`PUT /merchant/payout-account`; bank number is AES-256-GCM encrypted), and Admin verifies it on **Merchants** (`POST /admin/merchants/:id/payout-account/verify`).
   - On **Payouts**, Admin creates a `DRAFT` batch (`POST /admin/payouts/batches`), marking included payables `BATCHED`.
   - Admin downloads the CSV (`GET /admin/payouts/batches/:id/export.csv`, batch -> `EXPORTED`). **Limit**: there is no automated bank or RazorpayX payout API; money is sent manually outside Dezzlr. For `BANK` accounts, the CSV `destination` column only exports `IFSC / ****last4` (`destination_snapshot`), not the decrypted account number (`UPI` exports full `upi_vpa`).
   - After transfer, Admin enters the bank/UPI UTR and clicks **Mark paid** (`POST /admin/payouts/batches/:id/mark-paid`), marking `payout_batch_items`, `merchant_payables`, and the batch `PAID`.

## 5. Why 3 Collected Orders May Show Only 1 Payout Line
- **Seeded demo orders skip `merchant_payables` (Merchant Payouts)**: `apps/api/src/database/seed.ts` inserts 2 historical `COLLECTED` orders (`DZ-20261202-DEMO` and `DZ-20261209-DIYA` for `[DEMO] Sadar Artisan Bakehouse`) directly into `orders` without inserting `merchant_payables` rows. After 1 real QR pickup, `orders` has 3 `COLLECTED` orders, while `GET /merchant/payouts` (`merchant_payables`) shows only 1 payout line.
- **Admin Payouts groups by merchant**: `PayoutsService.gatherEligiblePayableGroups` combines all unbatched `ELIGIBLE` payables for the same merchant into **1 merchant line** in Eligible Payables Preview, `payout_batch_items`, and the CSV export (with `payableCount = 3`). Individual orders appear only in the batch detail's **Included Order Payables** table.
- **Other filtering**: A collected order also has no payout line in a merchant's view if it belongs to a different merchant, or `createPayableInTx` skipped it (`refunded_paise > 0` or `food_subtotal_paise <= 0`).

## 6. Current Rollout Status
- **Done**: Shared formatters & `ConfirmDialog`; confirm-before-sign-out across all 4 apps; all-inclusive pricing on customer cards with checkout-only breakdown; merchant overview trimmed (no sustainability/platform fee cards); expired stock excluded from inventory and actions disabled; developer/demo text removed; Admin payouts all-lines table (`On hold` + release date), payout hold/batch bugs fixed, and seeded demo orders backfilled with `payment_attempts` & `merchant_payables`.
- **Verified**: `npm run build`, `npm run typecheck` (all 6 workspaces), and `npm run test:unit` (`@dezzlr/shared` 17/17, `@dezzlr/api` 47/47, `@dezzlr/customer-web` 7/7). Integration tests (`npm run test:integration`) not run (`scripts/dev-db.sh` stopped).
- **Next**: Run `npm run db:migrate` against local MySQL when started to apply migration `012_backfill_seeded_payables.sql`.
