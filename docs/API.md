# REST API Documentation

Base URL: `http://127.0.0.1:3001/api/v1`  
Interactive Swagger UI: `http://127.0.0.1:3001/docs`  
Operational Probes: `GET /health`, `GET /ready`, `GET /metrics`

All error responses return a uniform JSON envelope:

```json
{
  "statusCode": 409,
  "code": "INSUFFICIENT_INVENTORY",
  "message": "Only 1 remaining for \"Fresh Sourdough Boule\"",
  "requestId": "uuid",
  "path": "/api/v1/reservations",
  "timestamp": "2026-12-04T00:00:00.000Z"
}
```

Rate-limited endpoints emit `X-RateLimit-Limit`, `X-RateLimit-Remaining`, and `X-RateLimit-Reset` headers and return `429 RATE_LIMIT_EXCEEDED` when exceeded.

## Public Platform Configuration

| Method | Path | Description |
|---|---|---|
| `GET` | `/config/public` | Active reservation fee formula, tax mode notice, cancellation/no-show copy, grievance officer contact, and Lakhimpur locality presets |

## Authentication, OTP & Locale (`/auth`)

| Method | Path | Auth | Description |
|---|---|---|---|
| `POST` | `/auth/register/customer` | Public | Register Customer; issues access token + sets HttpOnly `dezzlr_refresh` cookie (plus body `refreshToken` for mobile) |
| `POST` | `/auth/register/merchant` | Public | Register Merchant Owner + store + first pickup location (`PENDING` KYC; no commission fields) |
| `POST` | `/auth/login` | Public | Email/password login (`X-Client-Platform: mobile` marks native refresh behavior) |
| `POST` | `/auth/refresh` | Public | Rotate refresh token from cookie or body; reuse revokes entire token family |
| `POST` | `/auth/logout` | Public | Revoke refresh token family & clear `dezzlr_refresh` cookie |
| `GET` | `/auth/me` | Bearer | Current user profile, `phoneVerified`, `preferredLocale`, merchant status |
| `POST` | `/auth/phone/request-otp` | Bearer | Generate hashed 6-digit phone OTP (`devOtpPreview` returned only outside production) |
| `POST` | `/auth/phone/verify-otp` | Bearer | Verify 6-digit OTP and mark `phone_verified_at` |
| `PATCH` | `/auth/preferences` | Bearer | Persist user `preferredLocale` (`en` or `hi`) |

## Hyperlocal Discovery (`/discovery`)

| Method | Path | Description |
|---|---|---|
| `GET` | `/discovery/listings` | Spatial search defaulting to Lakhimpur (`27.9462, 80.7787`, `8 km`), excluding expired FSSAI listings; returns `estimatedReservationFeePaise` and `estimatedPayAtPickupPaise` |
| `GET` | `/discovery/listings/:id` | Listing detail, safety/allergen tags, pickup instructions, fees, and location reviews |

## Customer Reservations, Reservation-Fee Payments, Notifications & Safety

| Method | Path | Role | Description |
|---|---|---|---|
| `POST` | `/reservations` | `CUSTOMER` | Atomically hold single-location items (`FEE_PENDING`), calculate backend reservation fee in paise, store fee & policy snapshot |
| `GET` | `/orders/my` | `CUSTOMER` | Reservation history with separated `payNowPaise` (Dezzlr fee) and `payAtPickupPaise` (store due), `dezzlrReceiptNumber`, QR when `CONFIRMED` |
| `GET` | `/orders/:id` | `CUSTOMER` | Single reservation detail, countdown, event history, and signed QR token |
| `POST` | `/orders/:id/cancel` | `CUSTOMER` | Cancel reservation; queues reservation-fee refund automatically if `CONFIRMED` before configurable cutoff window |
| `POST` | `/orders/:orderId/payment/initiate` | `CUSTOMER` | Create Razorpay order strictly for `reservation_fee_paise + tax` (idempotent) |
| `POST` | `/orders/:orderId/payment/verify` | `CUSTOMER` | Verify HMAC checkout signature, capture fee, generate `DZ-FEE-*` receipt & QR, enqueue pickup reminder |
| `POST` | `/orders/:orderId/payment/simulate` | `CUSTOMER` | Test/dev-only fee payment simulator (`403` in `production`/`staging`) |
| `POST` | `/payments/webhooks/razorpay` | Public (HMAC) | Verify `X-Razorpay-Signature` over raw bytes, deduplicate event ID, handle `payment.captured` (incl. delayed refund) & `payment.failed` stock release |
| `POST` | `/reviews` | `CUSTOMER` | Submit verified rating/comment for `COLLECTED` reservation |
| `POST` | `/support/tickets` | Authenticated | Create customer/order support ticket |
| `GET` | `/support/tickets/my` | Authenticated | List current user's tickets |
| `POST` | `/incidents` | Authenticated | Report a food safety incident against a merchant/listing/order |
| `GET` | `/notifications` | Authenticated | Fetch persistent in-app notification inbox |
| `PATCH` | `/notifications/:id/read` | Authenticated | Mark notification read |
| `POST` | `/notifications/push-tokens` | Authenticated | Register Expo push token (`ios`, `android`, `web`) |
| `DELETE` | `/notifications/push-tokens` | Authenticated | Deactivate Expo push token (e.g., on logout) |

