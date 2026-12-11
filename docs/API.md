# Dezzlr API Reference (`v1`)

Base URL: `/api/v1` (default local API origin `http://localhost:3001/api/v1`).
All currency amounts use **integer paise**. All timestamps are ISO-8601 UTC strings.

---

## 1. Authentication, Phone Verification & Profile (`/auth`)

| Method & Path | Auth | Purpose |
| --- | --- | --- |
| `POST /auth/register/customer` | Public | Register a customer account (returns access token, user profile, and refresh token/cookie) |
| `POST /auth/register/merchant` | Public | Register a merchant owner account, initial business record, and store location |
| `POST /auth/login` | Public | Email/password login; sets `X-Client-Surface`-scoped `HttpOnly` refresh cookie on web and returns `refreshToken` for native mobile |
| `POST /auth/google` | Public | Verify Google OIDC ID token via JWKS (or `dev-google:` tokens in non-production simulated mode) and sign in or provision a `CUSTOMER` account |
| `POST /auth/refresh` | Public | Rotate refresh token from surface cookie (`dezzlr_refresh_customer\|merchant\|admin`) or request body |
| `POST /auth/logout` | Public | Revoke the active refresh token and clear the surface cookie |
| `GET /auth/me` | Any auth | Current user profile (`dietPreference`, `preferredCity`, `preferredLocalityId`, `notificationsEnabled`, `referralCode`, `hasRedeemedReferral`, `referralCount`, and order `stats`) |
| `PATCH /auth/me` | Any auth | Update `fullName`, `email`, `preferredLocale`, `dietPreference` (`ALL\|VEG\|EGG\|NON_VEG`), `preferredCity`, `preferredLocalityId`, and `notificationsEnabled` |
| `PATCH /auth/preferences` | Any auth | Update `preferredLocale` |
| `POST /auth/referral/redeem` | `CUSTOMER` | Redeem an invite code prior to placing an active or paid order |
| `POST /auth/phone/request-otp` | `CUSTOMER` | Issue a 6-digit phone verification OTP (`console` in dev/test; MSG91 in production) |
| `POST /auth/phone/verify-otp` | `CUSTOMER` | Verify phone OTP and set `verified_phone` and `phone_verified_at` |
| `DELETE /auth/me` | `CUSTOMER` | Anonymize customer PII and deactivate account (returns `409` while active holds, confirmed pickups, pending no-show decisions, or open disputes exist) |

---

## 2. Discovery & Favorites (`/discovery`, `/favorites`)

| Method & Path | Auth | Purpose |
| --- | --- | --- |
| `GET /discovery/listings` | Public | Nearby `ACTIVE` itemized listings filtered by `lat`, `lng`, `radiusKm`, `category`, `q`, `dietaryType` (`VEG\|EGG\|NON_VEG`), and `dietPreference` (`ALL\|VEG\|EGG\|NON_VEG`) |
| `GET /discovery/listings/:id` | Public | Listing detail including store FSSAI metadata, coordinates, food safety/allergens, `dietaryType`, `listingType`, `portionLabel`, pickup window, and estimated prepay totals |
| `GET /favorites` | `CUSTOMER` | Followed store locations with active listing counts |
| `POST /favorites/:locationId` | `CUSTOMER` | Follow a store location (`user_favorites`) for listing alerts |
| `DELETE /favorites/:locationId` | `CUSTOMER` | Unfollow a store location |

---

## 3. Reservations, Prepay Payments, Impact & Disputes

| Method & Path | Auth | Purpose |
| --- | --- | --- |
| `POST /reservations` | `CUSTOMER` | Acquire inventory lock (`orders` -> `food_listings`), verify verified phone eligibility, compute integer prepay breakdown, and create order (`FEE_PENDING`) |
| `GET /orders/my` | `CUSTOMER` | Customer orders with pickup window bounds, itemized details (`dietaryType`, `listingType`, `portionLabel`), no-show decision state, dispute state, `pickupCode`, and `qrToken` |
| `GET /orders/impact` | `CUSTOMER` | Personal and community rescued order/savings metrics (`totalMoneySavedPaise`, `estimatedFoodSavedKg`, `estimatedCo2AvoidedKg`, `recentRescues`) |
| `GET /orders/:id` | `CUSTOMER` | Full order detail with pickup instructions and store coordinates |
| `POST /orders/:id/cancel` | `CUSTOMER` | Release hold or cancel confirmed order (full refund before cutoff; post-cutoff cancellations route to merchant no-show decision) |
| `POST /orders/:orderId/payment/initiate` | `CUSTOMER` | Create `payment_attempts` row and return Razorpay order payload or hosted mobile checkout URL |
| `POST /orders/:orderId/payment/verify` | `CUSTOMER` | Verify Razorpay signature (`gatewayOrderId`, `gatewayPaymentId`, `signature`) and confirm order |
| `POST /orders/:orderId/payment/simulate` | `CUSTOMER` | Non-production outcome simulator (`success`, `failure`, `duplicate_webhook`, `delayed_after_expiry`) |
| `GET /checkout/:attemptId` | Public (signed query) | Hosted checkout HTML view for native mobile fallback/redirect flows |
| `POST /checkout/:attemptId/complete` | Public (signed payload) | Finalize hosted checkout attempt callback |
| `POST /payments/webhooks/razorpay` | Public (HMAC verified) | Idempotent Razorpay webhook receiver (`payment_webhook_events` deduplication) |
| `POST /orders/:id/dispute` | `CUSTOMER` | Submit dispute within 24 hours (`I_WAS_THERE`, `STORE_CLOSED`, `WRONG_FOOD`, `OTHER`) |
| `POST /reviews` | `CUSTOMER` | Submit 1–5 star rating and review for a `COLLECTED` order |

