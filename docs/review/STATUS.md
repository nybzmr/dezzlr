# Phase 2 · local checks passed, security sign-off pending

16 December 2026 · hardening. Read [FINDINGS](FINDINGS.md) next. Leave the user's untracked DEZZLR_CODEX_PROMPT.md in place. Phase 0 evidence is in [BASELINE](BASELINE.md), [MAP](MAP.md) and [ROUTES](ROUTES.md). The old benchmark still fails on missing product_id.

## Scope and decisions

The user approved customer web, merchant, admin and Expo mobile for launch, with SMS only for verification. Existing email/password login remains. No email provider or Google client IDs are wired. The user approved 200 paid SMS requests across all flows per IST day. Migrations 016 and 017 add SMS usage and a push receipt job type. No live deployment, provider activation, domain purchase, pricing or refund changes. Caddy is the Compose HTTPS gateway. Hosting choice remains open for Phase 6.

## Phase 1 evidence

- Before fixes, `node --test scripts/production.test.mjs` failed all three initial checks (six rejected config paths, missing required interpolation, absent public volume). The added HTTPS gateway check failed before implementing web delivery. See [Phase 0](BASELINE.md) for the original non-root write failures.
- 0f6d80e passed both config checks. b736454 passed all four then-current checks including a clean MySQL boot, non-root writes, API replacement and reads. ad97651 adds three web builds, same-origin proxying and an API-only host. The first TLS probe misparsed the PEM as a Node option. Fixed the test argument delimiter before rerunning.
- `node scripts/production.test.mjs --boot` passed 5/5 in the workspace and 5/5 in a temporary export overlaid with `git archive ad97651` (38784.920333 ms total in the export). Isolated MySQL 8.4, generated settings, no published host ports. Checked readiness, both files after replacement, first admin creation, local CA verified HTTPS, SPA fallback, JS and illustration responses, API config and internal probe isolation on the API host. Test projects removed. See [deployment](../DEPLOYMENT.md).
- In a temporary Git export without the developer .env, `npm ci --offline --no-audit` added 1169 packages. `npm run build` and `npm run typecheck` exited 0. `npm run test:unit` passed 22 shared, 71 API, 13 customer-web. `npm run test:integration` passed 22/22 in 14.258 s on a separate disposable mysql:8.4 container (loopback random port, dezzlr_test, simulated payments). Container stopped.
- With EXPO_OFFLINE=1 and EXPO_PUBLIC_API_URL=https://api.dezzlr.in/api/v1, ran `npm run export:android -w @dezzlr/customer-mobile` and the corresponding export:ios. Each exported one 4.4 MB Hermes bundle containing the production URL (grep -al). `npm run prebuild -w @dezzlr/customer-mobile -- --platform all` generated both projects in the export only. Android warned about missing expo-system-ui for userInterfaceStyle. `xcodebuild -version` reported CommandLineTools without Xcode. No native binary, device checkout, push delivery or store submission verified.

## Phase 2 · first checkpoint

The user approved starting Phase 2 on 16 December. Read [SECURITY](SECURITY.md) for the five actors, scope and residual work, and [FINDINGS](FINDINGS.md) for pre-change evidence. Code through c368274. No product, fee, refund, schema, provider activation or live key changes. The prompt remains untracked.

