# Dezzlr — System Architecture

## 1. High-Level Overview

Dezzlr is a **pickup-only surplus-food reservation marketplace** built as a TypeScript monorepo with a **NestJS 11 modular monolith** backed by **MySQL (InnoDB)** — intentionally avoiding premature microservices, Redis, or Kafka while guaranteeing strict ACID correctness for inventory, reservation fees, single-use QR pickups, and asynchronous background jobs.

```mermaid
flowchart LR
  MApp["Customer Native App (Expo React Native)"] -->|Bearer JWT + Refresh JSON| API
  WebC["Customer Web Fallback (:5173)"] -->|In-Memory JWT + HttpOnly Cookie| API
  WebM["Merchant Dashboard (:5174)"] -->|In-Memory JWT + HttpOnly Cookie| API
  WebA["Admin Console (:5175)"] -->|In-Memory JWT + HttpOnly Cookie| API

  API["NestJS 11 Modular Monolith (:3001)"]
  API <-->|"ACID Tx + FOR UPDATE + SRID 4326"| DB[("MySQL InnoDB")]
  API <-->|"Reservation Fee Only (Orders & Webhooks)"| RZP["Razorpay Gateway"]
  API -->|"Private KYC Files (chmod 0600)"| FS["Private Upload Dir"]
  W["Job Worker (FOR UPDATE SKIP LOCKED)"] <--> DB
  W -->|"Expo Push HTTP + DB Inbox"| EXPO["Expo Push API"]
```

## 2. Backend Module Boundaries (`apps/api/src/modules`)

| Module | Responsibility | Key Invariants |
|---|---|---|
| `observability` | Request IDs, structured JSON logs, `/health`, `/ready`, `/metrics` | DB ping probe on `/ready` |
| `database` | `mysql2/promise` pool (`UTC +00:00`, optional SSL), forward-only SQL runner | Parameterized SQL only; transactions execute under `READ COMMITTED` |
| `platform` | Runtime `platform_settings` (Lakhimpur launch area, fee formula, tax mode, cancellation policy, grievance contact) | `/config/public` exposes active fee rules & disclaimers; `PATCH /admin/settings` audits mutations |
| `auth` | Customer/Merchant registration, login, rotating refresh tokens, phone OTP (`request-otp`/`verify-otp`), locale prefs | `scrypt` salted hashes; reuse revokes token family; web uses HttpOnly `dezzlr_refresh` cookie while mobile (`X-Client-Platform: mobile`) uses `expo-secure-store` |
| `merchants` | Onboarding, private multipart KYC uploads (`PrivateStorageService`), multi-location CRUD, counter staff scoping, direct food collection analytics | Arbitrary external KYC URLs rejected (`400`); binary downloads restricted to owning merchant or admin |
| `catalog` | Listings CRUD, pause/resume/withdraw, `batch_code`, allergen/dietary safety tags | Requires merchant `verification_status='VERIFIED'`, `fssai_status='VERIFIED'`, and unexpired `fssai_valid_until` to publish `ACTIVE` |
| `discovery` | Spatial discovery around Lakhimpur (`27.9462, 80.7787`), filters, fee preview | `SPATIAL INDEX` bounding box (`MBRContains`) + `ST_Distance_Sphere`; excludes expired FSSAI listings |
| `reservations` | Single-location reservations, snapshotted reservation fee calculation, customer & merchant cancellations | Locks `food_listings` in sorted `id ASC` order (`FOR UPDATE`); creates `FEE_PENDING` orders; snapshots `fee_config_snapshot_json` & `cancellation_policy_snapshot` |
| `payments` | Idempotent fee checkout, Razorpay HMAC checkout/webhook verification, delayed capture auto-refund, reconciliation | Charges strictly `reservation_fee_paise + reservation_fee_tax_paise`; `UNIQUE (provider, provider_event_id)` deduplicates webhooks; simulation rejected in `production` / `staging` |
| `qr-collection` | HMAC-SHA256 QR token signing + 2-step counter verification (`inspect` + `collect`) | Atomic `FOR UPDATE` `CONFIRMED -> COLLECTED` transition requiring explicit `offlinePaymentMethod`, `confirmedAmountPaise`, `paymentReceivedConfirmed=true`, and `foodHandedOverConfirmed=true` |
| `jobs` | `EXPIRE_RESERVATION`, `AUTO_REFUND`, `NOTIFY_USER`, `RECONCILE_PAYMENT`, `PICKUP_REMINDER` | `FOR UPDATE SKIP LOCKED`, stale lease recovery, exponential backoff; unsupported job types throw so retries escalate to `DEAD_LETTER` |
| `notifications`, `reviews`, `support` | Expo Push token lifecycle, persistent inbox, `COLLECTED`-gated reviews, support tickets & food safety incidents | Multi-channel notification fallback cleanly persists inbox rows even without Expo push tokens |
| `admin` & `audit` | KYC/FSSAI verification, moderation, separated Dezzlr fee vs merchant direct food analytics, incident desk, immutable `audit_logs` | `POST /admin/settlements/generate` disabled with `410 Gone` |

