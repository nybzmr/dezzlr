# ADR 008 · Itemized prepayment and missed pickups

This record explains the earnings model for finance developers.

**Status** Accepted

## Context

Customers need portion, dietary and allergen information before paying. Merchants need predictable compensation for food held through pickup.

## Options

- Charging at pickup reduces online settlement work but leaves no prepaid amount for missed pickups.
- Full prepayment makes the charge traceable but requires refunds and merchant payables. Letting sellers decide each no-show introduces conflicting outcomes and timeout work.

## Decision

Checkout shows itemized food details and charges the full amount online. After pickup grace, the worker consumes reserved units and records merchant earnings under the normal payout hold.

## Consequences

A missed pickup alone earns no refund. A customer-favour dispute, merchant cancellation or failed fulfilment returns the full charge including fees and tax. Void unpaid funds or adjust a later batch. Bank execution remains manual.

## Evidence

[Missed pickup and dispute policy tests](../../scripts/portal-tests/payment-policy.test.tsx).
