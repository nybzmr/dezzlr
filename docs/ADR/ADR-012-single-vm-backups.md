# ADR 012 · Single VM and hourly database backups

**Status** Accepted

**Date reviewed** 2026-12-20

## Context

The pilot has a small operations budget. The API, database and media must be recoverable after host loss.

## Options

- Local MySQL on the Mumbai VM avoids a separate database bill but shares CPU, storage and a failure domain. Daily dumps alone leave a long recovery gap.
- Managed MySQL can provide independent failover and recovery at additional cost. It still leaves uploads and the API on the VM.

## Decision

Plan one VM with local MySQL, hourly online dumps and five-minute binlog archives. Keep encrypted backups off-host and recovery keys separately. Back up uploads as well.

## Consequences

These intervals are scheduling targets. Activation and remote restore remain unverified. Revisit managed MySQL at the [operations triggers](../OPERATIONS.md#when-to-move-mysql), including a failed recovery drill or sustained saturation.

## Evidence

[Disposable backup, restore and replay tests](../../scripts/production.test.mjs).
