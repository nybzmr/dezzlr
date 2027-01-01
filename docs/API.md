# Dezzlr API Reference (`v1`)

Client developers use this reference for request paths, permissions and payment semantics.

Base URL: `/api/v1` (default local API origin `http://localhost:3001/api/v1`).
All currency amounts use **integer paise**. The [API modules](../apps/api/src/modules) define routes and authorization.

---

## 1. Authentication, Phone Verification & Profile (`/auth`)

| Method & Path | Auth | Purpose |
| --- | --- | --- |
| `POST /auth/register/customer` | Public | Register with current noticeVersion (returns access token, user profile, and refresh token/cookie) |
| `POST /auth/register/merchant` | Public | Register a shop manager account, initial business record, and store location |
| `POST /auth/login` | Public | Email and password. Hosted admins must also provide a six-digit `authenticatorCode`. Five failures in five minutes trigger HTTP 429. Sets `X-Client-Surface`-scoped `HttpOnly` refresh cookie on web and returns `refreshToken` for native mobile |
| `POST /auth/google` | Public | Verify Google OIDC ID token via JWKS (or `dev-google:` tokens in non-production simulated mode) and sign in or provision a `CUSTOMER` account |
| `POST /auth/refresh` | Public | Rotate refresh token from surface cookie (`dezzlr_refresh_customer\|merchant\|admin`) or request body |
| `POST /auth/logout` | Public | Revoke the active refresh token and clear the surface cookie |
| `GET /auth/me` | Any auth | Current user profile (`dietPreference`, `preferredCity`, `preferredLocalityId`, `notificationsEnabled`, and order `stats`. `paidOrders` counts PAID including pending pickup, `collectedOrders` counts collected pickups, and `totalOrders` includes holds) |
| `PATCH /auth/me` | Any auth | Update `fullName`, `email`, `preferredLocale`, `dietPreference` (`ALL\|VEG\|EGG\|NON_VEG`), `preferredCity`, `preferredLocalityId`, and `notificationsEnabled` |
| `PATCH /auth/preferences` | Any auth | Update `preferredLocale` |
| `POST /auth/phone/request-otp` | Any auth | Issue a 6-digit phone verification OTP (`console` in dev/test; MSG91 in production) |
| `POST /auth/phone/verify-otp` | Any auth | Verify phone OTP and set `verified_phone` and `phone_verified_at` |
| `DELETE /auth/me` | `CUSTOMER` | Remove profile contacts and revoke access. [Linked records remain](#pilot-controls) (returns `409` while active holds, confirmed pickups, or open disputes exist) |

---

## 2. Discovery & Favorites (`/discovery`, `/favorites`)

| Method & Path | Auth | Purpose |
| --- | --- | --- |
| `GET /discovery/stores` · `GET /discovery/stores/:locationId` | Public | Nearby shops and a selected location’s catalogue. With `q` (up to 100 characters), each shop includes up to three `matchingItems` with listing ID, title and fee-inclusive total in paise. A shop-only match leaves this list empty. |
| `GET /discovery/listings` | Public | Nearby `ACTIVE` itemized listings filtered by `lat`, `lng`, `radiusKm`, `category`, `q`, `dietaryType` (`VEG\|EGG\|NON_VEG`), and `dietPreference` (`ALL\|VEG\|EGG\|NON_VEG`) |
| `GET /discovery/listings/:id` | Public | Listing detail including store FSSAI metadata, coordinates, food safety/allergens, `dietaryType`, `listingType`, `portionLabel`, pickup window, and estimated prepay totals |
| `GET /favorites` | `CUSTOMER` | Followed store locations with active listing counts |
| `POST /favorites/:locationId` | `CUSTOMER` | Follow a store location (`user_favorites`) for listing alerts |
| `DELETE /favorites/:locationId` | `CUSTOMER` | Unfollow a store location |

---

## 3. Reservations, Prepay Payments, Impact & Disputes

| Method & Path | Auth | Purpose |
| --- | --- | --- |
| `POST /reservations` | `CUSTOMER` | Lock the customer, check phone eligibility, lock listings in ID order, compute integer prepay breakdown, and create order (`FEE_PENDING`) |
| `GET /orders/my` | `CUSTOMER` | Customer orders with pickup window bounds, itemized details (`dietaryType`, `listingType`, `portionLabel`), missed-pickup time and settlement, dispute state, `pickupCode`, and `qrToken` |
| `GET /orders/impact` | `CUSTOMER` | Personal and community rescued order/savings metrics (`totalMoneySavedPaise`, `estimatedFoodSavedKg`, `recentRescues`) |
| `GET /orders/:id` | `CUSTOMER` | Full order detail with pickup instructions and store coordinates |
| `POST /orders/:id/cancel` | `CUSTOMER` | Release an unpaid hold. Paid orders return 409. |
| `POST /orders/:orderId/payment/initiate` | `CUSTOMER` | Create or reuse a `payment_attempts` row and return Razorpay order payload or hosted mobile checkout URL |
| `POST /orders/:orderId/payment/verify` | `CUSTOMER` | Verify checkout signature and payment details, then settle under [stock and refund rules](../ARCHITECTURE.md#consistency-and-failure-handling) |
| `POST /orders/:orderId/payment/simulate` | `CUSTOMER` | Development or test with simulated provider only. Outcome simulator (`success`, `failure`, `duplicate_webhook`, `delayed_after_expiry`) |
| `GET /checkout/:attemptId` | Public (signed query) | Hosted checkout HTML view for native mobile fallback/redirect flows |
| `POST /checkout/:attemptId/complete` | Public (signed payload) | Finalize hosted checkout attempt callback |
| `POST /payments/webhooks/razorpay` | Public (HMAC verified) | Idempotent Razorpay webhook receiver (`payment_webhook_events` deduplication) |
| `POST /orders/:id/dispute` | `CUSTOMER` | Submit dispute within 24 hours (`I_WAS_THERE`, `STORE_CLOSED`, `WRONG_FOOD`, `UNSAFE_FOOD`, `OTHER`) |
| `POST /reviews` | `CUSTOMER` | Submit 1–5 star rating and feedback for a `COLLECTED` order |

---

## 4. Merchant Portal (`/merchant/*`)

| Method & Path | Role | Purpose |
| --- | --- | --- |
| `GET /merchant/me` | Shop manager, staff | Read merchant profile details |
| `PATCH /merchant/me` | Shop manager | Update merchant profile details |
| `POST /merchant/documents/upload` | Shop manager | Upload private KYC/FSSAI documents as multipart files |
| `POST /merchant/documents` | Shop manager | Legacy URL submission returns HTTP 400 |
| `GET /merchant/documents/:docId/file` | Shop manager | Stream authorized private KYC document bytes |
| `POST /merchant/locations` · `PATCH /merchant/locations/:locationId/status` | Shop manager | Create locations or toggle active status |
| `POST /merchant/staff` | Shop manager | Add store counter staff member |
| `GET /merchant/analytics` | `MERCHANT_*` | Store revenue, rescued units, and order status breakdown |
| `GET /merchant/listings` · `POST /merchant/listings` · `PATCH /merchant/listings/:id` | `MERCHANT_*` | Manage itemized food listings with resolved `dietaryType` (`VEG\|EGG\|NON_VEG`) |
| `POST /merchant/listings/:id/pause` · `/resume` · `/withdraw` | `MERCHANT_*` | Listing availability transitions |
| `GET /merchant/orders` · `POST /merchant/orders/:id/cancel` | `MERCHANT_*` | List or cancel store orders. Paid cancellations request a full refund including fees and tax. Unsafe food also blocks the listing. [Other confirmed tickets remain at risk](LAUNCH_PLAN.md#food-listings). |
| `POST /merchant/qr/inspect` · `/collect` · `/verify` | `MERCHANT_*` | Inspect displays the order. Collect and verify recheck the QR or pickup code and atomically mark the order `COLLECTED` |
| `GET /merchant/no-shows` | Shop manager, staff | Read-only missed pickup history scoped to the merchant and assigned location. |
| `GET /merchant/payout-account` · `PUT /merchant/payout-account` | Shop manager | Read masked or update UPI VPA / AES-256-GCM encrypted bank payout details |
| `GET /merchant/payouts` · `GET /merchant/settlements` | `MERCHANT_*` | View `merchant_payables` holds, eligible items, and payout batch history |

---

## 5. Notifications, Support, Config & Admin

| Area | Endpoints |
| --- | --- |
| Notifications | `GET /notifications`, `PATCH /notifications/:id/read`, `POST /notifications/push-tokens`, `DELETE /notifications/push-tokens` |
| Support & Incidents | `POST /support/tickets`, `GET /support/tickets/my`, `POST /incidents` |
| Public Config | `GET /config/public` |
| Admin (`ADMIN`) | `GET /admin/analytics`, `GET /admin/merchants`, `GET /admin/merchants/:id/no-show-stats`, `GET /admin/documents/:docId/file`, `POST /admin/merchants/:id/verify`, `POST /admin/merchants/:id/payout-account/verify`, `GET /admin/listings`, `POST /admin/listings/:id/moderate`, `GET /admin/orders`, `GET /admin/users`, `PATCH /admin/users/:id/status`, `GET /admin/tickets`, `PATCH /admin/tickets/:id`, `GET /admin/incidents`, `PATCH /admin/incidents/:id`, `GET /admin/jobs`, `POST /admin/jobs/:id/retry`, `GET /admin/audit-logs`, `GET /admin/disputes`, `POST /admin/disputes/:id/resolve`, `GET /admin/payouts/eligible-preview`, `GET/POST /admin/payouts/batches`, `GET /admin/payouts/batches/:id`, `GET /admin/payouts/batches/:id/export.csv`, `POST /admin/payouts/batches/:id/mark-paid`, `GET /admin/finance/summary`, `POST /orders/:orderId/refund`, `GET/PATCH /admin/settings` |
| Health & Metrics | `GET /health`, `GET /ready`, `GET /metrics` at the internal root. Ready and metrics require `X-Metrics-Token` when configured. |

## Finance and merchant filters

`GET /admin/finance/summary` uses `from` and `to` for order creation time. Merchant orders and payouts use `fromDate` and `toDate`. Calendar dates include the entire IST day. Explicit timestamps require a UTC designator or numeric offset. Invalid dates and reversed ranges return HTTP 400 with `INVALID_DATE_RANGE`. The summary contract lives in packages/shared/src/finance.ts.

Batch CSV export and mark-paid return HTTP 409 with `PAYOUT_LEDGER_MISMATCH` if transfer totals or counts disagree with the underlying payables. Repeating a completed payment with the same reference preserves the recorded payment time.

## Payment and dispute policy

- The earliest pickup end in the basket controls all deadlines. New reservations close 10 minutes before that end (`409 BOOKING_CLOSED`). The payment deadline is the earlier of hold expiry and five minutes before pickup ends. The server checks the pickup buffer before initiating payment, before capture and under the order and stock locks after capture. An expired hold can still recover stock for a delayed confirmation only while more than five minutes remain.
- A late authorization is left uncaptured. The customer's order reports `authorizationNotCaptured` when recorded. A subsequent capture supersedes this notice and queues a full refund including fees. Replays do not issue another ticket or refund. A separate captured payment uses duplicate-payment recovery. A QR cannot be used after pickup ends. Ordinary no-shows on valid confirmed tickets retain the existing dispute policy.

- The customer sees **No cancellation after payment** before paying and in the terms.
- Dispute kinds include `STORE_CLOSED`, `I_WAS_THERE`, `WRONG_FOOD`, `UNSAFE_FOOD` and `OTHER`. Collected orders allow only wrong or unsafe food. Admin resolution accepts `REFUND_FULL` or `UPHELD`. Manual refunds cannot bypass these rules.
- Settings expose fixed policy descriptions. Admins can still set payout hold hours and open hold limits. Unsupported cancellation and merchant decision keys are rejected.
- A duplicate capture can return `DUPLICATE_REFUND_REQUIRED` or `DUPLICATE_REFUNDED` and a `duplicateRefundId`. The original order keeps its payment and pickup state. Finance reports extra captures in `duplicateCharges.outstandingPaise` and `duplicateCharges.refundedPaise` for the selected order dates.

See [settlement rules](DATABASE.md#pricing-and-settlement).

## Limitations

The endpoint list summarizes common workflows. The server validates each request against current credentials, scope and order state.

## Pilot controls

Admin can change `maxOrderValuePaise`, `maxDailyOrders`, `maxActiveShops`, `inviteOnly` and `reservationsPaused` via PATCH /admin/settings. PATCH /admin/users/:id/status accepts a customer `pilotInvited` boolean independently of account status. The [pilot plan](LAUNCH_PLAN.md#proposed-limits) defines counting and deployment choices. Role checks apply on the API across origins. A support ticket or incident with an order must refer to an order in scope. The listing on a report must match its merchant and any supplied order.

A merchant cancelling for unsafe food supplies `unsafeFood: true` and the affected `listingId` for a basket with multiple listings. Admin BLOCK permanently recalls the entire listing, including uncollected siblings. An incident needs an explicit block and a matching listing. Check the original safety event and subsequent refund status separately. Processor confirmation can be delayed. Merchant lists and inspection omit ticket credentials. The signed webhook response also omits them. Load the buyer ticket from the authenticated customer order.

The current draft notice version is `pilot-1`. POST /auth/register/customer and new account creation through /auth/google require `noticeVersion`. Existing customers can acknowledge via PATCH /auth/me before reserving. Acknowledgement records notice receipt. Optional alerts start off. Send a separate explicit `notificationsEnabled` boolean to record a choice. Withdrawal removes device tokens and suppresses future optional push delivery. Transactional inbox notices still apply. Bump the shared version and update translated notices and fixtures together after review.

Deletion removes profile contacts, referral links, device registrations, inbox, queued personal notifications, verification challenges and linked audit payloads. It scrubs review comments, closed support and dispute descriptions, linked payment webhook bodies and live gateway attempt payloads. It revokes refresh access and prevents reactivation. Normalized financial references, a suspended internal identity, consent and audit events, open cases, safety reports and potentially identifying free text, external copies and backups can remain. Keep unresolved cases restricted. A retention schedule, erasure requests for those copies, post-restore deletion reconciliation and processor obligations require owner and counsel decisions.

## Route permissions

The [route policy test](../apps/api/test/unit/route-policy.spec.ts) compares every controller method, path and role with this table. Owner and Staff are merchant roles. Signed in means any authenticated account. Record scope still needs handler-level checks.

| Method | Path | Role | References | Scope |
|---|---|---|---|---|
| GET | `/api/v1/admin/analytics` | Admin | — | Platform-wide administrative action or query |
| GET | `/api/v1/admin/sms-usage` | Admin | — | Current IST day aggregate paid SMS count |
| GET | `/api/v1/admin/merchants` | Admin | — | Platform-wide administrative action or query |
| GET | `/api/v1/admin/profile-requests` | Admin | — | Platform-wide administrative action or query |
| POST | `/api/v1/admin/profile-requests/:id/review` | Admin | Path | Platform-wide administrative action or query |
| GET | `/api/v1/admin/merchants/:id/no-show-stats` | Admin | Path | Platform-wide administrative action or query |
| GET | `/api/v1/admin/disputes` | Admin | — | Platform-wide administrative action or query |
| POST | `/api/v1/admin/disputes/:id/resolve` | Admin | Path | Platform-wide administrative action or query |
| GET | `/api/v1/admin/documents/:docId/file` | Admin | Path | Platform-wide administrative action or query |
| POST | `/api/v1/admin/merchants/:id/verify` | Admin | Path | Platform-wide administrative action or query |
| GET | `/api/v1/admin/listings` | Admin | — | Platform-wide administrative action or query |
| POST | `/api/v1/admin/listings/:id/moderate` | Admin | Path | Platform-wide administrative action or query |
| GET | `/api/v1/admin/orders` | Admin | — | Platform-wide administrative action or query |
| GET | `/api/v1/admin/users` | Admin | — | Platform-wide administrative action or query |
| PATCH | `/api/v1/admin/users/:id/status` | Admin | Path | Platform-wide administrative action or query |
| GET | `/api/v1/admin/tickets` | Admin | — | Platform-wide administrative action or query |
| PATCH | `/api/v1/admin/tickets/:id` | Admin | Path | Platform-wide administrative action or query |
| GET | `/api/v1/admin/incidents` | Admin | — | Platform-wide administrative action or query |
| PATCH | `/api/v1/admin/incidents/:id` | Admin | Path | Platform-wide administrative action or query |
| GET | `/api/v1/admin/jobs` | Admin | — | Platform-wide administrative action or query |
| POST | `/api/v1/admin/jobs/:id/retry` | Admin | Path | Platform-wide administrative action or query |
| GET | `/api/v1/admin/audit-logs` | Admin | — | Platform-wide administrative action or query |
| POST | `/api/v1/auth/register/customer` | Public | — | New account |
| POST | `/api/v1/auth/register/merchant` | Public | — | New account |
| POST | `/api/v1/auth/login` | Public | — | Account credentials |
| POST | `/api/v1/auth/google` | Public | — | Google identity and client surface |
| POST | `/api/v1/auth/email/request-otp` | Signed in | — | Current user ID |
| POST | `/api/v1/auth/email/verify-otp` | Signed in | — | Current user ID |
| POST | `/api/v1/auth/email/change/request-otp` | Signed in | — | Current user ID |
| POST | `/api/v1/auth/email/change/confirm` | Signed in | — | Current user ID |
| POST | `/api/v1/auth/password/forgot/request-otp` | Public | — | Recovery identity or proof for supplied account |
| POST | `/api/v1/auth/password/forgot/verify-otp` | Public | — | Recovery identity or proof for supplied account |
| POST | `/api/v1/auth/password/forgot/google` | Public | — | Recovery identity or proof for supplied account |
| POST | `/api/v1/auth/password/reset` | Public | — | Password reset token |
| POST | `/api/v1/auth/password/change/request-otp` | Signed in | — | Current user ID |
| POST | `/api/v1/auth/password/change` | Signed in | — | Current user ID |
| POST | `/api/v1/auth/refresh` | Public | — | Presented refresh session |
| POST | `/api/v1/auth/logout` | Public | — | Presented session and client surface |
| GET | `/api/v1/auth/me` | Signed in | — | Current user ID |
| PATCH | `/api/v1/auth/me` | Signed in | Body (locality preference) | Current user ID |
| POST | `/api/v1/auth/phone/request-otp` | Signed in | — | Current user ID |
| POST | `/api/v1/auth/phone/verify-otp` | Signed in | — | Current user ID |
| POST | `/api/v1/auth/phone/change/request-otp` | Signed in | — | Current user ID |
| POST | `/api/v1/auth/phone/change/confirm` | Signed in | — | Current user ID |
| PATCH | `/api/v1/auth/preferences` | Signed in | — | Current user ID |
| DELETE | `/api/v1/auth/me` | Customer | — | Current user ID |
| GET | `/api/v1/merchant/listings` | Owner, Staff | — | Associated merchant |
| POST | `/api/v1/merchant/listings` | Owner, Staff | Body (product, prior listing, location) | Associated merchant and staff location |
| POST | `/api/v1/merchant/listings/:id/republish` | Owner, Staff | Path, Body (product, prior listing, location) | Associated merchant and staff location |
| PATCH | `/api/v1/merchant/listings/:id` | Owner, Staff | Path | Associated merchant and staff location |
| POST | `/api/v1/merchant/listings/:id/pause` | Owner, Staff | Path | Associated merchant |
| POST | `/api/v1/merchant/listings/:id/publish` | Owner, Staff | Path | Associated merchant |
| POST | `/api/v1/merchant/listings/:id/resume` | Owner, Staff | Path | Associated merchant |
| POST | `/api/v1/merchant/listings/:id/withdraw` | Owner, Staff | Path | Associated merchant |
| POST | `/api/v1/merchant/listings/:id/archive` | Owner, Staff | Path | Associated merchant and staff location |
| DELETE | `/api/v1/merchant/listings/:id` | Owner, Staff | Path | Associated merchant and staff location |
| GET | `/api/v1/merchant/products` | Owner, Staff | — | Associated merchant product catalogue |
| GET | `/api/v1/merchant/products/:id` | Owner, Staff | Path | Associated merchant product catalogue |
| POST | `/api/v1/merchant/products` | Owner, Staff | — | Associated merchant product catalogue |
| PATCH | `/api/v1/merchant/products/:id` | Owner, Staff | Path | Associated merchant product catalogue |
| POST | `/api/v1/merchant/products/:id/archive` | Owner, Staff | Path | Associated merchant product catalogue |
| DELETE | `/api/v1/merchant/products/:id` | Owner, Staff | Path | Associated merchant product catalogue |
| GET | `/api/v1/discovery/stores` | Public | — | Public catalogue, media or configuration |
| GET | `/api/v1/discovery/stores/:locationId` | Public | Path | Public catalogue, media or configuration |
| GET | `/api/v1/discovery/listings` | Public | — | Public catalogue, media or configuration |
| GET | `/api/v1/discovery/listings/:id` | Public | Path | Public catalogue, media or configuration |
| GET | `/api/v1/favorites` | Customer | — | Current user and location |
| POST | `/api/v1/favorites/:locationId` | Customer | Path | Current user and location |
| DELETE | `/api/v1/favorites/:locationId` | Customer | Path | Current user and location |
| POST | `/api/v1/orders/:id/dispute` | Customer | Path | Customer ID on order or customer aggregate |
| GET | `/api/v1/merchant/media` | Owner, Staff | — | Associated merchant |
| POST | `/api/v1/merchant/media/upload` | Owner, Staff | — | Associated merchant |
| GET | `/api/v1/media/:id` | Public | Path | Public catalogue, media or configuration |
| GET | `/api/v1/merchant/me` | Owner, Staff | — | Associated merchant |
| PATCH | `/api/v1/merchant/me` | Owner | — | Associated merchant |
| POST | `/api/v1/merchant/documents/upload` | Owner | — | Associated merchant documents |
| POST | `/api/v1/merchant/documents` | Owner | — | Associated merchant documents |
| GET | `/api/v1/merchant/documents/:docId/file` | Owner | Path | Associated merchant documents |
| POST | `/api/v1/merchant/locations` | Owner | — | Associated merchant pickup locations |
| PATCH | `/api/v1/merchant/locations/:locationId` | Owner | Path | Associated merchant pickup locations |
| PATCH | `/api/v1/merchant/locations/:locationId/status` | Owner | Path | Associated merchant pickup locations |
| POST | `/api/v1/merchant/staff` | Owner | Body (location) | Associated merchant staff records |
| PATCH | `/api/v1/merchant/staff/:staffId` | Owner | Path, Body (location) | Associated merchant staff records |
| GET | `/api/v1/merchant/profile-requests` | Owner | — | Associated merchant |
| POST | `/api/v1/merchant/profile-requests` | Owner | — | Associated merchant |
| GET | `/api/v1/merchant/analytics` | Owner, Staff | — | Associated merchant |
| GET | `/api/v1/merchant/no-shows` | Owner, Staff | — | Associated merchant and staff location where assigned |
| GET | `/api/v1/notifications` | Signed in | — | Current user inbox or device token |
| PATCH | `/api/v1/notifications/read-all` | Signed in | — | Current user inbox or device token |
| PATCH | `/api/v1/notifications/:id/read` | Signed in | Path | Current user inbox or device token |
| POST | `/api/v1/notifications/push-tokens` | Signed in | — | Current user inbox or device token |
| DELETE | `/api/v1/notifications/push-tokens` | Signed in | — | Current user inbox or device token |
| GET | `/health` | Public | — | Liveness |
| GET | `/ready` | Public | — | Configured metrics token and DB ping |
| GET | `/metrics` | Public | — | Configured metrics token |
| POST | `/api/v1/orders/:orderId/payment/initiate` | Customer | Path | Customer ID on order or customer aggregate |
| GET | `/api/v1/checkout/:attemptId` | Public | Path | Checkout token bound to attempt and customer |
| POST | `/api/v1/checkout/:attemptId/complete` | Public | Path, Body (gateway order and payment) | Checkout token bound to attempt and customer |
| POST | `/api/v1/orders/:orderId/payment/verify` | Customer | Path, Body (gateway order and payment) | Customer ID on order or customer aggregate |
| POST | `/api/v1/orders/:orderId/payment/simulate` | Customer | Path | Own order, simulated provider in development or test |
| POST | `/api/v1/payments/webhooks/razorpay` | Public | Body (gateway event entities) | Provider signature and event identifiers |
| POST | `/api/v1/orders/:orderId/refund` | Admin | Path | Platform-wide administrative action or query |
| GET | `/api/v1/admin/payouts/eligible-preview` | Admin | — | Platform-wide administrative action or query |
| GET | `/api/v1/admin/payouts/lines` | Admin | — | Platform-wide administrative action or query |
| POST | `/api/v1/admin/payouts/batches` | Admin | — | Platform-wide administrative action or query |
| GET | `/api/v1/admin/payouts/batches` | Admin | — | Platform-wide administrative action or query |
| GET | `/api/v1/admin/payouts/batches/:id` | Admin | Path | Platform-wide administrative action or query |
| GET | `/api/v1/admin/payouts/batches/:id/export.csv` | Admin | Path | Platform-wide administrative action or query |
| POST | `/api/v1/admin/payouts/batches/:id/mark-paid` | Admin | Path, Body (batch items) | Platform-wide administrative action or query |
| POST | `/api/v1/admin/merchants/:id/payout-account/verify` | Admin | Path | Platform-wide administrative action or query |
| GET | `/api/v1/admin/finance/summary` | Admin | — | Platform-wide administrative action or query |
| GET | `/api/v1/merchant/payout-account` | Owner | — | Associated merchant |
| PUT | `/api/v1/merchant/payout-account` | Owner | — | Associated merchant |
| GET | `/api/v1/merchant/payouts` | Owner, Staff | — | Associated merchant |
| GET | `/api/v1/merchant/settlements` | Owner, Staff | — | Associated merchant |
| GET | `/api/v1/config/public` | Public | — | Public catalogue, media or configuration |
| GET | `/api/v1/admin/settings` | Admin | — | Platform-wide administrative action or query |
| PATCH | `/api/v1/admin/settings` | Admin | — | Platform-wide administrative action or query |
| POST | `/api/v1/merchant/qr/inspect` | Owner, Staff | — | Associated merchant and staff location where assigned |
| POST | `/api/v1/merchant/qr/collect` | Owner, Staff | — | Associated merchant and staff location where assigned |
| POST | `/api/v1/merchant/qr/verify` | Owner, Staff | — | Associated merchant and staff location where assigned |
| POST | `/api/v1/reservations` | Customer | Body (location and item listings) | Verified customer creates own hold on available listings |
| POST | `/api/v1/orders/:id/cancel` | Customer | Path | Customer ID on order or customer aggregate |
| GET | `/api/v1/orders/my` | Customer | — | Customer ID on order or customer aggregate |
| GET | `/api/v1/orders/impact` | Customer | — | Customer ID on order or customer aggregate |
| GET | `/api/v1/orders/:id` | Customer | Path | Customer ID on order or customer aggregate |
| GET | `/api/v1/merchant/orders` | Owner, Staff | Query (location) | Associated merchant and staff location where assigned |
| POST | `/api/v1/merchant/orders/:id/cancel` | Owner, Staff | Path | Associated merchant and staff location where assigned |
| POST | `/api/v1/reviews` | Customer | Body (order) | Own collected order |
| POST | `/api/v1/support/tickets` | Signed in | Body (order) | Caller as author, customer order match when supplied by customer |
| GET | `/api/v1/support/tickets/my` | Signed in | — | Caller as author |
| POST | `/api/v1/incidents` | Signed in | Body (merchant, order, listing) | Reporter ID from session, supplied incident references |
