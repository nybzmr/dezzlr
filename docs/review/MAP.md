# System map · Phase 3 payment and job updates

Hardening log for maintainers. This file preserves engineering evidence and historical context.

Baseline paths refer to f2b9cd0. The lifecycle, jobs and new tables below reflect migrations through 023.

## Request and persistence paths

Customer web, merchant and admin are separate Vite builds. Each calls same-origin /api/v1. The Expo client is a separate build. Shared TypeScript supplies schemas, money functions, state definitions and browser session coordination. See [all HTTP handlers](ROUTES.md).

Nest on Express runs request context and a process-local rate limiter, a global session/role guard, controller pipes and domain services. A global filter handles errors. See apps/api/src/app.module.ts:26–60, app.bootstrap.ts:9–139 and modules/auth/auth.module.ts:11–25. MySQL stores business data and pending work. DatabaseService provides pooled queries and transactions. PrivateStorageService writes documents and media to separate filesystem trees. Database backups alone cannot reconstruct file bytes.

Under apps/api/src/modules, actor selection is visible in merchants/merchants.service.ts:62–112, catalog/catalog.service.ts:192–222,511–607,1040–1056,1257–1264,1406–1418, reservations/reservations.service.ts:80–87,633,737–749,886,938,984–1003, qr-collection/qr-collection.service.ts:84–125,216–260, no-show/no-show.service.ts:241–247,362–390, payouts/payouts.service.ts:347,378,521 and payments/payments.service.ts:75,250–277,413–437,507. User-specific queries include notifications/notifications.service.ts:104–121,243–272, disputes/disputes.service.ts:87, reviews/reviews.controller.ts:33–45 and discovery/discovery.service.ts:847–890.

## Lifecycle

- **Hold** — reservations.service.ts:78–398 locks the customer, checks phone and hold eligibility, validates store and stock, reserves quantities and writes an order with items in FEE_PENDING. RESERVED is also accepted by legacy paths. Unpaid holds can expire or cancel and release stock (482–653).
- **Checkout** — payments.service.ts creates or reuses a payment attempt. A failed payment can leave its hold open for retry. Verification and payment events use settlement.ts to lock the order and check the currency, amount, attempt and payment ID before and after gateway capture. A verified capture confirms the order and issues pickup credentials.
- **Late payment** — settlement-stock.ts checks the booked slot, item validity and quantities. EXPIRED can return to PAYMENT_PENDING after a successful reclaim. A capture that cannot be fulfilled needs a full refund. An unpaid release is final. A duplicate capture uses a separate reversal, so the original sale remains intact.
- **Pickup** — QR or code collection moves CONFIRMED to COLLECTED. Only unpaid holds allow customer release. Merchant cancellation or a safety stop releases reserved inventory and queues a full refund for paid orders.
- **Missed pickup** — after grace, no-show.service.ts moves CONFIRMED directly to NO_SHOW_FORFEITED. In one transaction it consumes reserved quantities, records FORFEITED_TO_MERCHANT and creates a merchant payable.
- **Refund** — refunds.service.ts reserves the amount and enqueues AUTO_REFUND. Pending or failed requests block overlapping requests. Only a processed refund updates sale totals. A dispute decided for a customer always includes the fee. The separate administrative accounting API supports partial amounts outside these cases. See [policy](../PRICING_AND_SETTLEMENT.md).
- **Settlement** — merchant_payables tracks PENDING_HOLD → ELIGIBLE → BATCHED → PAID. Disputes are a separate dimension, OPEN → RESOLVED_CUSTOMER or RESOLVED_MERCHANT. They can freeze lines as HELD_DISPUTE, release or void them, or generate an adjustment for already batched or paid money (disputes.service.ts:151,387–433 and payouts.service.ts:97–339). Admin prepares a batch, exports CSV and records payment. An admin status alone cannot demonstrate bank settlement.

## Worker

jobs/jobs-worker.service.ts leases due PENDING rows with SKIP LOCKED in batches of 20 by default. Handlers run serially after claim. A stale worker cannot finalize a reassigned lease. Completion, retry with exponential delay up to 300 seconds or DEAD_LETTER and renewal of a recurring schedule share a transaction. Admins can retry dead letters. Handlers still need to tolerate repeated execution.

