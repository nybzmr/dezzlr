# ADR 006 · Verify pickup online and consume once

**Status** Accepted

**Date reviewed** 2026-12-20

## Context

A customer can present the same QR image or manual code at two counters. Staff need to check items before handover.

## Options

- Offline QR signature checks work without connectivity but cannot see another counter's handover or an intervening cancellation.
- Online inspection and collection require connectivity but allow a fresh check under lock. Consuming at inspection could close the order before food is handed over.

## Decision

Issue the ticket on confirmation. Separate inspection from collection. Recheck merchant, location, time, credential and confirmed state in the collection transaction.

## Consequences

Both credential paths share one order state. A second collector sees the completed order. Treat a copied credential as sensitive until consumed.

## Evidence

[QR claims test](../../apps/api/test/unit/payments-hold-qr.spec.ts) and [concurrent collection evidence](../review/HISTORY.md#concurrency-and-the-payment-fix).
