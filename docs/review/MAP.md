# System map at f2b9cd0

## Request and persistence paths

Customer web, merchant and admin are separate Vite builds. Each calls same-origin /api/v1. The Expo client is a separate build. Shared TypeScript supplies schemas, money functions, state definitions and browser session coordination. See [all HTTP handlers](ROUTES.md).

Nest on Express runs request context and a process-local rate limiter, a global session/role guard, controller pipes and domain services. A global filter handles errors. See apps/api/src/app.module.ts:26–60, app.bootstrap.ts:9–139 and modules/auth/auth.module.ts:11–25. MySQL stores business data and pending work. DatabaseService provides pooled queries and transactions. PrivateStorageService writes documents and media to separate filesystem trees. Database backups alone cannot reconstruct file bytes.

Under apps/api/src/modules, actor selection is visible in merchants/merchants.service.ts:62–112, catalog/catalog.service.ts:192–222,511–607,1040–1056,1257–1264,1406–1418, reservations/reservations.service.ts:80–87,633,737–749,886,938,984–1003, qr-collection/qr-collection.service.ts:84–125,216–260, no-show/no-show.service.ts:241–247,362–390, payouts/payouts.service.ts:347,378,521 and payments/payments.service.ts:75,250–277,413–437,507. User-specific queries include notifications/notifications.service.ts:104–121,243–272, disputes/disputes.service.ts:87, reviews/reviews.controller.ts:33–45 and discovery/discovery.service.ts:847–890.

## Lifecycle

- **Hold** — reservations.service.ts:78–398 locks the customer, checks phone and hold eligibility, validates store and stock, reserves quantities and writes an order with items in FEE_PENDING. RESERVED is also accepted by legacy paths. Unpaid holds can expire or cancel and release stock (482–653).
- **Checkout** — payments.service.ts:139–239 creates or reuses an attempt. CREATED goes with PAYMENT_PENDING. The order's separate payment field moves from UNPAID to PENDING. Failure can leave the hold retryable while the attempt is FAILED (771–844,1387–1442). Verification, provider events and reconciliation converge on payment handling. Accepted capture records CAPTURED, CONFIRMED and PAID with pickup credentials (1783–1903).
- **Late payment** — EXPIRED can return to PAYMENT_PENDING when stock and time checks permit reclaim (1226–1329). A capture that cannot be fulfilled can queue a full refund instead (1650–1738). The shared transition list omits reclaim.
- **Pickup** — QR or pickup code collection moves CONFIRMED to COLLECTED (qr-collection.service.ts:339–424). Customer cancellation moves to CANCELLED, with qualifying refunds based on cutoff and fee settings. Late cancellation enters seller decision handling. Merchant cancellation uses MERCHANT_CANCELLED or FOOD_SAFETY_BLOCKED and queues a refund when paid (reservations.service.ts:659–850).
- **Missed pickup** — after grace, CONFIRMED becomes NO_SHOW. The seller or configured timeout selects RESOLD for a food refund or UNSOLD for merchant credit. The latter changes NO_SHOW to NO_SHOW_FORFEITED and preserves a late cancellation's CANCELLED state (no-show.service.ts:69–159,494–538,557–673).
- **Refund** — refunds.service.ts:161–195 creates a PENDING refund and AUTO_REFUND work. Unless preserving order status, the order becomes REFUND_REQUIRED and payment field REFUND_PENDING. Processing records PROCESSED or FAILED. Success records the actual amount, sets attempt PARTIALLY_REFUNDED or REFUNDED and writes order REFUNDED (351–423,596). Use amounts to distinguish partial from full.
- **Settlement** — merchant_payables tracks PENDING_HOLD → ELIGIBLE → BATCHED → PAID. Disputes are a separate dimension, OPEN → RESOLVED_CUSTOMER or RESOLVED_MERCHANT. They can freeze lines as HELD_DISPUTE, release or void them, or generate an adjustment for already batched or paid money (disputes.service.ts:151,387–433 and payouts.service.ts:97–339). Admin prepares a batch, exports CSV and records payment. An admin status alone cannot demonstrate bank settlement.

## Worker

jobs/jobs-worker.service.ts:39–69,151–258,273–382 runs in the API when enabled outside test. Each poll recovers stale leases, expires listings and checks the daily hold-counter reset. A transaction claims up to 20 due PENDING rows with SKIP LOCKED, marks PROCESSING and increments attempts. Handlers run serially after claim. Completion writes COMPLETED. Failure reschedules with exponential delay capped at 300 seconds or enters DEAD_LETTER. Admin can request retry.

| Schedule | Jobs and purpose |
|---|---|
| Seeded on start, then self-scheduled | RECONCILE_GATEWAY every 5 minutes, DETECT_NO_SHOWS every 60 seconds, PAYOUT_ELIGIBILITY every 10 minutes |
| Per order or attempt | EXPIRE_RESERVATION releases stock, RECONCILE_PAYMENT checks a payment, AUTO_REFUND processes a refund |
| Per notification or deadline | NOTIFY_USER dispatches messages, PICKUP_REMINDER checks pickup, SELLER_DECISION_REMINDER prompts the merchant, SELLER_DECISION_TIMEOUT applies the configured outcome |

## Physical model

Read from information_schema.tables and key_column_usage on the migrated test instance. Each row gives outbound foreign keys. A dash means no declared outbound FK. Jobs, audit and webhook records also use logical references.

| Table | References |
|---|---|
| `audit_logs` | — |
| `background_jobs` | — |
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
| `refunds` | order_id → orders.id, payment_attempt_id → payment_attempts.id |
| `reviews` | customer_id → users.id, location_id → merchant_locations.id, merchant_id → merchants.id, order_id → orders.id |
| `schema_migrations` | — |
| `support_tickets` | merchant_id → merchants.id, order_id → orders.id, resolved_by_admin_id → users.id, user_id → users.id |
| `user_favorites` | location_id → merchant_locations.id, user_id → users.id |
| `users` | referred_by_user_id → users.id |
