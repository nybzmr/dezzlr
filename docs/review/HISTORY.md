# Review history

Hardening log for maintainers. This file preserves engineering evidence and historical context.

These dated snapshots preserve the original environments, failures and follow-up notes. For current work see [status](STATUS.md) and [findings](FINDINGS.md). Only the [benchmark report](../../BENCHMARKS.md) supplies current performance claims.

[Baseline](#baseline) · [Phase 4](#phase-4) · [Phase 5](#phase-5) · [Earlier handoffs](#earlier-handoffs)

## Baseline

16 December 2026 · hardening · f2b9cd0 · macOS arm64 · Node v26.4.0 · npm 12.0.2. Used a clean `git archive HEAD` export in a temporary directory. No local .env or existing dependency tree. Results below are selected output, with durations as printed by the test runners. CI and the API container target Node 22. The host tests ran on 26.

| Command | Exit | Observed result |
|---|---|---|
| `npm ci --prefer-offline --no-audit` | 0 | added 1169 packages in 7s. npm blocked install scripts for @scarf/scarf, fsevents and two esbuild versions |
| `npm run build:shared` | 0 | tsc |
| `npm run typecheck` | 0 | shared, API, customer-web, customer-mobile, merchant, admin |
| `npm run build` | 0 | shared, API and three Vite apps. Root script excludes mobile |
| `npm run test:unit` | 0 | shared 22/22 (166.518375 ms), API 71/71 across 15 suites (16.145 s), customer-web 13/13 across 6 files (3.55 s) |
| `npm audit --omit=dev --json` | 1 | First request failed with ENOTFOUND. Online retry returned 8 total, 1 high and 7 moderate |
| `docker build -f apps/api/Dockerfile -t dezzlr-baseline:ltcnzd .` | 0 | runner exported, node:22-alpine |
| `npm run test:integration` | 0 | Test Suites 1 passed, 1 total. Tests 22 passed, 22 total. Snapshots 0 total. Time 18.158 s |
| `npm run test:bench` | 1 | ER_NO_DEFAULT_FOR_FIELD, errno 1364, HY000. Field 'product_id' doesn't have a default value |

Vite 6.4.6 emitted one JS asset per app. Customer 642.76 kB (178.30 gzip), merchant 775.60 kB (217.78 gzip), admin 473.35 kB (125.21 gzip). First two triggered the 500 kB warning. No page-load timing collected.

### Database run

Docker Desktop started for this review. Ran the following from the clean export with a throwaway account matching the repo's test defaults. Use an empty disposable database only. Both suites alter fixtures and the benchmark truncates tables.

```sh
docker run -d --rm --name dezzlr-baseline-ltcnzd -p 127.0.0.1:34841:3306 -e MYSQL_RANDOM_ROOT_PASSWORD=yes -e MYSQL_DATABASE=dezzlr_test -e MYSQL_USER=dezzlr -e MYSQL_PASSWORD=dezzlr_dev_password mysql:8.4 --default-time-zone=+00:00
export DB_HOST=127.0.0.1 DB_PORT=34841 DB_NAME=dezzlr_test DB_USER=dezzlr DB_PASSWORD=dezzlr_dev_password NODE_ENV=test PAYMENT_PROVIDER=simulated_razorpay
npm run test:integration
npm run test:bench
docker stop dezzlr-baseline-ltcnzd
```

Image digest `sha256:2eefa37102820b382a2655dd5f0d3c237dc9e7101881cf8606f0552b134676ac`. Before either suite, `SELECT VERSION(), DATABASE(), @@hostname, @@time_zone` returned 8.4.13, dezzlr_test, aaad5072092c, +00:00 and SHOW TABLES was empty. After both, schema_migrations held 15 records through 015_unique_pickup_code_and_prepay_copy.sql. Database reads and suites required loopback access outside the sandbox. The container was stopped after inspection.

The integration runner disables periodic polling and uses simulated payment and Google modes (marketplace.spec.ts:47–55). Test cases include contention, QR collection, reconciliation, disputes and payouts. The legacy benchmark failed at run-benchmarks.ts:130 during seeding. No measured latency, throughput, error rate, stock or ledger result. Neither the passing integration suite nor the benchmark establishes production capacity.

### Container checks

Ran `docker compose config --format json` with random synthetic values for every required interpolation and an example HTTPS origin. Passed only services.api.environment to the compiled validateEnvObject. The rejected paths were

```text
CHECKOUT_TOKEN_SECRET, PAYOUT_DATA_KEY, SMS_PROVIDER, SMS_AUTH_KEY, SMS_TEMPLATE_ID, SMS_SENDER_ID
```

Tested the actual image independently of startup with an anonymous volume at the Compose destination.

```sh
docker run --rm --network none -v /var/dezzlr/private-uploads dezzlr-baseline:ltcnzd sh -c 'id; ls -ld /var/dezzlr /var/dezzlr/private-uploads; touch /var/dezzlr/private-uploads/probe; mkdir /var/dezzlr/public-media'
```

Both directories were root-owned mode 0755. Output included

```text
uid=1000(node) gid=1000(node) groups=1000(node)
touch: /var/dezzlr/private-uploads/probe: Permission denied
mkdir: can't create directory '/var/dezzlr/public-media': Permission denied
```

No live provider calls, full production deployment, mobile binary build, restore exercise or browser journey was attempted. No benchmark fixture edits or rerun against a modified schema.

### Provider documentation spot checks

Compared the order POST in src/modules/payments/razorpay.gateway.ts:188 with [Razorpay orders](https://razorpay.com/docs/api/orders/create), and the Flow URL, authkey and template fields in src/common/sms/msg91-sms.provider.ts:7,35–55 with [MSG91 Send SMS](https://docs.msg91.com/en/sms/send-sms). The endpoint shapes match. Account-specific template variables and delivery remain unverified. Compared src/modules/auth/google-token.verifier.ts:178–196 with [Google's ID token guide](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token) for issuer and audience handling. See finding 14 for [Expo push](https://docs.expo.dev/push-notifications/sending-notifications/). These comparisons do not establish live provider readiness.

## Phase 4

19 December 2026 · hardening · 2b14775 through b744e58. See [findings 43–51](FINDINGS.md) and [run totals](#earlier-handoffs). The web walks used headless Chrome with local services, synthetic accounts, simulated Razorpay and external requests blocked. They used temporary Playwright scripts. Repeatable browser automation belongs to Phase 5.

### Customer and pickup journeys

| Journey | Check and result |
| --- | --- |
| New customer | Created a synthetic account through the web UI and verified a phone with a development OTP. Opened sign-out and pressed Escape. Checked the deletion acknowledgement, typed DELETE and cancelled the final prompt. Integration case 16 also tests actual deletion on test records and rejection with active work. |
| Discovery | Delayed the shops response by 750 ms and checked the loading status. Switched to Hindi and exercised an injected sold-out response with ordering unavailable. Component tests cover paused stock, retry and a bell independent of the shop link. |
| Price and timing | Browsed a shop, selected an item and checked the basket and checkout. ₹150 food plus ₹8 fee came to ₹158. Quantity tests with an exclusive-tax fixture show ₹300 plus ₹15 and ₹2.70 tax, or ₹317.70. The unchanged reservation can open payment. A changed total, fee or window requires review in Orders. Disjoint windows block submission. No pricing rule changed. |
| Payment failure | Declined a simulated payment, retried on the same hold and reached a confirmed pickup ticket. Web unit tests also cover an SDK load failure and non-confirmed verification responses. |
| Counter and dispute | Staff entered the six-character pickup code. Inspect and collect returned 200, then repeat inspection returned 409. The customer reported missing food from Past orders (201). An admin approved a full refund (200). Customer order data showed REFUNDED and 15,800 of 15,800 paise returned. |
| Closed shop and no-show | Started with a seeded missed pickup with an open STORE_CLOSED dispute. Admin approval returned 200. Refreshed customer history showed REFUNDED and 18,900 of 18,900 paise returned. Integration cases 11, 12 and 14 cover ordinary missed pickup settlement, payout accounting, freezing and dispute adjustments. |

### Merchant, staff and admin

- The owner opened Past Slots, used Relist, selected tomorrow at 20:45 IST for 45 minutes and published. MySQL showed an ACTIVE ₹140 listing with those times. Failed source loads offer retry or a way back. The owner chose 15 minutes to 12 hours in 15-minute steps. Shared validation is in packages/shared/src/schemas.ts around line 540. Case 19 uses one-hour fixtures and checks HTTP 409 on shifting a confirmed window, preservation of the booked snapshot and archive restrictions. The API lock is in apps/api/src/modules/catalog/catalog.service.ts around line 1104.
- The public shop shows the approved profile. Case 20 posts a name and cover change, checks the previous public name before review, then verifies the approved name and cover in discovery. It also checks the fee fields and price filter on both shop and item results. The merchant overview in OverviewAnalyticsPage.tsx has no sustainability counters. The customer's separate Impact page remains.
- The owner walkthrough included inventory, editor, team creation, profile, verification, no-shows, payouts and security. Staff opened scanner, listings and security. Admin navigation included orders/refunds, disputes, payouts, finance, merchant checks, profile requests, listing moderation, users, food safety, support, jobs, audit and settings. Financial and profile mutations beyond the refund walks were checked through integration tests. No bank transfers were sent.
- The sampled screens at 360 CSS pixels had no document-level horizontal overflow. Checked desktop and narrow navigation, account security, help, orders and the buying path. This does not establish every control fits, especially with text enlargement. Keyboard tests check Tab containment and focus return on shared confirmations and short reason dialogs.

### Interaction choices and limits

- Web task pages replace the current work area in place, so parent state survives. They do not each have a new URL. Recovery, OTP and password entry, dispute reporting and review, merchant verification, branch and staff creation use page layouts. Expo uses full-screen presentations for longer forms. Short confirmations, reasons, navigation and filters can still use dialogs.
- Expo now opens shops before their catalogues. It retains its existing single-listing quantity and price review before reservation, then the order and hosted payment flow. Web supports multiple items from one shop. React component tests use native UI stand-ins. Both Expo bundles exported. No physical device, screen-reader, camera scan or live provider test was run.
- Hindi checks include basket actions, inactive stock, sign-out and deletion, OTP, pickup instructions, fee and policy copy. Every English mobile dictionary key has a Hindi value. Hard-coded English remains in parts of product details, account settings, help, terms and partner tools. Admin remains English. This is not a full translation or legal review.
- Implementation references were [Expo Router navigation](https://docs.expo.dev/router/basics/navigation/) for push and replace and [Razorpay Standard Checkout](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/) for the script and payment callbacks. The owner's previous Razorpay trial is separate from the local checks here.

## Phase 5

20 December 2026. On `hardening`, starting at c06402a. Tested in an isolated Git export with the changed files copied in, without the checkout’s .env. Compared every changed code, manifest and script file through 45d849e using cmp. Node 26.4.0, npm 12.0.2, local Docker and headless Chrome. No live provider calls, bank transfers or changes to the development database.

### Reproduce

Use a fresh checkout with Docker, Bash, OpenSSL and Chrome installed. For another Chromium executable set CHROME_PATH. Free loopback ports 5173–5175. Use the repo root.

```sh
npm ci
npm run build
npm run typecheck
npm run test:unit
npm run test:coverage
npm run test:e2e
node scripts/production.test.mjs --boot
```

The measured install used `npm ci --offline --ignore-scripts --no-audit` with a populated cache and added 1,171 packages. Build and typecheck exited 0. Vite flagged the customer, merchant and admin entry bundles at 687.05, 800.68 and 507.15 kB. Unit suites passed 25 shared, 89 API, 17 customer web and 57 portal tests. Production smoke passed 5/5 in 71.03 s, including replacement and HTTPS. Offline Expo exports with two workers and separate output directories succeeded for Android and iOS, each with a 4.9 MB Hermes bundle.

Both root coverage and E2E commands create their own mysql:8.4 container with an ephemeral loopback port and generated password. Each stops its container on exit. The integration suite truncates tables. For a separate run use `bash scripts/test-mysql.sh npm run test:integration`. Never supply a populated database. The browser command uses the built API, merchant and admin bundles. Customer checkout uses the Vite development server because the simulator is excluded from production builds. External browser requests are blocked.

### Measured API coverage

`npm run test:coverage` passed 151 tests in 20 suites in 34.036 s. This includes the same 89 API unit tests plus 62 integration cases. Jest instruments every TypeScript source under the four module directories in [the config](../../apps/api/jest.coverage.config.cjs). Browser and Compose execution are separate. Open `apps/api/coverage/index.html` for line details or read `coverage-summary.json` in that directory.

| Module | Statements | Branches | Functions | Lines |
|---|---:|---:|---:|---:|
| Payments | 88.07% | 68.44% | 98.91% | 89.65% |
| Reservations | 93.08% | 72.10% | 94.11% | 94.84% |
| Auth | 86.05% | 64.40% | 96.15% | 86.71% |
| Payouts | 96.17% | 79.58% | 100% | 96.19% |
| Combined | 89.44% | 70.00% | 97.47% | 90.45% |

Unexecuted paths include suspended login and missing refresh credentials in auth.service.ts:436,446, inactive shops and expired FSSAI eligibility in reservations.service.ts:126–138, authorization-only reconciliation and sweep error handling in payment-reconciliation.ts:37,98, and missing batch or foreign batch item errors in payouts.service.ts:1377,1396. Native rendering, camera scanning, screen readers, provider outages and redelivery in production, actual bank settlement and populated upgrades remain unverified.

### Regression map

Numbers in the first column refer to [findings](FINDINGS.md). API cases refer to [marketplace.spec.ts](../../apps/api/test/integration/marketplace.spec.ts). The [browser test](../../scripts/browser.test.mjs) drives four separate sessions. The portal tests use jsdom and native stand-ins.

| Findings | Evidence |
|---|---|
| 01–03 | production.test.mjs checks required configuration, cold Compose boot, persistence in both upload trees after replacement, three HTTPS SPAs and API routing. |
| 05, 18–20, 26 | Browser resets a merchant password by SMS, then signs in. Case 19 covers password recovery. Portal tests exercise email-disabled prompts. Unmatched HTTP diagnostics and browser origins are tested through Nest. HTTP privacy unit tests cover internal errors. Case 15 and the Compose smoke check checkout and portal script policies. |
| 14, 25, 27 | Simulated Expo tickets and receipts, paid SMS limits across provider instances, IST rollover, alert callback and admin dashboard. Case 13 checks phone verification and delivery failure. |
| 06–07, 21, 28–31, 34–35, 39, 52 | Cases 5–6, 9–11 and named settlement tests cover release, late payment, missed pickup, signed raw bytes, out-of-order events, duplicate reversals, pending refunds, SQL invariants, interrupted receipts, stale workers, lost events and expiry during capture. |
| 32–33, 40, 43–44 | Integer limits, incompatible carts, pickup boundaries, reusable products, shop and listing API agreement, unverified phone rejection and mobile-shop component checks. Browser republishes at ₹45.75 and checks 4,575 paise on the request. After changing the disposable fee fixture it verifies review before initiating payment. |
| 36, 38 | Cases 12 and 14 exercise batches, CSV, ledger reconciliation, payout replay, disputes and adjustments. Added owner account isolation, masking, merchant denial and admin payable filtering. Browser verifies the full dispute refund including the fee. |
| 45–46 | Browser runs signup, SMS, discovery, failed payment, retry, visible pickup code, counter inspection, handover, 409 on replay, customer report, simulated queue outage, refresh and admin resolution. Web and portal tests cover SDK errors and other failed queues. |

The first browser trial used a production customer bundle and timed out waiting for the development-only simulator. The final run used Vite for that client and passed all four journey checkpoints. This leaves real hosted checkout and native payment returns for provider and device tests.

### Concurrency and the payment fix

- Eight customers competed for one unit. One reservation persisted and seven returned 409. The existing 80-request race still checks five units.
- Ten simultaneous signed copies of one webhook produced one processed receipt, one captured attempt, nine deduplications and no duplicate refund. Thirty-five parallel QR collections produced one success, 34 conflicts, one stock movement and one merchant payable.
- The new test forces the worker expiry method to run inside the gateway capture interval. It uses actual MySQL transactions and controls the gateway response. Before 0c06af4, 150 tests passed and one failed. Available food incorrectly led to REFUND_REQUIRED with a null pickup code. Final confirmation now rechecks and reclaims valid stock under lock. If a rival has reserved the unit, the first buyer receives a full refund and the rival’s hold remains. This follows the [approved policy](../PRICING_AND_SETTLEMENT.md).

Open findings 04 and 08–11 remain separate work. The results do not establish production capacity, complete record-level authorization, dependency safety or restore readiness.

## Earlier handoffs

These notes preserve the branch state and verification record at each checkpoint. Approval requests, commands and open issues here describe that revision. Follow [current status](STATUS.md) for pending work.

### Phase 8 documentation checkpoint · 9475432

20 December 2026 · `hardening` · implementation reviewed at 9c2eb8a. **Stop here. Phase 9 has not started.** Preserve the untracked DEZZLR_CODEX_PROMPT.md.

#### Done

- Rewrote the [README](../../README.md), [local walkthrough](../../MANUAL_TESTING.md), [architecture with six Mermaid diagrams](../../ARCHITECTURE.md) and [eight decision records](../ADR/). Corrected [API roles](../API.md) and [database lock ordering](../DATABASE.md). See [finding 60](FINDINGS.md).
- Added [consistency and recovery](../CONSISTENCY.md), [security boundaries](../SECURITY.md), [scaling triggers and limitations](../SCALING.md) and an [interview guide with four résumé bullets and claims to avoid](../INTERVIEW_GUIDE.md). Measurements come exclusively from [BENCHMARKS.md](../../BENCHMARKS.md). Proposed thresholds are planning criteria.
- Documentation checks covered Mermaid parsing, local links, commands, benchmark values and whitespace. The API route-policy test passed. In a temporary Git export with existing dependencies, simulated payments, push disabled and disposable Docker MySQL 8.4 on a random loopback port, migration and seed succeeded. A second migration reported “Migrations up to date.” The development Compose override alone lacks an API build or image, so the README starts MySQL directly.
- Documentation only. No benchmark rerun, full regression suite, provider calls or deployment in this phase.

#### Pending

Earlier risks remain open, including interrupted migrations, incomplete record-level authorization and file review, native and provider checks, domain and mailbox verification, remote recovery, VM capacity and tail latency. See [findings](FINDINGS.md) and [operations](../OPERATIONS.md).

### Historical Phase 7 checkpoint

20 December 2026 · hardening. Keep the untracked DEZZLR_CODEX_PROMPT.md. Read [the benchmark report](../../BENCHMARKS.md) for reproduction, environment, all percentiles, throughput and caveats.

- c934ba8 replaces the obsolete harness. 409bf7f retries a duplicate order number after a failing MySQL regression. c24abc8 reduces repeated distance calculations. efa3559 splits secondary customer routes and adds a gzip check. See findings 08 and 56–59.
- Local Apple M2, production API Dockerfile with staging configuration, simulated Razorpay and console SMS. Final BENCH_PAGE=1 npm run test:bench passed. At 50 clients discovery p95 was 119.3 ms and p99 407.8 ms. Both 200-buyer waves passed. No unexpected errors or stock or money mismatches through 2,515 collections. Stress exceeded the 1 s diagnostic p95 threshold for discovery and webhooks at the first stress level. No measured crash point.
- Local npm run build and npm run typecheck passed. Merchant and admin chunks still trigger warnings. npm run test:unit passed 25 shared, 90 API, 17 customer-web and 57 portal tests. bash scripts/test-mysql.sh npm run test:integration -w @dezzlr/api -- passed 63/63 in 25.262 s. npm run test:e2e passed all four checkpoints. node --test apps/api/test/benchmarks/bundle.test.mjs passed on rebuilt assets.
- Pending a real VM rerun and investigation of p99 and write latency under sustained load. Baseline spread reservation HTTP 500 remains unattributed. No staging or cloud resources created. No new product decisions. Phase 6 operational gaps and earlier launch blockers still apply.

### Historical Phase 6 checkpoint

20 December 2026 · hardening. Keep the untracked brief. Read [operations](../OPERATIONS.md), [DNS](../DEPLOYMENT.md) and findings 10–11. No live changes. No approval for Phase 7 yet.

- Follow-up on 20 December 2026. Owner chose the $24/month Mumbai Lightsail VM with local MySQL. Temporary staging plan uses a smaller 2 GB VM deleted after testing. See [runbook](../OPERATIONS.md) for migration triggers, off-server key custody and conditional recovery exposure. No Phase 7 work.
- eea7b0d parameterized MySQL and fixed required TLS. API build succeeded and npm run test:unit -w @dezzlr/api -- --runInBand passed 90/90. 2689d96 adds the inactive cron template, online hourly dumps and five-minute binlog archives. Final node scripts/production.test.mjs --boot --replay passed 6/6 in 61.315 s. Confirmed matching UUID, uninterrupted hourly API process, fresh-volume recovery of both users and upload probes and replay of post-dump row 42. Local Docker repository only. Bash syntax and three domain/ops tests passed.
- Open P1 finding 53. Public DNS returned NXDOMAIN and registry HTTP 404. Verify registration, mailbox delivery and Admin settings per [support setup](../DEPLOYMENT.md#support-mailbox-prerequisite). No mail sent. See findings 54–55 for migration and recovery evidence.
- 67aabf6 aligns the two sets of four hosts, support contacts and Expo. The new domain tests first failed on placeholder production names and absent staging settings. Both passed after the change. No former domain remains in tracked source. Caddy reads environment variables and secure cookies remain host-only.
- 6aa45e4 added coordinated encrypted backup, empty-target restore and failure counts. ede1228 added CI checks and operator-triggered upgrades. The first bind-mounted drill failed on Docker file sharing I/O. Docker scratch volume rerun of node scripts/production.test.mjs --boot passed 5/5 in 65.254 s. Restored two users and private/public probes on fresh MySQL 8.4 and app volumes. Checked startup, local TLS, host-only cookie, readiness and clean monitoring probe. Encrypted repository was a separate local Docker volume. No remote restore, real customer data or external notification tested.
- npm run build and npm run typecheck completed. Vite chunk warnings remain. npm run test:unit passed 25 shared, 89 API, 17 customer-web and 57 portal tests. npm run test:coverage passed 151/151 in 30.096 s on disposable MySQL. npm run test:e2e passed merchant, customer, staff and admin/refund checkpoints. node --test scripts/{domains,ops,mobile-dependencies}.test.mjs passed 5/5.
- npm audit --omit=dev --audit-level=high reported 0 vulnerabilities. CI Oxlint command reported 7 warnings and 0 errors. Gitleaks 8.24.2 initially flagged 40 tracked synthetic fixtures. Restricted exceptions to exact values in specific files. Clean export reported no leaks and a random canary in core.spec.ts reported one. GitHub Actions and release on a real VM untested.
- Offline Expo export:android with production URL and export:ios with preview URL succeeded. rg -alF found the expected URL in each Hermes bundle. No native builds or provider calls.
- Confirm measured recovery tolerance in staging before activation. No infrastructure purchased, DNS changes, cron activation, provider edits or live deployment. Before pilot verify external backups and paging, domain availability, mail, certificate issuance, staging release/rollback and independent uptime checks. Earlier security, migration, provider and device gaps remain. Wait for owner before Phase 7.

### Historical Phase 5 checkpoint

20 December 2026 · hardening. Leave the untracked DEZZLR_CODEX_PROMPT.md in place. Read [Phase 5 results and reproduction](#phase-5), [findings](FINDINGS.md), [map](MAP.md), [routes](ROUTES.md) and [settlement rules](../PRICING_AND_SETTLEMENT.md).

### Phase 5 handoff

- c202d30 reproduced finding 52. 0c06af4 applies the approved conditional stock recovery rule when a hold expires during capture. The available and rival-buyer paths both passed. No policy, schema, deployment or provider configuration change.
- c5617f3 and fda9724 cover payout account isolation, ledger access and the Expo listing contract. 36a015b and 45d849e add disposable MySQL, API coverage and a four-session Chrome journey through refund.
- Clean export checks passed. Build, typecheck, 188 unit and portal tests, 62/62 standalone integration tests in 25.522 s, combined API coverage 151/151, all four browser checkpoints, Compose boot 5/5 and both offline Expo exports. Combined API line coverage across the four requested modules was 90.45% and branch coverage 70%. See [Phase 5](#phase-5) for uncovered paths. Run the root coverage and E2E commands after building. The standalone integration command truncates tables.
- Pending owner approval for Phase 6 operations. First compare low-cost hosting options and obtain the owner's choice. No open Phase 5 product decision. Keep migration restart risk, per-record authorization gaps, independent dependency and file review, provider and device tests, backup restoration, CI checks and bundle size warnings tracked. Replace legacy benchmarks in Phase 7. No launch sign-off.

### Phase 4 handoff · 19 December 2026

Read [journey evidence and limits](#phase-4) and findings 43–51. The owner confirmed that pickup windows run from 15 minutes to 12 hours in 15-minute increments and lock for confirmed orders. No pricing, settlement, database schema or provider settings changed.

- 8415828 and 8c07758 share the discovery contract, expose fees before checkout, preserve filters through shop selection, add Expo shop catalogues, check pickup overlap and require review of changed reservations. Web keeps a multi-item basket. Expo retains single-item quantity review.
- e0b14d6, 94e9307, f21efc7 and 78529f6 cover page layouts, SMS-only prompts, keyboard navigation, relist recovery and load failures. 238bfb7 corrects payment feedback and retry behavior. b3dd3c4, 5a9bfb7, 07f9aeb, 3b0cd5a and b744e58 cover stock states, account confirmations, OTP recovery and Hindi copy.
- Headless Chrome exercised the customer, merchant, counter staff and admin portals. Walked signup, simulated payment failure and retry, pickup, replay rejection, missing food and closed-shop refunds, plus relisting. See [Phase 4](#phase-4) for amounts and the distinction between browser walks and API or component checks.
- Node 26.4.0 and npm 12.0.2 in a separate export without the checkout's .env. Installed 1,170 packages with `npm ci --offline --ignore-scripts --no-audit`. Compared 62 changed files under apps, packages and scripts through b744e58 to the export with cmp. No differences.
- `npm run build`, `npm run typecheck` and `npm run test:unit` exited 0. Passed 25 shared, 89 API, 17 web and 57 portal tests, 188 total. Vite warned on customer web 687.05 kB, merchant 800.68 kB and admin 507.15 kB main JS bundles.
- `npm run db:reset:dev` seeded the isolated dezzlr_test database for walkthroughs. After stopping the test servers, `npm run test:integration -w @dezzlr/api` passed 58/58 in 18.69 s with simulated payments on MySQL 8.4.13, loopback port 65352. Subsequent changes only touched clients, portal tests and documentation. Stopped the disposable container. Never point this suite at the development database. It truncates data. The existing development database and .env were left alone.
- Offline `npm run export:android -w @dezzlr/customer-mobile` and `npm run export:ios -w @dezzlr/customer-mobile` with two workers and separate temporary output directories both exited 0, 4.9 MB each.

### Pending and open questions

Phase 5 was authorized and completed on 20 December. No open Phase 4 product decision. The temporary Chrome walks covered core flows, with navigation checks on secondary screens. Repeat on native devices, with screen readers and provider test environments. Some English-only text remains outside the translated flows. The three large bundles, migration restart risk, earlier security follow-ups and operations work remain open. No deployment or launch sign-off.

### Phase 3 · owner decisions and completed work

- No cancellation after payment. Only an unpaid hold can be released. Customer web, Expo, hosted checkout and terms reflect the rule. Merchant cancellation or inability to fulfil means a full refund including the platform fee. Missed pickup after grace pays the merchant through the normal hold. The merchant history is read-only. Customer-favour disputes include the entire charge. Other manual administrative accounting actions remain separate. See ae5aa1b, 7c9b2e9, f8025a8 and 71df733.
- Keep conditional recovery after expiry only while all items are available, valid and within the booked pickup. Unfulfillable authorizations stay uncaptured. Refund unfulfillable captures and extra charges in full. Repeat delivery of the original capture cannot generate a refund. See 17cf5ea, e3aecad, d1d2893 and 5ebfff0. The previous cutoff and database upgrade review decisions were superseded. The owner confirmed there are only development fixtures. There is no legacy settlement workflow.
- 5e7404f, 42a53dd, f781202 and 28f43ac cover refund reservations and provider status, database constraints, safe paise bounds, IST validation and pickup overlap. 6690cdb and 8915d1d guard job ownership, recurring work and interrupted payment receipts. Settlement locking, stock validation and webhook receipts now live in focused payments modules. Migrations 018–023 are listed in [DATABASE](../DATABASE.md).
- Provider reference checked against Razorpay [normal refunds](https://razorpay.com/docs/api/refunds/create-normal/) and [capture](https://razorpay.com/docs/api/payments/capture/). The refund UUID is reused for the idempotency header and reference, and pending is distinct from processed. Provider responses were simulated locally.

### First checkpoint verification on 17 December

Used Node 26.4.0, npm 12.0.2 and a Git export without the local .env. Installed with `npm ci --offline --ignore-scripts --no-audit` (1170 packages). Compared the committed changes under apps, packages and scripts through 5ebfff0 to the tested files with cmp. No differences.

- `npm run build` and `npm run typecheck` exited 0. Vite warned about chunks over 500 kB on all three web builds.
- `npm run test:unit` exited 0 with 25 shared, 89 API, 13 customer web and 15 portal checks, 142 total. Portal checks include rendered terms and refund policy, admin dispute options, merchant history and web/mobile translations. The shared tests also ran in America/Los_Angeles during IST work.
- `npm run test:integration -w @dezzlr/api` passed 55/55 in 19.994 s with simulated payments and disposable MySQL 8.4.13 on loopback port 50622. SQL found 90 orders, 71 settled attempts with zero currency, charge or refund mismatches, no negative stock, and zero paise error on each of 55 settled outcomes. Those comprised 14 collected, 16 missed, 23 full and 2 administrative food refunds. Two duplicate reversals totalled 31,600 paise separately. Zero incorrect customer dispute resolutions.
- Offline Expo exports with `npm run export:android -w @dezzlr/customer-mobile` and `npm run export:ios -w @dezzlr/customer-mobile` succeeded in separate temporary output directories, 4.9 MB bundles. Native device builds, browser E2E and live payments were not tested.
- `npm run db:reset:dev` on a second disposable MySQL 8.4 instance at port 54470 applied all 23 migrations and seeded fixtures. Gross 246,700 − refunded 55,600 − fee 8,900 − merchant share 182,200 = 0 paise. Both temporary containers stopped. Run integration tests only on disposable databases because setup truncates tables.
- The owner authorized rebuilding the development database. Checked NODE_ENV=development, exact database dezzlr, 127.0.0.1:3307, MySQL 9.7.1 and the checkout’s .dev/mysql/data directory, including a same-connection check before DROP DATABASE. It held 15 migrations and 16 orders. Recreated only dezzlr, ran `npm run db:migrate`, `npm run db:seed` with simulated payments and reran migration (up to date). No upload directory cleanup. Verified 23 migrations, 13 users, 16 orders, 13 settled attempts, 11 final outcomes, no payment mismatches, no negative stock, zero error per settled order. Restored the prior stopped server state. The local .env still selects Razorpay. Override PAYMENT_PROVIDER=simulated_razorpay when running local simulations.

### Phase 3 completion · 17 December 2026

- be3bc2c keeps paise on listing edits and relists. 962e9f9 separates account and referral operations. 57d8c75 checks merchant payables against transfers and preserves payment time on replay. bd361d4 shares finance types and date validation, including inclusive IST presets.
- 2c3ef90 handles missed events and multiple captures, including after failure or settlement. Verified response fields against Razorpay’s [order payments API](https://razorpay.com/docs/api/orders/fetch-payments/). 2652ce6 stores a single inbox reminder and checks the pickup window again before push dispatch.
- Reran `npm run build`, `npm run typecheck` and `npm run test:unit` in the isolated export. All passed with 25 shared, 89 API, 13 web and 18 portal tests, 145 total. All three Vite builds still report chunks above 500 kB. Shared and portal tests also passed with TZ=America/Los_Angeles. Both offline Expo exports succeeded at 4.9 MB each. Compared all changed application, package and test files since 0c7d9a7 against the tested export with cmp. No differences.
- An integration run started before the shared type build finished and failed to compile. After building shared, the final `npm run test:integration -w @dezzlr/api` passed 58/58 in 22.617 s on disposable loopback MySQL 8.4.13 port 63675. Simulated payments only. SQL found 23 migrations, 92 orders, 73 settled attempts, zero duplicate settlements, negative stock rows, payment mismatches, invalid dispute outcomes or payout amount mismatches. Every one of 55 settled outcomes had zero paise error. Extra captures returned separately totalled 63,200 paise. Stopped the temporary container. The previously rebuilt development database was untouched during this continuation.

### Phase 3 residual risks

The recurring payment sweep covers the last 24 hours with a process-local cursor that resets on restart. Provider outages beyond that window need separate reconciliation. External push delivery can repeat after an interrupted send. Live provider and device behaviour, bank transfers and production capacity remain unverified.

The owner explicitly carried remaining Phase 2 work as known risks. Full per-record checks, independent dependency review and file validation remain open. Phase 4 subsequently exercised signed-in checkout locally and addressed disabled email prompts in finding 05. Temporary overrides, unexplained earlier worker warning, live integrations and device validation are still tracked. No production deployment or launch sign-off.


### Phase 2 scope and decisions

The user approved customer web, merchant, admin and Expo mobile for launch, with SMS only for verification. Existing email/password login remains. No email provider or Google client IDs are wired. The user approved 200 paid SMS requests across all flows per IST day. Migrations 016 and 017 add SMS usage and a push receipt job type. No live deployment, provider activation, domain purchase, pricing or refund changes. Caddy is the Compose HTTPS gateway. Hosting choice remains open for Phase 6.

### Phase 2 handoff · 16 December 2026

These figures are historical. The Phase 3 route table now lists 133 routes including 55 explicit record references, with 371 permitted actor contexts across 224 role and route combinations.

| Request | Result | Outstanding |
|---|---|---|
| 1. Per-record authorization | [Route, test and result](ROUTES.md#route-test-and-result) identifies 56 explicit record-reference routes among 134. a2a0fb9 exercises 375 permitted actor contexts. Two shops, their staff and two customers completed separate simulated order flows with independent state. Selected existing HTTP isolation cases passed. | **Partial.** Full cross-account read and write coverage for every handler was not performed. Guard success cannot establish record ownership. |
| 2. Dependency audit | Fresh offline installation and production dependency tree checks succeeded. See output below. | **Open.** No new vulnerability scan or advisory count. Independent dependency review remains necessary. |
| 3. SMS alerts | 715f057 adds a persistent admin dashboard alert and optional HTTPS callback. Synthetic tests passed for warning at 150, critical at 200, reset at 00:00 IST and independent attempts on two IST days. | **Locally verified.** No live recipient contacted. Owner configuration is optional for an external destination. See [deployment](../DEPLOYMENT.md#sms-and-push-delivery). |
| 4. Jest and email recovery | The worker warning did not recur. 3b01248 corrected the three forgot-password screens and the merchant reset route. | **Known risks.** Original warning cause remains unknown. Separate signed-in email verification and password-change prompts still need alignment before launch. |

#### Phase 2 checks

Used a fresh Git export without the local .env and compared changed files using cmp. Node 26.4.0, npm 12.0.2, eight available CPUs. Only synthetic SMS and notification requests were used. No live service changes.

- `npm ci --offline --ignore-scripts --no-audit` installed 1170 packages and printed deprecation warnings for inflight, glob, node-abort-controller and text-encoding. `npm ls --all --omit=dev` exited 0. Selected output from `npm ls --omit=dev zod css-what minimatch` follows. These commands describe resolved packages only.
  - @dezzlr/api and @dezzlr/shared resolved zod@4.6.7. @hookform/resolvers@7.0.10 reused it.
  - expo@58.1.1 → @expo/fingerprint@0.22.0 → minimatch@11.0.13 overridden.
  - react-native-svg@15.16.0 → css-select@5.2.2 → css-what@8.1.0 overridden.
- Before changes, `npm run test:unit -w @dezzlr/api` passed 81/81 five times in 8.176, 5.671, 4.497, 6.385 and 4.700 s. The same suite passed with `--runInBand --detectOpenHandles` in 6.490 s and with `--maxWorkers=2` in 2.140 s. Jest's installed worker pool gives processes 500 ms to exit (node_modules/jest-worker/build/base/BaseWorkerPool.js:27,124–140). This explains what triggers that warning. The specific original delay is unknown. No warning suppression or forced exit was added.
- Final `npm run test:unit` passed 22 shared, 86 API, 13 customer-web and 9 portal tests (130 total). The portal tests use jsdom with native component stand-ins. The final serial API diagnostic passed 86/86 in 6.163 s with no open handle reported. `node --test scripts/mobile-dependencies.test.mjs` passed 2/2.
- `npm run test:integration` passed 34/34 in 20.081 s against disposable MySQL 8.4.13, dezzlr_test, loopback port 63339. SQL confirmed two synthetic threshold days with 200 requests each, and a separate midnight fixture with 200 then 1. Container stopped. Only run this suite on an empty disposable database.
- `npm run build` and `npm run typecheck` exited 0. Vite chunk warnings remain. Both offline Expo exports with two workers succeeded. `node scripts/production.test.mjs --boot` passed 5/5 in 106683.783792 ms, including disabled email in public configuration through HTTPS. No native-device or live webhook delivery claim.

#### Known risks and owner dependencies

- **Independent verification needed** for the two open requests, full file validation and signed-in hosted checkout. Keep findings 04–05, 08–11, 13 and 15–17 tracked. The two temporary dependency overrides exceed the parent ranges. See [SECURITY](../SECURITY.md).
- **Owner or environment dependent** work includes optional outgoing webhook configuration, delivery on live MSG91 and Expo devices, Razorpay activation and settlement, DNS/TLS, native builds, populated upgrades and backup restoration. No outbound alert URL was configured in the reviewed launch setup. The admin dashboard works without one.
- The owner resolved findings 06 and 07 in Phase 3. Hosting selection remains open for Phase 6.

### Earlier evidence

### Phase 1 evidence

- Before fixes, `node --test scripts/production.test.mjs` failed all three initial checks (six rejected config paths, missing required interpolation, absent public volume). The added HTTPS gateway check failed before implementing web delivery. See [Phase 0](#baseline) for the original non-root write failures.
- 0f6d80e passed both config checks. b736454 passed all four then-current checks including a clean MySQL boot, non-root writes, API replacement and reads. ad97651 adds three web builds, same-origin proxying and an API-only host. The first TLS probe misparsed the PEM as a Node option. Fixed the test argument delimiter before rerunning.
- `node scripts/production.test.mjs --boot` passed 5/5 in the workspace and 5/5 in a temporary export overlaid with `git archive ad97651` (38784.920333 ms total in the export). Isolated MySQL 8.4, generated settings, no published host ports. Checked readiness, both files after replacement, first admin creation, local CA verified HTTPS, SPA fallback, JS and illustration responses, API config and internal probe isolation on the API host. Test projects removed. See [deployment](../DEPLOYMENT.md).
- In a temporary Git export without the developer .env, `npm ci --offline --no-audit` added 1169 packages. `npm run build` and `npm run typecheck` exited 0. `npm run test:unit` passed 22 shared, 71 API, 13 customer-web. `npm run test:integration` passed 22/22 in 14.258 s on a separate disposable mysql:8.4 container (loopback random port, dezzlr_test, simulated payments). Container stopped.
- With EXPO_OFFLINE=1 and EXPO_PUBLIC_API_URL set to the then-current production endpoint, ran `npm run export:android -w @dezzlr/customer-mobile` and the corresponding export:ios. Each exported one 4.4 MB Hermes bundle containing the production URL (grep -al). `npm run prebuild -w @dezzlr/customer-mobile -- --platform all` generated both projects in the export only. Android warned about missing expo-system-ui for userInterfaceStyle. `xcodebuild -version` reported CommandLineTools without Xcode. No native binary, device checkout, push delivery or store submission verified.

### Phase 2 · first checkpoint

The user approved starting Phase 2 on 16 December. Read [SECURITY](../SECURITY.md) for the five actors, scope and residual work, and [FINDINGS](FINDINGS.md) for pre-change evidence. Code through c368274. No product, fee, refund, schema, provider activation or live key changes. The prompt remains untracked.

- HTTP diagnostics and authentication delivery logs are narrower. Browser auth POSTs check the exact configured origins. Caddy serves per-portal script policies. Hosted checkout uses fresh nonces and the webhook controller requires original request bytes. New KYC directories and both document download handlers have narrower permissions.
- The first role contract test compared metadata for 133 controller declarations. Record-level checks are represented by selected integration cases only.
- Bank account rotation is an offline maintenance operation. The new test first failed to compile because the CLI did not exist. The MySQL test now verifies check mode, rollback on an unreadable row, preservation of metadata and rotation in both directions. Running `node apps/api/dist/database/cli-rotate-payout-key.js --check` with a generated candidate in the isolated database reported 3 accounts. See [deployment](../DEPLOYMENT.md#offline-bank-account-key-rotation).
- Zod is now 4.6.7. A temporary workspace-only trial produced TS2769 on required_error, then missing web packages because the install selected only three workspaces. Changed the CLI option to error and ran a complete offline install. The main workspace install changed one package. No forced dependency fixes. Finding 09 remains open. Pickup fixture timing was corrected without changing business rules.

#### First checkpoint checks on 16 December

Ran in temporary Git exports without the developer .env, with changed source, tests, manifests and deployment files copied in. Compared the final changed files with cmp. Host Node v26.4.0, npm 12.0.2. Commands below summarize actual results.

| Command | Result |
|---|---|
| `npm ci --offline --ignore-scripts --no-audit` | 1169 packages installed in the Zod trial export |
| `npm run build` and `npm run typecheck` | Both exited 0. API, shared and three web builds, six workspace typechecks. Vite reported ignored annotation comments from Zod and three large JS chunks. See 16. |
| `npm run test:unit` | Passed 22 shared, 77 API in 18 suites and 13 customer-web. Parallel Jest warned a worker had to be force exited. |
| `npm run test:unit -w @dezzlr/api -- --runInBand --detectOpenHandles` | 77 passed in 7.013 s with no open handle reported, before the final KYC change |
| `npm run test:unit -w @dezzlr/api -- --maxWorkers=2` | 77 passed in 6.228 s without the worker warning on final code. Cause of the default-worker warning unconfirmed. |
| `npm run test:integration` | 26/26 in 14.656 s. Disposable mysql:8.4 on 127.0.0.1:59193, dezzlr_test, simulated payments and Google. SELECT returned 8.4.13 and +00:00. Container stopped. Recreate a new container following the [baseline](#baseline) before repeating. Never aim this suite at a populated database. |
| `node scripts/production.test.mjs --boot` | 5/5 in 57592.227625 ms. Disposable Compose project with generated settings and local TLS, including portal HTML policy checks. |
| `npm run export:android -w @dezzlr/customer-mobile` and `npm run export:ios -w @dezzlr/customer-mobile` | Both exited 0 with EXPO_OFFLINE=1 and EXPO_PUBLIC_API_URL set to the then-current production endpoint. No native build or device test. |

### Phase 2 · follow-up through aa52916

- 1b8e8e6 added independent currency, event ordering and exact pickup boundary checks. No money or pickup policy changes.
- 06d2d7e implemented the approved shared SMS cap, including timeouts, and required explicit MSG91 acceptance. The overlap guard for a single number is process-local. See [deployment](../DEPLOYMENT.md#sms-and-push-delivery) before migration, particularly if there were earlier sends that day.
- 9e92350 restricts structured log fields. b61f361 records Expo tickets and schedules receipt checks separately. Outcomes include unknown for missing results. Only simulated providers were used.
- 4893142 added version-specific npm overrides beyond the ranges declared by two mobile dependencies. The first trial install left the old versions and npm reported ELSPROBLEMS. A targeted update in the trial export refreshed the lockfile. Keep finding 09 open for native compatibility and independent dependency review.
- 7ac35c1 checked ordinary customer registration through Caddy. aa52916 checked 225 permitted guard combinations across 133 routes, including the expected merchant context. Only selected cases exercise ownership through the complete HTTP handler. See [security model](../SECURITY.md).

#### Follow-up checks on 16 December

Used isolated exports without the developer .env. Compared changed non-documentation files against the tested copy using cmp. Host Node v26.4.0 and npm 12.0.2. The local shared and API builds also exited 0.

| Command | Result |
|---|---|
| `npm ci --offline --no-audit --ignore-scripts`, `npm run build`, `npm run typecheck` | All exited 0. Vite still warned on Zod annotations and large chunks. |
| `npm run test:unit` | 116 passed across 22 shared, 81 API (19 suites) and 13 customer-web tests. No worker warning on this run. |
| `npm run test:integration` | 32/32 in 14.235 s on disposable MySQL 8.4.13, 127.0.0.1:63339, dezzlr_test, +00:00. SQL confirmed 17 applied migrations and simulated daily totals of 200 on 2030-01-01 and 1 on 2030-01-02. Container stopped. Only repeat on a fresh disposable database, as the suite truncates tables. |
| `node scripts/production.test.mjs --boot` | 5/5 in 79424.867833 ms, including HTTPS audit IP, request ID, CORS and refresh cookie attributes. Disposable Compose project removed. |
| `node scripts/phase2-browser.mjs --boot` | One-off temporary harness before the mobile pins. Chrome 158 rendered customer, merchant and admin entry pages at 390 and 1280 pixels via local Caddy HTTP with no page errors or CSP warnings. Remote requests blocked. TLS checked separately. Harness excluded from the repository. |
| `npm ls --omit=dev zod css-what minimatch` and `node --test scripts/mobile-dependencies.test.mjs` | Zod 4.6.7, css-what 8.1.0 and minimatch 11.0.13. Both matcher checks passed. |
| `npm run export:android -w @dezzlr/customer-mobile -- --max-workers 2`, equivalent iOS export and `npm run prebuild -w @dezzlr/customer-mobile -- --platform all` | Both exports and project generation passed offline in the trial export using the same public API URL as above. Android still warned about expo-system-ui. From apps/customer-mobile, `../../node_modules/.bin/fingerprint fingerprint:generate --concurrent-io-limit 2` completed before and after prebuild with hash 4ddd8f38439351f0ad31d3a4bb23f801aea5dd2a. |
