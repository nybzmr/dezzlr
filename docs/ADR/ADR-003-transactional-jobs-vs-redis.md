# ADR 003 · Persist work in the transaction that creates it

This record explains the job durability model for worker developers.

**Status** Accepted

## Context

An API crash after a hold commits could leave its stock reserved without an expiry job.

## Options

- A MySQL job row can commit with the hold but polling uses database capacity.
- Redis with a transactional outbox can isolate queue load but adds a broker and relay. Publishing directly after commit leaves a crash gap.

## Decision

Business transactions insert their own jobs. Workers use SKIP LOCKED to claim due rows. The job ID, worker ID and attempt number guard completion.

## Consequences

Workers may repeat external effects. Inspect existing effects before retrying dead letters. Keep recurring scheduling tied to the lease holder.

## Evidence

[Job failures and concurrent processing tests](../../apps/api/test/integration/marketplace.spec.ts).
