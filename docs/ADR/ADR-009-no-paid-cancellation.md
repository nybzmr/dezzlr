# ADR 009 · No customer cancellation after payment

This record explains the cancellation boundary for checkout developers.

**Status** Accepted

## Context

A paid order commits a shop to hold scarce stock. Customers still need to abandon unpaid checkout.

## Options

- A time-based cancellation cutoff gives customers flexibility but creates boundary races and requires a fee-retention rule.
- A payment boundary makes the decision independent of pickup time but removes discretionary cancellation after purchase.

## Decision

Customers can release unpaid holds. Paid orders reject customer cancellation. A merchant cancellation or a dispute resolved for the customer requires a full refund.

## Consequences

The release endpoint remains necessary. A late capture after explicit release must be reversed. There is no early-cancellation fee or adjustable cutoff.

## Evidence

[API cancellation and refund tests](../../apps/api/test/integration/marketplace.spec.ts) and [terms checks](../../scripts/portal-tests/payment-policy.test.tsx).
