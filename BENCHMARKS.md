# Benchmark guide

Developers and capacity planners use this guide to run the marketplace workload, interpret latency and verify stock and payment consistency under contention.

## Running the benchmark

The runner requires Bash, OpenSSL, Node, npm, Docker Compose and Linux cgroup v2. An isolated Docker host keeps the workload away from customer data. The repository root is the working directory.

```sh
npm ci
npm run test:bench
```

The optional browser measurement requires Chrome and a built customer site. The last command checks the initial JavaScript budget separately.

```sh
npm run build -w @dezzlr/customer-web
BENCH_PAGE=1 npm run test:bench
node --test apps/api/test/benchmarks/bundle.test.mjs
```

The [runner](apps/api/test/benchmarks/run.sh) creates a disposable Compose project and migrates an empty MySQL database. A separate Node container sends traffic directly to the API on the Docker network. Warm-up checks the peer address. Chrome and CPU sampling run on the host. The exit handler removes the test stack and volumes.

## Environment

The [measurement record](docs/benchmarks/results-2026-12-20.md) covers local Docker Desktop on an Apple M2 with 8 GiB of RAM. The Node 22 API runs in staging mode with two CPUs, a 4 GiB memory limit and 20 MySQL connections. MySQL 8.4.13 shares the Docker VM. Razorpay is simulated and SMS goes to the console.

The recorded pair uses a macOS generator through published ports. Direct Docker traffic has a different network path. Comparisons require matching generator, resource limits and hardware.

## Workload

The [seed](apps/api/test/benchmarks/seed.mjs) creates 20 shops, 300 listings and 5,000 customers. After warm-up, the [driver](apps/api/test/benchmarks/run.mjs) runs normal, peak and three stress levels in sequence.

Each level starts with nearby store searches. Buyers then compete for one listing or reserve across other listings. Successful reservations proceed through checkout, a signed capture webhook, ticket retrieval and collection. Each operation finishes before the next begins.

The audit compares orders, quantities, processed events, capture amounts and merchant payables after every level. Wrong winner counts and reconciliation discrepancies fail the run. Expected sold-out conflicts count separately. Other errors include invalid responses and 30-second timeouts.

## Key results

Local Apple M2 Docker, simulated payments, revision `efa3559`. Percentiles include response parsing. The p95 and p99 columns show the 95th and 99th percentiles rounded to whole milliseconds.

| Operation | Clients | Attempts | p95 ms | p99 ms | Requests/s | Unexpected errors | Sold out |
|---|---:|---:|---:|---:|---:|---:|---:|
| Peak discovery | 50 | 1,000 | 119 | 408 | 627.1 | 0 | 0 |
| Peak contested stock | 200 | 200 | 345 | 347 | 562 | 0 | 175 |
| Peak distributed stock | 200 | 200 | 284 | 286 | 684.7 | 0 | 0 |
| Peak capture | 225 | 225 | 518 | 528 | 413.6 | 0 | 0 |
| Stress discovery | 400 | 800 | 1,261 | 1,379 | 563.3 | 0 | 0 |
| Stress capture | 825 | 825 | 4,350 | 4,361 | 187 | 0 | 0 |

## Capacity interpretation

Normal and peak waves meet the thresholds of less than 1% unexpected errors per wave and peak search p95 under 300 ms. Exactly 25 buyers secure the 25 contested units. The cumulative audit matches 2,515 collections with processed events and reports zero stock or ledger discrepancies.

Stress waves flag p95 at or above one second or unexpected errors at or above 1%. Search crosses the latency threshold at 400 clients and capture at 425. Stress latency alone does not fail the command. These signals guide [capacity testing](docs/SCALING.md).

## Limitations

The workload uses sequential bursts with preverified accounts. It excludes public TLS, live providers, refunds and bank transfers. It establishes neither sustained throughput nor capacity on a cloud VM. Desktop browser emulation cannot establish physical device performance.