## Merchant Dashboard (`/merchant`)

| Method | Path | Role | Description |
|---|---|---|---|
| `GET` | `/merchant/me` | Owner / Staff | Merchant profile, FSSAI validity/status, locations, private KYC doc metadata, staff |
| `PATCH` | `/merchant/me` | Owner | Update business details, `fssaiValidUntil`, `contactPhone` |
| `POST` | `/merchant/documents/upload` | Owner | Multipart private KYC upload (PDF/JPEG/PNG/WEBP, magic-byte checked, max 5 MB) |
| `POST` | `/merchant/documents` | Owner | Disabled (`400 PUBLIC_URL_DOC_REJECTED`); arbitrary external URLs rejected |
| `GET` | `/merchant/documents/:docId/file` | Owner | Stream private uploaded KYC file for own merchant (`404` across tenants) |
| `POST` | `/merchant/locations` | Owner | Add store location (`SRID 4326`) |
| `PATCH` | `/merchant/locations/:locationId/status` | Owner | Toggle active state |
| `POST` | `/merchant/staff` | Owner | Add counter staff (optionally locked to one `locationId`) |
| `GET/POST/PATCH` | `/merchant/listings` | Owner / Staff | Manage surplus listings (`fssai_status='VERIFIED'` and active expiry required for `ACTIVE`) |
| `POST` | `/merchant/listings/:id/{pause,resume,withdraw}` | Owner / Staff | Transition listing availability |
| `GET` | `/merchant/orders` | Owner / Staff | Location-scoped reservation queue |
| `POST` | `/merchant/orders/:id/cancel` | Owner / Staff | Cancel reservation & queue customer fee refund; `unsafeFood=true` blocks listing and logs incident |
| `POST` | `/merchant/qr/inspect` | Owner / Staff | Step 1 at pickup: verify QR/code read-only and return reserved items, allergens, and offline food balance due |
| `POST` | `/merchant/qr/collect` | Owner / Staff | Step 2 at pickup (alias `/merchant/qr/verify`): atomically transition `CONFIRMED -> COLLECTED` with required `offlinePaymentMethod`, `confirmedAmountPaise`, `paymentReceivedConfirmed=true`, `foodHandedOverConfirmed=true` |
| `GET` | `/merchant/analytics` | Owner / Staff | Direct food collection stats (`UPI`/`CASH`/`CARD_OTHER` totals), waste impact, top listings |
| `GET` | `/merchant/settlements` | Owner / Staff | **Deprecated** read-only historical notice (`settlements` retired) |

## Admin Governance (`/admin` & Refunds)

| Method | Path | Role | Description |
|---|---|---|---|
| `GET` | `/admin/analytics` | `ADMIN` | Separated `dezzlrRevenue` (reservation fees & tax) vs `merchantDirectFoodMetrics`, FSSAI alerts, operations queue |
| `GET/PATCH` | `/admin/settings` | `ADMIN` | Update reservation fee formula, tax mode, cancellation cutoff/copy, and grievance officer contact |
| `GET` | `/admin/merchants` | `ADMIN` | Merchant list with KYC doc metadata & FSSAI status |
| `GET` | `/admin/documents/:docId/file` | `ADMIN` | Privately stream uploaded merchant KYC file |
| `POST` | `/admin/merchants/:id/verify` | `ADMIN` | Approve (`VERIFIED`), `REJECTED`, or `SUSPENDED` + update `fssaiValidUntil` |
| `GET` | `/admin/listings` & `POST /admin/listings/:id/moderate` | `ADMIN` | Inspect & block/restore listings |
| `GET` | `/admin/orders` | `ADMIN` | Search reservations showing fee collected vs pay-at-store value |
| `POST` | `/orders/:orderId/refund` | `ADMIN` / Owner | Refund Dezzlr reservation fee (with immutable audit record) |
| `GET` & `PATCH /admin/incidents/:id` | `ADMIN` | Investigate food safety incidents & optionally block offending listing |
| `GET/PATCH` | `/admin/tickets`, `/admin/users`, `/admin/jobs`, `/admin/audit-logs` | `ADMIN` | Ticket resolution, user status, background job monitoring/retry, immutable audit log |
| `POST` | `/admin/settlements/generate` | `ADMIN` | **Permanently Disabled (`410 SETTLEMENTS_DEPRECATED`)** |
