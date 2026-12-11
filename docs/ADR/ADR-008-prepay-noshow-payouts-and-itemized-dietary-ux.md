# ADR-008: Full Online Prepay, Seller No-Show Settlement, Payouts & Itemized Dietary UX

- **Status**: Accepted (Supersedes the commercial collection model and legacy mystery-bag listing type of ADR-007)
- **Date**: 2026-12-11

## Context

1. **Prepay Counter Reconciliation**: Splitting checkout into a small online reservation fee plus offline cash/UPI settlement at the store counter created pickup payment disputes, uncompensated no-shows, and counter bottlenecks during peak evening windows.
2. **Itemized Product & Dietary Clarity**: Bakeries and cafes sell specific baked goods (`PASTRY`, `CAKE`, `BREAD_BUN`, `SAVOURY_SNACK`, `DESSERT`) where customers require unambiguous **Veg (Eggless)** vs **Contains Egg** vs **Non-Veg** disclosure prior to payment.
3. **Surface Ergonomics**: Customers browse deals and present pickup passes primarily on phones, while merchant staff and admin operators scan QR codes, decide no-shows, and process payout batches on landscape desktop or tablet workstations.

## Decision

1. **Full Online Prepay & Double-Entry Settlement**:
   - Customers prepay `foodSubtotalPaise + platformFeePaise + platformFeeTaxPaise` online in integer paise via Razorpay (`calculateOrderTotals`).
   - Uncollected `CONFIRMED` orders transition to `NO_SHOW` with a configurable Seller Decision window (default `12h`): `RESOLD` refunds the food amount while retaining the platform fee; `UNSOLD` retains the food amount in `merchant_payables` after a 24h dispute hold.
   - Payout settlement adds `merchant_payout_accounts` (AES-256-GCM bank credential encryption + UPI VPA), `payout_batches`, `order_disputes`, and mandatory checkout phone OTP verification (`005`–`007`).
2. **Itemized Listings & Mandatory `VEG` / `EGG` / `NON_VEG`**:
   - Retire `SURPRISE_BAG` from `@dezzlr/shared` (`LISTING_TYPES`), UIs, and seed fixtures, with a forward-only backfill in `008_ux_features.sql`.
   - Require `dietaryType` (`VEG`, `EGG`, `NON_VEG`) alongside allergens and dietary tags, enforced by cross-field Zod schema checks (`createListingSchema`, `resolveListingDietary`).
3. **5-Section Customer UX & Landscape Operations Portals**:
   - Standardize Web and Expo customer navigation on **Tonight | Orders | Impact | Help | You**, keeping **Invite / Bring a friend** under **You**, surfacing **Help** in primary navigation, separating **Orders** into **Active / Past** with clear pickup windows, and persisting **Your usuals** (`user_favorites`), diet preference, locality, and profile edits (`PATCH /auth/me`).
   - Serve responsive fluid grids on `apps/customer-web` and landscape-first left-sidebar layouts on `apps/merchant` and `apps/admin`.

## Consequences

- Store pickup requires QR/code verification with zero counter payment handling, backed by integer-paise conservation across refunds, forfeits, disputes, and payouts.
- Explicit `VEG`, `EGG`, and `NON_VEG` badges eliminate ambiguity for eggless bakery patrons.
