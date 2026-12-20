# ADR 005 · Separate event delivery from settlement

**Status** Accepted

**Date reviewed** 2026-12-20

## Context

A checkout callback, a webhook and a reconciliation pass can describe the same charge. Two distinct charges can also refer to one order.

## Options

- Deduplicating by order is simple but hides an extra charge. Event IDs alone miss callbacks and separate events for the same payment.
- Track event, charge and order identities independently. This adds receipt and reversal records but distinguishes replay from overpayment.

## Decision

Claim signed events by provider and event ID. Enforce one settled attempt per order even after refund. Record each distinct extra capture separately and request its full reversal.

## Consequences

A crash after settlement can be reconciled without issuing another ticket. Reconcile outstanding extra charges separately from sale totals. [ADR 010](ADR-010-late-payment.md) covers expired holds.

## Evidence

[Concurrent and delayed payment tests](../../apps/api/test/integration/marketplace.spec.ts).
