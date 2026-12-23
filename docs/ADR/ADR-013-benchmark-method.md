# ADR 013 · Benchmark isolated waves and reconcile outcomes

This record explains the load test design for performance engineers.

**Status** Accepted

## Context

A fast sold-out response can represent a correct result. Timing only successful requests would hide errors and stock corruption.

## Options

- Live-provider testing includes real network delays but introduces variable responses, costs and external side effects.
- Isolated deterministic workloads make before-and-after comparisons possible but omit production traffic mix and provider behavior.

## Decision

The load generator connects directly to the API on the Docker network. Warm-up verifies the peer address. Each workload level ends with a stock and payment audit. Expected conflicts and unexpected errors have separate counts.

## Consequences

Each result depends on its hardware and traffic mix. Sizing requires sustained tests on representative infrastructure.

## Evidence

[Benchmark method and environment](../../BENCHMARKS.md#environment) and [driver](../../apps/api/test/benchmarks/run.mjs).
