# Regulatory, Food Safety & Financial Compliance

---

## 1. Food Safety & Mandatory Dietary Labeling (FSSAI)

- **Merchant KYC Gating**: Only merchants with `verification_status = 'VERIFIED'` and valid FSSAI license metadata (`fssai_license_no`, `fssai_valid_until`, `fssai_status`) can publish `ACTIVE` listings. Unverified accounts are limited to drafts.
- **Explicit Bakery & Food Classification (`dietaryType`)**:
  - Every food listing requires **`VEG` (Veg Eggless)**, **`EGG` (Contains Egg)**, or **`NON_VEG`**.
  - Cross-field Zod validation in [`createListingSchema`](../packages/shared/src/schemas.ts) rejects incompatible combinations (for example, `VEG` declared alongside allergen `EGGS`, or `EGG` tagged alongside `VEGAN` or `JAIN`).
- **Allergens & Traceability**: Listings require allergen declarations, `preparedAt`, `bestBefore` (`>= pickupEnd`), storage guidance, and pickup instructions displayed across discovery cards, checkout summaries, order tickets, and the counter QR scanner.
- **Food Safety Recall / Stop-Sale**: Store staff or owners can cancel an active order/listing with `unsafeFood: true`, transitioning affected orders to `FOOD_SAFETY_BLOCKED` for full automatic refunds and creating an Admin record in `food_safety_incidents`.

---

## 2. Payments, Settlement & Tax Configuration

- **Payment Processing**: Online payments run through Razorpay (`PAYMENT_PROVIDER=razorpay`). `simulated_razorpay` is blocked at startup when `NODE_ENV=production`.
- **Tax Mode Controls**: `platform_settings.tax_mode` defaults to `UNCONFIGURED_PENDING_CA_REVIEW` and supports `GST_EXCLUSIVE`, `GST_INCLUSIVE`, or `EXEMPT` once tax classification is configured.
- **Merchant Payout Security**: Bank account numbers are stored encrypted with AES-256-GCM (`PAYOUT_DATA_KEY`) in `merchant_payout_accounts.bank_account_enc` and require explicit admin verification (`verified_by_admin_id`) before payouts are batched or marked paid with UTR references.

---

## 3. Data Privacy & Grievance Redressal

- **Self-Serve Customer Account Deletion (`DELETE /api/v1/auth/me`)**: Clears customer PII (`full_name`, `email`, `google_sub`, `avatar_url`, `phone`, `verified_phone`, `phone_verified_at`, `preferred_city`, `preferred_locality_id`, `notifications_enabled = 0`), sets `status = 'SUSPENDED'`, deletes `user_favorites`, `push_tokens`, and `phone_verification_otps`, and revokes active refresh tokens while keeping historical order accounting records intact. Deletion returns `409 Conflict` while active holds (`FEE_PENDING`, `PAYMENT_PENDING`), confirmed pickups (`CONFIRMED`), pending `NO_SHOW` orders, or `OPEN` disputes remain.
- **Session & Token Hygiene**: Refresh tokens are stored hashed in `refresh_tokens` and rotated on every use; web clients store refresh tokens exclusively in surface-scoped `HttpOnly` cookies (`dezzlr_refresh_customer`, `dezzlr_refresh_merchant`, `dezzlr_refresh_admin`).
- **Grievance Desk**: Published via `GET /api/v1/config/public` (`grievanceOfficerName`, `email`, `phone`) and displayed inside the Customer Web/Mobile **Help** screen.
