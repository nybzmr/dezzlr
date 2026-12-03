# Dezzlr — System Architecture

## 1. High-Level Overview

Dezzlr is a **pickup-only hyperlocal surplus food marketplace** built as a TypeScript monorepo containing:

- **Backend Modular Monolith (`apps/api`)**: NestJS 11 REST API + transactional background worker (`FOR UPDATE SKIP LOCKED`), connecting to **MySQL 9.7 (InnoDB)**.
- **Customer Mobile App (`apps/customer`)**: Mobile-first React 19 + TypeScript + Vite PWA (`:5173`).
- **Merchant Dashboard (`apps/merchant`)**: Store operations, inventory & QR verification portal (`:5174`).
- **Admin Dashboard (`apps/admin`)**: Platform governance, KYC approval, moderation, refunds & audit portal (`:5175`).
- **Shared Domain Package (`packages/shared`)**: Canonical enums, state machine definitions, currency/paise math, allergen taxonomy, and Zod contracts.

```mermaid
flowchart LR
  C["Customer PWA (:5173)"] --> API
  M["Merchant Dashboard (:5174)"] --> API
  A["Admin Dashboard (:5175)"] --> API
  API["NestJS Modular Monolith (:3001)"]
  GW["Razorpay / Simulated Gateway"] <-->|Signed Webhooks + Orders| API
  API <-->|"ACID Transactions + SRID 4326 Spatial"| DB[("MySQL InnoDB")]
  W["Background Worker Loop (SKIP LOCKED)"] <--> DB
  API --- W
```

## 2. Backend Module Boundaries (`apps/api/src/modules`)

| Module | Responsibility | Key Invariants |
|---|---|---|
| `observability` | Request ID, JSON logs, `/health`, `/ready`, `/metrics` | Every response carries `X-Request-Id`; DB probe on `/ready` |
| `database` | `mysql2/promise` pool, `withTransaction`, migrations | Strict connection pooling, parameterized SQL only |
| `auth` | Registration, login, JWT access + rotating refresh tokens | `scrypt` per-user salted hashes; token reuse revokes family |
| `merchants` | Onboarding, KYC docs, locations, staff scoping | Merchants only mutate their own locations and staff |
| `catalog` | Listings CRUD, pause/withdraw, food safety & allergens | Verified merchant required for `ACTIVE`; `available + reserved + collected <= total` |
| `discovery` | Hyperlocal radius search, filters, sorting | `SPATIAL INDEX` (`SRID 4326`) bounding box + `ST_Distance_Sphere` |
| `reservations` | Single-location cart holds with 5-minute TTL | `SELECT ... FOR UPDATE` ordered by `listing_id ASC` |
| `payments` | Checkout, webhook HMAC verification, refunds, settlements | `UNIQUE (provider, provider_event_id)` deduplication |
| `qr-collection` | HMAC-SHA256 QR generation & single-use scan verification | Atomic `FOR UPDATE` transition `CONFIRMED -> COLLECTED` |
| `jobs` | `EXPIRE_RESERVATION`, `AUTO_REFUND`, `NOTIFY_USER` | `FOR UPDATE SKIP LOCKED`, exponential backoff, `DEAD_LETTER` |
| `reviews`, `support`, `notifications` | Post-collection reviews, support tickets, inbox | Reviews allowed only once per `COLLECTED` order |
| `admin` & `audit` | KYC review, moderation, analytics, immutable `audit_logs` | All privileged mutations recorded atomically |

## 3. Core Order & Inventory State Machine

```mermaid
stateDiagram-v2
  [*] --> RESERVED: Reserve stock (FOR UPDATE, +5m expiry job)
  RESERVED --> PAYMENT_PENDING: Initiate checkout
  RESERVED --> CANCELLED: Customer cancels (release stock)
  PAYMENT_PENDING --> CANCELLED: Customer cancels (release stock)
  RESERVED --> EXPIRED: 5m TTL + grace elapsed (release stock)
  PAYMENT_PENDING --> EXPIRED: 5m TTL + grace elapsed (release stock)
  RESERVED --> CONFIRMED: Payment captured (issue QR + pickup code)
  PAYMENT_PENDING --> CONFIRMED: Payment captured (issue QR + pickup code)
  EXPIRED --> REFUND_REQUIRED: Delayed capture after expiry (enqueue AUTO_REFUND)
  REFUND_REQUIRED --> REFUNDED: Auto-refund settled
  CONFIRMED --> COLLECTED: Authorized merchant scans single-use QR
  CONFIRMED --> REFUNDED: Admin/Merchant issues refund
```

## 4. Concurrency & Correctness Guarantees

1. **Zero Overselling**: Reservations acquire InnoDB row locks (`SELECT ... FOR UPDATE`) in ascending `listing_id` order (preventing deadlocks), assert `available_qty >= qty`, decrement `available_qty`, increment `reserved_qty`, insert `orders` + `order_items`, and enqueue `EXPIRE_RESERVATION` in the **same transaction**.
2. **Guaranteed Expiry Release**: No SQL-to-Redis dual-write race exists because `background_jobs` lives in the same InnoDB database. Additionally, reads and new payment attempts lazily honor `reservation_expires_at`.
3. **Single-Use QR**: Scanning locks the order row (`FOR UPDATE`), verifies HMAC signature + nonce + merchant/location staff authorization + `status = 'CONFIRMED'` + pickup time window, then transitions atomically to `COLLECTED`. Concurrent duplicate scans return `409 Conflict`.
4. **Idempotent Payments**: Every webhook validates `X-Razorpay-Signature` over raw bytes and inserts `(provider, event_id)` into `payment_webhook_events` before applying state transitions inside a transaction.
