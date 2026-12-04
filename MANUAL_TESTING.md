# Manual Testing & End-to-End Verification Guide

Follow these steps to verify Dezzlr locally under the **Reservation-Fee + Direct Merchant Payment** model launched for **Lakhimpur, Uttar Pradesh**.

## 1. Prerequisites & Database Setup

```bash
cp .env.example .env
npm install
npm run db:start        # Starts mysqld on 127.0.0.1:3307 (UTC)
npm run db:migrate      # Applies 001, 002, 003 migrations
npm run db:seed         # Seeds Lakhimpur [DEMO] fixtures
npm run build:shared
```

Launch services:

```bash
npm run dev:api              # http://127.0.0.1:3001 (Swagger: /docs)
npm run dev:merchant         # http://localhost:5174
npm run dev:admin            # http://localhost:5175
npm run dev:customer-web     # http://localhost:5173
npm run dev:customer-mobile  # Expo Metro bundler (set EXPO_PUBLIC_API_URL for real device)
```

## 2. Seeded Lakhimpur Demo Accounts (`is_demo_fixture = 1`)

| Role | App | Email | Password |
|---|---|---|---|
| Customer | `customer-mobile` / `customer-web` | `customer@dezzlr.local` | `CustomerPass123!` |
| Verified Merchant (Sadar Bazar Bakery) | `merchant` (`:5174`) | `bakery@dezzlr.local` | `MerchantPass123!` |
| Counter Staff | `merchant` (`:5174`) | `staff@dezzlr.local` | `MerchantPass123!` |
| Pending KYC Merchant | `merchant` (`:5174`) | `pending@dezzlr.local` | `MerchantPass123!` |
| Platform Admin | `admin` (`:5175`) | `admin@dezzlr.local` | `AdminPass123!` |

## 3. End-to-End Flow Verification

1. **Merchant Registration, Private KYC Upload & Admin Approval**
   - Open `http://localhost:5174` -> register a store (defaults to Sadar Bazar / Lakhimpur `27.9462, 80.7787` and FSSAI expiry).
   - Navigate to **Store, KYC & Staff** -> upload a real `.pdf`, `.jpg`, `.png`, or `.webp` document file (validated via magic bytes; external public URLs are rejected). Click **View File** to verify authenticated private download.
   - Open `http://localhost:5175` -> sign in as Admin -> **Merchants KYC** -> click **View File** -> click **Verify** and confirm FSSAI validity date.
2. **Surplus Listing Publication**
   - In `http://localhost:5174` -> **Listings** -> **New Listing** -> create a `₹150` discounted listing (e.g., original `₹300`, batch code `BATCH-01`, allergens, storage instructions).
3. **Customer Discovery, Fee Preview & Reservation-Fee Checkout**
   - Open `apps/customer-mobile` (or `http://localhost:5173`). Choose Lakhimpur locality (`Sadar Bazar`, `Civil Lines`, `Gola Road`, `LRP Crossing`).
   - Open a `₹150` listing -> confirm checkout card displays:
     - **Pay now (Dezzlr reservation fee): ₹8**
     - **Pay directly at store on pickup: ₹150**
   - Reserve quantity `1` -> status starts at `FEE_PENDING` with a 5-minute hold countdown.
   - Complete dev fee payment simulation (`Success — Capture Fee & Issue QR`). Confirm `dezzlrReceiptNumber` (`DZ-FEE-...`), signed `DZ1.*` QR code, and 6-character pickup code appear.
4. **2-Step Counter QR Inspect & Direct Food Payment Collection**
   - Switch to `http://localhost:5174` -> **QR Scan & Orders**.
   - Paste QR token or 6-char pickup code -> click **Inspect QR** (Step 1). Verify food items, allergens, and **Collect at Counter: ₹150** appear before state changes.
   - Select direct payment method (`UPI` / `CASH` / `CARD_OTHER`), confirm ₹150, check both confirmation boxes (payment received + food handed over), and click **Confirm Payment & Mark Collected** (Step 2).
   - Repeat with the exact same QR -> confirm rejection (`409 ORDER_ALREADY_COLLECTED`).
5. **Cancellation, Unsafe Food Stop & Admin Governance**
   - Place another reservation and test customer cancellation before 30-min cutoff (automatic fee refund) or merchant **Unsafe Stop** (blocks listing, logs incident, refunds reservation fee).
   - Open `http://localhost:5175` -> check **Analytics & Jobs** (Dezzlr fee revenue separated from merchant-reported direct food value; settlement generator retired), **Food Safety**, **Fee & Policy**, and **Audit Logs**.

## 4. Automated Test & Backup Verification

```bash
npm run typecheck         # Typechecks all 6 workspaces incl. customer-mobile
npm run test:unit         # @dezzlr/shared (6/6) + @dezzlr/api (7/7)
npm run test:integration  # Real MySQL concurrency, fee, webhook, QR & OTP suite (7/7)
npm run test:bench        # Lakhimpur spatial & concurrency benchmark
npm run build             # Builds shared + api + customer-web + merchant + admin
bash scripts/db-backup.sh # Creates gzipped SQL dump + sha256 checksum
```
