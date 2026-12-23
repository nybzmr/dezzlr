# ADR 012 · Single VM and hourly database backups

This record explains the backup topology for infrastructure engineers.

**Status** Accepted

## Context

The pilot has a small operations budget. The API, database and media must be recoverable after host loss.

## Options

- Local MySQL on the Mumbai VM avoids a separate database bill but shares CPU, storage and a failure domain. Daily dumps alone leave a long recovery gap.
- Managed MySQL can provide independent failover and recovery at additional cost. It still leaves uploads and the API on the VM.

## Decision

The pilot uses one VM with local MySQL. The schedule calls for hourly dumps and upload copies plus binary log archives every five minutes. Encrypted backups reside off-host. Recovery keys stay separate.

## Consequences

These intervals are scheduling targets. Activation and remote restore remain unverified. Managed MySQL becomes a candidate at the [operations triggers](../OPERATIONS.md#when-to-move-mysql), including a failed recovery drill or sustained saturation.

## Evidence

[Disposable backup, restore and replay tests](../../scripts/production.test.mjs).
