# System Architecture

Dezzlr is a transactional NestJS + MySQL marketplace with shared TypeScript domain validation (`@dezzlr/shared`) serving web and native Expo clients.

---

## 1. Topology

```
Customer Web (:5173) ──┐
Customer Mobile (Expo) ┼──▶ NestJS 11 REST API (:3001/api/v1) ──▶ MySQL 8.4/9.x (:3307)
Merchant Portal (:5174)┼         ▲                                     ▲
Admin Portal (:5175) ──┘         │                                     │
                           Webhook Ingest                     In-Process Job Worker
                         (Razorpay HMAC + IP)              (SELECT ... FOR UPDATE SKIP LOCKED)
```

---

## 2. Core Data & Concurrency Invariants

1. **Integer Paise Arithmetic**: Monetary inputs, prices, fees, taxes, refunds, payables, and payouts are stored and computed strictly in integer paise (`INT` / `BIGINT`). Shared pricing rules live in [`packages/shared/src/money.ts`](packages/shared/src/money.ts).
2. **Deterministic Lock Ordering**: Every state mutation on an order runs inside an InnoDB transaction beginning with `SELECT ... FOR UPDATE` on `orders`, acquiring subsequent row locks in fixed order:
   `orders` -> `payment_attempts` -> `users` (when applicable) -> `food_listings` (`ORDER BY id ASC`) -> ledgers (`merchant_payables`, `order_disputes`).
3. **Money Conservation Invariant**: Settled paid orders satisfy:
   `amount_charged_paise = refunded_paise + merchant_gross_payable_paise + platform_fee_kept_paise`.
4. **Dietary Consistency Validation**: [`resolveListingDietary`](packages/shared/src/schemas.ts) and [`createListingSchema`](packages/shared/src/schemas.ts) enforce strict alignment between `dietaryType` (`VEG`, `EGG`, `NON_VEG`), allergens (`EGGS`), and dietary tags (`VEG`, `VEGAN`, `JAIN`, `EGG`, `NON_VEG`).
5. **Single-Use Counter QR Handover**: QR payloads embed HMAC-SHA256 signatures redeemed inside an `orders FOR UPDATE` transaction (`qr_nonce`, `qr_token_hash`, `pickup_code`) to guarantee single-use collection.

---

## 3. Order & Settlement Lifecycle

Defined in [`packages/shared/src/state-machine.ts`](packages/shared/src/state-machine.ts):

- **Reservation & Prepay**: `FEE_PENDING` / `RESERVED` -> `PAYMENT_PENDING` -> `CONFIRMED`
- **Cancellation & Expiry**:
  - Unpaid expiry (`EXPIRE_RESERVATION`) -> `EXPIRED` (stock released)
  - Customer early cancel before cutoff -> `CANCELLED` (automated refund queued)
  - Merchant cancel -> `MERCHANT_CANCELLED` or `FOOD_SAFETY_BLOCKED` (full refund queued)
- **Pickup Collection**: `CONFIRMED` -> `COLLECTED` (`merchant_payables` row created in `PENDING_HOLD` -> `ELIGIBLE` after hold period)
- **Missed Pickup (No-Show)**:
  - Expired pickup window + grace -> `NO_SHOW` with merchant decision deadline (`seller_decision_hours`)
  - Merchant chooses `RESOLD` -> `REFUNDED` (food amount refunded to customer; platform fee retained)
  - Merchant chooses `UNSOLD` -> `NO_SHOW_FORFEITED` (food payable created for merchant; platform fee retained)
  - Deadline timeout (`SELLER_DECISION_TIMEOUT`) -> applies configured default outcome (`REFUND_CUSTOMER` or `KEEP_FOR_MERCHANT`)

---

## 4. Transactional Background Worker

Scheduled inside the MySQL `background_jobs` table (`SELECT ... FOR UPDATE SKIP LOCKED`) in [`apps/api/src/modules/jobs/jobs-worker.service.ts`](apps/api/src/modules/jobs/jobs-worker.service.ts):

- `EXPIRE_RESERVATION` — releases held stock on unconfirmed orders past TTL + grace
- `AUTO_REFUND` — dispatches refunds and reconciles settlement ledgers
- `RECONCILE_PAYMENT` / `RECONCILE_GATEWAY` — checks pending gateway capture/refund state
- `PICKUP_REMINDER` — sends upcoming pickup notifications
- `DETECT_NO_SHOWS` — transitions overdue uncollected `CONFIRMED` orders to `NO_SHOW`
- `SELLER_DECISION_REMINDER` / `SELLER_DECISION_TIMEOUT` — notifies merchants and settles overdue no-show decisions
- `PAYOUT_ELIGIBILITY` — promotes `PENDING_HOLD` payables to `ELIGIBLE` once hold/dispute windows clear
- `NOTIFY_USER` — writes inbox alerts and dispatches Expo push notifications

---

## 5. Authentication & Multi-Surface Session Isolation

- **Access & Refresh Tokens**: Short-lived access JWTs stay memory-only on web and in hardware-backed `SecureStore` on mobile. Refresh tokens are rotated single-use inside `refresh_tokens` with family revocation on token reuse.
- **Per-Surface Cookie Isolation**: Web clients pass `X-Client-Surface` (`customer`, `merchant`, `admin`), scoping `HttpOnly` refresh cookies (`dezzlr_refresh_customer`, `dezzlr_refresh_merchant`, `dezzlr_refresh_admin`) so multiple portals running under one hostname do not overwrite or invalidate each other.
- **Client Synchronization**: [`createWebSessionCoordinator`](packages/shared/src/session-coordinator.ts) prevents React `<StrictMode>` double-mounts, concurrent `401` bursts, and multiple tabs from triggering duplicate token-rotation requests.
- **Google OAuth & Phone Gating**: `POST /api/v1/auth/google` verifies RS256 Google OIDC tokens against cached JWKS (with a development chooser mode gated to non-production). Reservation holds require prior SMS OTP phone verification.
- **Payout Encryption**: Merchant bank details are encrypted at rest with AES-256-GCM (`PAYOUT_DATA_KEY`).
