# Dezzlr

Dezzlr is a pickup-only marketplace for surplus food in Lakhimpur. A verified shop lists portions, prices, dietary information and pickup windows. Customers browse nearby shops, reserve stock and prepay for food, the platform fee and any fee tax. Counter staff inspect a QR ticket or pickup code and confirm handover. Admins verify merchants, resolve disputes and record payouts.

Customers can release an unpaid hold. **No cancellation after payment.** If the shop cannot fulfil a paid order, the full charge is refundable. A missed pickup after grace earns the merchant the food price, subject to the payout hold and disputes. See [settlement policy](docs/DATABASE.md#pricing-and-settlement).

**Pilot status — closed to real orders.** Review the [launch plan](docs/LAUNCH_PLAN.md), [acceptance tests](docs/LAUNCH_PLAN.md#acceptance-tests) and [shift checklist](docs/LAUNCH_PLAN.md#first-paid-evening).

## Run locally

These instructions are for authorized developers. See the [license](#license) for usage restrictions.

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

Each process runs in a separate terminal at the repository root. The API reads the local environment file. Set PUSH_DELIVERY_ENABLED=false in the API terminal too, since the template enables push. Separate browser profiles keep the [test accounts](#development-fixtures) independent.

```sh
npm run dev:api
npm run dev:customer-web
npm run dev:merchant
npm run dev:admin
npm run dev:customer-mobile
```

The [customer site](http://localhost:5173), [merchant portal](http://localhost:5174) and [admin console](http://localhost:5175) proxy requests to port 3001. The [mobile guide](docs/DEPLOYMENT.md#customer-mobile-builds) covers device networking. The [walkthrough](#local-walkthrough) follows a sale from listing to handover and refund.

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

- [Architecture](ARCHITECTURE.md), [decisions](docs/ADR), [API](docs/API.md) and [database](docs/DATABASE.md)
- [Pricing](docs/DATABASE.md#pricing-and-settlement), [transaction boundaries and identifier allocation](ARCHITECTURE.md#consistency-and-failure-handling) and [security](docs/SECURITY.md)
- [Benchmarks](BENCHMARKS.md), [capacity triggers](ARCHITECTURE.md#scaling-decisions), [deployment](docs/DEPLOYMENT.md) and [operations](docs/OPERATIONS.md)
- [Release requirements](docs/LAUNCH_PLAN.md#store-submission), [compliance](docs/LAUNCH_PLAN.md#launch-controls) and [release gates](docs/LAUNCH_PLAN.md#release-gates)

## Limitations

The single-host deployment shares a failure domain. Local simulations exclude provider latency and bank execution.

## Development fixtures

Use a disposable database and the addresses in the [seed script](apps/api/src/database/seed.ts). The admin, customer and merchant groups use separate local fixture passwords defined next to the seed hashes. Staff share the merchant fixture. Never seed a hosted database or reuse these values. The browser suite generates a fresh password for every run.

Use separate profiles for the customer, shop and administrator. Verify that the seed completed and the intended development database is selected before trying a reset. A reset destroys its target schema.

## Local walkthrough

Developers and testers use this walkthrough to verify a local sale, pickup and refund.

The [local setup](#run-locally) uses a disposable database, simulated payments and console SMS. Each role uses a separate browser profile with a [fixture account](#development-fixtures).

1. A verified shop publishes a listing with a current pickup window and assigns a staff member to its location.
2. A customer filters by diet and checks portion, allergen, quantity, fee and total. A new account completes phone verification before reservation.
3. The customer releases an unpaid hold. The quantity becomes available again. A second reservation supports a simulated decline and retry before expiry.
4. Successful payment displays a QR ticket and code. The customer cannot cancel. Staff inspect the ticket and confirm handover. A second attempt using the code fails. The merchant sees one payable.
5. The customer reports wrong food within the dispute window. An administrator resolves the case for the customer. The full charge returns and the payable becomes void or receives an adjustment.
6. On a separate confirmed order, the merchant cancels before handover. Collection fails and a full refund enters processing.

The [failure guide](ARCHITECTURE.md#consistency-and-failure-handling) describes pending orders and interrupted payments.

## License

**Proprietary · All rights reserved.** Copyright © 2026 Nayaab Zameer.

Use of Dezzlr’s original code, designs and documentation requires prior written permission, subject to the exceptions in the [proprietary license](LICENSE). Third-party materials retain their own licenses, including [Expo’s MIT license](apps/customer-mobile/LICENSE).
