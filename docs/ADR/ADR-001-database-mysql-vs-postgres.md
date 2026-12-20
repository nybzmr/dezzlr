# ADR 001 · MySQL for stock and money

**Status** Accepted

**Date reviewed** 2026-12-20

## Context

A basket may contain several perishable listings. Availability, order items and expiry work must agree after a crash.

## Options

- InnoDB row locks let one transaction protect all items but buyers queue on a popular listing.
- PostgreSQL with PostGIS would support more complex geographic queries but requires replacing MySQL-specific SQL, locking and migration tooling.

## Decision

Use MySQL 8.4 in Compose. Lock listings in ID order during reservation and compute discovery distance per nearby location.

## Consequences

The catalogue can become stale between browsing and reservation. Check availability again at write time. Revisit the database choice if geographic requirements outgrow radius search.

## Evidence

[Store query and inventory races on local Docker](../../BENCHMARKS.md#what-limited-the-local-run).
