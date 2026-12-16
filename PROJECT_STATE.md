# Project Implementation State

For the ongoing hardening work, see [current status](docs/review/STATUS.md) and [payment policy](docs/PRICING_AND_SETTLEMENT.md).

This document summarizes the current implemented capabilities across all workspaces in the Dezzlr monorepo and lists remaining external configuration items required for production deployment.

---

## 1. Shared Domain (`packages/shared`)

- **Money & Settlement (`src/money.ts`)**: Strictly integer-paise arithmetic (`calculateOrderTotals`, `calculateReservationFee`, `calculateSettlement`, `formatInr`) enforcing exact accounting conservation (`amount_charged_paise = refunded_paise + merchant_gross_payable_paise + platform_fee_kept_paise`).
- **State Machine (`src/state-machine.ts`)**: Strict order transition guards covering pre-payment holds (`FEE_PENDING`, `RESERVED`, `PAYMENT_PENDING`), `CONFIRMED`, `COLLECTED`, `CANCELLED`, `EXPIRED`, `MERCHANT_CANCELLED`, `FOOD_SAFETY_BLOCKED`, `NO_SHOW_FORFEITED`, `REFUND_REQUIRED`, and `REFUNDED`.
- **Validation & Catalog Rules (`src/constants.ts`, `src/schemas.ts`)**:
  - Product types (`PASTRY`, `CAKE`, `BREAD_BUN`, `SAVOURY_SNACK`, `DESSERT`, `MEAL`, `CAFE_COMBO`, `GROCERY_PACK`, `ITEM`) with display labels (`LISTING_TYPE_LABELS`).
  - Mandatory dietary classification (`VEG`, `EGG`, `NON_VEG`) and cross-field validation (`resolveListingDietary`, `createListingSchema`) preventing contradictory allergen/tag combinations.
  - Zod schemas for customer profile updates, referral redemption, Google Sign-In, phone OTP verification, reservations, disputes, merchant payout accounts, and platform settings.
- **Session Coordinator (`src/session-coordinator.ts`)**: Shared browser session manager deduplicating concurrent `401` refresh requests within tabs, serializing cross-tab cookie rotation via Web Locks (`navigator.locks`), syncing updates across sibling tabs with `BroadcastChannel`, scheduling proactive token renewal, and preserving state on transient non-`401` failures.

---

## 2. Backend API & Database (`apps/api`, Migrations `001`–`023`)

- **Authentication, Google Sign-In & Phone Gating (`modules/auth`)**:
  - Password registration/login, JWT access tokens paired with rotated single-use refresh tokens, and surface-scoped `HttpOnly` cookies (`dezzlr_refresh_customer`, `dezzlr_refresh_merchant`, `dezzlr_refresh_admin`).
  - Google OIDC Sign-In (`POST /api/v1/auth/google`) verified against cached Google JWKS (`GoogleTokenVerifier`), auto-provisioning `CUSTOMER` accounts or linking verified customer emails while rejecting non-customer portal emails.
  - SMS phone OTP verification (`request-otp` / `verify-otp`) required before locking reservation holds (`PHONE_VERIFICATION_REQUIRED`).
  - Profile management (`GET` / `PATCH /auth/me`), referral redemption (`POST /auth/referral/redeem`), and account anonymization (`DELETE /auth/me`, blocked with `409` while active orders or open disputes exist).
- **Catalog, Discovery & Favorites (`modules/catalog`, `modules/discovery`)**:
  - Merchant-managed itemized listings with mandatory `dietaryType`, `portionLabel`, allergens, and batch safety timestamps.
  - Geospatial proximity queries (`SRID 4326` + `ST_Distance_Sphere`) supporting search, category, `dietaryType`, and `dietPreference` filtering.
  - Customer store favorites (`/favorites`) triggering in-app and push alerts when followed counters publish `ACTIVE` listings.
