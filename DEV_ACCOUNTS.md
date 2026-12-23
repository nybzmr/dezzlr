# Dezzlr Development Test Accounts

Developers use this directory to test customer, merchant and administrator permissions.

The [seed](apps/api/src/database/seed.ts) supplies synthetic accounts for local development only. Credentials must stay out of shared environments.

## Database Reset & Reseed Command

The reset command runs at the repository root. It deletes local development data.

```bash
npm run db:reset:dev
```

This verifies the configured target is the local development database (`127.0.0.1:3307/dezzlr`, `NODE_ENV=development`), drops & reinitialises all tables by applying all SQL migrations from [`apps/api/migrations/`](apps/api/migrations/), cleans obsolete dev files inside `apps/api/.dev/{private-uploads,public-media}`, inserts fresh idempotent seed records, and asserts strict financial conservation (`checkPaise === 0`).

---

## Customer Accounts (`http://localhost:5173`)

| Role / Persona | Email | Password | Verified State | Notes |
| --- | --- | --- | --- | --- |
| Primary Customer | `customer@dezzlr.local` | `CustomerPass123!` | Email & Phone verified | Diya Verma · `VEG` pref · Active `CONFIRMED` QR ticket (`BAK401`), collected history, favorites, impact metrics |
| Customer (Retry Hold / Dispute) | `rahul@dezzlr.local` | `CustomerPass123!` | Email & Phone verified | Rahul Mishra · `ALL` pref · Active `PAYMENT_PENDING` hold for Retry Payment testing + open missed-pickup dispute + failed refund case |
| Customer (Refund & Disputes) | `neha@dezzlr.local` | `CustomerPass123!` | Email & Phone verified | Neha Kapoor · `EGG` pref · Merchant cancellation with full refund + forfeited disputed pickup |
| New Customer (Unverified) | `newuser@dezzlr.local` | `CustomerPass123!` | **Unverified Email & Phone** | Kabir Joshi · `NON_VEG` pref · Zero orders; ideal for testing checkout Phone OTP gate & Email verification |

---

## Shop managers & Staff (`http://localhost:5174`)

| Persona / Store | Email | Password | Role / Verification | Notes |
| --- | --- | --- | --- | --- |
| Sadar Artisan Bakehouse (manager) | `bakery@dezzlr.local` | `MerchantPass123!` | `Shop manager` · `VERIFIED` | Multi-branch (Sadar Bazar & Civil Lines), verified UPI/Bank payout, Paid/Exported/Eligible/Held payables, Active/Draft/Expired/Archived listings |
| Bakehouse Counter Staff | `staff@dezzlr.local` | `MerchantPass123!` | `MERCHANT_STAFF` (`COUNTER_STAFF`) | Assigned to Sadar Bazar Counter; scan active ticket `BAK401` on Scanner / Orders |
| Bakehouse Branch Manager | `manager@dezzlr.local` | `MerchantPass123!` | `MERCHANT_STAFF` (`MANAGER`) | Assigned to Civil Lines Outlet |
| Civil Lines Brew & Bites | `cafe@dezzlr.local` | `MerchantPass123!` | `Shop manager` · `VERIFIED` | Verified payout account, pending storefront profile change request |
| Station Road Homestyle Kitchen | `kitchen@dezzlr.local` | `MerchantPass123!` | `Shop manager` · `VERIFIED` (flagged) | Unverified payout destination (blocks payout batching until admin verifies), missed pickup with payout held for dispute, moderated listing |
| Gola Road Fresh Basket | `pending@dezzlr.local` | `MerchantPass123!` | `Shop manager` · `PENDING` | Pending KYC FSSAI PDF verification in Admin Portal |
| Kutchery Craft Patisserie | `patisserie@dezzlr.local` | `MerchantPass123!` | `Shop manager` · `Awaiting verification` | Uploaded KYC docs & cover media ready for admin verification |

*(An inactive seasonal staff record `former.staff@dezzlr.local` also exists under Sadar Artisan Bakehouse for staff reactivation testing.)*

---

## Administrator Account (`http://localhost:5175`)

| Persona | Email | Password | Role | Notes |
| --- | --- | --- | --- | --- |
| Platform Operations Admin | `admin@dezzlr.local` | `AdminPass123!` | `ADMIN` | Full access to Merchants KYC, Profile Requests, Moderation, Orders, Refunds, Disputes, Payout Batches, Background Jobs & Finance |
