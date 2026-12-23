# ADR 005 · Separate event delivery from settlement

This record explains the settlement rules for payment developers.

**Status** Accepted

## Context

A checkout callback, a webhook and a reconciliation pass can describe the same charge. Two distinct charges can also refer to one order.

## Options

- Deduplicating by order is simple but hides an extra charge. Event IDs alone miss callbacks and separate events for the same payment.
- Track event, charge and order identities independently. This adds receipt and reversal records but distinguishes replay from overpayment.

## Decision

The API claims signed events by provider and event ID. One attempt settles an order even after refund. Each distinct extra charge has a separate reversal. A receipt number combines the UTC date with an 80-bit suffix. An index collision retries only the confirmation update under the same locks.

## Consequences

A crash after settlement can be reconciled without issuing another ticket. Reconcile outstanding extra charges separately from sale totals. [ADR 010](ADR-010-late-payment.md) covers expired holds.

## Evidence

[Concurrent and delayed payment tests](../../apps/api/test/integration/marketplace.spec.ts).
