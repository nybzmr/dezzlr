# Benchmarks & Load Testing

The concurrency and latency benchmark suite lives in [`apps/api/test/benchmarks/run-benchmarks.ts`](apps/api/test/benchmarks/run-benchmarks.ts).

---

## Running Locally

Start MySQL (`127.0.0.1:3307`), build shared code, and execute the suite against the `dezzlr_test` database:

```bash
npm run db:start
npm run build:shared
npm run db:migrate
npm run test:bench
```

`run-benchmarks.ts` uses `PAYMENT_PROVIDER=simulated_razorpay` in-process for deterministic local measurements and prints percentile latency (`p50`, `p95`, `p99`) alongside inventory and money-conservation checks.

---

## Benchmarked Scenarios

1. **Spatial Discovery Queries (`GET /api/v1/discovery/listings`)**:
   - Exercises bounding-box and spherical distance sorting, dietary preference filtering, rating joins, and fee estimation under repeated read traffic.
2. **Concurrent Reservation Contention (`POST /api/v1/reservations`)**:
   - Dispatches parallel buyers competing for limited stock under `SELECT ... FOR UPDATE` row locking to verify zero oversell (`available_qty >= 0`).
3. **Checkout Capture & Single-Use QR Collection (`POST /api/v1/merchant/qr/collect`)**:
   - Exercises payment confirmation, HMAC QR token redemption under parallel counter scans, and `merchant_payables` ledger consistency.
