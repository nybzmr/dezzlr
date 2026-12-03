# Manual Testing & End-to-End Verification Guide

Follow these exact steps to verify every part of Dezzlr locally.

## 1. Prerequisites & Boot

```bash
cp .env.example .env
npm install
npm run db:start
npm run db:migrate
npm run db:seed
npm run build:shared
```

Launch all services (either via `bash scripts/dev-all.sh` or in 4 separate terminals):

```bash
npm run dev:api       # http://127.0.0.1:3001 (Swagger: http://127.0.0.1:3001/docs)
npm run dev:customer  # http://localhost:5173
npm run dev:merchant  # http://localhost:5174
npm run dev:admin     # http://localhost:5175
```

## 2. Seeded Demo Credentials

| Role | App URL | Email | Password |
|---|---|---|---|
| Customer | `http://localhost:5173` | `customer@dezzlr.local` | `CustomerPass123!` |
| Verified Merchant (Bakery) | `http://localhost:5174` | `bakery@dezzlr.local` | `MerchantPass123!` |
| Counter Staff (Indiranagar) | `http://localhost:5174` | `staff@dezzlr.local` | `MerchantPass123!` |
| Pending KYC Merchant | `http://localhost:5174` | `pending@dezzlr.local` | `MerchantPass123!` |
| Platform Admin | `http://localhost:5175` | `admin@dezzlr.local` | `AdminPass123!` |

## 3. Complete End-to-End Journey

1. **Merchant Registration & KYC Verification**
   - Open `http://localhost:5174` → click **Register Business**, submit a new bakery/cafe with FSSAI number and pickup coordinates (e.g., `12.9784, 77.6408`).
   - Observe the amber banner noting status `PENDING`. Go to **Store & Settlements**, submit an FSSAI KYC document (`11223344556677`), and confirm attempting to publish a live listing is blocked until Admin approval.
   - Open `http://localhost:5175`, click **Demo Admin Login**, go to **Merchants KYC**, and click **Verify** on the new merchant.
2. **Merchant Publishes Surplus Food**
   - Refresh `http://localhost:5174` → **Listings** → **New Listing**.
   - Fill product title, original & discounted ₹ prices, quantity (`e.g. 5`), pickup window (`4 hrs`), allergens (`GLUTEN`), dietary tags (`VEG`), storage and collection instructions, and submit.
3. **Customer Nearby Discovery & Allergen Filtering**
   - Open `http://localhost:5173`. Toggle neighborhood presets (`Indiranagar`, `MG Road`, `Koramangala`) and adjust radius slider (`1–15 km`).
   - Click `No GLUTEN` allergen exclusion chip to verify gluten listings immediately disappear; uncheck it to restore.
4. **Reservation (5-Min Hold) & Payment**
   - Click **Demo Login** (or register a new customer on `/account`).
   - Open a listing, inspect food safety & allergen info, add `1–2` items to basket, and click **Reserve & Proceed to Pay**.
   - On `/orders`, observe the live **5:00 hold countdown**.
   - Click **Pay**, verify outcome **`Success — Capture & Issue QR`** (or test `Failure`, `Duplicate Webhook Storm`, or `Delayed Capture After Expiry`), and confirm.
   - Observe the order transitions to `CONFIRMED` with a scannable **QR Ticket** and 6-character **pickup code**. Click **Copy QR Token**.
5. **Single-Use QR Collection & Duplicate Scan Protection**
   - Switch to `http://localhost:5174` (logged in as the listing's merchant owner/staff) → **QR Scan & Orders**.
   - Paste the copied `DZ1....` QR token (or enter the 6-char pickup code, or upload a screenshot of the QR code) and click **Verify & Collect**.
   - Observe the green confirmation card and `COLLECTED` status.
   - Click **Verify & Collect** a second time with the exact same QR token → confirm it fails cleanly with `409 ORDER_ALREADY_COLLECTED`.
6. **Verified Post-Collection Review & Analytics**
   - Return to `http://localhost:5173/orders`, click **Rate Your Pickup**, and submit a 5-star review.
   - Return to `http://localhost:5174` **Overview** and **Store & Settlements** to see rescued kg, CO₂e avoided, and net payout updated.
   - Open `http://localhost:5175` **Audit Logs** to confirm every registration, verification, payment refund, and collection is immutably logged.

## 4. Automated Verification Commands

```bash
npm run test:unit         # Shared domain + API unit tests
npm run test:integration  # Real MySQL concurrency, webhook, expiry & isolation suite
npm run test:bench        # 500-listing discovery & 200-buyer race benchmark
npm run typecheck         # TypeScript strict check across all 5 packages
npm run build             # Full production build across API + all 3 React apps
```
