# Dezzlr Database Schema & Migrations

Engine: **MySQL 8.4 LTS** (tested with MySQL 8.4 and 9.x), InnoDB (`utf8mb4_0900_ai_ci`), UTC session timezone (`+00:00`).
Migrations live in [`apps/api/migrations/`](../apps/api/migrations) and are executed by [`apps/api/src/database/migrator.ts`](../apps/api/src/database/migrator.ts) via [`cli-migrate.ts`](../apps/api/src/database/cli-migrate.ts). Migrations are strictly forward-only; previously applied files must never be edited.

---

## Forward-Only Migration History (`001`–`023`)

| File | Scope |
| --- | --- |
| `001_initial_schema.sql` | Core tables (`schema_migrations`, `users`, `refresh_tokens`, `merchants`, `merchant_documents`, `merchant_locations`, `merchant_staff`, `food_listings`, `orders`, `order_items`, `order_events`, `payment_attempts`, `payment_webhook_events`, `refunds`, `merchant_settlements`, `reviews`, `notifications`, `support_tickets`, `audit_logs`, `background_jobs`) |
| `002_reservation_fee_model.sql` | `platform_settings` table plus fee, tax, pickup slot, and policy snapshot columns on `orders` and refund tracking extensions |
| `003_security_compliance_push_lakhimpur.sql` | `phone_verification_otps`, `push_tokens`, `food_safety_incidents`, `users.phone_verified_at` & `preferred_locale`, merchant FSSAI metadata, and private document storage metadata |
| `004_prepay_noshow.sql` | Prepay accounting columns (`amount_charged_paise`, `refunded_paise`), No-Show Seller Decision (`seller_decision`, `seller_decision_at`, `seller_decision_deadline_at`, `settlement_outcome`, `dispute_status`), expanded `orders.status` and `background_jobs.job_type` enums, and `platform_settings` prepay/payout defaults |
| `005_payouts.sql` | Merchant payout ledger and batches: `merchant_payout_accounts` (`upi_vpa`, `bank_account_enc`, `bank_ifsc`, `bank_account_last4`), `merchant_payables`, `payout_batches`, `payout_batch_items` |
| `006_phone_gating.sql` | Mandatory checkout phone gating (`users.verified_phone` `UNIQUE`, `reservation_blocked_until`, `expired_holds_24h_count`) and OTP lookup index `idx_phone_otp_phone_created` |
| `007_disputes.sql` | `order_disputes` (`OPEN`, `RESOLVED_CUSTOMER`, `RESOLVED_MERCHANT`), `merchants.review_flag`, `users.no_show_count_30d`, and `merchant_payables.kind` (`PAYABLE`, `ADJUSTMENT`) |
| `008_ux_features.sql` | User preferences & referrals (`diet_preference`, `preferred_city`, `preferred_locality_id`, `notifications_enabled`, `referral_code` `UNIQUE`, `referred_by_user_id`), itemized listing types + `food_listings.dietary_type` (`VEG\|EGG\|NON_VEG`) & `portion_label`, and `user_favorites` |
| `009_google_oauth.sql` | Google Sign-In identity linking columns on `users`: `google_sub` (`UNIQUE`) and `avatar_url` |
| `010_password_recovery.sql` | Password recovery |
| `011_email_verification.sql` | Email verification |
| `012_backfill_seeded_payables.sql` | Seeded payable backfill |
| `013_products_slots_archiving.sql` | Reusable products, slots and archival |
| `014_storefronts_media_slots_location.sql` | Storefronts, media and location slots |
| `015_unique_pickup_code_and_prepay_copy.sql` | Unique pickup codes and prepay copy |
| `016_sms_daily_usage.sql` | Daily IST SMS counters |
| `017_expo_receipt_jobs.sql` | Expo receipt job type |
| `018_order_money.sql` | Order paise and refund bounds |
| `019_payment_settlement.sql` | One settled attempt per order and attempt amount bounds |
| `020_refund_integrity.sql` | Refund amount and composite order/attempt reference |
| `021_webhook_processing.sql` | Retryable webhook claims |
| `022_paid_order_policy.sql` | Remove seller decisions, timeout jobs and cancellation controls. Accept unsafe food and full customer dispute resolutions |
| `023_duplicate_payment_refunds.sql` | Track an extra capture separately from the sale with a unique gateway payment ID |

---

## Concurrency & Security Invariants

1. **Migration Tracking**: `migrator.ts` creates `schema_migrations (id VARCHAR(120) PRIMARY KEY, applied_at DATETIME(3))`, sorts `.sql` files lexicographically (`001_...` through `023_...`), and records each filename after its SQL completes. A partial DDL failure can leave changes without a history entry. Compare actual schema and history before retrying. See [finding 04](review/FINDINGS.md).
2. **Row Lock Order**: Reservation creation locks the customer and then sorted listings before inserting an order. Payment settlement for an existing order locks `SELECT ... FROM orders WHERE id = ? FOR UPDATE` first, followed by `payment_attempts`, `users` (when applicable), and `food_listings` ordered by `id ASC`.
3. **Integer Paise Columns**: Prices, fees, taxes, refunds, payables, and payout batch sums use integer `INT` / `BIGINT` paise columns (`food_subtotal_paise`, `reservation_fee_paise`, `reservation_fee_tax_paise`, `total_paise`, `amount_charged_paise`, `refunded_paise`).
4. **Encrypted Payout Storage**: `merchant_payout_accounts` stores `bank_account_enc` (`VARBINARY(255)`) encrypted with AES-256-GCM (`PAYOUT_DATA_KEY`), alongside `bank_ifsc`, masked `bank_account_last4`, and `upi_vpa`.
5. **Skip-Locked Worker**: `background_jobs` leases pending work atomically via `FOR UPDATE SKIP LOCKED` with exponential backoff up to `DEAD_LETTER`.
