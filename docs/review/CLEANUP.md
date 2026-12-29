# Phase 8 cleanup verification

Hardening log for maintainers. This file preserves engineering evidence and historical context.

20–21 December 2026 IST · hardening

No local tags existed and `git ls-remote --tags origin` returned no refs. The comparison uses commit **9475432**, the Phase 8 commit immediately before cleanup. No tag was created. This is a fresh comparison of two Git exports, separate from the earlier Phase 7 benchmark pair.

## Deleted files

| Former path | Disposition |
|---|---|
| PROGRESS.md | Removed by owner request. Current instructions live in [status](STATUS.md). |
| PROJECT_STATE.md | Removed by owner request. [Architecture](../../ARCHITECTURE.md) describes the current system. |
| docs/review/BASELINE.md | Merged into [history](HISTORY.md#baseline). |
| docs/review/PHASE4.md | Merged into [history](HISTORY.md#phase-4). |
| docs/review/PHASE5.md | Merged into [history](HISTORY.md#phase-5). |
| docs/review/SECURITY.md | Consolidated into the [security model](../SECURITY.md). |
| apps/merchant/src/pages/StoreSettingsPage.tsx | Unreferenced component. The merchant router uses the dedicated store profile, account security, KYC and staff pages. |

The [route inventory](ROUTES.md) and applied migrations are unchanged. The untracked brief is excluded from both exports.

## Dependency changes

The ten removed direct declarations are listed below. Removing a declaration from one workspace can leave the package installed for another consumer.

| Workspace | Removed runtime declarations | Removed development declarations |
|---|---|---|
| Admin | react-router-dom | — |
| API | cors, multer, swagger-ui-express | @types/cors, @types/multer |
| Customer mobile | @hookform/resolvers, react-hook-form, zod | — |
| Customer web | — | @testing-library/jest-dom |

Nest's Express platform still declares cors and multer. The web and merchant clients still use react-router-dom. API and shared validation still use zod. The merchant and shared workspaces lost no direct dependencies.

**All 14 removed lockfile entries**, including transitives, were @adobe/css-tools 4.5.0, @hookform/resolvers 7.0.10, @standard-schema/utils 0.3.0, @testing-library/jest-dom 8.0.0, its nested dom-accessibility-api 0.6.3, @types/cors 2.8.19, @types/multer 1.4.13, css.escape 1.5.1, indent-string 4.0.0, min-indent 1.0.1, react-hook-form 7.92.0, redent 3.0.0, strip-indent 3.0.0 and swagger-ui-express 5.0.1.

**Additions and ownership**

- The API declares express directly, retaining 5.3.0. Development tools now explicitly include @nestjs/schematics, playwright-core and vite. Shared declares react for its source-only UI used by the web builds.
- Root development dependencies now include @dezzlr/shared, @nestjs/core, @tanstack/react-query, @testing-library/react, expo-router, oxlint, react, react-dom, react-router-dom, typescript, vite and vitest. The CI linter stays at 1.30.0 and runs from the installed lockfile. Its package and eight platform binaries are the only new lockfile paths. The macOS arm64 install includes the local binary.
- No retained lockfile package changed version. npm reclassified ajv, ajv-formats, fast-deep-equal, fast-uri, json-schema-traverse and require-from-string from devOptional to dev. aria-query and dequal gained the peer flag. content-disposition and express lost it.

## Import and stale-code checks

Run `npm run check:dependencies` and `npm run check:links` from the installed repository. The [dependency check](../../scripts/check-dependencies.mjs) checks workspace ownership of literal imports, re-exports, require calls, CSS imports, shell and workflow snippets, package binaries and selected Nest and Expo configuration. Runtime API and shared source imports must resolve without dev dependencies. The pre-cleanup export lacked direct declarations for Express and several build and test imports. The cleaned export passed all 692 checked references across seven manifests.

- The Dockerfiles invoke npm scripts and Node built-ins. CI pins external actions and container images outside npm. The API runner installs the API and shared workspaces with `npm ci --omit=dev --omit=optional`. It no longer copies the builder's dependency tree.
- The mobile dependency tests intentionally resolve @expo/fingerprint through expo, minimatch through @expo/fingerprint, css-select through react-native-svg and css-what through css-select. Each edge is declared by its parent. The existing overrides remain subject to the compatibility risk in finding 09.
- Knip 5.88.1 flagged @dezzlr/shared-ui in two portal tests. This is a Vite and Vitest alias to packages/shared/ui, not an npm package. Expo configuration hints mentioned expo-updates and expo-system-ui. Neither is imported or listed as an app plugin. The actual expo-router/entry resolves on disk. Native-device validation remains open.
- Removed the unused simulated Google token builders, web session getter, offline payment method definitions, URL document metadata schema, obsolete status alias, unused imports and mobile date wrapper. Restricted unused exports to module scope. QR inspection no longer performs an unrelated settings query. Collection still reads the payout hold. See [findings and retained exceptions](FINDINGS.md#workspace-cleanup) for the two required exported types, protected regression tests and remaining .local placeholders.

## Reproduction

Use separate directories created with `git archive` for the baseline commit and the staged cleanup tree. Install fresh in each with no checkout .env, prebuilt output or existing node_modules. The host was macOS arm64, Apple M2, 8 GiB, Node 26.4.0, npm 12.0.2, Docker Desktop engine 29.10.1 and local Chrome. Each integration, coverage and browser command started a disposable MySQL 8.4 instance. The production drill and benchmark each owned a separate Compose project. For reproducible timing run them sequentially. See the scheduling note below for the observed runs. No real SMS, payment, bank or cloud services were used.

```sh
export CI=1 EXPO_OFFLINE=1
npm ci --no-audit --no-fund
npm run build
npm run typecheck
npm run test:unit
node --test scripts/domains.test.mjs scripts/ops.test.mjs scripts/mobile-dependencies.test.mjs apps/api/test/benchmarks/bundle.test.mjs
bash scripts/test-mysql.sh npm run test:integration -w @dezzlr/api --
npm run test:coverage
npm run test:e2e
EXPO_PUBLIC_API_URL=https://api.dezzlr.com/api/v1 npm run export:android -w @dezzlr/customer-mobile -- --max-workers 2 --output-dir "$PWD/../export-android"
EXPO_PUBLIC_API_URL=https://staging-api.dezzlr.com/api/v1 npm run export:ios -w @dezzlr/customer-mobile -- --max-workers 2 --output-dir "$PWD/../export-ios"
node scripts/production.test.mjs --boot --replay
BENCH_PAGE=1 npm run test:bench
```

## Result comparison

Fresh install changed from 1,171 packages in 11 s to 1,159 in 8 s. Both installations reported the same deprecations for inflight, glob, node-abort-controller and text-encoding. npm blocked the same optional install scripts for @scarf/scarf, two esbuild versions and fsevents. Both dependency trees passed `npm ls --all` and the production audit found zero reported vulnerabilities on each. Oxlint 1.30.0 changed from seven warnings across 240 files to zero across 241 files. Neither run had lint errors.

Both builds and all typechecks passed. Each integration and coverage run logged the expected simulated SMS delivery, hosted verification and SMS alert failures. Vite reported the same Zod annotation warnings and large merchant and admin chunks. The annotation order varied. All 189 unit and portal checks passed on both sides, split into 25 shared, 90 API, 17 customer web and 57 portal tests. The QR test gained an assertion. The six deployment, mobile dependency and bundle checks passed on both sides. Standalone integration passed 63/63 on both. Combined coverage passed 153/153 on both, including the same integration cases. The coverage reports matched across all four measured API modules, with 89.44% statements, 70% branches, 97.48% functions and 90.44% lines overall.

The browser runs passed the same four checkpoints covering merchant reset and relisting, customer signup through payment retry, staff collection and replay rejection, and full dispute refund. Both Android and iOS offline exports contained their intended API URLs. Android retained 1,766 modules and 45 assets. iOS retained 1,769 modules and 42 assets. The final Android bundle was one byte larger than the interim export and iOS was one byte smaller. The Hermes bundles and metadata changed while the exported static assets matched byte for byte. No native device build was attempted.

| Built output, bytes | 9475432 | Cleanup | Change |
|---|---:|---:|---:|
| Customer web dist | 750,560 | 750,415 | −145 |
| Merchant dist | 840,409 | 839,765 | −644 |
| Admin dist | 542,028 | 541,845 | −183 |
| API dist including declarations and maps | 1,924,620 | 1,918,195 | −6,425 |
| Shared dist including tests and maps | 308,527 | 307,380 | −1,147 |
| Android Hermes | 4,913,524 | 4,910,274 | −3,250 |
| iOS Hermes | 4,916,448 | 4,914,636 | −1,812 |

Vite transformed the same 1,801 customer, 1,744 merchant and 1,723 admin modules. The [changed asset inventory](cleanup-assets.csv) lists byte and gzip differences, including changed files with unchanged lengths. Gzip was computed separately at level 6. Generated hash suffixes are normalized to pair files.

[Runner timings](cleanup-timings.csv) include per-case timings where printed. A blank means the runner did not print a value or the check was absent. The integration suite’s internal timer changed from 21.808 to 25.414 seconds and its coverage run from 22.882 to 22.783. Vitest web environment/import/transform/test shares changed from 58/21/14/6% to 61/19/14/6%. Portal shares changed from 44/20/23/13% to 46/18/24/12%. The baseline printed an estimated 490 ms worker startup cost. The cleanup run instead reported 11 jsdom environments over 7.04 seconds of aggregate worker time.

| Check | 9475432 → cleanup |
|---|---|
| Shared, ms | 213.884959 → 279.951334 |
| API unit, s | 10.039 → 14.962 |
| Web unit, s | 1.19 → 1.53 |
| Portal tests, s | 1.74 → 2.68 |
| Deployment, mobile and bundle contracts, ms | 95.581542 → 182.977792 |
| Integration, s | 21.951 → 25.599 |
| Combined API coverage, s | 26.979 → 26.909 |
| Production checks including restore and replay, ms | 105060.862375 → 87437.928791 |
| Android export bundling, ms | 5452 → 6231 |
| iOS export bundling, ms | 5210 → 5118 |

Treat timings as observations from one pair. The baseline Docker drill overlapped a separate installation and build. The final cleanup drill overlapped local checks, including disposable MySQL tests. Benchmark waves ran after the other suites finished on each revision. See the [full comparison](cleanup-timings.csv) for every wave and browser sample.

The first cleanup run passed normal and peak objectives. The stress800 discovery wave recorded **35 connection resets in 800 attempts** on local Apple M2 Docker with simulated payments. The baseline recorded none. The benchmark exits successfully for diagnostic stress misses. **An unchanged repeat exited 1.** It had no resets but one HTTP 500 at 1,025 simultaneous webhooks. The final audit found 2,514 processed receipts for 2,515 orders and flagged two ledger checks and one stock check. These counts can overlap. There is no evidence identifying the cause yet. See [findings 65 and 66](FINDINGS.md#workspace-cleanup) and the [wave tables](cleanup-timings.csv).

## Production image and recovery

The original production suite passed six checks. The cleanup suite passed seven, adding an image recipe check and strengthening the existing runtime probe. The Node 22 Alpine runner could not resolve Jest, TypeScript, the Nest CLI or tsx. The API returned HTTP 200 and status ok on `/health`. After replacement, readiness succeeded and all four HTTPS origins served public configuration through Caddy. The temporary encrypted repository restored two fixture users and both upload probes into fresh volumes. Both runs recovered post-dump row 42 by replaying the binary log. The drill used local storage and synthetic credentials. No remote backup was exercised.

## Intermediate failures

During cleanup, removing two inferred controller return type exports prevented declaration emission. Restoring both fixed TS4053. Removing swagger-ui-express without declaring express broke dependency resolution in the integration, coverage, browser and container checks. The first interim benchmark failed to start. Explicit ownership fixed the import. The QR assertion first observed one unnecessary settings read. The new production install check also failed against the old Dockerfile. See [findings](FINDINGS.md#workspace-cleanup). No tests were weakened.

An intermediate clean export passed the application suites and benchmark but failed the production boot assertion. With npm 10.9.9 in the Node 22 image, `npm ci --omit=dev` still installed TypeScript 5.9.3, flagged devOptional in the workspace lock. The API runner now also omits optional packages. Revisit this choice if a runtime integration starts requiring an optional module. The final run used a new Git export and fresh install. The failed image was excluded from the final comparison. Its benchmark is retained separately in the benchmark report.
