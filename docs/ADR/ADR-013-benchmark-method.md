# ADR 013 · Benchmark isolated waves and reconcile outcomes

**Status** Accepted

**Date reviewed** 2026-12-20

## Context

A fast sold-out response can represent a correct result. Timing only successful requests would hide errors and stock corruption.

## Options

- Live-provider testing includes real network delays but introduces variable responses, costs and external side effects.
- Isolated deterministic workloads make before-and-after comparisons possible but omit production traffic mix and provider behavior.

## Decision

Use the production image in staging mode, seeded MySQL, simulated payments and sequential discovery, hot-stock, spread and collection waves. Report tails, throughput, unexpected failures and expected conflicts separately. Reconcile stock and money after each level.

## Consequences

Report the hardware and limitations with each result. A diagnostic latency crossing does not establish maximum throughput. Repeat on representative infrastructure before sizing.

## Evidence

[Benchmark method and environment](../../BENCHMARKS.md#environment-and-workload-for-every-local-result) and [driver](../../apps/api/test/benchmarks/run.mjs).
