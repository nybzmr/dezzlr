# Database Documentation

## Overview

Dezzlr uses **MySQL (`InnoDB`)** — tested on **MySQL 9.7.1** locally (`127.0.0.1:3307`) and configured on **MySQL 8.4 LTS** in Docker Compose — with every session pinned to **UTC (`+00:00`)** (`SET time_zone = '+00:00'`), `READ COMMITTED` transaction isolation, and **integer paise** columns (`*_paise`) for exact monetary math.

Schema changes follow strict forward-only SQL migrations (`apps/api/migrations/`):
- `001_initial_schema.sql` — Core tables (preserved untouched).
- `002_reservation_fee_model.sql` — Adds `platform_settings` (Lakhimpur & reservation fee defaults) and alters `orders` for reservation fees, offline direct merchant payment tracking, cancellation snapshots, and pickup slots.
- `003_security_compliance_push_lakhimpur.sql` — Adds phone verification OTPs, Expo push tokens, food safety incidents, private KYC metadata columns, `fssai_valid_until`/`fssai_status`, `is_demo_fixture` flags, and `PICKUP_REMINDER` job type.

## Entity Relationship Diagram

```mermaid
erDiagram
  platform_settings ||--o{ orders : configures_snapshot
  users ||--o| merchants : owns
  users ||--o{ refresh_tokens : holds
  users ||--o{ phone_verification_otps : verifies
  users ||--o{ push_tokens : registers
  users ||--o{ orders : reserves
  merchants ||--o{ merchant_locations : operates
  merchants ||--o{ merchant_documents : uploads_privately
  merchants ||--o{ merchant_staff : employs
  merchants ||--o{ food_listings : publishes
  merchant_locations ||--o{ food_listings : stocks
  orders ||--|{ order_items : contains
  orders ||--o{ order_events : logs
  orders ||--o{ payment_attempts : charges_fee_only
  orders ||--o{ refunds : refunds_fee
  orders ||--o| reviews : receives
  orders ||--o{ food_safety_incidents : reports
```

## Tables & Critical Constraints

| Table | Purpose | Key Constraints & Indexes |
|---|---|---|
| `platform_settings` | Runtime reservation fee formula, tax mode, cancellation policy, grievance contact & Lakhimpur launch center | `chk_fee_bounds`, `chk_tax_rate`, singleton `'default'` row |
| `users` | Accounts across `CUSTOMER`, `MERCHANT_OWNER`, `MERCHANT_STAFF`, `ADMIN` + `phone_verified_at`, `preferred_locale` | `UNIQUE(email)`, `idx_users_role_status(role, status)` |
| `phone_verification_otps` | Hashed 6-digit phone verification OTPs with attempt limits | `idx_phone_otp_lookup(user_id, phone, expires_at)` |
| `push_tokens` | Expo mobile push tokens (`ios`, `android`, `web`) with active toggle | `UNIQUE(expo_push_token)`, `idx_push_tokens_user(user_id, is_active)` |
| `refresh_tokens` | Rotating JWT refresh token hashes with family reuse detection | `UNIQUE(token_hash)`, `idx_refresh_user_family(user_id, token_family_id)` |
| `merchants` | Store legal profile, FSSAI license + expiry + `fssai_status`, KYC status, `is_demo_fixture` | `UNIQUE(owner_user_id)`, `idx_merchants_status` |
| `merchant_documents` | Private KYC document metadata (`storage_key`, `mime_type`, `file_size_bytes`, `sha256_hex`) | `idx_merchant_docs_merchant(merchant_id, status)` |
| `merchant_locations` | Physical pickup stores with geospatial column | `location POINT NOT NULL SRID 4326`, `SPATIAL INDEX idx_locations_geo` |
| `food_listings` | Discounted surplus items, allergens/storage safety, `batch_code`, `is_demo_fixture` | `CHECK (available_qty + reserved_qty + collected_qty <= total_qty)`, `CHECK (discounted_price_paise < original_price_paise)` |
| `orders` | Single-location reservation holds, separated food due (`food_subtotal_paise`) vs Dezzlr fee (`reservation_fee_paise`, `reservation_fee_tax_paise`), fee snapshot, `dezzlr_receipt_number`, offline merchant payment confirmation fields, single-use QR hash | `UNIQUE(order_number)`, `UNIQUE(qr_token_hash)`, `idx_orders_expiry(status, reservation_expires_at)` |
| `order_items` | Line items + frozen food-safety & allergen snapshot | `CHECK (quantity > 0)` |
| `order_events` | Immutable order lifecycle transition audit trail | `idx_order_events_order(order_id, created_at)` |
| `payment_attempts` | Idempotent fee-only payment gateway intents | `UNIQUE(idempotency_key)`, `UNIQUE(gateway_order_id)`, `UNIQUE(gateway_payment_id)` |
| `payment_webhook_events` | Razorpay webhook deduplication store | `UNIQUE(provider, provider_event_id)` |
| `refunds` | Manual & `AUTO_REFUND` reservation fee refund tracking | `UNIQUE(gateway_refund_id)` |
| `food_safety_incidents` | Consumer/merchant safety incident reports linked to moderation actions | `idx_incidents_status(status, severity, created_at)` |
| `merchant_settlements` | **Retired read-only historical table** retained solely to preserve pre-migration integrity (`0` rows written under reservation-fee model) | `idx_settlements_merchant` |
| `background_jobs` | Transactional `SKIP LOCKED` queue (`EXPIRE_RESERVATION`, `AUTO_REFUND`, `NOTIFY_USER`, `RECONCILE_PAYMENT`, `PICKUP_REMINDER`) | `UNIQUE(dedupe_key)`, `idx_jobs_poll(status, run_at)` |

## Concurrency & Geospatial Mechanics

- **Geospatial Filtering (`SRID 4326`)**: Locations are written via `ST_GeomFromText('POINT(lng lat)', 4326, 'axis-order=long-lat')`. Nearby discovery filters with `MBRContains(...)` on `idx_locations_geo` and ranks via `ST_Distance_Sphere(...)`.
- **Deadlock-Free Reservations**: `createReservation` sorts requested `listingId` values ascending before executing `SELECT ... FROM food_listings WHERE id IN (...) FOR UPDATE`.
- **Claiming Jobs**: `JobsWorkerService.runOnce` executes `SELECT ... FROM background_jobs WHERE status = 'PENDING' AND run_at <= NOW(3) ORDER BY run_at ASC LIMIT ? FOR UPDATE SKIP LOCKED`.
