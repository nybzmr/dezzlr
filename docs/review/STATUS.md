# Hardening status

Hardening log for maintainers. This file preserves engineering evidence and historical context.

The current [identifier register](../CONSISTENCY.md#identifier-allocation) covers generated keys and retry boundaries. Commit ba1dbe1 addresses findings 65 and 66. The [benchmark guide](../../BENCHMARKS.md) describes the Docker-network driver.

The manual uses [dated measurements](../benchmarks/results-2026-12-20.md). The archived cleanup tables remain in [timings](cleanup-timings.csv) and [assets](cleanup-assets.csv).

## Cleanup snapshot

21 December 2026. **Stop before Phase 9.** The working branch is `hardening`. Leave the untracked DEZZLR_CODEX_PROMPT.md out of Git.

- The owner authorized deletion of both root progress files. Merged earlier checks into [history](HISTORY.md) and the [security model](../SECURITY.md). The [route inventory](ROUTES.md) stays at its original path.
- Updated [decision records](../ADR/) through ADR 014 with options, consequences and linked evidence. See [findings 61–64](FINDINGS.md#workspace-cleanup) for the workspace scan, remaining placeholders, dependency ownership, image packaging and QR inspection.
- [Verification and differences](CLEANUP.md) compares clean exports against 9475432. No local or remote pre-cleanup tag was available. No policy, migration, real provider or deployment change.
- Clean verification passed build, typecheck, lint, 189 unit and portal tests, six contract and bundle tests, 63 integration tests, the overlapping 153-test API coverage run, all four Chrome checkpoints and both offline Expo exports. The seven production checks included health and HTTPS requests, absent build tools, local encrypted restore and post-dump replay.
- [Local Docker comparison](cleanup-timings.csv) passed normal and peak gates. The first cleanup stress run had 35 connection resets in 800 store searches. The baseline and first cleanup run both reconciled 2,515 collections. **Repeat failed, exit 1.** The resets cleared but one webhook returned HTTP 500 at 1,025 concurrent deliveries. The audit flagged two ledger checks and one stock check. Cause unknown. See [findings 65–66](FINDINGS.md#workspace-cleanup).
- Pending risks include the public grievance contact, incomplete record-level review, real-device and provider checks, migration restart safety, remote recovery and VM tail latency. See [open findings](FINDINGS.md). No open cleanup approval. Read [earlier handoffs](HISTORY.md#earlier-handoffs) only for dated evidence.