## 3. Reservation-Fee & Pickup Lifecycle State Machine

```mermaid
stateDiagram-v2
  [*] --> FEE_PENDING: Create reservation (lock stock FOR UPDATE, hold 5m, snapshot fee)
  FEE_PENDING --> PAYMENT_PENDING: Initiate reservation-fee checkout
  FEE_PENDING --> EXPIRED: 5m TTL elapsed (release stock)
  PAYMENT_PENDING --> EXPIRED: 5m TTL elapsed (release stock)
  FEE_PENDING --> CANCELLED: Customer cancels prior to payment (release stock)
  PAYMENT_PENDING --> CANCELLED: Payment failed / customer cancels (release stock)
  FEE_PENDING --> CONFIRMED: Reservation fee captured (issue DZ-FEE receipt + QR token)
  PAYMENT_PENDING --> CONFIRMED: Reservation fee captured (issue DZ-FEE receipt + QR token)
  EXPIRED --> REFUND_REQUIRED: Delayed capture after expiry (queue AUTO_REFUND fee)
  CONFIRMED --> COLLECTED: 2-step QR inspect + merchant confirms direct food pay & handover
  CONFIRMED --> CANCELLED: Customer cancels inside non-refundable cutoff
  CONFIRMED --> REFUND_REQUIRED: Customer cancels before cutoff / Merchant cancels / Unsafe food stop
  CONFIRMED --> FOOD_SAFETY_BLOCKED: Audit event logged on unsafe food stop (flows to REFUND_REQUIRED)
  REFUND_REQUIRED --> REFUNDED: AUTO_REFUND or Admin fee refund processed
```

## 4. Security & Privacy Hardening

- **Fail-Closed Startup Validation (`apps/api/src/config/env.ts`)**: When `NODE_ENV=production`, startup aborts if any signing secret / DB password matches dev placeholders or is shorter than 32 chars, if `PAYMENT_PROVIDER=simulated_razorpay`, or if `CORS_ORIGINS=*`.
- **Web vs Mobile Auth Transport**: Web SPAs (`customer-web`, `merchant`, `admin`) hold access tokens only in JavaScript memory (mitigating XSS token theft) and authenticate refresh calls via `HttpOnly`, `SameSite=Lax` cookies. The native Expo app uses encrypted OS storage (`expo-secure-store`).
- **Rate Limiting & Headers**: Fixed-window IP throttling protects auth (`RATE_LIMIT_AUTH_PER_MIN`), payment/webhook (`RATE_LIMIT_PAYMENT_PER_MIN`), QR verification (`RATE_LIMIT_QR_PER_MIN`), and global routes, paired with Helmet CSP headers and `X-Request-Id` tracing.
- **Private KYC Uploads**: `POST /api/v1/merchant/documents/upload` inspects file magic bytes (PDF/JPEG/PNG/WEBP, max 5 MB), writes files with `0600` permissions outside static web directories (`PRIVATE_UPLOAD_DIR`), and streams binaries only to authenticated owners or admins.
