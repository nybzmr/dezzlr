# ADR 004 · One NestJS application with domain modules

This record explains the deployment boundary for service developers.

**Status** Accepted

## Context

Handover changes inventory, order state and merchant payables together.

## Options

- One API process can use a local transaction across modules but shares its resources with the worker.
- Independent services allow separate scaling and failures but require cross-service recovery and additional deployments.

## Decision

One deployment contains controllers, domain services and the worker. Clients share input contracts. The server enforces authorization.

## Consequences

A process outage interrupts requests and polling. Check worker backlog and API saturation before separating their resources.

## Evidence

[Integrated browser journey](../../scripts/browser.test.mjs) and [container recovery checks](../../scripts/production.test.mjs).