| Schedule | Jobs and purpose |
|---|---|
| Seeded on start, then self-scheduled | RECONCILE_GATEWAY every 5 minutes, DETECT_NO_SHOWS every 60 seconds, PAYOUT_ELIGIBILITY every 10 minutes |
| Per order or attempt | EXPIRE_RESERVATION releases stock, RECONCILE_PAYMENT checks a payment, AUTO_REFUND processes a refund |
| Per notification | NOTIFY_USER dispatches messages, PICKUP_REMINDER checks pickup and CHECK_PUSH_RECEIPTS checks Expo tickets |

payments/payment-reconciliation.ts rotates through up to 50 orders per sweep with attempts aged 3 minutes to 24 hours. Failed and settled attempts are included. Reported captures take priority over authorizations. Extra captures have separate refund records. The cursor resets when the worker restarts.

PICKUP_REMINDER locks the confirmed order, stores one inbox row and queues NOTIFY_USER in the same transaction. Dispatch checks the customer, order status and pickup deadline again. External delivery remains at least once when retried.

## Physical model

Read from information_schema.tables and key_column_usage on the migrated test instance. Each row gives outbound foreign keys. A dash means no declared outbound FK. Jobs, audit and webhook records also use logical references.

| Table | References |
|---|---|
| `audit_logs` | — |
| `background_jobs` | — |
| `duplicate_payment_refunds` | (order_id, payment_attempt_id) → payment_attempts(order_id, id) |
| `email_verification_otps` | user_id → users.id |
| `food_listings` | location_id → merchant_locations.id, merchant_id → merchants.id, product_id → products.id |
| `food_safety_incidents` | listing_id → food_listings.id, merchant_id → merchants.id, order_id → orders.id, reported_by_user_id → users.id, resolved_by_admin_id → users.id |
| `media_assets` | merchant_id → merchants.id |
| `merchant_documents` | merchant_id → merchants.id, reviewed_by_admin_id → users.id |
| `merchant_locations` | merchant_id → merchants.id |
| `merchant_payables` | batch_id → payout_batches.id, merchant_id → merchants.id, order_id → orders.id |
| `merchant_payout_accounts` | merchant_id → merchants.id, verified_by_admin_id → users.id |
| `merchant_profile_requests` | merchant_id → merchants.id, requested_by_user_id → users.id, reviewed_by_admin_id → users.id |
| `merchant_settlements` | merchant_id → merchants.id |
| `merchant_staff` | location_id → merchant_locations.id, merchant_id → merchants.id, user_id → users.id |
| `merchants` | owner_user_id → users.id, verified_by_admin_id → users.id |
| `notifications` | user_id → users.id |
| `order_disputes` | customer_id → users.id, order_id → orders.id, resolved_by_admin_id → users.id |
| `order_events` | order_id → orders.id |
| `order_items` | listing_id → food_listings.id, order_id → orders.id |
| `orders` | collected_by_user_id → users.id, customer_id → users.id, location_id → merchant_locations.id, merchant_id → merchants.id |
| `password_reset_otps` | user_id → users.id |
| `password_reset_tokens` | user_id → users.id |
| `payment_attempts` | order_id → orders.id |
| `payment_webhook_events` | — |
| `payout_batch_items` | batch_id → payout_batches.id, merchant_id → merchants.id |
| `payout_batches` | created_by_admin_id → users.id |
| `phone_verification_otps` | user_id → users.id |
| `platform_settings` | — |
| `products` | merchant_id → merchants.id |
| `push_tokens` | user_id → users.id |
| `refresh_tokens` | user_id → users.id |
| `refunds` | order_id → orders.id, payment_attempt_id → payment_attempts.id, (order_id, payment_attempt_id) → payment_attempts(order_id, id) |
| `reviews` | customer_id → users.id, location_id → merchant_locations.id, merchant_id → merchants.id, order_id → orders.id |
| `schema_migrations` | — |
| `sms_daily_usage` | — |
| `support_tickets` | merchant_id → merchants.id, order_id → orders.id, resolved_by_admin_id → users.id, user_id → users.id |
| `user_favorites` | location_id → merchant_locations.id, user_id → users.id |
| `users` | referred_by_user_id → users.id |
