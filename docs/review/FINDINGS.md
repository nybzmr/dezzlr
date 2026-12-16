# Launch findings · baseline f2b9cd0

01–03 resolved for fresh deployments and 12 resolved in Phase 1. See [STATUS](STATUS.md) for test evidence. Remaining descriptions preserve the original reproduction steps and line references at f2b9cd0. Paths beginning with src/ are relative to apps/api. [Run evidence](BASELINE.md) includes reproduction commands. Static findings identify the source comparison to repeat. P0 blocks launch, P1 needs work before launch, P2 can follow shortly, P3 is optional.

## P0 · resolved for clean installations

Phase 1 verification used scripts/production.test.mjs --boot. Commit 0f6d80e wires the required settings. b736454 provisions two node-owned named volumes and waits for database readiness. ad97651 serves all three portals plus the Expo API host through deploy/Caddyfile. Existing deployments must preserve the old public tree and verify volume ownership before replacement. See [upgrade guidance](../DEPLOYMENT.md).

**01 · Production API rejects its environment.** Reproduced. Render docker-compose.yml:34–59 with every required interpolation, then validate the API environment as in BASELINE. src/config/env.ts:208–285 rejects CHECKOUT_TOKEN_SECRET, PAYOUT_DATA_KEY, SMS_PROVIDER, SMS_AUTH_KEY, SMS_TEMPLATE_ID and SMS_SENDER_ID. The entrypoint runs the migrator first (apps/api/Dockerfile:39 and src/database/cli-migrate.ts:4–6), so even migrations cannot start. Pass all six explicitly, test missing and complete configurations and boot on an empty volume.

**02 · Neither upload tree is writable on first deployment.** Reproduced. See the disposable volume probe in BASELINE. apps/api/Dockerfile:35–37 prepares /app/.dev while docker-compose.yml:50,60–61 mounts /var/dezzlr/private-uploads. Both writes returned Permission denied. KYC and storefront uploads fail. src/common/storage.service.ts:55–58 resolves public-media outside that mount, so a permission-only fix would leave images in the disposable container layer. Provision both directories for the runtime UID, persist both, and verify reads after container replacement. Preserve existing data during upgrades.

**03 · Compose does not serve the launch clients.** Assuming a web pilot. Inspect docker-compose.yml:1–67 and the rendered service list. Only mysql and api exist, with the API published on loopback. Compare apps/{customer-web,merchant,admin}/src/lib/api.ts at lines 364,192,84 respectively. Each calls relative /api/v1. docs/DEPLOYMENT.md:43–44 describes an external proxy but supplies no runnable web tier. A fresh deployment offers no customer, merchant or admin entry point. Add static hosting, SPA fallback and same-origin proxy smoke tests for the approved surfaces. Defer hosting purchases to Phase 6.

## P1

