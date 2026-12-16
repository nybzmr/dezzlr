# Phase 0 measurements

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

## Database run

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

## Container checks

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

## Provider documentation spot checks

Compared the order POST in src/modules/payments/razorpay.gateway.ts:188 with [Razorpay orders](https://razorpay.com/docs/api/orders/create), and the Flow URL, authkey and template fields in src/common/sms/msg91-sms.provider.ts:7,35–55 with [MSG91 Send SMS](https://docs.msg91.com/en/sms/send-sms). The endpoint shapes match. Account-specific template variables and delivery remain unverified. Compared src/modules/auth/google-token.verifier.ts:178–196 with [Google's ID token guide](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token) for issuer and audience handling. See finding 14 for [Expo push](https://docs.expo.dev/push-notifications/sending-notifications/). These comparisons do not establish live provider readiness.
