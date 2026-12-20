# ADR 007 · Retain Expo and retire fee-only checkout

## Decision

Keep the [Expo app](../../apps/customer-mobile) alongside web for device location, push registration and secure session storage. Use hosted checkout and refresh order state on return. [ADR 008](ADR-008-prepay-noshow-payouts-and-itemized-dietary-ux.md) supersedes the former fee-only model.

## Rejected alternatives and trade-offs

Web-only delivery would remove the native client. Collecting only a fee online would leave a second payment at the counter and a separate collection record to reconcile. Legacy fee field names remain in the schema.
