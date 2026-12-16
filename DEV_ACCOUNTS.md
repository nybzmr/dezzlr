# Dezzlr Development Test Accounts

> **WARNING:** Synthetic local development accounts only (`NODE_ENV=development`). Never seed or deploy these credentials into staging or production.

All accounts below are created deterministically by `npm run db:reset:dev` (or `npm run db:seed`) via [`apps/api/src/database/seed.ts`](file:///Users/nayaabzameer/Documents/AntiGravity/dezzlr/apps/api/src/database/seed.ts) and authenticate via the standard `/api/v1/auth/login` flow.

## Database Reset & Reseed Command

Run from the monorepo root:

```bash
npm run db:reset:dev
```

This verifies the configured target is the local development database (`127.0.0.1:3307/dezzlr`, `NODE_ENV=development`), drops & reinitialises all tables by applying all SQL migrations from [`apps/api/migrations/`](file:///Users/nayaabzameer/Documents/AntiGravity/dezzlr/apps/api/migrations/), cleans obsolete dev files inside `apps/api/.dev/{private-uploads,public-media}`, inserts fresh idempotent seed records, and asserts strict financial conservation (`checkPaise === 0`).

---

## Customer Accounts (`http://localhost:5173`)

| Role / Persona | Email | Password | Verified State | Notes |
| --- | --- | --- | --- | --- |
| Primary Customer | `customer@dezzlr.local` | `CustomerPass123!` | Email & Phone verified | Diya Verma · `VEG` pref · Active `CONFIRMED` QR ticket (`BAK401`), collected history, favorites, impact metrics |
| Customer (Retry Hold / Dispute) | `rahul@dezzlr.local` | `CustomerPass123!` | Email & Phone verified | Rahul Mishra · `ALL` pref · Active `PAYMENT_PENDING` hold for Retry Payment testing + open missed-pickup dispute + failed refund case |
| Customer (Refund & Disputes) | `neha@dezzlr.local` | `CustomerPass123!` | Email & Phone verified | Neha Kapoor · `EGG` pref · Merchant cancellation with full refund + forfeited disputed pickup |
| New Customer (Unverified) | `newuser@dezzlr.local` | `CustomerPass123!` | **Unverified Email & Phone** | Kabir Joshi · `NON_VEG` pref · Zero orders; ideal for testing checkout Phone OTP gate & Email verification |

---

## Merchant Owners & Staff (`http://localhost:5174`)

| Persona / Store | Email | Password | Role / Verification | Notes |
| --- | --- | --- | --- | --- |
| Sadar Artisan Bakehouse (Owner) | `bakery@dezzlr.local` | `MerchantPass123!` | `MERCHANT_OWNER` · `VERIFIED` | Multi-branch (Sadar Bazar & Civil Lines), verified UPI/Bank payout, Paid/Exported/Eligible/Held payables, Active/Draft/Expired/Archived listings |
| Bakehouse Counter Staff | `staff@dezzlr.local` | `MerchantPass123!` | `MERCHANT_STAFF` (`COUNTER_STAFF`) | Assigned to Sadar Bazar Counter; scan active ticket `BAK401` on Scanner / Orders |
| Bakehouse Branch Manager | `manager@dezzlr.local` | `MerchantPass123!` | `MERCHANT_STAFF` (`MANAGER`) | Assigned to Civil Lines Outlet |
| Civil Lines Brew & Bites | `cafe@dezzlr.local` | `MerchantPass123!` | `MERCHANT_OWNER` · `VERIFIED` | Verified payout account, pending storefront profile change request |
| Station Road Homestyle Kitchen | `kitchen@dezzlr.local` | `MerchantPass123!` | `MERCHANT_OWNER` · `VERIFIED` (`review_flag`) | Unverified payout destination (blocks payout batching until admin verifies), missed pickup with payout held for dispute, moderated listing |
| Gola Road Fresh Basket | `pending@dezzlr.local` | `MerchantPass123!` | `MERCHANT_OWNER` · `PENDING` | Pending KYC FSSAI PDF review in Admin Portal |
| Kutchery Craft Patisserie | `patisserie@dezzlr.local` | `MerchantPass123!` | `MERCHANT_OWNER` · `UNDER_REVIEW` | Uploaded KYC docs & cover media ready for admin review |

*(An inactive seasonal staff record `former.staff@dezzlr.local` also exists under Sadar Artisan Bakehouse for staff reactivation testing.)*

---

## Administrator Account (`http://localhost:5175`)

| Persona | Email | Password | Role | Notes |
| --- | --- | --- | --- | --- |
| Platform Operations Admin | `admin@dezzlr.local` | `AdminPass123!` | `ADMIN` | Full access to Merchants KYC, Profile Requests, Moderation, Orders, Refunds, Disputes, Payout Batches, Background Jobs & Finance |
