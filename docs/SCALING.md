# Scaling path and known limitations

Operators use these thresholds to choose between query tuning, vertical scaling, worker isolation and database migration.

The [pilot topology](../ARCHITECTURE.md#containers) shares one VM across the proxy, API, worker, database and uploads. The [local Docker workload](../BENCHMARKS.md) establishes a repeatable comparison. A sizing decision also requires sustained traffic on representative infrastructure.

## When to change the system

The following are **proposed decision triggers**, separate from measured results. Repeat the [isolated workload](../BENCHMARKS.md#running-the-benchmark) on representative hardware and add sustained mixed traffic before sizing. Compare the same dataset, build settings and percentiles after each change.

| Trigger | First action | Escalation if it persists |
|---|---|---|
| Any stock or ledger mismatch | Stop the run and trace affected order, event, attempt and payable IDs. | Correct the invariant before increasing concurrency. Keep authoritative writes on MySQL. |
| Discovery p95 at least 300 ms at 50 clients, or unexpected errors at least 1% in a normal or peak wave | Check plans, join cardinality, CPU, pool waits and p99. Separate the load generator from the host. | Tune indexes or increase host resources. Consider caching public catalogue data only if repeated reads dominate. Recheck availability under lock. |
| Repeated p95 of at least one second for signed events or a growing queue of overdue jobs | Trace receipt, settlement and lock times separately. Check lease recovery and the age of pending work. | Isolate worker resources if jobs starve HTTP. Consider asynchronous acknowledgement only after durable receipt and replay are proven. |
| API saturation persists with database headroom | Profile the process and size the host first. | Before adding replicas, coordinate rate limits and worker schedules, share uploads and bound total database connections. Introduce Redis only for a demonstrated coordination or load need. |
| Database pressure, disk or recovery trigger | Apply the [operations thresholds](OPERATIONS.md#when-to-move-mysql). Examples include database-driven CPU above 75% or available memory below 15% for 15 minutes on three peak days in a week after tuning. | Plan managed MySQL with tested TLS, recovery and rollback. An unrecoverable log gap or a failover requirement also triggers planning independently of traffic. |

## Limitations

- A host failure affects all local services. Remote recovery, scheduled backup delivery, external alerts and actual restoration time remain unverified. A partially applied SQL file may require manual repair before resuming migrations.
- Gateway creation can hold a database lock. Hot inventory serializes writers. The [payment sweep](CONSISTENCY.md#lost-messages-and-retries) has a bounded window. External sends may repeat. Bank transfers are manual.
- The web basket supports multiple items. Expo supports one listing with quantity. Native device behavior, live payments, SMS and push delivery remain unverified. The customer page measurement excludes merchant and admin bundles.
- Domain, mailbox and live integration checks remain deployment prerequisites. The [security model](SECURITY.md) covers trust boundaries.
