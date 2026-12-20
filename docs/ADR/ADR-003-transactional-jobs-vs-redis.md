# ADR 003 · Commit jobs with business changes

## Decision

Insert expiry and refund jobs alongside the state that requires them. The [worker](../../apps/api/src/modules/jobs/jobs-worker.service.ts) claims due rows with SKIP LOCKED and checks lease ownership on completion.

## Rejected alternatives and trade-offs

Publishing directly to Redis after committing could lose work between writes. A separate broker with a transactional outbox would add another service and relay. Polling costs database capacity and external side effects still need deduplication.
