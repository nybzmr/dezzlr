# Measured Performance & Concurrency Benchmarks

All measurements below were captured directly against the NestJS 11 HTTP server and project-local **MySQL 9.7.1 (InnoDB)** instance (`DB_POOL_SIZE=40`, `READ COMMITTED`, Apple Silicon macOS) via `npm run test:bench` (`apps/api/test/benchmarks/run-benchmarks.ts`) and `npm run test:integration`.

## 1. Benchmark Dataset

- **Merchants**: 25 verified merchants
- **Locations**: 50 active geospatial pickup points (`SRID 4326` across Bengaluru)
- **Active Listings**: 500 active surplus food listings

## 2. Hyperlocal Spatial Discovery (`GET /api/v1/discovery/listings`)

- **Workload**: 100 requests (batches of 10 concurrent clients), `radiusKm=8`, `sort=distance`
- **Throughput**: **301.4 req/s** (`331.8 ms` total)
- **p50 Latency**: **30.59 ms**
- **p95 Latency**: **41.63 ms**
- **p99 Latency**: **42.28 ms**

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
        -> Single-row index lookup on m using PRIMARY (id = fl.merchant_id)
```

> **Note**: With 50 locations in buffer pool, MySQL's cost-based optimizer scans the 50-row location table (`cost=5.25`) and uses `idx_listings_location` on the 500-row listings table; for direct spatial queries without narrow join selectivity, MySQL utilizes `Index range scan on merchant_locations using idx_locations_geo`.

## 3. High-Concurrency Inventory Reservations (`POST /api/v1/reservations`)

- **Workload**: 200 reservation requests (2 waves of 100 concurrent buyers) racing for **20 units** on 1 listing
- **Correctness**:
  - **20** requests succeeded (`201 Created`)
  - **180** requests rejected cleanly (`409 INSUFFICIENT_INVENTORY`)
  - **0** oversold units (`available_qty = 0`, `reserved_qty = 20`)
- **Total Wall Time**: **161.4 ms**
- **p50 Latency**: **55.70 ms**
- **p95 Latency**: **95.30 ms**
- **p99 Latency**: **96.89 ms**

## 4. High-Concurrency Single-Use QR Scan (`POST /api/v1/merchant/qr/verify`)

- **Workload**: 50 concurrent scan requests carrying the exact same signed `DZ1.*` QR token for 1 confirmed order
- **Correctness**:
  - **1** request succeeded (`200 OK` -> `COLLECTED`)
  - **49** requests rejected cleanly (`409 ORDER_ALREADY_COLLECTED`)
  - **0** duplicate pickups
- **Total Wall Time**: **28.0 ms**
- **p50 Latency**: **22.26 ms**
- **p95 Latency**: **26.12 ms**
- **p99 Latency**: **26.44 ms**

## 5. Integration & Correctness Suite (`npm run test:integration`)

- Unit tests: `@dezzlr/shared` (4/4 passing) + `@dezzlr/api` (5/5 passing)
- Integration & concurrency tests (`apps/api/test/integration/marketplace.spec.ts`): **7/7 passing** in `3.022 s` (including 80-buyer reservation race, 35-scan QR race, cross-merchant & location-scoped staff isolation, `SKIP LOCKED` reservation expiry restoration, 10x duplicate webhook deduplication, delayed-capture auto-refund, and refresh token reuse family revocation).

## Re-Running Benchmarks

```bash
npm run db:start
npm run test:bench
```
