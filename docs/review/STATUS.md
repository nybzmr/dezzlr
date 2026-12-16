# Phase 0 complete · waiting for Phase 1 approval

16 December 2026. Branch `hardening` from `f2b9cd0`. Read this file and [FINDINGS](FINDINGS.md) first. The root DEZZLR_CODEX_PROMPT.md is the user's untracked brief. Leave it in place. Phase 0 changed review documentation only. No product, schema, pricing or deployment decisions implemented.

## Done

- [Baseline](BASELINE.md) records clean install, shared build, all six typechecks, root build, Docker image build, 106 passing unit tests and 22 passing integration tests on isolated MySQL 8.4.13. All 15 migrations applied. Temporary DB stopped. Docker Desktop was started and the local image tag dezzlr-baseline:ltcnzd remains.
- Benchmark ran and failed at the first listing insert with MySQL 1364, missing product_id. No performance numbers. Production dependency audit reported 1 high and 7 moderate. See findings 08–09.
- [System map](MAP.md) covers 36 tables, state changes, job scheduling and persistence. [Route inventory](ROUTES.md) covers 133 controller endpoints by role and record scope. Static inventory only. No independent adversarial testing.
- [Findings and plan](FINDINGS.md) records 17 items. Two reproduced launch blockers are production configuration rejection and unwritable upload paths. A third is missing production web delivery assuming a web pilot.

## Pending decisions

1. Which surfaces must launch together? Recommend customer web, merchant and admin for the pilot. Alternative includes Expo mobile on day one and adds native build, sign-in, push and device checks.
2. Which identity channels are required? Recommend SMS verification plus email recovery via Resend or existing SMTP. Google can follow unless required at launch. No provider activation authorized.
3. Keep conditional stock reclaim on late payment or always refund after expiry? Recommend keeping current reclaim when still fulfillable, otherwise refund, and aligning the shared state map.
4. Should the exact cancellation cutoff qualify? Recommend preserving inclusive behavior and updating the strict wording, subject to approval.

## Resume

Wait for explicit Phase 1 go-ahead. Begin with 01 and 02, then the approved client surfaces in 03. First reproduce each issue with a failing automated test. Use disposable MySQL only for destructive suites. Preserve tests, use new migrations and commit one concern at a time. Update STATUS and FINDINGS and pause after each phase. No live provider verification, browser acceptance, native build, operational restore or successful load test yet. The review is not a launch sign-off.
