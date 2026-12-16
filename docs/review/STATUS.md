# Phase 2 in progress · defensive controls and verification

16 December 2026 · hardening. Read [FINDINGS](FINDINGS.md) next. Leave the user's untracked DEZZLR_CODEX_PROMPT.md in place. Phase 0 evidence is in [BASELINE](BASELINE.md), [MAP](MAP.md) and [ROUTES](ROUTES.md). The old benchmark still fails on missing product_id.

## Scope and decisions

The user approved customer web, merchant, admin and Expo mobile for launch, with SMS only for verification. Existing email/password login remains. No email provider or Google client IDs are wired. No live deployment, provider activation, domain purchase, pricing, refund or schema changes. Caddy is the Compose HTTPS gateway. Hosting choice remains open for Phase 6.

## Phase 1 evidence

- Before fixes, `node --test scripts/production.test.mjs` failed all three initial checks (six rejected config paths, missing required interpolation, absent public volume). The added HTTPS gateway check failed before implementing web delivery. See [Phase 0](BASELINE.md) for the original non-root write failures.
- 0f6d80e passed both config checks. b736454 passed all four then-current checks including a clean MySQL boot, non-root writes, API replacement and reads. ad97651 adds three web builds, same-origin proxying and an API-only host. The first TLS probe misparsed the PEM as a Node option. Fixed the test argument delimiter before rerunning.
- `node scripts/production.test.mjs --boot` passed 5/5 in the workspace and 5/5 in a temporary export overlaid with `git archive ad97651` (38784.920333 ms total in the export). Isolated MySQL 8.4, generated settings, no published host ports. Checked readiness, both files after replacement, first admin creation, local CA verified HTTPS, SPA fallback, JS and illustration responses, API config and internal probe isolation on the API host. Test projects removed. See [deployment](../DEPLOYMENT.md).
- In a temporary Git export without the developer .env, `npm ci --offline --no-audit` added 1169 packages. `npm run build` and `npm run typecheck` exited 0. `npm run test:unit` passed 22 shared, 71 API, 13 customer-web. `npm run test:integration` passed 22/22 in 14.258 s on a separate disposable mysql:8.4 container (loopback random port, dezzlr_test, simulated payments). Container stopped.
- With EXPO_OFFLINE=1 and EXPO_PUBLIC_API_URL=https://api.dezzlr.in/api/v1, ran `npm run export:android -w @dezzlr/customer-mobile` and the corresponding export:ios. Each exported one 4.4 MB Hermes bundle containing the production URL (grep -al). `npm run prebuild -w @dezzlr/customer-mobile -- --platform all` generated both projects in the export only. Android warned about missing expo-system-ui for userInterfaceStyle. `xcodebuild -version` reported CommandLineTools without Xcode. No native binary, device checkout, push delivery or store submission verified.

## Phase 2 checkpoint

The user approved starting Phase 2 on 16 December. Read [SECURITY](SECURITY.md) for the five actors, scope and residual work, and [FINDINGS](FINDINGS.md) for pre-change evidence. Code through c368274. No product, fee, refund, schema, provider activation or live key changes. The prompt remains untracked.

- HTTP diagnostics and authentication delivery logs are narrower. Browser auth POSTs check the exact configured origins. Caddy serves per-portal script policies. Hosted checkout uses fresh nonces and the webhook controller requires original request bytes. New KYC directories and both document download handlers have narrower permissions.
- The role contract matches 133 controller declarations. This is a metadata comparison. Record-level checks are represented by selected integration cases only.
- Bank account rotation is an offline maintenance operation. The new test first failed to compile because the CLI did not exist. The MySQL test now verifies check mode, rollback on an unreadable row, preservation of metadata and rotation in both directions. Running `node apps/api/dist/database/cli-rotate-payout-key.js --check` with a generated candidate in the isolated database reported 3 accounts. See [deployment](../DEPLOYMENT.md#offline-bank-account-key-rotation).
- Zod is now 4.6.7. A temporary workspace-only trial produced TS2769 on required_error, then missing web packages because the install selected only three workspaces. Changed the CLI option to error and ran a complete offline install. The main workspace install changed one package. No forced dependency fixes. Finding 09 remains open. Pickup fixture timing was corrected without changing business rules.

### Checks on 16 December

Ran in temporary Git exports without the developer .env, with changed source, tests, manifests and deployment files copied in. Compared the final changed files with cmp. Host Node v26.4.0, npm 12.0.2. Commands below summarize actual results.

| Command | Result |
|---|---|
| `npm ci --offline --ignore-scripts --no-audit` | 1169 packages installed in the Zod trial export |
| `npm run build` and `npm run typecheck` | Both exited 0. API, shared and three web builds, six workspace typechecks. Vite reported ignored annotation comments from Zod and three large JS chunks. See 16. |
| `npm run test:unit` | Passed 22 shared, 77 API in 18 suites and 13 customer-web. Parallel Jest warned a worker had to be force exited. |
| `npm run test:unit -w @dezzlr/api -- --runInBand --detectOpenHandles` | 77 passed in 7.013 s with no open handle reported, before the final KYC change |
| `npm run test:unit -w @dezzlr/api -- --maxWorkers=2` | 77 passed in 6.228 s without the worker warning on final code. Cause of the default-worker warning unconfirmed. |
| `npm run test:integration` | Final 26/26 in 14.656 s. Disposable mysql:8.4 on 127.0.0.1:59193, dezzlr_test, simulated payments and Google. SELECT returned 8.4.13 and +00:00. Container stopped. Recreate a new container following BASELINE before repeating. Never aim this suite at a populated database. |
| `node scripts/production.test.mjs --boot` | Final 5/5 in 57592.227625 ms. Disposable Compose project with generated settings and local TLS, including portal HTML policy checks. |
| `npm run export:android -w @dezzlr/customer-mobile` and `npm run export:ios -w @dezzlr/customer-mobile` | Both exited 0 with EXPO_OFFLINE=1 and EXPO_PUBLIC_API_URL=https://api.dezzlr.in/api/v1. No native build or device test. |

### Pending and open questions

Phase 2 is **not signed off**. Keep the phase open. Continue from the coverage limits in SECURITY. Remaining work includes dependency follow-up, event ordering and currency fixtures, precise pickup timing, delivery costs, other log categories, browser and device compatibility. No exhaustive adversarial testing or complete ownership verification. A full audit of installed dependencies was not rerun. No live provider checks. No Phase 3 work authorized yet.

Keep earlier issues 04–11 and 13–17 tracked. Public DNS/TLS, MSG91 delivery, Razorpay activation and settlement, backup and restore, populated upgrades and mobile devices remain unverified. Before changing money policy ask whether to preserve conditional stock reclaim after expiry (recommended when fulfillable, refund otherwise) and the inclusive cancellation cutoff (recommended to preserve behavior). See 06–07. Leave hosting selection for Phase 6.
