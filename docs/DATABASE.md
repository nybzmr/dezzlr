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

The [migrator](../apps/api/src/database/migrator.ts) sorts [SQL files](../apps/api/migrations/) by filename and records completed files in `schema_migrations`. Applied files are immutable. Operators must serialize migrators per database. The code does not acquire a migration lock. The local command uses the configured target.

```sh
npm run db:migrate
```

## Integrity

Reservations lock inventory in listing ID order. The generated settlement column permits multiple failed attempts and one settled attempt per order. Refunds retain that settlement slot. The [identifier register](CONSISTENCY.md#identifier-allocation) lists unique indexes and permitted retries.

## Limitations

MySQL can commit individual schema changes within a migration file. An interrupted deployment requires inspection of actual tables and the migration register before restart.
