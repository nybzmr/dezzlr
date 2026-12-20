# ADR 002 · Keep browser access for customers

**Status** Accepted

**Date reviewed** 2026-12-20

## Context

Customers following a shop link should see available food without installing an app.

## Options

- A responsive React site supports direct links and a multi-item basket, with a first-load JavaScript cost.
- A native-only client simplifies maintaining one interface but makes installation a prerequisite.

## Decision

Keep the customer site, load secondary pages on demand and offer [Expo](ADR-007-reservation-fee-and-expo-native-app.md) alongside it.

## Consequences

Monitor initial transfer size and later route downloads separately. Both clients need consistent pricing and availability checks.

## Evidence

[Customer bundle regression test](../../apps/api/test/benchmarks/bundle.test.mjs).