**04 · Migration restart and concurrency risk.** Static. Trace src/database/migrator.ts:10–19,31–47. Each process snapshots applied filenames and executes whole files before recording them, without a shared lock. Compare apps/api/migrations/013_products_slots_archiving.sql:37,127–130. A committed ADD COLUMN can survive a later failure, causing a retry to repeat the ADD. [MySQL implicit commits](https://dev.mysql.com/doc/refman/8.4/en/implicit-commit.html) explain why a transaction around the file is insufficient. A rollout can stall. Test two runners and interrupted DDL on disposable databases, serialize runners and document partial-file recovery. The connection also omits the pool's DB_SSL_MODE handling (src/database/database.service.ts:28–33), relevant for managed databases requiring TLS. No failure injection performed.

**05 · SMS-only launch decision.** Email delivery deferred by user. SMS reset requires a verified phone (src/modules/auth/auth.service.ts:2142). The mobile recovery dialog still offers email (apps/customer-mobile/src/components/PasswordRecoveryModal.tsx:285). Open recovery with email disabled to see the unavailable option. Align account and recovery screens with the configured channels before launch. Baseline evidence follows. Compare docker-compose.yml:34–59 against src/common/email/email.module.ts:10–14,27–36. With no provider credentials, production auto selects disabled. Users cannot rely on email verification or recovery. Wire the chosen channel and test delivery failure. Google sign-in is also disabled without client IDs (src/modules/platform/platform-settings.service.ts:144–162). Both are separate from startup validation. The user chose SMS only.

**06 · Two definitions of expired orders.** Compare packages/shared/src/state-machine.ts:17 and PROJECT_STATE.md:10 with src/modules/payments/payments.service.ts:1226–1329. The shared helper rejects EXPIRED → PAYMENT_PENDING. The API can reclaim available stock and confirm, also exercised by apps/api/test/integration/marketplace.spec.ts:1040–1057. Consumers using the helper can reject a valid recovery. Confirm policy, then test both reclaim and refund against one shared definition. No evidence here of lost funds.

**07 · Refund boundary differs from published policy.** Compare docs/PRICING_AND_SETTLEMENT.md:23 with src/modules/reservations/reservations.service.ts:659–683. At exactly pickup start minus cutoff, the guide's strict comparison excludes the refund while the code's <= includes it. This changes entitlement at the boundary. Confirm inclusive versus exclusive and test with a frozen clock at −1, 0 and +1 ms.

**08 · Legacy benchmark cannot establish a baseline.** Reproduced. Run npm run test:bench on the disposable migrated DB. apps/api/test/benchmarks/run-benchmarks.ts:130–137 omits product_id required by migration 013:127–130. MySQL returns 1364 before load starts. BENCHMARKS.md:18–29 also overstates coverage. Inspect lines 183–196,217–222,298–335 of the script. It repeats one query, runs two waves of 100 reservations and prints counts without a ledger reconciliation. Keep the failure record and replace the harness in Phase 7. Require real fixture validation, all response classes, stock and money assertions before citing capacity.

**09 · Dependency check failed.** Repeat npm audit --omit=dev --json against package-lock.json:10127,18162. The registry reported zod high and seven moderate entries (@expo/fingerprint, css-select, css-what, expo, minimatch, react-native-qrcode-svg, react-native-svg). These are package counts, not proof of impact in a deployed app. Review compatible updates and rerun the suite and builds without a forced upgrade.

**10 · CI misses production failures.** Compare .github/workflows/ci.yml:25–end with package.json:21–32. Only shared compilation, typecheck, unit and integration are run after installation. A passing workflow leaves the image, web builds and Compose startup unchecked. Add those checks plus lint, dependency audit and secret checks. Require a clean-machine boot for release.

**11 · Backup scope excludes uploaded files.** Inspect scripts/db-backup.sh:5–35 and src/common/storage.service.ts:55–58. The local SQL dump and checksum omit KYC and public file bytes. Restoring SQL alone leaves unusable references. Plan an off-host backup of DB and both trees with separate key recovery, then demonstrate a restore on a fresh instance. No restore result claimed.

**14 · Push success can be overstated.** Inspect src/modules/notifications/notifications.service.ts:195–225 with a response containing fewer tickets than tokens. The missing-ticket branch increments success. No receipt lookup was found in src. [Expo's delivery guide](https://docs.expo.dev/push-notifications/sending-notifications/) distinguishes provider acceptance from subsequent handoff. Pickup reminders can appear successful despite unknown delivery. Test truncated responses, separate accepted and unknown counts and track receipts before relying on mobile push. Raised to P1 after mobile was confirmed for launch.

## P2

**12 · Resolved.** Compose forwards METRICS_TOKEN and checks /ready internally. docs/DEPLOYMENT.md now uses root paths. The original instructions used the wrong URLs. Compare docs/DEPLOYMENT.md:20 with src/app.bootstrap.ts:120–126 and docs/API.md:88. Use /ready and /metrics at the root. Check src/modules/observability/health.controller.ts:29–43 and Compose lines 34–59. The optional METRICS_TOKEN is absent from Compose. Probes following the guide target the wrong routes. Configure internal probes and test them at deployment.

**13 · Process-local state limits replication.** Inspect src/common/rate-limit.middleware.ts:15 and src/app.module.ts:51–58. Rate buckets reset on restart and are independent per process. src/modules/auth/google-token.verifier.ts:37,106–123 caches keys locally. Searching src for InMemoryCacheService only found the declaration in common/cache.service.ts:20–21, so a general discovery cache is unconfirmed. Document single-instance assumptions and measure before adding infrastructure.

**15 · Partially corrected in docs/DEPLOYMENT.md.** Other references remain stale. Migration history is six files behind. Compare README.md:99, PROJECT_STATE.md:19, docs/DATABASE.md:8,26 and docs/DEPLOYMENT.md:32 with the 15 applied filenames in the clean database. Stopping at 009 omits recovery, products and media changes. Generate the list from migrations and correct the blanket idempotency claim alongside 04.

## P3

**16 · Large web entry bundles.** Run npm run build (package.json:22). The customer and merchant outputs exceed Vite's warning threshold, increasing initial transfer. See BASELINE for sizes. Measure target devices before splitting infrequently used routes.

**17 · Broad service files.** Run wc -l on src/modules/auth/auth.service.ts and src/modules/payments/payments.service.ts. They span 2,823 and 2,022 lines respectively, mixing account recovery with identity management and checkout rendering with reconciliation. Review and test changes by domain in Phase 3. Size alone does not establish a runtime defect.

## Fix sequence

1. Phase 1 closed 01–03 on fresh volumes. Keep 04 open before populated upgrades. Phase 2 starts after approval.
2. Preserve the SMS-only decision in 05, resolve money questions before changing 06–07, and handle 09 with compatibility checks. Include 13–14 in single-instance and device testing.
3. Phase 5 expands regression coverage. Phase 6 addresses 10–11 and recovery. Phase 7 replaces 08. Reconcile remaining documentation in Phase 8. Optimize 16–17 only with measured benefit or improved testability.
