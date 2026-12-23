# Dezzlr

This guide introduces developers to the marketplace, local setup, test commands and system references.

Dezzlr is a pickup-only marketplace for surplus food in Lakhimpur. A verified shop lists portions, prices, dietary information and pickup windows. Customers browse nearby shops, reserve stock and prepay for food, the platform fee and any fee tax. Counter staff inspect a QR ticket or pickup code and confirm handover. Admins verify merchants, resolve disputes and record payouts.

Customers can release an unpaid hold. **No cancellation after payment.** If the shop cannot fulfil a paid order, the full charge is refundable. A missed pickup after grace earns the merchant the food price, subject to the payout hold and disputes. See [settlement policy](docs/PRICING_AND_SETTLEMENT.md).

**Paid pilot on hold.** See the [Phase 9 decision](docs/review/STATUS.md), [owner checklist](docs/PILOT.md), [staging tests](docs/STAGING_TESTS.md) and [launch-day sheet](docs/LAUNCH_DAY.md).

## Run locally

The local stack uses Node 22, npm workspaces and Docker. A dedicated MySQL instance listens on port 3307. The development environment uses simulated Razorpay, console SMS and disabled push delivery. Existing environment files take precedence over the template.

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

Each process runs in a separate terminal at the repository root. The API reads the local environment file. Set PUSH_DELIVERY_ENABLED=false in the API terminal too, since the template enables push. Separate browser profiles keep the [test accounts](DEV_ACCOUNTS.md) independent.

```sh
npm run dev:api
npm run dev:customer-web
npm run dev:merchant
npm run dev:admin
npm run dev:customer-mobile
```

The [customer site](http://localhost:5173), [merchant portal](http://localhost:5174) and [admin console](http://localhost:5175) proxy requests to port 3001. The [mobile guide](docs/MOBILE_BUILD.md) covers device networking. The [walkthrough](MANUAL_TESTING.md) follows a sale from listing to handover and refund.

## Verify changes

Run the registry audit after a fresh `npm ci`. An offline install alone cannot check for newly published advisories. The [CI workflow](.github/workflows/ci.yml) lists the full release checks, including exports, restore and benchmark.

```sh
npm audit --omit=dev --audit-level=high
npm run lint
npm run check:dependencies
npm run check:links
npm run build
npm run typecheck
npm run test:unit
bash scripts/test-mysql.sh npm run test:integration
npm run test:coverage
npm run test:e2e
```

The build covers shared contracts, the API and three sites. Type checking includes Expo. The database wrapper creates a disposable schema. Bare integration tests truncate their configured database. Browser checks require Chrome and ports 5173–5175.

## Developer reference

- [Architecture](ARCHITECTURE.md), [decisions](docs/ADR/), [API](docs/API.md) and [database](docs/DATABASE.md)
- [Pricing](docs/PRICING_AND_SETTLEMENT.md), [transaction boundaries and identifier allocation](docs/CONSISTENCY.md) and [security](docs/SECURITY.md)
- [Benchmarks](BENCHMARKS.md), [capacity triggers](docs/SCALING.md), [deployment](docs/DEPLOYMENT.md) and [operations](docs/OPERATIONS.md)
- [Release requirements](docs/STORE_SUBMISSION.md), [compliance](docs/REGULATORY_COMPLIANCE.md), [interview guide](docs/INTERVIEW_GUIDE.md) and [hardening log](docs/review/HISTORY.md)

## Limitations

The single-host deployment shares a failure domain. Local simulations exclude provider latency and bank execution.
