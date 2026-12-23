# Phase 9 launch decision

> Historical review of f4d3fa0. Use the [current verification record](STATUS.md) and [remediation register](FINDINGS.md#phase-9-open-register) for the corrected candidate. Code locations and observed failures below refer to the original snapshot.

23 December 2026 IST · Lakhimpur · reviewed commit `f4d3fa0d55f545b603d4a34d45a65b8482390a6a` on `hardening`

**NO-GO for taking real orders, even with three shops.** A confirmed ticket was accepted after a safety stop on the same listing. The shop also received the buyer's handover code. Both failures affect a single sale. A low order cap cannot contain them. Local simulation with synthetic data can continue.

The [open register](FINDINGS.md#phase-9-open-register) covers both P0s, every remaining P1 and the conditions for closure. The owner still needs written payment-flow clearance, food and tax decisions, privacy and policy review, functioning contacts, staged provider and device evidence and an independent restore. Treat each as a launch gate. The [owner checklist and pilot](../PILOT.md), [staging tests](../STAGING_TESTS.md) and [launch sheet](../LAUNCH_DAY.md) apply to a future corrected release. No scope, policy or commercial change is approved by this report.

## Clean verification

The starting tree had only the untracked brief. Exported HEAD with `git archive HEAD` into an empty temporary directory. No checkout .env, installed packages, database, uploads or dist traveled with it. macOS arm64, Node 26.4.0, npm 12.0.2, Docker Engine 29.10.1 reporting 8 CPUs and 4,106,539,008 bytes. CI specifies Node 22. Separate MySQL 8.4 containers for integration and Chrome, separate disposable Compose projects for boot and load. All payment and message journeys used local substitutes. Production boot used random dummy values and localhost TLS.

| Command run in export | Observed result |
|---|---|
| `npm ci --offline --no-audit --no-fund` | Exit 0, 1,159 packages. Deprecation warnings and four blocked install scripts including both esbuild versions. |
| `npm run build` | Passed shared, API and three web builds. Vite dropped a Zod comment and warned about large chunks. Entry JS 463.60 / 800.58 / 506.96 kB for customer / merchant / admin. |
| `npm run typecheck` and `npm run lint` | All six typechecks passed. Oxlint reported 0 errors, 0 warnings in 242 files. |
| `npm run test:unit` | 25 shared + 100 API + 17 customer web + 57 portal = 199 passed. |
| `bash scripts/test-mysql.sh npm run test:integration -w @dezzlr/api --` | 67/67 passed in 35.636 s including contention, replay, expiry and collision cases. |
| `node --test scripts/{domains,ops,mobile-dependencies}.test.mjs apps/api/test/benchmarks/bundle.test.mjs` | 6/6 passed. These check local contracts and bundle size. |
| `npm run test:e2e` | 4/4 Chrome checkpoints passed. Merchant SMS reset and relist, signup through payment retry and ticket, staff handover and replay rejection, dispute through full refund. Customer uses Vite dev for the simulator. Merchant and admin use built previews. |
| `npm run export:android -w @dezzlr/customer-mobile` and `npm run export:ios -w @dezzlr/customer-mobile` | Both passed with the preview API URL embedded, offline, two workers and separate output directories. One 4.9 MB Hermes bundle each. Direct local-default Expo exports also passed. No signed install. |
| `node scripts/production.test.mjs --boot --replay` | 7/7 passed, 60.6 s. Fresh boot, HTTPS routes, replacement, private and public volume persistence, local watch probe, coordinated and online snapshots, restore into fresh volumes and post-dump replay. Output included “Replayed post-dump row 42 from encrypted binary log” and “Restored both users and both upload probes into fresh volumes”. Local Restic /repo only. |
| `npm run test:bench` | Exit 0. Direct API peer confirmed. See results below. |
| `npm run check:dependencies` and `npm run check:links` | 692 package references passed. Links **failed first** because an archive lacks Git metadata. Reran with the original Git index and exported work tree, 386 links in 38 Markdown files passed. |

**Offline qualifications.** The initial Caddy build-context lookup on a closed loopback port failed. A separate network-disabled API build stalled at Linux npm installs and was cancelled. Recovered Caddy 2.11.9 from Docker build history, validating the arm64 manifest and layer digests. A temporary Docker wrapper split Compose up with build into a cached build with closed loopback HTTP/S proxies and up with pulls and rebuilding disabled. Same Dockerfiles, configuration, assertions and teardown. Host install was fresh. Docker reused matching layers. This does not establish cold registry availability. The extra documentation check also needs staged paths in the Git index. No hosted CI, current advisory lookup, public DNS, provider, bank, cloud, physical device or official legal-source verification was performed.

## Benchmark

[All 36 timed waves](../benchmarks/phase9-f4d3fa0.csv) include warm-up. Simulated gateway, 20 shops, 300 listings, 5,000 customers, API limited to 2 CPUs and 4 GiB inside the shared Docker VM. Sequential bursts, no optional Chrome page timing. [Method and older results](../../BENCHMARKS.md) use a different transport for the historical pair.

| Wave | p50 / p95 / p99 ms | Requests/s | Outcome |
|---|---|---:|---|
| Peak search, 50 concurrent | 55.4 / 106.2 / 331.4 | 751.4 | 1,000 successes, p95 below 300 ms |
| Peak last 25 units, 200 buyers | 199.6 / 237.3 / 239.1 | 787.7 | 25 wins, 175 expected conflicts |
| Peak signed captures, 225 | 435.4 / 445.5 / 450 | 487.7 | 225 successes |
| Stress signed captures, 1,025 | 2016.1 / 2092.3 / 2099.2 | 475.5 | 1,025 successes |

Zero unexpected errors across all waves. Cumulative order and processed-event counts matched at 15, 240, 665, 1,490 and 2,515. Stock and ledger exceptions were zero at every checkpoint. Stress400, stress800 and stress1000 respectively had 0, 2 and 7 waves over one second p95. Stress latency is advisory. Earlier resets and a capture 500 did not recur. No inference about sustained VM capacity, bank settlement or real gateway latency.

## Additional failure outside the shipped suite

A second temporary export reused the fresh dependencies and the integration fixture helpers, with another disposable MySQL instance. Ran `bash scripts/test-mysql.sh npm run test:integration -w @dezzlr/api -- --runTestsByPath test/integration/phase9.spec.ts` there. **Exit 1**, four existing setup-area checks passed and the new safety expectation failed. The temporary diagnostic was separate from the reviewed tree. No release test was removed or relaxed.

To reproduce, use [the integration helpers](../../apps/api/test/integration/marketplace.spec.ts#L353-L387) to publish one listing with the default near-term slot. Register two verified customers, reserve one portion each, simulate success and reload both orders. Compare the second ticket with the shop owner's notification body and metadata without printing the code. As owner, cancel the first with `unsafeFood: true`, run the worker once, then inspect and confirm collection of the second QR in the permitted window. Expected both operations to reject (409 in this check). Observed output follows.

```text
Customer code appears in shop inbox: true
Safety check [ { listing: 'MODERATED_BLOCKED', sibling: 'CONFIRMED' } ] 200 200 COLLECTED
```

The existing [case 5](../../apps/api/test/integration/marketplace.spec.ts#L1044-L1087) checks the cancelled order and listing. Its comment mentions an incident but assertions cover an order event. No automatic incident row or recall of other tickets is established.

## Claims checked against implementation

Statements describe the reviewed commit before the accompanying guide corrections. Line numbers refer to that commit. All customer policy wording below is **for Indian lawyer review**. These are discrepancies and review instructions, with no replacement legal text.

| Statement or implication | What the release actually does |
|---|---|
| [Launch controls](../REGULATORY_COMPLIANCE.md#food-listings) and [refund page](../../apps/customer-web/src/pages/LegalPages.tsx#L194) imply all affected handovers stop and all payments return automatically. | The named order gets a refund request. Other tickets can collect, as reproduced. An [admin incident block](../../apps/api/src/modules/admin/admin.service.ts#L852-L866) updates a listing. It does not cancel all paid orders. A [pending or failed refund](../../apps/api/src/modules/payments/refunds.service.ts#L309-L328) needs follow-up. The page's parenthesis omits applicable fee tax. A full request covers the remaining charge. |
| [Privacy](../../apps/customer-web/src/pages/LegalPages.tsx#L92-L110) limits sharing to first name and order details, implies opt-in updates and anonymized retention. [API](../API.md) calls deletion PII anonymization. | [Merchant orders](../../apps/api/src/modules/reservations/reservations.service.ts#L969-L1015) and [inspection](../../apps/api/src/modules/qr-collection/qr-collection.service.ts#L176-L183) return full name and phone. [Registration](../../apps/api/src/modules/auth/auth.service.ts#L250-L275) enables notifications and audits email. OS permission and favorites are separate. [Deletion](../../apps/api/src/modules/auth/account.service.ts#L61-L153) clears selected fields and revokes sessions, leaves a suspended ID and does not scrub all audits, support, dispute text, provider payloads or backups. No enforceable retention schedule or versioned consent record found in [signup](../../packages/shared/src/schemas.ts#L44-L51). |
| [API](../API.md) describes required dietary type and launch controls imply every item has a portion. | [Product input](../../packages/shared/src/schemas.ts#L818-L826) permits omitted dietary type and portion. [Diet resolution](../../packages/shared/src/schemas.ts#L709-L741) can infer the type. Verify actual contents at onboarding. |
| [Terms](../../apps/customer-web/src/pages/LegalPages.tsx#L128-L158) promise FSSAI verification, exact fulfilment and six-character codes. | [Admin verification](../../apps/api/src/modules/admin/admin.service.ts#L438-L492) sets status and can approve pending documents together. [Discovery](../../apps/api/src/modules/discovery/discovery.service.ts#L94-L99) accepts null validity. No independent licence lookup or guarantee of physical availability. Snapshots preserve booked details. A [fallback code](../../apps/api/src/modules/payments/payments.service.ts#L1015-L1027) has eight characters. Default pickup tolerance is 15 minutes early and 30 late. |
| No cancellation after payment, no-show forfeiture and 24-hour dispute wording | [Customer release](../../apps/api/src/modules/reservations/reservations.service.ts#L625-L644) rejects paid orders. Unpaid release, late and duplicate reversals, shop cancellation, missed-pickup settlement and customer wins broadly match [policy](../PRICING_AND_SETTLEMENT.md). Distinguish authorization, capture, refund requested and processed. Explain the recorded no-show clock after grace. The API table omits UNSAFE_FOOD although its later section includes it. Review exceptions and consumer remedies with counsel. |
| Expo “Terms, privacy, refunds” | [Account screen](../../apps/customer-mobile/app/%28tabs%29/account.tsx#L1140-L1156) presents cancellation, missed pickup and payment exceptions only. No full terms or privacy there. Web has three [legal routes](../../apps/customer-web/src/App.tsx#L302-L305), with no-cancellation inside terms and refunds. Signed-out deletion instructions remain a store release gap. |
| [Security](../SECURITY.md) says to keep the code private. [Pricing](../PRICING_AND_SETTLEMENT.md) describes clean settlement. | Merchant notifications include the code. Single use prevents replay but cannot prove customer presence. A payable and CSV mark-paid reference cannot prove a bank transfer or permission to hold other sellers' funds. |
| [Database](../DATABASE.md) says one migrator runs. [Operations](../OPERATIONS.md) describes independent monitoring, rotation and off-host backups. | One runner is an operator constraint. No DB migration lock. [Cron](../../deploy/production.crontab) is a template. [Watch](../../deploy/watch.mjs#L42-L68) checks a running web container, internal readiness, SQL and logs. The [payment diagram](../../ARCHITECTURE.md) grouped failures together. The FAILED-only payment count misses retryable declines that [stay CREATED](../../apps/api/src/modules/payments/payments.service.ts#L727-L755). It does not probe public TLS, monitor its own host loss, validate remote log continuity, install retention or configure log rotation. |
| [Deployment](../DEPLOYMENT.md) mentions remaining signed-in email prompts. [API](../API.md) labels simulation non-production. [README](../../README.md) describes disabled local push. | Email OTP controls are gated on reviewed account screens (finding 05). [Simulation](../../apps/api/src/modules/payments/payments.service.ts#L887-L893) also rejects staging. .env.example:58 enables push unless overridden in the API process. [Compose](../../docker-compose.yml) leaves [push enabled by default](../../apps/api/src/config/env.ts#L128-L132). A production-mode boot checks placeholders, not actual test versus live account ownership. |
| Old benchmark and cleanup counts | Historical evidence only. The Phase 8 repeat failure remains in history. This run has different code, counts and transport. Use the table above for this commit. |

## Acceptable only within a controlled pilot

After closing the launch gates, the owner can explicitly accept one VM and worker, process-local throttling resets, an occasional repeated notification, large portal bundles, English-only secondary strings where staff can assist, and slower stress tails. Keep one instance, verified backups, monitored SMS volume, a second support channel and trained bilingual operators. Disable unvalidated optional features. Retain the 24-hour payment sweep's manual reconciliation backstop. No populated schema change during the trial. A crash, translation gap or slow device that prevents safe handover or support triggers the [pause procedure](../PILOT.md#pause-and-rollback). Do not carry open safety, privacy, payment permission or recoverability failures into the pilot.
