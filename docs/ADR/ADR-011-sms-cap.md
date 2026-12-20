# ADR 011 · Share a daily paid SMS cap

**Status** Accepted

**Date reviewed** 2026-12-20

## Context

OTP cooldowns limit one number but many numbers can exhaust the daily messaging budget.

## Options

- Process-local counters are cheap but restart and replica boundaries reset or multiply the allowance.
- A MySQL counter survives restarts and coordinates flows but adds a write before each provider call.

## Decision

Admit at most 200 paid SMS requests per IST day across flows. Warn at 150 and alert at 200. Count admitted calls even when the provider rejects or times out.

## Consequences

A failed request can consume allowance. Once exhausted, new paid requests wait for the next IST day. Dashboard alerts persist and external callbacks are best effort.

## Evidence

[Shared allowance integration test](../../apps/api/test/integration/marketplace.spec.ts#L5798) and [dashboard tests](../../scripts/portal-tests/sms-usage.test.tsx).
