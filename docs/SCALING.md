# Scaling path and known limitations

Start with the [single-host design](../ARCHITECTURE.md#containers). The planned Mumbai Lightsail configuration puts Caddy, the API with its worker, MySQL and upload volumes on one VM. A smaller staging host can exercise deployment mechanics. It cannot establish capacity for another machine.

## What was measured

All rows come from [BENCHMARKS.md](../BENCHMARKS.md). **Local Apple M2, Docker Desktop, Node 22 production image in staging mode, MySQL 8.4.13, simulated Razorpay and console SMS.** The generator shares the Mac. No external network, Caddy, TLS, OTP or live gateway latency. The API has a two-vCPU cap while MySQL can use all Docker VM CPUs.

| Local Docker workload | Observation | Interpretation |
|---|---|---|
| Store discovery, 50 clients | Before and after the query change, p95 went from 153.8 to 119.3 ms and p99 from 282.2 to 407.8 ms. | Computing distance per nearby location improved p95 in this pair. Investigate the slower tail. |
| Final hot-stock burst, 200 buyers | 25 successes and 175 expected conflicts for 25 units. All 200 separate spread requests succeeded. | Distinguish expected sold-out responses from unexpected errors. |
| Final stress bursts | Discovery p95 reached 1,260.5 ms at 400 clients. Signed capture p95 reached 1,170.8 ms at 425 deliveries and 4,350.3 ms at 825. | These are latency warnings. There was no measured crash point. |
| Final cumulative run | 2,515 collections with zero observed stock or ledger mismatches. | The checks cover seeded sales through collection. Refunds and bank transfers were outside this workload. |

The baseline distributed burst at 1,000 buyers on the same local Docker setup included one unexplained HTTP 500. The order-number collision retry addresses a separately reproduced defect. Its effect on that isolated error is unknown.

The table above describes Phase 7. A [later local Docker comparison](../BENCHMARKS.md#phase-8-cleanup-comparison) on the same Apple M2 found 35 search connection resets at 800 clients. A repeat had a webhook HTTP 500 and failed final reconciliation. See [findings 65 and 66](review/FINDINGS.md#workspace-cleanup). The trigger for investigating discrepancies below now applies.

## When to change the system

The following are **proposed decision triggers**, separate from measured results. Repeat the [isolated workload](../BENCHMARKS.md#repeat-on-an-isolated-staging-vm) on representative hardware and add sustained mixed traffic before sizing. Compare the same dataset, build settings and percentiles after each change.

| Trigger | First action | Escalation if it persists |
|---|---|---|
| Any stock or ledger mismatch | Stop the run and trace affected order, event, attempt and payable IDs. | Correct the invariant before increasing concurrency. Keep authoritative writes on MySQL. |
| Discovery p95 at least 300 ms at 50 clients, or unexpected errors at least 1% in a normal or peak wave | Check plans, join cardinality, CPU, pool waits and p99. Separate the load generator from the host. | Tune indexes or increase host resources. Consider caching public catalogue data only if repeated reads dominate. Recheck availability under lock. |
| Repeated p95 of at least one second for signed events or a growing queue of overdue jobs | Trace receipt, settlement and lock times separately. Check lease recovery and the age of pending work. | Isolate worker resources if jobs starve HTTP. Consider asynchronous acknowledgement only after durable receipt and replay are proven. |
| API saturation persists with database headroom | Profile the process and size the host first. | Before adding replicas, coordinate rate limits and worker schedules, share uploads and bound total database connections. Introduce Redis only for a demonstrated coordination or load need. |
| Database pressure, disk or recovery trigger | Apply the [operations thresholds](OPERATIONS.md#when-to-move-mysql). Examples include database-driven CPU above 75% or available memory below 15% for 15 minutes on three peak days in a week after tuning. | Plan managed MySQL with tested TLS, recovery and rollback. An unrecoverable log gap or a failover requirement also triggers review independently of traffic. |

## Known limitations

- A host failure affects all local services. Remote recovery, scheduled backup delivery, external alerts and actual restoration time remain unverified. A partially applied SQL file may require manual repair before resuming migrations.
- Gateway creation can hold a database lock. Hot inventory serializes writers. The [payment sweep](CONSISTENCY.md#lost-messages-and-retries) has a bounded window. External sends may repeat. Bank transfers are manual.
- The web basket supports multiple items. Expo reviews one listing with quantity. Native device behavior, live payments, SMS and push delivery remain unverified. The customer page measurement excludes merchant and admin bundles.
- [Security review gaps](SECURITY.md), domain and mailbox setup, dependency overrides and other unresolved issues remain in the [findings register](review/FINDINGS.md).
