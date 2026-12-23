# Hardening status

## Phase 9 · Final launch review · 23 December 2026 IST

**NO-GO for a real-money pilot of 3–5 shops.** Phase 9 assessment complete on `hardening`. Reviewed application commit `f4d3fa0d55f545b603d4a34d45a65b8482390a6a`. This handoff changes documentation only. No external service, deployment, purchase, provider activation or legal approval. The original brief stays untracked.

- **Passed** from a clean export with fresh offline npm install and disposable MySQL 8.4 databases — build, all typechecks, lint, 199 unit/portal, 67 integration, six contract/bundle, four Chrome checkpoints, Android and iOS exports, seven production checks including local encrypted restore and replay. Benchmark peak search p95 106.2 ms, 25/200 contested wins, 2,515 matched orders/events, zero unexpected errors, ledger or stock mismatches. Stress latency remains material.
- **Failed** a separate two-order food safety check. After blocking a listing, the second paid order still returned HTTP 200 on both inspection and collection. The owner's inbox also contained the buyer's manual code. [Evidence, setup failures and documentation discrepancies](PHASE9.md). Neither P0 is remediated by this review.
- **Pending** [two P0 and nine P1 workstreams](FINDINGS.md#phase-9-open-register), corrected candidate and repeat verification, independent provider and legal decisions, public staging, signed devices, external alerts and remote recovery. No further phase scheduled.
- **Owner decisions** — obtain written marketplace payment approval or choose an approved alternative, resolve licence, tax, consent, retention and policy requirements with advisers, and approve pilot limits, distribution and stop authority only after evidence. [Owner checklist and pilot](../PILOT.md) · [manual acceptance](../STAGING_TESTS.md) · [one-page launch runbook](../LAUNCH_DAY.md).

The following snapshots are historical. Phase 9 supersedes the previous stop instruction and test counts.

The current [identifier register](../CONSISTENCY.md#identifier-allocation) covers generated keys and retry boundaries. Commit ba1dbe1 addresses findings 65 and 66. The [benchmark guide](../../BENCHMARKS.md) describes the Docker-network driver.

The manual uses [dated measurements](../benchmarks/results-2026-12-20.md). The archived cleanup tables remain in [timings](cleanup-timings.csv) and [assets](cleanup-assets.csv).

## Cleanup snapshot

21 December 2026. Phase 8 handoff, now superseded. The working branch is `hardening`. Leave the untracked DEZZLR_CODEX_PROMPT.md out of Git.

- The owner authorized deletion of both root progress files. Merged earlier checks into [history](HISTORY.md) and the [security model](../SECURITY.md). The [route inventory](ROUTES.md) stays at its original path.
- Updated [decision records](../ADR/) through ADR 014 with options, consequences and linked evidence. See [findings 61–64](FINDINGS.md#workspace-cleanup) for the workspace scan, remaining placeholders, dependency ownership, image packaging and QR inspection.
- [Verification and differences](CLEANUP.md) compares clean exports against 9475432. No local or remote pre-cleanup tag was available. No policy, migration, real provider or deployment change.
- Clean verification passed build, typecheck, lint, 189 unit and portal tests, six contract and bundle tests, 63 integration tests, the overlapping 153-test API coverage run, all four Chrome checkpoints and both offline Expo exports. The seven production checks included health and HTTPS requests, absent build tools, local encrypted restore and post-dump replay.
- [Local Docker comparison](cleanup-timings.csv) passed normal and peak gates. The first cleanup stress run had 35 connection resets in 800 store searches. The baseline and first cleanup run both reconciled 2,515 collections. **Repeat failed, exit 1.** The resets cleared but one webhook returned HTTP 500 at 1,025 concurrent deliveries. The audit flagged two ledger checks and one stock check. Cause unknown. See [findings 65–66](FINDINGS.md#workspace-cleanup).
- Pending risks include the public grievance contact, incomplete record-level review, real-device and provider checks, migration restart safety, remote recovery and VM tail latency. See [open findings](FINDINGS.md). No open cleanup approval. Read [earlier handoffs](HISTORY.md#earlier-handoffs) only for dated evidence.
