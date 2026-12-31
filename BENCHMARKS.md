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

The [measurement record](#local-measurements) covers local Docker Desktop on an Apple M2 with 8 GiB of RAM. The Node 22 API runs in staging mode with two CPUs, a 4 GiB memory limit and 20 MySQL connections. MySQL 8.4.13 shares the Docker VM. Razorpay is simulated and SMS goes to the console.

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

Stress waves flag p95 at or above one second or unexpected errors at or above 1%. Search crosses the latency threshold at 400 clients and capture at 425. Stress latency alone does not fail the command. These signals guide [capacity testing](ARCHITECTURE.md#scaling-decisions).

## Limitations

The workload uses sequential bursts with preverified accounts. It excludes public TLS, live providers, refunds and bank transfers. It establishes neither sustained throughput nor capacity on a cloud VM. Desktop browser emulation cannot establish physical device performance.

## Local measurements

Performance engineers use these measurements to compare discovery queries and customer page loading. The [benchmark guide](BENCHMARKS.md) defines the workload and acceptance criteria.

### Environment

Apple M2, macOS arm64, 8 GiB RAM, Docker Engine 29.10.1. The Linux VM has eight CPUs and 4,106,539,008 bytes of memory. The Node 22 Alpine API has a two-CPU limit, a 4 GiB cap, one worker and 20 database connections. MySQL 8.4.13 shares the VM. This pair uses the macOS Node 26.4.0 generator through published ports, simulated Razorpay and console SMS.

### Optimisations

- **Discovery query.** Computing distance once per nearby location reduces peak database demand from 4.80 to 1.69 cores in this pair. Search p95 improves from 154 to 119 ms. The p99 increases from 282 to 408 ms.
- **Route splitting.** Loading secondary pages on demand reduces the initial encoded JavaScript by 53,691 bytes. Median time to the first visible store link falls by 275 ms.

### Browser measurements

Chrome 158.0.8127.108 uses a fresh context for each load of the built customer site. The viewport is 390 × 844. Network emulation adds 100 ms of latency and limits download and upload to 200,000 and 100,000 bytes per second respectively. Timing includes Playwright polling.

|Local build|Encoded initial JS bytes|Five cold observations in ms|Median ms|
|---|---:|---|---:|
|Before|194,703|2210, 2133, 2122, 2149, 2109|2133|
|After|141,012|1954, 1853, 1858, 1866, 1843|1858|

### Wave definitions

Each row contains one operation. Percentiles include parsing and connection setup. Req/s counts all completed attempts per second, including expected stock conflicts. Cores are CPU seconds per elapsed second for API and database. A dash marks waves below the 500 ms sampling threshold. Hot means a single contested listing. Spread distributes reservations across listings.

### Local Docker · Before · c934ba8

API image 40ab66c037f2. InnoDB reports 4241 row lock waits and 54902 cumulative ms waiting across connections.

|Level|Operation|Clients|Attempts|p50 ms|p95 ms|p99 ms|Req/s|Errors|Sold out|API/DB cores|
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
|warm|stores|5|20|23|43|43|173.2|0|0|—|
|normal|stores|10|300|24|44|51|357.3|0|0|1.57/3.42|
|normal|hot|10|10|64|67|67|146.5|0|5|—|
|normal|spread|10|10|23|23|23|415.2|0|0|—|
|normal|checkout|15|15|33|37|37|399|0|0|—|
|normal|webhook|15|15|61|90|90|160|0|0|—|
|normal|qr|15|15|32|46|46|322.3|0|0|—|
|normal|collect|15|15|52|68|68|219.1|0|0|—|
|peak|stores|50|1000|100|154|282|458.4|0|0|1.41/4.8|
|peak|hot|200|200|242|279|281|696.3|0|175|—|
|peak|spread|200|200|196|264|265|735.2|0|0|—|
|peak|checkout|225|225|182|249|251|865.8|0|0|—|
|peak|webhook|225|225|417|448|458|474.9|0|0|—|
|peak|qr|225|225|144|182|183|1194|0|0|—|
|peak|collect|225|225|214|310|322|679|0|0|—|
|stress400|stores|400|800|732|905|965|491.9|0|0|1.48/4.82|
|stress400|hot|400|400|306|384|389|983|0|375|—|
|stress400|spread|400|400|358|496|504|772.6|0|0|1.14/0.96|
|stress400|checkout|425|425|348|472|493|838.7|0|0|1.32/0.89|
|stress400|webhook|425|425|826|860|863|484.7|0|0|0.96/1.2|
|stress400|qr|425|425|441|492|497|829.4|0|0|1.63/0.87|
|stress400|collect|425|425|376|536|544|762|0|0|1.2/1.11|
|stress800|stores|800|800|959|1555|1629|482|0|0|1.34/4.97|
|stress800|hot|800|800|525|654|664|1140.7|0|775|1.13/0.65|
|stress800|spread|800|800|625|914|943|817|0|0|1.41/0.94|
|stress800|checkout|825|825|707|973|990|799.8|0|0|1.08/0.84|
|stress800|webhook|825|825|2105|2163|2174|367.3|0|0|1.11/1.16|
|stress800|qr|825|825|851|962|972|828.7|0|0|1.31/0.69|
|stress800|collect|825|825|868|1183|1205|662.1|0|0|1.3/0.94|
|stress1000|stores|1000|1000|1395|2277|2338|420|0|0|1.31/4.67|
|stress1000|hot|1000|1000|1037|1218|1233|779|0|975|1.17/0.46|
|stress1000|spread|1000|1000|1180|1631|1662|584.4|1|0|1.18/0.73|
|stress1000|checkout|1024|1024|1839|2449|2488|402.7|0|0|1.17/0.89|
|stress1000|webhook|1024|1024|2915|3141|3150|317.7|0|0|1.01/1.35|
|stress1000|qr|1024|1024|1003|1149|1158|852.3|0|0|1.36/0.53|
|stress1000|collect|1024|1024|1154|1600|1637|607.9|0|0|1.19/1.06|

Cumulative collected orders and processed events match at 15, 240, 665, 1490, 2514 across the five levels. Zero stock or ledger mismatches.

### Local Docker · After · efa3559

API image 07ead17d1cf5. InnoDB reports 4312 row lock waits and 71714 cumulative ms waiting across connections.

|Level|Operation|Clients|Attempts|p50 ms|p95 ms|p99 ms|Req/s|Errors|Sold out|API/DB cores|
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
|warm|stores|5|20|25|39|39|167.1|0|0|—|
|normal|stores|10|300|16|28|43|576.8|0|0|1.79/1.54|
|normal|hot|10|10|71|74|74|132.3|0|5|—|
|normal|spread|10|10|38|40|40|247.4|0|0|—|
|normal|checkout|15|15|105|123|123|120.3|0|0|—|
|normal|webhook|15|15|56|88|88|158.9|0|0|—|
|normal|qr|15|15|91|107|107|137.2|0|0|—|
|normal|collect|15|15|316|359|359|41.3|0|0|—|
|peak|stores|50|1000|67|119|408|627.1|0|0|1.66/1.69|
|peak|hot|200|200|299|345|347|562|0|175|—|
|peak|spread|200|200|199|284|286|684.7|0|0|—|
|peak|checkout|225|225|250|345|348|629.4|0|0|—|
|peak|webhook|225|225|497|518|528|413.6|0|0|1.03/1.05|
|peak|qr|225|225|155|186|188|1166.6|0|0|—|
|peak|collect|225|225|316|457|476|451.9|0|0|—|
|stress400|stores|400|800|526|1261|1379|563.3|0|0|1.63/1.68|
|stress400|hot|400|400|347|429|433|896.1|0|375|—|
|stress400|spread|400|400|408|561|567|672.2|0|0|1.13/0.82|
|stress400|checkout|425|425|500|644|651|639.3|0|0|1.3/0.99|
|stress400|webhook|425|425|1074|1171|1180|354.4|0|0|1.12/1.13|
|stress400|qr|425|425|323|382|386|1068.9|0|0|—|
|stress400|collect|425|425|488|678|698|593.4|0|0|1.45/1.16|
|stress800|stores|800|800|664|1047|1082|719.6|0|0|1.62/1.7|
|stress800|hot|800|800|785|923|935|790.1|0|775|1.36/0.67|
|stress800|spread|800|800|869|2224|2422|323.9|0|0|1.09/0.86|
|stress800|checkout|825|825|1127|1452|1484|525.9|0|0|1.18/0.96|
|stress800|webhook|825|825|4209|4350|4361|187|0|0|1.19/1.32|
|stress800|qr|825|825|933|1040|1058|754.3|0|0|1.22/0.58|
|stress800|collect|825|825|1304|1977|2100|384.1|0|0|1.12/0.9|
|stress1000|stores|1000|1000|2456|2972|3029|307.3|0|0|1.51/1.12|
|stress1000|hot|1000|1000|1021|1194|1209|795.9|0|975|1.15/0.46|
|stress1000|spread|1000|1000|1381|1775|1804|538.4|0|0|1.19/0.74|
|stress1000|checkout|1025|1025|1336|1637|1664|594|0|0|1.22/0.69|
|stress1000|webhook|1025|1025|2344|2504|2520|395.2|0|0|1.16/1.32|
|stress1000|qr|1025|1025|978|1112|1124|877.1|0|0|1.24/0.52|
|stress1000|collect|1025|1025|1220|1656|1697|587.2|0|0|1.27/0.97|

Cumulative collected orders and processed events match at 15, 240, 665, 1490, 2515 across the five levels. Zero stock or ledger mismatches.

### Limitations

Each revision has one measurement. The baseline spread wave at 1,000 clients includes one unexpected failure. These samples do not establish a sustained rate. Browser timing excludes physical devices.

## Mumbai measurements

This exercise measures the [private staging configuration](docs/DEPLOYMENT.md#private-staging) for a small pilot. The owner approved one temporary host, synthetic orders, simulated payment and SMS delivery, load tests and cleanup. The measurements apply only to this revision.

### Release and machine

App revision `50eb0c9` was built on an ARM64 Mac from a clean export. Staging Compose, the secret initializer and HTTPS probes were supplied separately. The VM verified the archive checksums before loading. Linux ARM64 image IDs matched the builder.

| Image | SHA-256 |
|---|---|
| API | `0ad97f2e58cce113dfcdc83b3f2b31f6e2aa5afaa7cb0675a9776a54ef4416bb` |
| Web | `8493d784db66248dc1b2dd73165935773bf6400edec8cff1fbbac86b98356f8b` |
| MySQL 8.4 | `2eefa37102820b382a2655dd5f0d3c237dc9e7101881cf8606f0552b134676ac` |

One Mumbai EC2 `t4g.small` ran Ubuntu 24.04, two vCPUs, 1,834 MiB usable memory, no swap and a 30 GiB encrypted gp3 root disk. MySQL used a 256 MiB buffer pool with a 60-connection limit. The API used 12 pool slots with the job worker enabled. CloudWatch showed about 19 CPU credits at 20:40 UTC before application startup.

### Isolation and smoke tests

The app and database shared an internal Docker network. Caddy published HTTPS on host loopback only. SSH initially allowed one operator IPv4 address. After that address changed the owner approved opening only TCP 22 to IPv4 for the test. SSH required a key. The host key matched the AWS console log. The guest had a shutdown timer for 4 January 2027 at 23:30 IST and termination on guest shutdown.

All 24 migrations and authenticated readiness passed. A synthetic customer registration verified secure cookie attributes, origin handling, request ID and proxy address. The three portals served their bundles and API configuration. The API origin hid readiness and metrics. The Mac verified all four HTTPS names through SSH with the staging CA. Individual fresh configuration requests took 151–170 ms including setup. No paid provider, public DNS, SMS, push or email delivery was used.

### Interpreting the load

The private driver adapted the [repository benchmark](apps/api/test/benchmarks/run.mjs) and [seed](apps/api/test/benchmarks/seed.mjs). A separate temporary Node client ran on the same VM to keep signing keys on the host. It shared CPU and RAM with the app and sent requests directly over Docker with distinct synthetic client addresses. Rate limits stayed enabled. Server timings include client work and response parsing but exclude Caddy, phone rendering, mobile networks and payment provider delays.

The fixture contains 5,000 synthetic customers and 300 listings. Start with five active shops, ₹300 per order and 15 reservations per IST day. After checking the 16th attempt, activate all 20 synthetic shops and raise the daily limit to 5,000 only in the disposable database. Retain prior orders for cumulative reconciliation. Use a new customer on each purchase.

Each shopper searches every five seconds. Stagger the 10, 30 and 50 shopper starts. Three merchants poll their profiles every 20 seconds and one administrator checks SMS usage each minute. Run one, three and five full purchases per minute respectively. The separate 100-shopper burst synchronizes searches every five seconds. For comparison, a 30-person group searching once every five seconds generates six searches a second. A single listing announcement could synchronize many more attempts than that average.

The driver stops on unexpected responses, ledger differences, webhook p95 at or above one second per checkout batch, sustained low memory, a failed readiness check or unhealthy jobs. Checkpoints count failed or dead-letter jobs and pending or processing jobs more than a minute overdue. Host CPU and available memory are sampled every second.

### Measured results

The 15-minute baseline averaged 3.4% active CPU with 677 MiB minimum available. The load ran from 02:29 to 04:00 IST. All three paced stages met their server-side latency and resource thresholds. See the [per-operation measurements](docs/benchmarks/mumbai-2026-12-29.csv) for all 55 results. Percentiles below are milliseconds. CPU is the average active fraction of both vCPUs from Linux counters. Memory is the lowest sampled host MemAvailable.

| Active shoppers | Duration | Searches | Search p50 / p95 / p99 | Purchases | Webhook p95 | CPU | Available MiB |
|---|---:|---:|---:|---:|---:|---:|---:|
| 10 | 30 min | 3,600 | 10 / 14.1 / 23.1 | 30 | 40.0 | 5.9% | 661 |
| 30 | 30 min | 10,800 | 9.4 / 12.9 / 23.9 | 90 | 89.4 | 8.7% | 645 |
| 50 | 30 min | 18,000 | 9.4 / 12.7 / 22.6 | 150 | 179.3 | 11.2% | 608 |
| 100 synchronized | 60 s | 1,200 | 420.7 / 653.3 / 693.3 | 5 | 93.8 | 18.5% | 575 |

The burst changed two variables at once, shopper count and synchronization. A single burst cannot establish maximum capacity. For a promotion or a coordinated bakery drop, allow for queueing. Measure a synchronized 30-person wave through the intended public path before setting a customer latency target.

| Checkout step, p95 ms | 30 active, groups of 3 | 50 active, groups of 5 | 50 simultaneous distributed purchases |
|---|---:|---:|---:|
| Reserve | 64.8 | 76.8 | 578.8 |
| Initiate payment | 38.4 | 67.3 | 354.5 |
| Signed callback | 89.4 | 179.3 | 596.6 |
| Retrieve ticket | 43.6 | 56.7 | 232.0 |
| Collect | 99.1 | 122.2 | 409.8 |

Separately, the Mac sent one synchronized HTTPS search wave each at 10, 30 and 50 through Caddy over one SSH connection. All 90 responses contained shops. Search p95 was 258, 410 and 566 ms respectively. The 30 and 50 waves exceeded 300 ms on this path. They reused 10 and 30 existing TLS connections respectively. These samples include new connection setup, network and tunnel overhead. They cannot predict public mobile latency.

### Transaction integrity

- 36,285 measured API calls in the internal workload, zero unexpected errors. Registration, readiness, SQL checks and Mac requests were counted separately.
- Pilot hold 15 succeeded. Attempt 16 returned the expected daily limit conflict. Replaying the signed capture was deduplicated and a second pickup was refused. Both replay checks also passed on a contested order.
- In a separate race, 50 buyers requested five units at once. Five succeeded and 45 received expected inventory conflicts. Reservation p95 was 322.9 ms. A further 50 purchases across different listings all completed.
- All 345 collected orders matched 345 processed callbacks. Audits compared captured amounts, fees, merchant payables, collected quantities, remaining inventory and reservations. Zero accounting or inventory discrepancies. No unhealthy jobs at checkpoints. MySQL reached 14 connections out of 60, with 300 row lock waits totaling 7.241 seconds through the workload.

The 25–30 estimate is a capacity scenario. A five-minute average visit and six new visitors per minute would yield roughly 30 active sessions. Validate this with actual session duration and per-minute arrivals during listing releases. The default daily admission limit still caps committed holds at 15 across all shops, even if stock is released later.

### Recovery and remaining checks

At 04:02 IST the API restarted and returned to healthy in 11 seconds. Before and after counts matched for all 345 orders, captured payments, processed events, payables and collected units, with zero reserved units. Both public and private file markers survived. The HTTPS suite passed again. There were zero unplanned container restarts and zero kernel OOM kills. The disk had 24 GiB free. The CloudWatch credit balance graph reached about 41 credits during the last hour.

This check covered one API restart. The [launch plan](docs/LAUNCH_PLAN.md#phase-5--staging-validation-in-progress) records the subsequent read soak, rollback, replacement-host recovery and independent latency sample. The [public acceptance checklist](docs/LAUNCH_PLAN.md#acceptance-tests) still applies. Real gateway, SMS and customer-facing access need separate owner approval. Keep production selection open.

### Cleanup and estimated cost

The test ended at approximately 04:03 IST after about 2 hours and 42 minutes of instance time. The staging volumes were removed and the temporary SSH key was deleted. AWS showed the instance as terminated, zero running instances, zero volumes, zero snapshots, zero Elastic IPs and zero key pairs in Mumbai.

After owner confirmation, the operator verified zero network interfaces in Mumbai and deleted the dedicated staging security group, including its temporary SSH rule. The refreshed list showed only the default security group. The AWS dashboard showed $100 remaining and $0.00 for the current month immediately after teardown. This reading can precede usage posting.

Using the [planning rates](#hosting-budget) and 730 hours per month, the disk and IPv4 estimate is about $0.024. Compute adds about $0.030 if fully charged. Allow roughly $0.06 before tax and any other metered usage. The final bill and application of trial hours or account credits are unconfirmed.

## Hosting budget

For a 730-hour month with the rates below, one running small host with 30 GiB of gp3 and one IPv4 address costs about $14.56, even with reservations paused. Allow $5 more for supporting services and verify actual metering. A stopped instance with disk and reserved IPv4 costs about $6.39 before backups, monitoring and other retained services. The [instance lifecycle](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-instance-lifecycle.html) explains which charges continue. Keep the host running whenever orders, refunds or recovery jobs remain outstanding.

Plan at list prices and verify actual billing. An idle running host still incurs compute charges. A stopped host retains its disks and any reserved IPv4 address.

### January to March 2027 illustration

UTC billing months of 744, 672 and 744 hours. Each running EC2 host has 30 GiB gp3 and one public IPv4 address. Temporary staging uses 40 hours per month with disk and address released between test windows. The figures below are before applying account credits, taxes, backups, DNS, monitoring, chargeable transfer, domains and external services. Round only the final amounts.

| Infrastructure for three months | Shared offer applies | List price |
|---|---:|---:|
| One small, production only | $19.01 | $43.20 |
| One small plus temporary small | $20.83 | $45.60 |
| Two smalls always running | $61.20 | $86.40 |
| One medium plus temporary small | $68.45 | $69.79 |
| Lightsail 2 GB or 4 GB IPv4, production only | $36 or $72 | $36 or $72 |

The [EC2 FAQ](https://aws.amazon.com/ec2/faqs/) lists Mumbai through December 2027 with a single 750-hour monthly pool across eligible small instances. That leaves six hours in a 31-day month and 78 in February 2027. Confirm the zero-rate line item on the bill. The [Free account rules](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/free-tier-plans.html) restrict promotions and suspend access at expiry or exhaustion. Budget at list price until verified.

Use [Mumbai rates](https://aws-pricing.com/ap-south-1.html) of $0.0112 per small hour, $0.0224 per medium hour and $0.0912 per GiB-month gp3. Add [IPv4](https://aws.amazon.com/vpc/pricing/) at $0.005/hour. A $5/month operating allowance adds $15, giving a conservative $60.60 target for the recommended pair. This allowance is a budget target. Verify actual S3 storage and request counts, retention, monitoring and traffic during rehearsal. Review spending weekly and investigate a projected total above $75.
