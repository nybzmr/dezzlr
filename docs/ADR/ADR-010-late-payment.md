# ADR 010 · Recover expired stock conditionally

**Status** Accepted

**Date reviewed** 2026-12-20

## Context

Payment may arrive after expiry or the hold can expire during a capture request.

## Options

- Always refunding late captures simplifies recovery but loses fulfilable sales. Always confirming risks selling the same portion twice.
- Rechecking all items under lock preserves valid orders at the cost of another transaction and possible compensation.

## Decision

Only an expired hold can reclaim available stock. Check every quantity, listing state, freshness and booked pickup end. Recheck after external capture. Explicit release stays closed.

## Consequences

Leave unusable authorizations uncaptured. Fully refund an unusable capture. Release reclaimed stock on capture failure and reconcile uncertain outcomes.

## Evidence

[Finding 52 and its regression](../review/FINDINGS.md#phase-5--resolved-p1-finding) and [stock recovery tests](../../apps/api/test/unit/payments-hold-qr.spec.ts).
