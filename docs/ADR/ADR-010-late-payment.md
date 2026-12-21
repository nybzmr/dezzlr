# ADR 010 · Recover expired stock conditionally

This record explains the late capture policy for payment developers.

**Status** Accepted

## Context

Payment may arrive after expiry or the hold can expire during a capture request.

## Options

- Always refunding late captures simplifies recovery but loses fulfilable sales. Always confirming risks selling the same portion twice.
- Rechecking all items under lock preserves valid orders at the cost of another transaction and possible compensation.

## Decision

Only an expired hold can reclaim stock. The API checks each quantity, listing state, freshness deadline and booked window before and after external capture. Explicit release stays closed.

## Consequences

Leave unusable authorizations uncaptured. Fully refund an unusable capture. Release reclaimed stock on capture failure and reconcile uncertain outcomes.

## Evidence

[Stock recovery tests](../../apps/api/test/unit/payments-hold-qr.spec.ts).
