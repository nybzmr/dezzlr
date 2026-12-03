# REST API Documentation

Base URL: `http://127.0.0.1:3001/api/v1`  
Interactive Swagger UI: `http://127.0.0.1:3001/docs`  
Health & Metrics: `/health`, `/ready`, `/metrics`

All error responses follow a uniform JSON envelope:

```json
{
  "statusCode": 409,
  "code": "INSUFFICIENT_INVENTORY",
  "message": "Only 1 remaining for \"Artisan Country Sourdough Loaf (700g)\"",
  "requestId": "uuid",
  "path": "/api/v1/reservations",
  "timestamp": "2026-12-04T00:00:00.000Z"
}
```

## Authentication & RBAC (`/auth`)

| Method | Path | Auth | Description |
|---|---|---|---|
| `POST` | `/auth/register/customer` | Public | Register a Customer account and issue access + refresh tokens |
| `POST` | `/auth/register/merchant` | Public | Register Merchant Owner + business + initial geospatial location (`PENDING` KYC) |
| `POST` | `/auth/login` | Public | Email/password login |
| `POST` | `/auth/refresh` | Public | Rotate refresh token (with token-family reuse detection) |
| `POST` | `/auth/logout` | Public | Revoke refresh token family |
| `GET` | `/auth/me` | Bearer | Current user profile & merchant verification context |

## Discovery (`/discovery`) — Customer Public

| Method | Path | Description |
|---|---|---|
| `GET` | `/discovery/listings` | Spatial search (`lat`, `lng`, `radiusKm`, `q`, `category`, `listingType`, `dietary`, `excludeAllergen`, `maxPricePaise`, `pickupWithinHours`, `sort`) |
| `GET` | `/discovery/listings/:id` | Full listing detail, food safety/allergens, pickup instructions & location reviews |

## Customer Orders, Payments, Reviews & Support

| Method | Path | Role | Description |
|---|---|---|---|
| `POST` | `/reservations` | `CUSTOMER` | Atomically reserve 1+ listings from a single merchant location (5-min hold) |
| `GET` | `/orders/my` | `CUSTOMER` | Customer booking history & active QR tickets |
| `GET` | `/orders/:id` | `CUSTOMER` | Order detail, countdown, event timeline & signed QR token (when `CONFIRMED`) |
| `POST` | `/orders/:id/cancel` | `CUSTOMER` | Cancel unpaid reservation and release inventory immediately |
| `POST` | `/orders/:orderId/payment/initiate` | `CUSTOMER` | Idempotent Razorpay checkout order creation |
| `POST` | `/orders/:orderId/payment/verify` | `CUSTOMER` | HMAC-SHA256 checkout signature verification & QR issuance |
| `POST` | `/orders/:orderId/payment/simulate` | `CUSTOMER` | Dev-mode Razorpay simulation (`success`, `failure`, `duplicate_webhook`, `delayed_after_expiry`) |
| `POST` | `/payments/webhooks/razorpay` | Public (HMAC) | Raw-body HMAC-verified, deduplicated Razorpay webhook receiver |
| `POST` | `/reviews` | `CUSTOMER` | Submit verified rating/comment for a `COLLECTED` order |
| `POST` | `/support/tickets` | Authenticated | Open complaint, refund request, or order support ticket |
| `GET` | `/support/tickets/my` | Authenticated | View user's support tickets |
| `GET` | `/notifications` | Authenticated | List in-app notifications |
| `PATCH` | `/notifications/:id/read` | Authenticated | Mark notification read |

## Merchant Dashboard (`/merchant`)

| Method | Path | Role | Description |
|---|---|---|---|
| `GET` | `/merchant/me` | Owner / Staff | Merchant profile, verification status, locations, docs, staff |
| `PATCH` | `/merchant/me` | Owner | Update business info / masked payout account |
| `POST` | `/merchant/documents` | Owner | Submit FSSAI / registration KYC document |
| `POST` | `/merchant/locations` | Owner | Add additional store pickup location (`SRID 4326`) |
| `PATCH` | `/merchant/locations/:locationId/status` | Owner | Activate / deactivate location |
| `POST` | `/merchant/staff` | Owner | Add counter staff (optionally scoped to one location) |
| `GET` | `/merchant/listings` | Owner / Staff | List merchant food listings and live inventory counters |
| `POST` | `/merchant/listings` | Owner / Staff | Create surplus food listing (requires `VERIFIED` merchant for `ACTIVE`) |
| `PATCH` | `/merchant/listings/:id` | Owner / Staff | Update price, quantity (`>= reserved + collected`), window, food safety |
| `POST` | `/merchant/listings/:id/pause` | Owner / Staff | Pause active listing |
| `POST` | `/merchant/listings/:id/resume` | Owner / Staff | Resume paused listing |
| `POST` | `/merchant/listings/:id/withdraw` | Owner / Staff | Withdraw listing from sale |
| `GET` | `/merchant/orders` | Owner / Staff | View location-scoped customer bookings |
| `POST` | `/merchant/qr/verify` | Owner / Staff | Single-use atomic QR token or 6-char pickup code collection verification |
| `GET` | `/merchant/analytics` | Owner / Staff | Revenue, food saved (kg), CO2 avoided, top listings |
| `GET` | `/merchant/settlements` | Owner / Staff | Settled payouts & pending earned balance |

## Admin Dashboard (`/admin` & Refunds)

| Method | Path | Role | Description |
|---|---|---|---|
| `GET` | `/admin/analytics` | `ADMIN` | Platform GMV, rescued units, KYC queue, dead-letter jobs |
| `GET` | `/admin/merchants` | `ADMIN` | List merchants with KYC docs and locations |
| `POST` | `/admin/merchants/:id/verify` | `ADMIN` | Approve, reject, or suspend merchant |
| `GET` | `/admin/listings` | `ADMIN` | List all listings across merchants |
| `POST` | `/admin/listings/:id/moderate` | `ADMIN` | Block or restore listing |
| `GET` | `/admin/orders` | `ADMIN` | Search/inspect all platform orders |
| `POST` | `/orders/:orderId/refund` | `ADMIN` / Owner | Issue refund and record audit trail |
| `GET` | `/admin/users` | `ADMIN` | List users |
| `PATCH` | `/admin/users/:id/status` | `ADMIN` | Suspend or activate user |
| `GET` | `/admin/tickets` | `ADMIN` | Support complaints queue |
| `PATCH` | `/admin/tickets/:id` | `ADMIN` | Update ticket status & resolution notes |
| `GET` | `/admin/jobs` | `ADMIN` | Background queue & dead-letter monitor |
| `POST` | `/admin/jobs/:id/retry` | `ADMIN` | Retry failed / dead-letter job |
| `GET` | `/admin/audit-logs` | `ADMIN` | Immutable administrative audit log explorer |
| `POST` | `/admin/settlements/generate` | `ADMIN` | Batch settle `COLLECTED` merchant earnings |