---

## 4. Merchant Portal (`/merchant/*`)

| Method & Path | Role | Purpose |
| --- | --- | --- |
| `GET /merchant/me` · `PATCH /merchant/me` | `MERCHANT_*` | Read or update merchant profile details |
| `POST /merchant/documents/upload` · `POST /merchant/documents` | `MERCHANT_OWNER` | Upload private KYC/FSSAI verification documents |
| `GET /merchant/documents/:docId/file` | `MERCHANT_*` | Stream authorized private KYC document bytes |
| `POST /merchant/locations` · `PATCH /merchant/locations/:locationId/status` | `MERCHANT_OWNER` | Create locations or toggle active status |
| `POST /merchant/staff` | `MERCHANT_OWNER` | Add store counter staff member |
| `GET /merchant/analytics` | `MERCHANT_*` | Store revenue, rescued units, and order status breakdown |
| `GET /merchant/listings` · `POST /merchant/listings` · `PATCH /merchant/listings/:id` | `MERCHANT_*` | Manage itemized food listings with mandatory `dietaryType` (`VEG\|EGG\|NON_VEG`) |
| `POST /merchant/listings/:id/pause` · `/resume` · `/withdraw` | `MERCHANT_*` | Listing availability transitions |
| `GET /merchant/orders` · `POST /merchant/orders/:id/cancel` | `MERCHANT_*` | List store orders or cancel (`unsafeFood: true` triggers full refund and safety incident) |
| `POST /merchant/qr/inspect` · `/collect` · `/verify` | `MERCHANT_*` | Validate signed QR token or 6-character pickup code and atomically transition order to `COLLECTED` |
| `GET /merchant/no-shows` · `POST /merchant/no-shows/:orderId/decision` | `MERCHANT_OWNER` | Review pending `NO_SHOW` orders and record `RESOLD` or `UNSOLD` decision |
| `GET /merchant/payout-account` · `PUT /merchant/payout-account` | `MERCHANT_OWNER` | Read masked or update UPI VPA / AES-256-GCM encrypted bank payout details |
| `GET /merchant/payouts` · `GET /merchant/settlements` | `MERCHANT_*` | View `merchant_payables` holds, eligible items, and payout batch history |

---

## 5. Notifications, Support, Config & Admin

| Area | Endpoints |
| --- | --- |
| Notifications | `GET /notifications`, `PATCH /notifications/:id/read`, `POST /notifications/push-tokens`, `DELETE /notifications/push-tokens` |
| Support & Incidents | `POST /support/tickets`, `GET /support/tickets/my`, `POST /incidents` |
| Public Config | `GET /config/public` |
| Admin (`ADMIN`) | `GET /admin/analytics`, `GET /admin/merchants`, `GET /admin/merchants/:id/no-show-stats`, `GET /admin/documents/:docId/file`, `POST /admin/merchants/:id/verify`, `POST /admin/merchants/:id/payout-account/verify`, `GET /admin/listings`, `POST /admin/listings/:id/moderate`, `GET /admin/orders`, `GET /admin/users`, `PATCH /admin/users/:id/status`, `GET /admin/tickets`, `PATCH /admin/tickets/:id`, `GET /admin/incidents`, `PATCH /admin/incidents/:id`, `GET /admin/jobs`, `POST /admin/jobs/:id/retry`, `GET /admin/audit-logs`, `GET /admin/disputes`, `POST /admin/disputes/:id/resolve`, `GET /admin/payouts/eligible-preview`, `GET/POST /admin/payouts/batches`, `GET /admin/payouts/batches/:id`, `GET /admin/payouts/batches/:id/export.csv`, `POST /admin/payouts/batches/:id/mark-paid`, `GET /admin/finance/summary`, `POST /orders/:orderId/refund`, `GET/PATCH /admin/settings` |
| Health & Metrics | `GET /health`, `GET /ready`, `GET /metrics` (optional `X-Metrics-Token` header) |