- HTTP diagnostics and authentication delivery logs are narrower. Browser auth POSTs check the exact configured origins. Caddy serves per-portal script policies. Hosted checkout uses fresh nonces and the webhook controller requires original request bytes. New KYC directories and both document download handlers have narrower permissions.
- The first role contract test compared metadata for 133 controller declarations. Record-level checks are represented by selected integration cases only.
- Bank account rotation is an offline maintenance operation. The new test first failed to compile because the CLI did not exist. The MySQL test now verifies check mode, rollback on an unreadable row, preservation of metadata and rotation in both directions. Running `node apps/api/dist/database/cli-rotate-payout-key.js --check` with a generated candidate in the isolated database reported 3 accounts. See [deployment](../DEPLOYMENT.md#offline-bank-account-key-rotation).
- Zod is now 4.6.7. A temporary workspace-only trial produced TS2769 on required_error, then missing web packages because the install selected only three workspaces. Changed the CLI option to error and ran a complete offline install. The main workspace install changed one package. No forced dependency fixes. Finding 09 remains open. Pickup fixture timing was corrected without changing business rules.

### First checkpoint checks on 16 December

Ran in temporary Git exports without the developer .env, with changed source, tests, manifests and deployment files copied in. Compared the final changed files with cmp. Host Node v26.4.0, npm 12.0.2. Commands below summarize actual results.

| Command | Result |
|---|---|
| `npm ci --offline --ignore-scripts --no-audit` | 1169 packages installed in the Zod trial export |
| `npm run build` and `npm run typecheck` | Both exited 0. API, shared and three web builds, six workspace typechecks. Vite reported ignored annotation comments from Zod and three large JS chunks. See 16. |
| `npm run test:unit` | Passed 22 shared, 77 API in 18 suites and 13 customer-web. Parallel Jest warned a worker had to be force exited. |
| `npm run test:unit -w @dezzlr/api -- --runInBand --detectOpenHandles` | 77 passed in 7.013 s with no open handle reported, before the final KYC change |
| `npm run test:unit -w @dezzlr/api -- --maxWorkers=2` | 77 passed in 6.228 s without the worker warning on final code. Cause of the default-worker warning unconfirmed. |
| `npm run test:integration` | 26/26 in 14.656 s. Disposable mysql:8.4 on 127.0.0.1:59193, dezzlr_test, simulated payments and Google. SELECT returned 8.4.13 and +00:00. Container stopped. Recreate a new container following BASELINE before repeating. Never aim this suite at a populated database. |
| `node scripts/production.test.mjs --boot` | 5/5 in 57592.227625 ms. Disposable Compose project with generated settings and local TLS, including portal HTML policy checks. |
| `npm run export:android -w @dezzlr/customer-mobile` and `npm run export:ios -w @dezzlr/customer-mobile` | Both exited 0 with EXPO_OFFLINE=1 and EXPO_PUBLIC_API_URL=https://api.dezzlr.in/api/v1. No native build or device test. |

## Phase 2 · follow-up through aa52916

- 1b8e8e6 added independent currency, event ordering and exact pickup boundary checks. No money or pickup policy changes.
- 06d2d7e implemented the approved shared SMS cap, including timeouts, and required explicit MSG91 acceptance. The overlap guard for a single number is process-local. See [deployment](../DEPLOYMENT.md#sms-and-push-delivery) before migration, particularly if there were earlier sends that day.
- 9e92350 restricts structured log fields. b61f361 records Expo tickets and schedules receipt checks separately. Outcomes include unknown for missing results. Only simulated providers were used.
- 4893142 added version-specific npm overrides beyond the ranges declared by two mobile dependencies. The first trial install left the old versions and npm reported ELSPROBLEMS. A targeted update in the trial export refreshed the lockfile. Keep finding 09 open for native compatibility and independent dependency review.
- 7ac35c1 checked ordinary customer registration through Caddy. aa52916 checked 225 permitted guard combinations across 133 routes, including the expected merchant context. Only selected cases exercise ownership through the complete HTTP handler. See [security model](SECURITY.md).

### Follow-up checks on 16 December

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

### Pending and open questions

**Phase 3 has not started.** The local defensive work above is complete. Full Phase 2 sign-off remains outstanding. No offensive testing or fresh dependency audit was performed. Record-level authorization coverage is selective. Full file validation, signed-in browser payment, native device behavior and live SMS, payment and push provider results remain unverified. No full Xcode or adb was available. See [SECURITY](SECURITY.md) for coverage limits. Wait for the owner's go-ahead before changing phases.

Keep 04–11, 13 and 15–17 tracked. Finding 14 still needs device confirmation. In particular, some recovery screens still offer email despite the SMS-only launch choice. Public DNS/TLS, Razorpay activation and settlement, backup and restore, and populated upgrades remain unverified. Before changing money policy ask whether to preserve conditional stock reclaim after expiry (recommended when fulfillable, refund otherwise) and the inclusive cancellation cutoff (recommended to preserve behavior). See 06–07. Leave hosting selection for Phase 6.
