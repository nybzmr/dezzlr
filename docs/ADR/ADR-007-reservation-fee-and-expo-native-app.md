# ADR 007 · Expo checkout uses the full order total

**Status** Accepted

**Date reviewed** 2026-12-20

## Context

The mobile client needs device location, push registration and session storage. Legacy fee field names can obscure the amount due.

## Options

- The website alone reduces client maintenance but omits the dedicated native experience.
- Expo with hosted payment reuses server settlement while adding browser return, session recovery and device testing. Collecting only a fee online would require a separate counter payment.

## Decision

Keep Expo alongside web. Review one listing and quantity, then prepay food, platform fee and applicable fee tax. Refresh server order state after checkout. Customers may release only unpaid holds.

## Consequences

There is no counter balance. The return link alone cannot authorize handover. Native checkout still requires device testing. See [ADR 008](ADR-008-prepay-noshow-payouts-and-itemized-dietary-ux.md).

## Evidence

[Mobile catalogue tests](../../scripts/portal-tests/mobile-shop.test.tsx) and [cross-client policy tests](../../scripts/portal-tests/payment-policy.test.tsx).
