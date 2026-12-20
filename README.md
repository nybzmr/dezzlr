# Dezzlr

Dezzlr is a pickup-only marketplace for surplus food in Lakhimpur. A verified shop lists portions, prices, dietary information and pickup windows. Customers browse nearby shops, reserve stock and prepay for food, the platform fee and any fee tax. Counter staff inspect a QR ticket or pickup code and confirm handover. Admins review merchants, resolve disputes and record payouts.

Customers can release an unpaid hold. **No cancellation after payment.** If the shop cannot fulfil a paid order, the full charge is refundable. A missed pickup after grace earns the merchant the food price, subject to the payout hold and disputes. See [settlement policy](docs/PRICING_AND_SETTLEMENT.md).

## Run locally

Use npm workspaces with a recent Node 22 release and Docker. Start from a clean checkout. Check any existing `.env` before running database commands. Use only a dedicated local database on `127.0.0.1:3307`, development mode, `PAYMENT_PROVIDER=simulated_razorpay`, `SMS_PROVIDER=console` and `PUSH_DELIVERY_ENABLED=false`. Keep development secrets and seeded accounts local.

```sh
cp -n .env.example .env
npm ci
npm run build:shared
export PUSH_DELIVERY_ENABLED=false
docker run -d --name dezzlr-local-db -p 127.0.0.1:3307:3306 \
  -e MYSQL_RANDOM_ROOT_PASSWORD=yes -e MYSQL_DATABASE=dezzlr \
  -e MYSQL_USER=dezzlr -e MYSQL_PASSWORD=dezzlr_dev_password mysql:8.4
# Wait for "mysqld is alive" before migrating. Repeat the ping during startup.
docker exec dezzlr-local-db mysqladmin ping -h 127.0.0.1
npm run db:migrate
npm run db:seed
```

Set `PUSH_DELIVERY_ENABLED=false` in the local `.env` for the API too. Start each process in its own terminal from the repository root. The three sites proxy API calls. Use separate browser profiles to exercise different roles.

| Process | Command | Local entry point |
|---|---|---|
| NestJS API and job worker | `npm run dev:api` | `http://localhost:3001/api/v1` |
| React customer site | `npm run dev:customer-web` | [Customer](http://localhost:5173) |
| React owner and counter portal | `npm run dev:merchant` | [Merchant](http://localhost:5174) |
| React admin console | `npm run dev:admin` | [Admin](http://localhost:5175) |
| Expo customer app | `npm run dev:customer-mobile` | [Device and API configuration](docs/MOBILE_BUILD.md) |

Walk through [a simulated sale and refund](MANUAL_TESTING.md). Stop the app processes with Ctrl+C and the database with `docker stop dezzlr-local-db`. Restart it with `docker start dezzlr-local-db`. The Homebrew [database helper](scripts/dev-db.sh) uses the same default port. Run only one database there.

## Verify changes

```sh
npm run build
npm run typecheck
npm run test:unit
bash scripts/test-mysql.sh npm run test:integration -w @dezzlr/api --
npm run test:coverage
npm run test:e2e
```

The build covers shared contracts, API and three sites. Type checking includes mobile. The last three commands each use disposable Docker MySQL. **Bare integration tests truncate tables** in the configured test database. Browser checks need Chrome or `CHROME_PATH` and free ports 5173–5175. See [test scope](docs/review/HISTORY.md#phase-5).

Run `npm run check:dependencies` to catch undeclared imports and `npm run check:links` after staging new documentation. It checks repository links, Markdown headings and source line ranges against tracked files. See [review history](docs/review/HISTORY.md) for earlier environments and [the cleanup review](docs/review/FINDINGS.md#workspace-cleanup) for the unused-code scan.

## What the benchmark shows

[Local Apple M2, Docker Desktop, staging configuration, simulated Razorpay and console SMS](BENCHMARKS.md). With 50 search clients, store discovery p95 fell from 153.8 to 119.3 ms while p99 rose from 282.2 to 407.8 ms. In the final hot-stock burst, 200 buyers competed for 25 units. Exactly 25 succeeded and 175 got expected conflicts. The waves ran sequentially and excluded public TLS and real providers. Sustained capacity on the intended VM is unknown.

A [later cleanup comparison](BENCHMARKS.md#phase-8-cleanup-comparison) on local Apple M2 Docker passed normal and peak gates. Stress testing exposed search connection resets and a failed webhook with reconciliation exceptions on a repeat. See [open findings](docs/review/FINDINGS.md#workspace-cleanup).

## Design and operations

- [Architecture and six diagrams](ARCHITECTURE.md) · [Decision records](docs/ADR/) · [Interview guide and résumé claims](docs/INTERVIEW_GUIDE.md)
- [Consistency and failure handling](docs/CONSISTENCY.md) · [Security model](docs/SECURITY.md) · [Scaling triggers and limitations](docs/SCALING.md)
- [API overview](docs/API.md) · [Route inventory](docs/review/ROUTES.md) · [Schema and migrations](docs/DATABASE.md)
- [Deployment](docs/DEPLOYMENT.md) · [Monitoring and recovery](docs/OPERATIONS.md) · [Current status](docs/review/STATUS.md) · [Findings](docs/review/FINDINGS.md)
