# ADR 007 · Expo checkout uses the full order total

This record explains the checkout contract for mobile developers.

**Status** Accepted

## Context

The mobile client needs device location, push registration and credential storage. Legacy fee field names can obscure the amount due.

## Options

- The website alone reduces client maintenance but omits the dedicated native experience.
- Expo with hosted payment reuses server settlement while adding browser return, credential recovery and device testing. Collecting only a fee online would require a separate counter payment.

## Decision

Expo checkout accepts one listing and a quantity. Customers prepay food, the platform fee and applicable tax. The app reloads the order after checkout. Only unpaid holds support customer release.

## Consequences

There is no counter balance. The return link alone cannot authorize handover. Native checkout still requires device testing. See [ADR 008](ADR-008-prepay-noshow-payouts-and-itemized-dietary-ux.md).

## Evidence

[Mobile catalogue tests](../../scripts/portal-tests/mobile-shop.test.tsx) and [cross-client policy tests](../../scripts/portal-tests/payment-policy.test.tsx).
