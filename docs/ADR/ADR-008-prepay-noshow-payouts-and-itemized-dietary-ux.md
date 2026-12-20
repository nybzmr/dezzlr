# ADR 008 · Itemized prepayment and missed pickups

**Status** Accepted

**Date reviewed** 2026-12-20

## Context

Customers need portion, dietary and allergen information before paying. Merchants need predictable compensation for food held through pickup.

## Options

- Charging at pickup reduces online settlement work but leaves no prepaid amount for missed pickups.
- Full prepayment makes the charge traceable but requires refunds and merchant payables. Letting sellers decide each no-show introduces conflicting outcomes and timeout work.

## Decision

Show itemized food details and collect the full total online. After pickup grace, consume held stock and accrue the food payable automatically. Apply the normal payout hold. Merchant history is read-only.

## Consequences

A missed pickup alone earns no refund. A customer-favour dispute, merchant cancellation or failed fulfilment returns the full charge including fees and tax. Void unpaid funds or adjust a later batch. Bank execution remains manual.

## Evidence

[Missed pickup and dispute policy tests](../../scripts/portal-tests/payment-policy.test.tsx).
