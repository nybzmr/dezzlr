# Dezzlr — Hyperlocal Surplus Food Marketplace

Dezzlr connects restaurants, bakeries, cafes, and grocery stores with nearby customers to purchase quality surplus food for **same-day pickup** at discounted prices.

## Key Capabilities

- **Customer Mobile PWA (`apps/customer`)**: Location-based discovery, dietary/allergen/price/pickup filters, single-store cart with 5-minute inventory hold countdown, Razorpay-compatible checkout, cryptographic QR pickup ticket, order history, verified reviews, notifications, and support tickets.
- **Merchant Dashboard (`apps/merchant`)**: Business onboarding & KYC submission, multi-location geospatial management, surplus food listing builder with mandatory food safety & allergen metadata, live inventory controls, bookings list, camera + token single-use QR scanner, analytics, and settlement tracking.
- **Admin Dashboard (`apps/admin`)**: Merchant KYC verification & document review, listing moderation, order/refund/complaint resolution, platform analytics, dead-letter job recovery, and immutable administrative audit logs.
- **Modular Monolith Backend (`apps/api`)**: NestJS 11 + TypeScript + MySQL (`InnoDB`) featuring pessimistic row-locked inventory reservations, `FOR UPDATE SKIP LOCKED` background job workers, HMAC-verified idempotent webhooks, and single-use HMAC QR collection.

## Architecture & Documentation

- [ARCHITECTURE.md](ARCHITECTURE.md) — System design, state machines, module boundaries
- [PROJECT_STATE.md](PROJECT_STATE.md) — Current milestone progress
- [docs/DATABASE.md](docs/DATABASE.md) — Schema, ERD, indexes, locking model
- [docs/API.md](docs/API.md) — REST endpoints and error codes (live Swagger at `/docs`)
- [docs/ADR/](docs/ADR/) — Architecture Decision Records
- [MANUAL_TESTING.md](MANUAL_TESTING.md) — Step-by-step verification guide
- [BENCHMARKS.md](BENCHMARKS.md) — Measured API, spatial & concurrency benchmarks

## Prerequisites

- **Node.js** >= 20.19 (tested on Node 20 LTS & Node 26)
- **MySQL** >= 8.4 / 9.7 locally (`mysqld` via Homebrew) **or** Docker Compose

## Quick Start (Local MySQL)

1. Copy environment variables:
   ```bash
   cp .env.example .env
   ```
2. Install dependencies:
   ```bash
   npm install
   ```
3. Start project-local MySQL (`127.0.0.1:3307`), run migrations, and seed demo data:
   ```bash
   npm run db:start
   npm run db:migrate
   npm run db:seed
   ```
4. Build shared contracts and start all apps (in separate terminals or via `scripts/dev-all.sh`):
   ```bash
   npm run build:shared
   npm run dev:api       # http://localhost:3001 (Swagger: http://localhost:3001/docs)
   npm run dev:customer  # http://localhost:5173
   npm run dev:merchant  # http://localhost:5174
   npm run dev:admin     # http://localhost:5175
   ```

## Quick Start (Docker Compose)

```bash
docker compose up --build
```
