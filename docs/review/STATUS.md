# Hardening status

## Phase 9 remediation · 23 December 2026 IST

**NO-GO for 3–5 shops taking real orders.** Both reported P0 defects have local fixes and regression coverage. No known unaddressed P0 from the register. The [nine P1 workstreams](FINDINGS.md#nine-p1-workstreams) separate engineering evidence from owner decisions. The pilot remains closed until the required approvals and rehearsals are documented.

- **Safety.** A single listing stop fences admission, locks sibling tickets and cancels uncollected baskets. Refunds use existing payment claims through the full charge. A scan that committed first requires buyer follow-up. A listing ID cannot identify related food across multiple listings.
- **Handover.** Only the authenticated buyer receives the ticket. The portal consumes what the buyer presents. Ten failed or outstanding manual attempts per merchant per UTC hour are shared across staff and routes. A copied bearer ticket can still be presented first.
- **Pilot.** Defaults are ₹300 including tax and fees, 15 reservations across all shops per IST day and five active verified outlets. Released and refunded reservations consume capacity. Enable invite-only and pause explicitly before exposing the API. Set the initial active cap to three. A pause leaves existing payments and pickups running.
- **Owner.** Follow the [ordered checklist](../PILOT.md#owner-checklist), [staging matrix](../STAGING_TESTS.md) and [shift sheet](../LAUNCH_DAY.md). Obtain written gateway approval for the actual marketplace payout path, complete merchant food checks and tax and legal review, agree retention and grievance coverage, provision isolated services and test delivery, signed devices, independent alerting and remote recovery. No deployment, external service contact, purchase, hosted CI or live advisory lookup took place.

### Verification of 44808ca

`44808ca01c5b344338b2251a44cb0dc80a7abcba` on hardening. Exported with git archive to an empty directory. No checkout environment files, builds, dependencies or databases were copied. Used a fresh offline npm install, disposable MySQL 8.4 for each suite, simulated providers, locally cached image layers with pulls disabled, loopback HTTPS and a local encrypted Restic repository. The staging URL is embedded in offline mobile bundles. This does not verify a cold registry build, real providers, native distribution or recovery from host loss.

The final run used one foreground command per step on 23 December 2026 IST. The serial wrapper waited for each exit, including MySQL teardown, before starting the next step. The races inside the integration suite intentionally remain concurrent.

| Start IST | Check in execution order | Result |
|---|---|---|
| 17:00:38 | Gitleaks v8.24.2 on the export, networking disabled | Passed, no leaks reported |
| 17:00:39 | `npm ci --offline --no-audit --no-fund` | Passed, 1,159 packages on Node 26.4.0 and npm 12.0.2. Deprecation notices and four blocked install scripts. |
| 17:00:46 | `npm run build` | Passed. Vite removed Zod annotations and warned on large bundles. Merchant and admin entry JS measured 801.98 and 509.00 kB. |
| 17:01:03 | `npm run typecheck` | All six workspaces passed |
| 17:01:14 | `npm run lint` | 245 files, zero warnings or errors |
| 17:01:15 | `npm run test:unit` | 199 passed. Shared 25, API 100, web 17, portals 57. |
| 17:01:30 | `bash scripts/test-mysql.sh npm run test:integration -w @dezzlr/api --` | 81/81 on first sequential attempt. Completed teardown at 17:02:04. The 14 new Phase 9 cases include [race and isolation checks](FINDINGS.md#design-choices-and-proof). |
| 17:02:04 | Domain, operations, mobile dependency and bundle contracts | 8/8 passed |
| 17:02:04 | Dependency declarations, then local links | 696 package references and 494 links passed. Used the Git index with the archive as the work tree for links. |
| 17:02:05 | `npm run test:e2e` on another disposable database | 4/4 Chrome journeys passed including signup, payment retry, staff collection, replay rejection and dispute refund |
| 17:02:28 | Expo Android, then iOS at 17:02:35 | Both offline exports passed, 4.9 MB Hermes bundle each |
| 17:02:41 | `node scripts/production.test.mjs --boot --replay` | 7/7 passed. Local TLS, replacement, monitor SQL, archive verification, fresh volumes, both users and both upload probes restored. Replayed post-dump row 42. |
| 17:03:45 | `npm run test:bench` | Passed at 17:04:32. 36 waves including warm-up, 18,800 requests, zero unexpected errors. Final reconciliation matched 2,515 orders and processed receipts, zero ledger or stock mismatches. |

**All 15 steps exited zero on the first sequential run.** The benchmark used 20 shops, 300 listings and 5,000 synthetic customers. The fixture explicitly raises pilot caps for this load. Integration tests assert the database defaults, then set explicit limits for boundary and contention cases. The benchmark directly exercised the API with simulated charges, without the optional browser page timing.

| p95 in milliseconds | Shop search | Contested stock | Distributed holds | Checkout | Signed webhook | Buyer ticket | Collection |
|---|---:|---:|---:|---:|---:|---:|---:|
| Normal | 21.9 | 36.1 | 25.5 | 42.7 | 54.9 | 20.6 | 39.4 |
| Peak | 70.9 | 249.3 | 353.8 | 357.8 | 488.6 | 160.3 | 275.2 |
| Stress 400 | 861.6 | 404.9 | 703.3 | 470.9 | 767.2 | 263.4 | 475.1 |
| Stress 800 | 791.5 | 657.5 | 1,273.1 | 871.4 | 1,410.2 | 643.9 | 1,032.8 |
| Stress 1,000 | 1,191.5 | 1,457.1 | 1,896.7 | 1,364.9 | 1,891.2 | 839.4 | 1,311.9 |

Peak search served 1,000 successes with 50 concurrent clients against the 300 ms p95 gate. Exactly 25 of 200 buyers obtained the last 25 units, with 175 expected conflicts. Three waves at stress 800 and six at stress 1,000 exceeded the one-second diagnostic threshold. The slowest p95 was 1,896.7 ms for distributed holds. Stress performance remains a scaling risk.

The [product decisions](../PILOT.md#product-decisions-for-approval) distinguish shipped behavior from proposed staffing and expansion. The follow-up commit records evidence and decisions in documentation only. No application, migration, test, image recipe or dependency changed after the export.

**Earlier failures and recovery.** The original did not pass the new regressions. The first implementation run exposed a notification wording mismatch and a push fixture without opt-in. Corrected both while preserving the assertions. On clean export `4b93afc` the webhook unit mock returned undefined instead of an asynchronous response. Added a realistic response and an assertion for credential removal. A new no-show regression also found a pending merchant liability and buyer penalty before refund completion. Corrected both at recall. On clean export `4ac7267` a portal test caught missing “confirmed pickup window” wording. Restored that wording without guaranteeing physical availability. The earlier overlapping run of `44808ca` exceeded the 30-second integration setup timeout. Jest marked all 81 tests failed before assertions. Its isolated retry passed. A parallel unit worker also warned on shutdown. The isolated unit and open-handle checks passed and the warning did not recur in the sequential run. No timeout, test gate or payment idempotency rule was relaxed.

## Original Phase 9 launch review · superseded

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
