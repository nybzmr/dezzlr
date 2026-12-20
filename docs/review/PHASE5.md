# Phase 5 testing · 20 December 2026

On `hardening`, starting at c06402a. Tested in an isolated Git export with the changed files copied in, without the checkout’s .env. Compared every changed code, manifest and script file through 45d849e using cmp. Node 26.4.0, npm 12.0.2, local Docker and headless Chrome. No live provider calls, bank transfers or changes to the development database.

## Reproduce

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

## Measured API coverage

`npm run test:coverage` passed 151 tests in 20 suites in 34.036 s. This includes the same 89 API unit tests plus 62 integration cases. Jest instruments every TypeScript source under the four module directories in [the config](../../apps/api/jest.coverage.config.cjs). Browser and Compose execution are separate. Open `apps/api/coverage/index.html` for line details or read `coverage-summary.json` in that directory.

| Module | Statements | Branches | Functions | Lines |
|---|---:|---:|---:|---:|
| Payments | 88.07% | 68.44% | 98.91% | 89.65% |
| Reservations | 93.08% | 72.10% | 94.11% | 94.84% |
| Auth | 86.05% | 64.40% | 96.15% | 86.71% |
| Payouts | 96.17% | 79.58% | 100% | 96.19% |
| Combined | 89.44% | 70.00% | 97.47% | 90.45% |

Unexecuted paths include suspended login and missing refresh credentials in auth.service.ts:436,446, inactive shops and expired FSSAI eligibility in reservations.service.ts:126–138, authorization-only reconciliation and sweep error handling in payment-reconciliation.ts:37,98, and missing batch or foreign batch item errors in payouts.service.ts:1377,1396. Native rendering, camera scanning, screen readers, provider outages and redelivery in production, actual bank settlement and populated upgrades remain unverified.

## Regression map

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

## Concurrency and the payment fix

- Eight customers competed for one unit. One reservation persisted and seven returned 409. The existing 80-request race still checks five units.
- Ten simultaneous signed copies of one webhook produced one processed receipt, one captured attempt, nine deduplications and no duplicate refund. Thirty-five parallel QR collections produced one success, 34 conflicts, one stock movement and one merchant payable.
- The new test forces the worker expiry method to run inside the gateway capture interval. It uses actual MySQL transactions and controls the gateway response. Before 0c06af4, 150 tests passed and one failed. Available food incorrectly led to REFUND_REQUIRED with a null pickup code. Final confirmation now rechecks and reclaims valid stock under lock. If a rival has reserved the unit, the first buyer receives a full refund and the rival’s hold remains. This follows the [approved policy](../PRICING_AND_SETTLEMENT.md).

Open findings 04 and 08–11 remain separate work. The results do not establish production capacity, complete record-level authorization, dependency safety or restore readiness.