- **Reservations, Prepay Checkout & QR Collection (`modules/reservations`, `modules/payments`, `modules/qr-collection`)**:
  - Atomic inventory reservation inside MySQL InnoDB transactions locked in deterministic table order (`orders -> payment_attempts -> users -> food_listings`).
  - Razorpay checkout order creation, hosted checkout support for mobile (`dezzlr://` deep-link redirect), cryptographic webhook verification, and deterministic test simulator for non-production environments.
  - Single-use HMAC-SHA256 QR ticket and 6-character counter pickup code verification.
  - Customer impact summary endpoint (`GET /api/v1/orders/impact`) aggregating money saved, rescued unit counts, and recent pickups.
- **No-Show Settlement, Disputes, Payouts & Worker (`modules/no-show`, `modules/disputes`, `modules/payouts`, `modules/jobs`)**:
  - Missed pickups settle to the merchant after grace. No cancellation after payment. Full refunds include the fee for merchant cancellation, failed fulfilment, duplicate charges and disputes decided for the customer.
  - 24-hour customer dispute workflow holding eligible merchant payables until Admin resolution (`REFUND_FULL`, `UPHELD`).
  - AES-256-GCM encrypted merchant bank details (`PAYOUT_DATA_KEY`), UPI VPA support, payable hold release job (`PAYOUT_ELIGIBILITY`), CSV payout batch export, and UTR settlement recording.
  - Transactional MySQL job queue (`SELECT ... FOR UPDATE SKIP LOCKED`) with exponential backoff and Admin dead-letter retry.

---

## 3. Client Applications

- **Customer Web (`apps/customer-web`)**: Responsive web client adapting between mobile bottom navigation and desktop multi-column grids (`Tonight`, `Orders`, `Impact`, `Help`, `You`), featuring map/list toggles, store favorites bar, Veg/Egg/Non-Veg badges, pickup slot banners, `Active`/`Past` order tabs, profile/diet/area/notification editors, profile-scoped referral sharing, Google Sign-In, Razorpay Web Checkout, and EN/HI localization.
- **Customer Mobile (`apps/customer-mobile`)**: Expo SDK 58 / Expo Router native application matching the 5-tab architecture (`Tonight`, `Orders`, `Impact`, `Help`, `You`), `SecureStore` session persistence, hosted WebBrowser checkout, Google OIDC / dev login, native share sheet invites, GPS with locality preset fallback, push notifications, and high-contrast pickup QR display.
- **Merchant Portal (`apps/merchant`)**: Landscape-oriented operations dashboard with sidebar navigation, itemized listing composer enforcing Veg/Egg/Non-Veg and allergen consistency, split QR scanner & counter handover queue, live confirmed-order polling with audio/browser alerts, read-only missed pickup history, payout ledger, and EN/HI switcher.
- **Admin Console (`apps/admin`)**: Landscape-oriented governance workspace covering platform analytics, financial ledger reconciliation (`checkPaise`), payout batch creation/CSV export/UTR marking, dispute resolution with split previews, merchant KYC & payout verification, listing moderation (with product type & dietary tags), food safety incidents, support desk, settings, and dead-letter job management.

---

## 4. Production Readiness Checklist

The following external credentials and infrastructure configurations are supplied per deployment environment rather than committed to source control:

1. Payment processing: Set `PAYMENT_PROVIDER=razorpay` along with live `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET`.
2. SMS delivery: Set `SMS_PROVIDER=msg91` with live `SMS_AUTH_KEY`, `SMS_TEMPLATE_ID`, and `SMS_SENDER_ID`.
3. Google OAuth: Configure production `GOOGLE_CLIENT_ID` (and optional `GOOGLE_IOS_CLIENT_ID`, `GOOGLE_ANDROID_CLIENT_ID`).
4. Cryptographic keys: Provision unique 32+ character secrets (`JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `QR_SIGNING_SECRET`, `DOCUMENT_SIGNING_SECRET`, `CHECKOUT_TOKEN_SECRET`) and a unique 32-byte base64 `PAYOUT_DATA_KEY`.
5. Tax rules: Review and configure `TAX_MODE` and `TAX_RATE_BPS` via Admin Settings according to GST counsel guidance.
6. Mobile signing: Configure FCM v1, APNs `.p8`, and EAS credentials for store builds.
