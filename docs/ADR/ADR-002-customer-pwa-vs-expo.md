# ADR 002 · Start with a web customer client

## Decision

Historical choice, superseded in part by [ADR 007](ADR-007-reservation-fee-and-expo-native-app.md). Keep the [React site](../../apps/customer-web) for link-based discovery and a multi-item basket.

## Rejected alternatives and trade-offs

A native-only client would make installation a prerequisite for browsing. Web-only delivery was later rejected when device push and native session storage became requirements. Both clients now need contract checks.
