# ADR 006 · Verify pickup online and consume once

This record explains the handover checks for merchant portal developers.

**Status** Accepted

## Context

A customer can present the same QR image or manual code at two counters. Staff need to check items before handover.

## Options

- Offline QR signature checks work without connectivity but cannot see another counter's handover or an intervening cancellation.
- Online inspection and collection require connectivity but allow a fresh check under lock. Consuming at inspection could close the order before food is handed over.

## Decision

Confirmation issues a pickup ticket. Inspection leaves the order unchanged. Collection checks shop, location, time, credential and order state inside one transaction.

## Consequences

Both credential paths share one order state. A second collector sees the completed order. Treat a copied credential as sensitive until consumed.

## Evidence

[QR claims test](../../apps/api/test/unit/payments-hold-qr.spec.ts) and [concurrent collection evidence](../../apps/api/test/integration/marketplace.spec.ts).
