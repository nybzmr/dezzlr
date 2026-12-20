# ADR 004 · Keep one NestJS deployment

## Decision

Keep [domain modules](../../apps/api/src/modules) in one API with an in-process worker. Collection can consume stock and create the merchant payable in one database transaction.

## Rejected alternatives and trade-offs

Separate inventory, ordering and payout services would require coordination and recovery across network boundaries. The shared process couples resource usage and failures. Use [measured triggers](../SCALING.md) before splitting work.
