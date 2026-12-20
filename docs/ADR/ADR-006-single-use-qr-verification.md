# ADR 006 · Separate inspection from pickup

## Decision

Issue a signed QR and manual fallback after confirmation. [Collection](../../apps/api/src/modules/qr-collection) checks merchant and location scope, time and confirmed state under lock before handover.

## Rejected alternatives and trade-offs

Consuming on inspection could complete a sale before staff check the items. Offline signature verification alone cannot prevent two counters accepting the same credential. The trade-off is dependence on connectivity.
