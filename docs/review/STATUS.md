# Phase 1 complete · waiting for Phase 2 approval

16 December 2026 · hardening. Read [FINDINGS](FINDINGS.md) next. Leave the user's untracked DEZZLR_CODEX_PROMPT.md in place. Phase 0 evidence is in [BASELINE](BASELINE.md), [MAP](MAP.md) and [ROUTES](ROUTES.md). The old benchmark still fails on missing product_id.

## Scope and decisions

The user approved customer web, merchant, admin and Expo mobile for launch, with SMS only for verification. Existing email/password login remains. No email provider or Google client IDs are wired. No live deployment, provider activation, domain purchase, pricing, refund or schema changes. Caddy is the Compose HTTPS gateway. Hosting choice remains open for Phase 6.

## Phase 1 evidence

- Before fixes, `node --test scripts/production.test.mjs` failed all three initial checks (six rejected config paths, missing required interpolation, absent public volume). The added HTTPS gateway check failed before implementing web delivery. See [Phase 0](BASELINE.md) for the original non-root write failures.
- 0f6d80e passed both config checks. b736454 passed all four then-current checks including a clean MySQL boot, non-root writes, API replacement and reads. ad97651 adds three web builds, same-origin proxying and an API-only host. The first TLS probe misparsed the PEM as a Node option. Fixed the test argument delimiter before rerunning.
- `node scripts/production.test.mjs --boot` passed 5/5 in the workspace and 5/5 in a temporary export overlaid with `git archive ad97651` (38784.920333 ms total in the export). Isolated MySQL 8.4, generated settings, no published host ports. Checked readiness, both files after replacement, first admin creation, local CA verified HTTPS, SPA fallback, JS and illustration responses, API config and internal probe isolation on the API host. Test projects removed. See [deployment](../DEPLOYMENT.md).
- In a temporary Git export without the developer .env, `npm ci --offline --no-audit` added 1169 packages. `npm run build` and `npm run typecheck` exited 0. `npm run test:unit` passed 22 shared, 71 API, 13 customer-web. `npm run test:integration` passed 22/22 in 14.258 s on a separate disposable mysql:8.4 container (loopback random port, dezzlr_test, simulated payments). Container stopped.
- With EXPO_OFFLINE=1 and EXPO_PUBLIC_API_URL=https://api.dezzlr.in/api/v1, ran `npm run export:android -w @dezzlr/customer-mobile` and the corresponding export:ios. Each exported one 4.4 MB Hermes bundle containing the production URL (grep -al). `npm run prebuild -w @dezzlr/customer-mobile -- --platform all` generated both projects in the export only. Android warned about missing expo-system-ui for userInterfaceStyle. `xcodebuild -version` reported CommandLineTools without Xcode. No native binary, device checkout, push delivery or store submission verified.

## Pending and next steps

No known open Phase 0 P0s on fresh installs. This is not launch approval. Public DNS/TLS, MSG91 delivery, Razorpay activation and real settlement, backup and restore, populated-volume upgrades, browser journeys and mobile devices remain unverified. Some screens still advertise disabled email recovery. Track 05 and 14 before launch. No independent Phase 2 security assessment yet.

Wait for explicit Phase 2 approval. Follow the brief's phase boundaries and test-first rule, use disposable databases, and keep one concern per commit. Before changing money policy ask whether to keep conditional stock reclaim after expiry (recommended when fulfillable, refund otherwise) and inclusive cancellation at exactly the cutoff (recommended to preserve behavior). See 06–07.
