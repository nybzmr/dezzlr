# ADR 011 · Share a daily paid SMS cap

This record explains the SMS allowance for operators.

**Status** Accepted

## Context

OTP cooldowns limit one number but many numbers can exhaust the daily messaging budget.

## Options

- Process-local counters are cheap but restart and replica boundaries reset or multiply the allowance.
- A MySQL counter survives restarts and coordinates flows but adds a write before each provider call.

## Decision

All paid SMS flows share a daily allowance of 200 requests in Indian Standard Time. The dashboard warns at 150 and alerts at 200. Rejections and timeouts count against the limit.

## Consequences

A failed request can consume allowance. Once exhausted, new paid requests wait for the next IST day. Dashboard alerts persist and external callbacks are best effort.

## Evidence

[Shared allowance integration test](../../apps/api/test/integration/marketplace.spec.ts) and [dashboard tests](../../scripts/portal-tests/sms-usage.test.tsx).
