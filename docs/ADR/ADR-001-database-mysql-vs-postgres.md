# ADR 001 · Keep MySQL as the source of truth

## Decision

Use MySQL 8.4 InnoDB in Compose. One transaction can reserve stock, write an order and schedule expiry. The [discovery query](../../apps/api/src/modules/discovery) computes distance per nearby location before joining listings.

## Rejected alternatives and trade-offs

PostgreSQL with PostGIS would require porting SQL, constraints and migrations. The current pickup radius query gives no reason to incur that cost. Revisit if service areas require more complex spatial operations. Hot listings still serialize writers.
