# Dezzlr — Pickup-Only Surplus Food Reservation Marketplace

Dezzlr connects bakeries, cafes, restaurants, and grocery stores in **Lakhimpur, Uttar Pradesh** (`27.9462, 80.7787`) with nearby consumers to discover and reserve quality same-day surplus food while preventing avoidable food waste.

## Business Model: Reservation Fee + Direct Store Payment

Dezzlr is a **pickup-only reservation marketplace**:

1. Merchants publish discounted surplus food listings with pickup windows and food safety / allergen disclosures.
2. Customers reserve quantities (5-minute atomic inventory hold) and pay **only a small Dezzlr reservation fee online**:
   - Formula (configurable in Admin Settings): **5% of discounted food subtotal**, clamped between **₹5 and ₹15**, rounded to the nearest whole rupee in integer paise (`fee = min(15, max(5, round(foodSubtotal * 0.05)))`).
3. Dezzlr issues a **signed QR pickup ticket** + **Dezzlr Reservation Fee Receipt (`DZ-FEE-...`)**.
4. At pickup, the customer pays the **discounted food price directly to the merchant** (UPI, cash, or card). The merchant verifies the QR (`POST /merchant/qr/inspect`), confirms offline food payment receipt + handover (`POST /merchant/qr/collect`), and issues the food invoice directly.
5. **Dezzlr never collects, holds, splits, or settles full food-order proceeds.** Merchant payouts and food-order commissions are retired (`POST /admin/settlements/generate` returns `410 Gone`).

## Monorepo Applications & Packages

| Workspace | Purpose | Stack / Runtime |
|---|---|---|
| `apps/api` | Modular monolith REST API, transactional DB workflows & background job worker | NestJS 11, TypeScript, MySQL 8.4/9.7 (`InnoDB`), Zod |
| `apps/customer-mobile` | **Primary Customer App** (native Android & iOS codebase) | React Native 0.88.1, Expo SDK 58, Expo Router, TanStack Query, SecureStore, Location, Push |
| `apps/customer-web` | Legacy web fallback / browser preview (`apps/customer` renamed) | React 19, Vite, Tailwind CSS |
| `apps/merchant` | Store operations: listings, private KYC uploads, 2-step QR + offline payment confirmation, analytics | React 19, Vite, Tailwind CSS, `jsQR` |
| `apps/admin` | Platform governance: KYC/FSSAI review, fee & tax settings, food safety incidents, refunds, audit logs | React 19, Vite, Tailwind CSS |
| `packages/shared` | Shared fee calculator, integer-paise formatting, order state machine, Lakhimpur locality presets, Zod schemas | TypeScript |

## Documentation Map

- [ARCHITECTURE.md](ARCHITECTURE.md) — System architecture, state machine, concurrency, and security model
- [PROJECT_STATE.md](PROJECT_STATE.md) — Current implementation status, verified tests, and known gaps
- [docs/RESERVATION_FEE_POLICY.md](docs/RESERVATION_FEE_POLICY.md) — Fee calculation rules, tax separation, cancellation & refund policies
- [docs/DATABASE.md](docs/DATABASE.md) — Forward-only MySQL schema, spatial indexing, and locking rules
- [docs/API.md](docs/API.md) — Versioned REST endpoints (`http://127.0.0.1:3001/api/v1`, Swagger `/docs`)
- [docs/REGULATORY_COMPLIANCE.md](docs/REGULATORY_COMPLIANCE.md) — FSSAI, E-Commerce Rules 2026, GST & DPDP engineering controls vs legal sign-offs
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) — Production Docker Compose, MySQL TLS, env hardening & backup/restore procedures
- [docs/MOBILE_BUILD.md](docs/MOBILE_BUILD.md) — Native Expo SDK 58 development, prebuild, and EAS build guide
- [docs/STORE_SUBMISSION.md](docs/STORE_SUBMISSION.md) — Google Play Console & Apple App Store submission checklist
- [MANUAL_TESTING.md](MANUAL_TESTING.md) — End-to-end verification walkthrough across mobile/web/merchant/admin
- [BENCHMARKS.md](BENCHMARKS.md) — Measured API latency, concurrency race, and spatial `EXPLAIN` results
- [docs/adr/](docs/adr/) — Architecture Decision Records (`ADR-001` through `ADR-007`)

## Quick Start (Local Development)

> **Prerequisites**: Node.js `>= 20.19.0`, MySQL 8.4/9.7 (`mysqld` locally via Homebrew or Docker Compose).

```bash
cp .env.example .env
npm install
npm run db:start        # Starts project-local mysqld on 127.0.0.1:3307 (UTC)
npm run db:migrate      # Applies 001, 002, and 003 forward-only SQL migrations
npm run db:seed         # Seeds Lakhimpur [DEMO] development fixtures
npm run build:shared
```

Run services locally:

```bash
npm run dev:api              # http://127.0.0.1:3001 (Swagger: /docs)
npm run dev:merchant         # http://localhost:5174
npm run dev:admin            # http://localhost:5175
npm run dev:customer-web     # http://localhost:5173
npm run dev:customer-mobile  # Expo Metro bundler (configure EXPO_PUBLIC_API_URL for physical devices)
```

Verify builds and automated suites:

```bash
npm run typecheck
npm run test:unit
npm run test:integration
npm run test:bench
npm run build
```
