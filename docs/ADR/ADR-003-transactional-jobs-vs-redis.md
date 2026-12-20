# ADR 003 · Persist work in the transaction that creates it

**Status** Accepted

**Date reviewed** 2026-12-20

## Context

An API crash after a hold commits could leave its stock reserved without an expiry job.

## Options

- A MySQL job row can commit with the hold but polling uses database capacity.
- Redis with a transactional outbox can isolate queue load but adds a broker and relay. Publishing directly after commit leaves a crash gap.

## Decision

Write jobs in the relevant transaction. Claim due rows with SKIP LOCKED, recover stale leases and fence completion by owner and attempt.

## Consequences

Workers may repeat external effects. Inspect existing effects before retrying dead letters. Keep recurring scheduling tied to lease ownership.

## Evidence

[Job failures and concurrent processing tests](../../apps/api/test/integration/marketplace.spec.ts).
