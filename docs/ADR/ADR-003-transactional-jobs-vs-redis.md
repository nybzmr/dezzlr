# ADR-003: Transactional DB Job Queue (`FOR UPDATE SKIP LOCKED`) vs Redis + BullMQ

- **Status**: Accepted
- **Date**: 2026-12-04
- **Context**: Reservations expire after 5 minutes (releasing held inventory), delayed payment captures require reconciliation/auto-refunds, and customer notifications should be sent reliably. Redis is not installed in the local environment, and the brief cautions against adding infrastructure without demonstrated need.

## Options Evaluated

1. **Redis + BullMQ**
   - Pros: Low-latency sub-second pub/sub and rate-limiting primitives at high throughput.
   - Cons: Introduces a second stateful service AND creates the **dual-write problem**: if the API commits a reservation row in SQL and crashes before `ZADD` in Redis, the inventory hold is orphaned forever without an extra reconciliation sweep.
2. **MySQL Transactional Outbox / Scheduled Jobs (`background_jobs` + `FOR UPDATE SKIP LOCKED`)**
   - Pros:
     - **Atomic persistence**: The `EXPIRE_RESERVATION` job row is inserted inside the **exact same InnoDB transaction** that decrements `food_listings.available_qty` and inserts `orders`. Either both commit or neither exists.
     - **Horizontal scalability**: Multiple API/worker instances safely poll `WHERE status = 'PENDING' AND run_at <= NOW(3) ORDER BY run_at ASC LIMIT 20 FOR UPDATE SKIP LOCKED` without double-executing a job.
     - **Operational visibility**: Failed jobs transition with exponential backoff (`2^attempts * 5s`) and land in `DEAD_LETTER`, directly inspectable and retryable from the Admin Dashboard.
   - Cons: Polling interval (`JOB_POLL_INTERVAL_MS`, default `2000ms`) adds up to ~2s jitter on expiry, which is easily handled by a server-side lazy-expiry check during reservation/checkout/scan reads.

## Decision

Implement a **Transactional DB Job Queue (`background_jobs`)** using `FOR UPDATE SKIP LOCKED` for all delayed and async workflows, paired with a clean `CacheStore` interface (bounded TTL in-memory implementation for MVP, replaceable with Redis when horizontal read cache scaling demands it).
