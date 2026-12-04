# Measured Performance & Concurrency Benchmarks

All measurements below were captured directly against the reworked NestJS 11 HTTP server and project-local **MySQL 9.7.1 (InnoDB)** instance (`DB_POOL_SIZE=40`, `READ COMMITTED`, Apple Silicon macOS) via `npm run test:bench` (`apps/api/test/benchmarks/run-benchmarks.ts`) and `npm run test:integration`.

## 1. Benchmark Dataset (Lakhimpur Launch Geometry)

- **City**: Lakhimpur, Uttar Pradesh (`27.9462, 80.7787`)
- **Merchants**: 25 verified merchants (`fssai_status = 'VERIFIED'`, valid through `2028-12-31`)
- **Locations**: 50 active geospatial pickup locations (`SRID 4326`)
- **Active Listings**: 500 surplus food listings (₹150 discounted food price -> ₹8 reservation fee preview)

## 2. Hyperlocal Spatial Discovery (`GET /api/v1/discovery/listings`)

- **Workload**: 100 requests (batches of 10 concurrent clients), `lat=27.9462, lng=80.7787, radiusKm=8, sort=distance`
- **Throughput**: **303.3 req/s** (`329.7 ms` total)
- **p50 Latency**: **29.02 ms**
- **p95 Latency**: **39.81 ms**
- **p99 Latency**: **41.79 ms**

### Query Execution Plan Observation (`EXPLAIN`)

```text
-> Limit: 30 row(s)  (cost=12.2 rows=5.55)
    -> Nested loop inner join  (cost=12.2 rows=5.55)
        -> Nested loop inner join  (cost=11.5 rows=5.55)
            -> Sort: d  (cost=5.25 rows=50)
                -> Filter: ((ml.is_active = 1) and mbrcontains(<polygon>, ml.location))  (cost=5.25 rows=50)
                    -> Table scan on ml  (cost=5.25 rows=50)
            -> Filter: ((fl.available_qty > 0) and (fl.pickup_end > <cache>(now(3))))
                -> Index lookup on fl using idx_listings_location (location_id = ml.id, status = 'ACTIVE')
        -> Filter: (m.verification_status = 'VERIFIED')
            -> Single-row index lookup on m using PRIMARY (id = fl.merchant_id)
```

## 3. High-Concurrency Inventory Reservations (`POST /api/v1/reservations`)

- **Workload**: 200 concurrent reservation requests (2 waves of 100) racing for **20 units** on 1 listing
- **Correctness**:
  - **20** requests succeeded (`201 Created`, status `FEE_PENDING`, snapshotted ₹8 reservation fee)
  - **180** requests rejected cleanly (`409 INSUFFICIENT_INVENTORY`)
  - **0** oversold units
- **Total Wall Time**: **187.7 ms**
- **p50 Latency**: **62.60 ms**
- **p95 Latency**: **115.69 ms**
- **p99 Latency**: **117.27 ms**

## 4. High-Concurrency 2-Step QR Collection (`POST /api/v1/merchant/qr/collect`)

- **Workload**: 50 concurrent collection confirmation requests (`UPI`, ₹150 confirmed, handover confirmed) carrying the same signed `DZ1.*` QR token for 1 `CONFIRMED` order
- **Correctness**:
  - **1** request succeeded (`200 OK` -> `COLLECTED`, `CONFIRMED_BY_MERCHANT`)
  - **49** requests rejected cleanly (`409 ORDER_ALREADY_COLLECTED`)
  - **0** duplicate pickups
- **Total Wall Time**: **34.9 ms**
- **p50 Latency**: **28.19 ms**
- **p95 Latency**: **32.83 ms**
- **p99 Latency**: **33.17 ms**

## 5. Integration & Correctness Suite (`npm run test:integration`)

**7 / 7 test suites passing (`3.63 s` total):**

1. **E2E Reservation-Fee Journey**: KYC gate -> FSSAI/verification approval -> Lakhimpur spatial discovery & allergen filtering -> `FEE_PENDING` reservation -> fee-only checkout (`₹8` charged vs `₹150` food due) -> 2-step QR `inspect` + offline `collect` -> verified review -> analytics + `410 Gone` settlement check & `0` settlement rows.
2. **80-Buyer Reservation Race**: 80 simultaneous buyers vs 5 units -> exactly `5` succeeded, `75` `409 Conflict`, `0` oversell.
3. **35-Scan Single-Use QR Race**: 35 simultaneous QR collection confirms -> `1` collected, `34` `409 Conflict`.
4. **Cross-Tenant & Private KYC File Isolation**: Cross-merchant private KYC download denial (`404`), owner/admin access (`200`), cross-merchant and location-scoped staff QR denial (`403`).
5. **Failure, Expiry & Cancellation Refunds**: Immediate stock release on payment failure, `EXPIRE_RESERVATION` worker stock release, customer before-cutoff cancellation fee refund, merchant `unsafeFood` cancellation blocking listing + refunding fee.
6. **Webhook Resilience & Dead-Letter Jobs**: Invalid signature `401`, 10-way duplicate webhook idempotency (`1` processed, `9` deduplicated), delayed capture auto-refund, unsupported job type throwing & dead-lettering.
7. **Fee Snapshot Isolation, Phone OTP & Rate Limiting**: Verified phone OTP flow, dynamic admin fee change affecting only future reservations while prior reservation keeps creation snapshot, refresh token family revocation, and `429` auth rate limiting.
