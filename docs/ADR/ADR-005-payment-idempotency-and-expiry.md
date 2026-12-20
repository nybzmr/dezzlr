# ADR 005 · Separate event, charge and order identity

## Decision

Deduplicate webhook receipts by provider event and enforce one settled attempt per order. [Recheck availability](../../apps/api/src/modules/payments/settlement-stock.ts) after capture. Refund any unusable or distinct extra capture.

## Rejected alternatives and trade-offs

Trusting the browser misses late events. Deduplicating only by order hides extra charges. Automatically confirming after expiry can sell someone else's stock. Conditional recovery adds locking and requires reconciliation.
