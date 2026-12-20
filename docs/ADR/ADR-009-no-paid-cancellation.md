# ADR 009 · No customer cancellation after payment

**Status** Accepted

**Date reviewed** 2026-12-20

## Context

A paid order commits a shop to hold scarce stock. Customers still need to abandon unpaid checkout.

## Options

- A time-based cancellation cutoff gives customers flexibility but creates boundary races and requires a fee-retention rule.
- A payment boundary makes the decision independent of pickup time but removes discretionary cancellation after purchase.

## Decision

Allow customers to release unpaid holds. Reject paid customer cancellation. Keep merchant failure and customer-favour disputes on the full refund path.

## Consequences

The release endpoint remains necessary. A late capture after explicit release must be reversed. There is no early-cancellation fee or adjustable cutoff.

## Evidence

[API cancellation and refund tests](../../apps/api/test/integration/marketplace.spec.ts) and [terms checks](../../scripts/portal-tests/payment-policy.test.tsx).
