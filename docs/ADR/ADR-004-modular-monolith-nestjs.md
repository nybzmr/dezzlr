# ADR-004: NestJS Modular Monolith & Domain Boundaries

- **Status**: Accepted
- **Date**: 2026-12-04

## Decision

Structure `apps/api` as a **NestJS 11 Modular Monolith** organized by cohesive business capabilities:

- `observability` — request ID correlation, structured JSON logging, `/health`, `/ready`, `/metrics`, safe error serialization.
- `database` — pooled `mysql2/promise` connection manager, `withTransaction()`, SQL migration runner.
- `auth` — JWT access tokens (15m), DB-backed refresh token rotation with reuse detection, `scrypt` password hashing, RBAC guards (`CUSTOMER`, `MERCHANT_OWNER`, `MERCHANT_STAFF`, `ADMIN`).
- `merchants` — business onboarding, KYC documents, multi-location stores with geospatial coordinates, staff memberships, and strict merchant/location ownership guards.
- `catalog` — listing lifecycle (`DRAFT`, `ACTIVE`, `PAUSED`, `SOLD_OUT`, `EXPIRED`, `WITHDRAWN`, `MODERATED_BLOCKED`), mandatory food safety & allergen validation, inventory counters.
- `discovery` — hyperlocal spatial radius search, category/dietary/allergen/price/pickup filters, sorting.
- `reservations` — single-location cart reservation, 5-min TTL holds, pessimistic `SELECT ... FOR UPDATE` deterministic lock ordering, cancellation & expiry release.
- `payments` — Razorpay-compatible gateway adapter (`SimulatedRazorpayGateway` + live `RazorpayGateway`), HMAC signature verification, idempotent webhook processing, refunds, and settlements.
- `qr-collection` — HMAC-SHA256 signed QR tokens + 6-character backup pickup codes, single-use atomic verification.
- `reviews`, `notifications`, `support` — verified post-collection reviews, in-app notifications, customer/order support desk.
- `admin` & `audit` — merchant verification workflow, listing moderation, complaint/refund desk, immutable `audit_logs`, dead-letter queue visibility, platform analytics.
- `jobs` — `SKIP LOCKED` background worker with lease recovery and exponential backoff.

## Rationale

A modular monolith gives strict compile-time module separation and single-transaction ACID guarantees across inventory, orders, payments, and jobs without network hops or distributed two-phase commit complexity.
