# Dezzlr Database Schema & Migrations

Developers use this guide to navigate persistent records, schema changes and transaction constraints.

## Schema

MySQL 8.4 uses InnoDB transactions and UTC connections. The [schema diagram](../ARCHITECTURE.md#core-relationships) shows how a listing connects to orders and settlements.

- Users, credentials, verification challenges and merchant memberships establish identity and location scope.
- Products describe food. Listings supply price, stock and pickup times. Order items preserve the purchased terms.
- Payment attempts identify charges. Webhook events track delivery independently. Refunds and duplicate reversals retain separate references.
- Merchant payables record earnings and adjustments. Batch items group eligible entries by merchant. The batch item ID is the bank export reference.
- Background jobs persist scheduled work. Lease checks prevent a stale worker from completing a newer attempt.

## Migrations

The [migrator](../apps/api/src/database/migrator.ts) sorts [SQL files](../apps/api/migrations/) by filename and records completed files in `schema_migrations`. Applied files are immutable. Each runner takes a database-specific MySQL session lock before reading history. A 90-second timeout stops startup. The runner commits a migration_in_progress marker before executing each file, then commits its removal and the completed ID together. The local command uses the configured target.

```sh
npm run db:migrate
```

### If a migration stops

1. Stop writers, workers and deployment retries. Preserve a protected snapshot and the exact migration files. Inspect `schema_migrations`, `migration_in_progress`, table definitions and affected rows. Never clear a marker just because the process exited.
2. Restore the pre-change snapshot to an isolated database or have a reviewer reconcile **every** statement against actual DDL and data. If reverted to the exact prior state, clear only the corresponding marker under maintenance isolation and rerun once. If fully applied, atomically record that file and clear its marker after independent verification. Prefer restoration when uncertain. Preserve and reconcile any intervening financial writes.
3. Compare history to the release, rerun for zero changes and verify readiness, backups, balances and pending jobs. A clean startup rechecks pre-upgrade blocked listings before serving. Migration 024 rotates manual codes on open tickets, clears old code-bearing notices, resets optional alerts and backfills the daily counts. Require customers to reload tickets and acknowledge the notice. Never run old API replicas alongside this upgrade.

## Integrity

Reservations lock inventory in listing ID order. The generated settlement column permits multiple failed attempts and one settled attempt per order. Refunds retain that settlement slot. The [identifier register](CONSISTENCY.md#identifier-allocation) lists unique indexes and permitted retries.

## Limitations

MySQL can commit individual schema changes within a migration file. An interrupted deployment requires inspection of actual tables and the migration register before restart.
