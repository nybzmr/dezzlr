# Dezzlr

Hyperlocal surplus food marketplace connecting bakeries, cafes, and kitchens with nearby customers for pickup-only discounted orders.

---

## Overview

Dezzlr enables verified food businesses to list unsold daily inventory across explicit product categories—pastries, cakes, breads, savoury snacks, desserts, meal boxes, cafe combos, groceries, and individual items—paired with clear portion details, dietary classification (**Veg Eggless**, **Contains Egg**, **Non-Veg**), allergen declarations, and pickup time windows. Customers pay the full order total (food price plus platform fee and applicable tax) online via Razorpay and collect orders using single-use QR tickets or 6-character pickup codes.

**No cancellation after payment.** Customers can release unpaid holds. Merchant cancellations, unfulfillable orders, duplicate captures and customer-favour disputes receive full refunds including fees. A missed pickup pays the merchant. See [payment and dispute policy](docs/PRICING_AND_SETTLEMENT.md).

---

## Repository Structure

| Workspace | Package | Stack | Default Local Port |
| --- | --- | --- | --- |
| [`packages/shared`](packages/shared) | `@dezzlr/shared` | TypeScript, Zod | — |
| [`apps/api`](apps/api) | `@dezzlr/api` | NestJS 11, MySQL2, JWT | `3001` (`/api/v1`) |
| [`apps/customer-web`](apps/customer-web) | `@dezzlr/customer-web` | React 19, Vite, Tailwind CSS | `5173` |
| [`apps/customer-mobile`](apps/customer-mobile) | `@dezzlr/customer-mobile` | Expo SDK 58, React Native, Expo Router | Expo Metro |
| [`apps/merchant`](apps/merchant) | `@dezzlr/merchant` | React 19, Vite, Tailwind CSS | `5174` |
| [`apps/admin`](apps/admin) | `@dezzlr/admin` | React 19, Vite, Tailwind CSS | `5175` |

---

## Local Development

### Prerequisites

- Node.js `>= 20.19.0` (npm workspaces)
- MySQL `8.4+` (or Homebrew MySQL `9.x`, managed locally via [`scripts/dev-db.sh`](scripts/dev-db.sh) on port `3307`)

### Setup

```bash
cp .env.example .env
npm install
npm run db:start
npm run build:shared
npm run db:migrate
npm run db:seed
```

To bootstrap or test administrative access locally without hardcoded credentials in documentation, use the admin CLI inside `apps/api`:

```bash
npm run db:create-admin --workspace=@dezzlr/api
```

In development builds (`NODE_ENV=development`), web and mobile login screens also expose local development quick-login helpers matching the synthetic fixtures created by [`apps/api/src/database/seed.ts`](apps/api/src/database/seed.ts). Production builds (`npm run build`) exclude development helpers and simulated gateways.

### Running Services

```bash
# Backend API and background worker
npm run dev:api

# Customer web application
npm run dev:customer-web

# Merchant operations portal
npm run dev:merchant

# Admin governance portal
npm run dev:admin

# Customer mobile client (Expo)
npm run dev:customer-mobile
```

---

## Testing & Build Verification

```bash
npm run build
npm run typecheck
npm run test:unit

# Each command starts and removes its own MySQL 8.4 container using Docker.
npm run test:coverage
npm run test:e2e
```

The browser suite needs Chrome or a Chromium executable specified by `CHROME_PATH` and free loopback ports 5173–5175. Run the build first. See [Phase 5 test evidence](docs/review/PHASE5.md) for scope and limitations.

**Database warning** — The standalone `npm run test:integration` truncates tables in `dezzlr_test` on the configured host. Use `bash scripts/test-mysql.sh npm run test:integration` for an isolated run.

---

## Documentation

- [PROJECT_STATE.md](PROJECT_STATE.md) — Current implementation status across all packages, services, and client applications
- [ARCHITECTURE.md](ARCHITECTURE.md) — System topology, transaction invariants, order state machine, and authentication model
- [MANUAL_TESTING.md](MANUAL_TESTING.md) — Manual QA checklist across web, mobile, merchant, and admin surfaces
- [BENCHMARKS.md](BENCHMARKS.md) — Concurrency and database benchmark runner guide
- [docs/API.md](docs/API.md) — HTTP `/api/v1` endpoint reference
- [docs/DATABASE.md](docs/DATABASE.md) — Schema design and forward-only SQL migrations (`001`–`023`)
- [docs/PRICING_AND_SETTLEMENT.md](docs/PRICING_AND_SETTLEMENT.md) — Integer-paise fee calculation, cancellation rules, no-show settlement, and disputes
- [docs/REGULATORY_COMPLIANCE.md](docs/REGULATORY_COMPLIANCE.md) — FSSAI traceability, encrypted payout storage, and account deletion
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) — Production environment variables, migration ordering, and hosting notes
- [docs/MOBILE_BUILD.md](docs/MOBILE_BUILD.md) & [docs/STORE_SUBMISSION.md](docs/STORE_SUBMISSION.md) — Expo EAS build profiles and store submission checklists
- [docs/ADR/](docs/ADR/) — Architecture Decision Records (`ADR-001` through `ADR-008`)
