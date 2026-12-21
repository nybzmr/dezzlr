# ADR 001 · MySQL for stock and money

This record explains the storage choice for backend developers.

**Status** Accepted

## Context

A basket may contain several perishable listings. Availability, order items and expiry work must agree after a crash.

## Options

- InnoDB row locks let one transaction protect all items but buyers queue on a popular listing.
- PostgreSQL with PostGIS would support more complex geographic queries but requires replacing MySQL-specific SQL, locking and migration tooling.

## Decision

Compose runs MySQL 8.4. Reservations lock listings in ID order. Discovery calculates distance once per nearby location.

## Consequences

The catalogue can become stale between browsing and reservation. Check availability again at write time. The database choice depends on whether geographic requirements outgrow radius search.

## Evidence

[Store query and inventory races on local Docker](../../BENCHMARKS.md#capacity-interpretation).
