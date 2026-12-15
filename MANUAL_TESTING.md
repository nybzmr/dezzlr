# Manual Testing Guide

Follow these steps to verify end-to-end functionality locally after resetting and seeding synthetic fixtures (`npm run db:start && npm run db:reset:dev`).

Start the services in separate terminals:
- API (`:3001`): `npm run dev:api`
- Customer Web (`:5173`): `npm run dev:customer-web`
- Merchant Portal (`:5174`): `npm run dev:merchant`
- Admin Console (`:5175`): `npm run dev:admin`

When running in development mode (`NODE_ENV=development`), enter any of the dummy accounts documented in [`DEV_ACCOUNTS.md`](file:///Users/nayaabzameer/Documents/AntiGravity/dezzlr/DEV_ACCOUNTS.md) (seeded from [`apps/api/src/database/seed.ts`](file:///Users/nayaabzameer/Documents/AntiGravity/dezzlr/apps/api/src/database/seed.ts)). Never expose seeded test credentials in production deployments.

---

## 1. Customer Discovery, Dietary Filtering & Responsive Layout

1. Open `http://localhost:5173` on both desktop (`>= 768px`) and mobile (`< 768px`) viewports:
   - Desktop renders a top navigation bar (**Tonight | Orders | Impact | Help | You**) and a multi-column card grid.
   - Narrow viewports switch cleanly to a 5-tab mobile bottom navigation bar.
2. Verify each card displays the product title, portion label, category/item type, **Veg (Eggless)** / **Contains Egg** / **Non-Veg** badge, and pickup time window banner.
3. Test **Veg (Eggless)**, **Contains Egg**, and **Non-Veg** filter pills alongside **Map / List** view switching and counter bell-follow toggles.

---

## 2. Authentication, Google Sign-In, Profile & Session Persistence

1. Navigate to **You** (`/account`) and test both standard login (via Dev Quick Fill) and **Continue with Google** (opens the dev Google Account Chooser when `GOOGLE_CLIENT_ID` is unset).
2. With an active session on Customer Web, Merchant (`http://localhost:5174`), and Admin (`http://localhost:5175`) simultaneously in the same browser:
   - Hard-refresh (`Cmd+R` / `Ctrl+R`) each tab repeatedly and confirm none of the portals unexpectedly log out or clash across cookies.
3. Inside **You**:
   - Confirm the invite code card (`Invite a friend` / `Did a friend invite you?`) lives exclusively inside the profile view.
   - Edit **Name and email**, update **Diet** (`Pure Veg (Eggless)` vs `Veg + Egg`), change **City and area**, toggle **Notifications**, and reload the page to verify persistence.

---

## 3. Reservation, Phone OTP, Checkout & Counter Handover

1. Select an active bakery listing on **Tonight** and click **Reserve & Pay Now**. Newly registered accounts without a verified mobile number will be prompted cleanly by the inline OTP gate (in dev, check API logs or dev preview for the OTP).
2. On **Orders** (`/orders`), verify the **Active** / **Past** segmented tabs, itemized breakdown, pickup slot banner, and price breakdown (`Food price` + `Platform fee` = `Total to pay now`).
3. Complete checkout using the sandbox payment prompt -> order moves to `CONFIRMED` with a QR ticket and 6-character pickup code.
4. Sign into Merchant Portal (`http://localhost:5174`, Dev Quick Login -> Verified Bakery Owner):
   - Open **Scan QR / Orders**, inspect the pickup code or QR payload, verify allergen/dietary safety notes, and confirm handover.
   - Verify the order moves to `COLLECTED` (`Past` tab in Customer **Orders**) and updates metrics on **Impact** (`/impact`).

---

## 4. Merchant Listing Creation & Admin Governance

1. In Merchant Portal -> **Listings** -> **New Listing**, test selecting `Veg (Eggless)` vs `Contains Egg` vs `Non-Veg` and confirm conflicting tags/allergens are normalized or rejected.
2. Open **Help** (`/help`) on Customer Web to verify counter release alerts for followed bakeries (`Updates & Counter Alerts`) and support ticket submission.
3. Sign into Admin Console (`http://localhost:5175`, Dev Quick Login in dev mode) -> verify left sidebar navigation on landscape displays, inspect **Moderation** (`Type & Diet` badges), **Payouts**, **Disputes**, and **Finance** balance reconciliation.
