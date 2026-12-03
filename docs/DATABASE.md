# Database Documentation

## Overview

Dezzlr uses **MySQL 9.7 (InnoDB)** locally (port `3307`) and **MySQL 8.4/9.x** in Docker Compose, with all connections pinned to **UTC (`+00:00`)** (`SET time_zone = '+00:00'`) and integer currency values (`*_paise`) to eliminate floating-point rounding bugs and timezone drift.

## Entity Relationship Diagram

```mermaid
erDiagram
  users ||--o| merchants : owns
  users ||--o{ refresh_tokens : holds
  users ||--o{ orders : places
  merchants ||--o{ merchant_locations : operates
  merchants ||--o{ merchant_documents : submits
  merchants ||--o{ merchant_staff : employs
  merchants ||--o{ food_listings : publishes
  merchant_locations ||--o{ food_listings : stocks
  orders ||--|{ order_items : contains
  orders ||--o{ order_events : logs
  orders ||--o{ payment_attempts : attempts
  orders ||--o{ refunds : refunds
  orders ||--o| reviews : receives
  food_listings ||--o{ order_items : reserves
  merchants ||--o{ merchant_settlements : settles
```

## Tables & Key Constraints

| Table | Purpose | Critical Constraints & Indexes |
|---|---|---|
| `users` | Customer, Merchant Owner/Staff, Admin accounts | `UNIQUE(email)`, `idx_users_role_status(role, status)` |
| `refresh_tokens` | Rotating JWT refresh tokens | `UNIQUE(token_hash)`, `idx_refresh_user_family(user_id, token_family_id)` |
| `merchants` | Business profile, FSSAI/GST, verification state | `UNIQUE(owner_user_id)`, `idx_merchants_status` |
| `merchant_documents` | KYC compliance documents | `idx_merchant_docs_merchant(merchant_id, status)` |
| `merchant_locations` | Physical pickup stores with geospatial point | `location POINT NOT NULL SRID 4326`, `SPATIAL INDEX idx_locations_geo` |
| `merchant_staff` | Location-scoped counter staff permissions | `UNIQUE(merchant_id, user_id)` |
| `food_listings` | Surplus food products + food safety metadata | `CHECK (available_qty + reserved_qty + collected_qty <= total_qty)`, `CHECK (discounted_price_paise < original_price_paise)`, `idx_listings_discovery(status, pickup_end, available_qty)` |
| `orders` | Single-location pickup orders & QR credentials | `UNIQUE(order_number)`, `UNIQUE(qr_token_hash)`, `idx_orders_expiry(status, reservation_expires_at)` |
| `order_items` | Line items + food safety snapshot | `CHECK (quantity > 0)` |
| `order_events` | Immutable order state transition history | `idx_order_events_order(order_id, created_at)` |
| `payment_attempts` | Idempotent Razorpay payment intents | `UNIQUE(idempotency_key)`, `UNIQUE(gateway_order_id)`, `UNIQUE(gateway_payment_id)` |
| `payment_webhook_events` | Webhook deduplication log | `UNIQUE(provider, provider_event_id)` |
| `refunds` | Manual and automated delayed-capture refunds | `UNIQUE(gateway_refund_id)` |
| `merchant_settlements` | Periodic net payout batches | `idx_settlements_merchant(merchant_id, created_at)` |
| `reviews` | Verified post-collection ratings | `UNIQUE(order_id)`, `CHECK (rating BETWEEN 1 AND 5)` |
| `notifications` | User and merchant notifications | `idx_notifications_user(user_id, is_read, created_at)` |
| `support_tickets` | Customer complaints and refund tickets | `idx_tickets_status(status, created_at)` |
| `audit_logs` | Immutable privileged actions trail | `idx_audit_entity`, `idx_audit_actor`, `idx_audit_action` |
| `background_jobs` | Transactional `SKIP LOCKED` job queue | `UNIQUE(dedupe_key)`, `idx_jobs_poll(status, run_at)` |

## Geospatial Query Pattern (`SRID 4326`)

Points are inserted using `ST_GeomFromText('POINT(lng lat)', 4326, 'axis-order=long-lat')`. Nearby discovery pre-filters with an R-tree `SPATIAL INDEX` scan using `MBRContains(ST_GeomFromText('POLYGON(...)', 4326, 'axis-order=long-lat'), ml.location)` before computing exact spherical distances via `ST_Distance_Sphere(...)`.

## Concurrency & Locking Strategy

- **Transactions**: All transactional workflows run under `READ COMMITTED` with explicit `SELECT ... FOR UPDATE` row locks.
- **Deadlock Prevention**: Multi-item reservations sort `listing_id` in ascending order before acquiring row locks.
- **Job Polling**: Background workers claim due jobs via `SELECT ... FROM background_jobs WHERE status = 'PENDING' AND run_at <= NOW(3) ORDER BY run_at ASC LIMIT 20 FOR UPDATE SKIP LOCKED`.
