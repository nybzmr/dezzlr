# Dezzlr API Reference (`v1`)

Client developers use this reference for request paths, permissions and payment semantics.

Base URL: `/api/v1` (default local API origin `http://localhost:3001/api/v1`).
All currency amounts use **integer paise**. The [API modules](../apps/api/src/modules/) define routes and authorization.

---

## 1. Authentication, Phone Verification & Profile (`/auth`)

| Method & Path | Auth | Purpose |
| --- | --- | --- |
| `POST /auth/register/customer` | Public | Register a customer account (returns access token, user profile, and refresh token/cookie) |
| `POST /auth/register/merchant` | Public | Register a shop manager account, initial business record, and store location |
| `POST /auth/login` | Public | Email/password login; sets `X-Client-Surface`-scoped `HttpOnly` refresh cookie on web and returns `refreshToken` for native mobile |
| `POST /auth/google` | Public | Verify Google OIDC ID token via JWKS (or `dev-google:` tokens in non-production simulated mode) and sign in or provision a `CUSTOMER` account |
| `POST /auth/refresh` | Public | Rotate refresh token from surface cookie (`dezzlr_refresh_customer\|merchant\|admin`) or request body |
| `POST /auth/logout` | Public | Revoke the active refresh token and clear the surface cookie |
| `GET /auth/me` | Any auth | Current user profile (`dietPreference`, `preferredCity`, `preferredLocalityId`, `notificationsEnabled`, `referralCode`, `hasRedeemedReferral`, `referralCount`, and order `stats`) |
| `PATCH /auth/me` | Any auth | Update `fullName`, `email`, `preferredLocale`, `dietPreference` (`ALL\|VEG\|EGG\|NON_VEG`), `preferredCity`, `preferredLocalityId`, and `notificationsEnabled` |
| `PATCH /auth/preferences` | Any auth | Update `preferredLocale` |
| `POST /auth/referral/redeem` | `CUSTOMER` | Redeem an invite code prior to placing an active or paid order |
| `POST /auth/phone/request-otp` | Any auth | Issue a 6-digit phone verification OTP (`console` in dev/test; MSG91 in production) |
| `POST /auth/phone/verify-otp` | Any auth | Verify phone OTP and set `verified_phone` and `phone_verified_at` |
| `DELETE /auth/me` | `CUSTOMER` | Clear selected customer profile fields, revoke sessions and suspend the account. [Linked records remain](review/PHASE9.md#claims-checked-against-implementation) (returns `409` while active holds, confirmed pickups, or open disputes exist) |

---

## 2. Discovery & Favorites (`/discovery`, `/favorites`)

| Method & Path | Auth | Purpose |
| --- | --- | --- |
| `GET /discovery/stores` · `GET /discovery/stores/:locationId` | Public | Nearby shops and a selected location’s catalogue |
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
| `GET /orders/impact` | `CUSTOMER` | Personal and community rescued order/savings metrics (`totalMoneySavedPaise`, `estimatedFoodSavedKg`, `estimatedCo2AvoidedKg`, `recentRescues`) |
| `GET /orders/:id` | `CUSTOMER` | Full order detail with pickup instructions and store coordinates |
| `POST /orders/:id/cancel` | `CUSTOMER` | Release an unpaid hold. Paid orders return 409. |
| `POST /orders/:orderId/payment/initiate` | `CUSTOMER` | Create or reuse a `payment_attempts` row and return Razorpay order payload or hosted mobile checkout URL |
| `POST /orders/:orderId/payment/verify` | `CUSTOMER` | Verify checkout signature and payment details, then settle under [stock and refund rules](CONSISTENCY.md) |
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
| `GET /merchant/orders` · `POST /merchant/orders/:id/cancel` | `MERCHANT_*` | List or cancel store orders. Paid cancellations request a full refund including fees and tax. Unsafe food also blocks the listing. [Other confirmed tickets remain at risk](REGULATORY_COMPLIANCE.md#food-listings). |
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

- The customer sees **No cancellation after payment** before paying and in the terms.
- Dispute kinds include `STORE_CLOSED`, `I_WAS_THERE`, `WRONG_FOOD`, `UNSAFE_FOOD` and `OTHER`. Collected orders allow only wrong or unsafe food. Admin resolution accepts `REFUND_FULL` or `UPHELD`. Manual refunds cannot bypass these rules.
- Settings expose fixed policy descriptions. Admins can still set payout hold hours and open hold limits. Unsupported cancellation and merchant decision keys are rejected.
- A duplicate capture can return `DUPLICATE_REFUND_REQUIRED` or `DUPLICATE_REFUNDED` and a `duplicateRefundId`. The original order keeps its payment and pickup state. Finance reports extra captures in `duplicateCharges.outstandingPaise` and `duplicateCharges.refundedPaise` for the selected order dates.

See [settlement rules](PRICING_AND_SETTLEMENT.md).

## Limitations

The endpoint list summarizes common workflows. The server validates each request against current credentials, scope and order state.
