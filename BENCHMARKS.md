# Phase 7 · Dezzlr load test

**Local Docker Desktop, 20 December 2026.** The Phase 7 observations came from one Apple M2 Mac. See the [separate cleanup comparison](#phase-8-cleanup-comparison) for the December 20–21 reruns. No staging, Lightsail, public network or live provider results. The earlier benchmark is retired.

## Repeat on an isolated staging VM

Use a clean checkout with Bash, OpenSSL, Node with fetch (local run used 26.4.0), npm, Docker Engine with Compose v2-compatible commands and Linux cgroup v2. Run on the Docker host with enough free memory and file descriptors. Check the active Docker context. Reserve the VM for the test. The generator, MySQL and API share the host. The planned smaller staging VM cannot validate the full pilot memory budget.

```bash
npm ci
ulimit -n 8192   # if the current soft limit is lower and the hard limit allows
set -o pipefail
npm run test:bench 2>&1 | tee phase7-staging.log
```

This creates a random Compose project from [benchmark.yml](deploy/benchmark.yml), builds [the production API image](apps/api/Dockerfile), migrates a new database and exposes both services on random loopback ports. It checks Docker's CPU and memory limits and removes the project's containers and volumes on exit. No existing staging endpoint, credentials, schema or production .env are needed. After an interrupted host, identify the exact dzbench project in the log before cleaning up. Do not run beside a live service.

The recorded local pair used these commands at the repo root with dependencies already installed and Chrome available. To reproduce the old app with the new runner use revision c934ba8. For the updated app use efa3559. Build the matching web assets first. Omit BENCH_PAGE on a headless staging host without Chrome.

```bash
npm run build -w @dezzlr/customer-web
BENCH_PAGE=1 npm run test:bench
# Updated checkout only
node --test apps/api/test/benchmarks/bundle.test.mjs
```

## Environment and workload for every local result

- macOS arm64, Apple M2, 8 GiB physical RAM, Docker Engine 29.10.1, Linux VM with 8 CPUs and 4,106,539,008 bytes available. API limited to 2 vCPU and 4 GiB (4,294,967,296 bytes) by Docker. The VM itself has less RAM than that cap. MySQL 8.4.13 (image 2eefa3710282) can use all VM CPUs. The pilot VM will share its CPUs with MySQL. Treat this as a local comparison only.
- Production Node 22 Alpine runner, one Nest process, 20 database connections, worker enabled, staging configuration. [Environment checks](apps/api/src/config/env.ts) prohibit simulated Razorpay and console SMS under production. Kept those checks. No external payment or SMS latency. Preverified accounts with signed access tokens skip OTP and login. The trusted proxy receives distinct synthetic client IPs so the ordinary rate limits remain enabled. No Caddy or TLS.
- [Seed](apps/api/test/benchmarks/seed.mjs) creates 20 verified shops around Lakhimpur, one location and owner each, 300 linked products and active listings across four categories, ₹50–190 discounted prices, overlapping pickup windows and 5,000 customers. IDs vary. Quantities, geography and prices follow the same pattern each run. Starts with no historical orders. Data accumulates through the waves.
- [Driver](apps/api/test/benchmarks/run.mjs) uses host Node fetch. After warmup, normal, peak and three stress levels run in order. Store search uses a 5 km radius, varying latitude, default, price sort, bakery and maximum total filters. Closed-loop workers issue 30, 20, 2, 1 and 1 searches each, respectively. Each other row is one synchronized burst, one request per client. Rows run sequentially. This measures bursts without think time. It cannot establish sustained mixed-traffic capacity.
- Hot buyers compete for 5 units at normal and 25 units thereafter. Spread buyers reserve one unit each across 280 other listings. All winners advance together to simulated checkout initiation, signed payment.captured HTTP webhook, customer order read for QR and merchant QR collection. The downstream concurrency therefore differs from the reservation count. No hosted checkout UI, provider retries, refunds or bank payout batches in this measurement.
- After each level, reconcile cumulative order IDs and items, quantities against initial stock, available, held and collected units, event IDs and processed receipts, capture IDs and amounts, collection status and merchant payables. Recompute the rounded 5% fee with ₹5 floor and zero tax for these prices. A missing or duplicated order, unexpected winner count, stock or ledger discrepancy fails the run. No payouts are sent.
- Nearest-rank p50/p95/p99 in milliseconds include response parsing, all statuses and any connection setup. Throughput is completed attempts per wall second of that wave, including expected conflicts. Only hot 409 LISTING_UNAVAILABLE or INSUFFICIENT_INVENTORY count as sold out. Unexpected responses, invalid payloads, network errors and 30 s timeouts count as errors. Normal and peak require below 1% per row and peak discovery p95 below 300 ms. Stress identifies service degradation at p95 ≥1 s or ≥1% unexpected errors per row. This diagnostic threshold is an assumption. Stop at the fixed ceiling even if a faster machine never crosses it. Stress latency alone does not fail the command.
- Core readings are approximate API/MySQL CPU seconds per elapsed second from cgroup counters, omitted under 500 ms because Docker sampling overhead distorts short bursts. The host generator and Docker networking can also introduce delay. One before/after pair cannot establish statistical significance.

## What limited the local run

**The proposed peak gates passed.** Final store search at 50 clients had p95 119.3 ms and 627.1 requests/s. All normal and peak waves had zero unexpected failures. At 200 buyers racing for 25 units, exactly 25 succeeded and 175 received expected conflicts. All 200 distributed requests succeeded too. Every winner was collected and reconciled. Keep the gates for staging. A raw non-2xx threshold would incorrectly classify correct stock rejection as an outage.

**Discovery.** Before, the store query calculated spherical distance in both filtering and projection across a listing join. At peak MySQL consumed approximately 4.80 cores while the API used 1.41. Materializing nearby locations before joining listings brought MySQL to 1.69 cores, API to 1.66 and p95 down from 153.8 ms. Peak p99 went up from 282.2 to 407.8 ms. The improvement does not extend to all tails or to every stress wave. Measure sustained traffic on the intended host before sizing the server.

**Failure boundary.** Final discovery and signed capture webhooks first exceeded the 1 s diagnostic threshold at 400 and 425 clients respectively. All seven waves crossed it at the last level. Webhooks had the worst observed final p95 at 4,350.3 ms for 825 deliveries. The handler claims, settles and records each event synchronously (apps/api/src/modules/payments/payments.service.ts lines 675–699). Its throughput fell to 187/s there. Single-item races also serialize at the listing lock. InnoDB wait counts below cover the entire stack, so they cannot establish a sole cause for webhook or p99 delays. Left payment durability and inventory locking intact. No crash or 1% error cliff observed. The noisy high-load results give a latency boundary, not a maximum sustainable QPS.

**Reservation error.** One baseline distributed attempt at 1,000 returned HTTP 500 INTERNAL_ERROR (0.1%). Its cause was not recorded. Independently, the forced order-number collision test produced a 500 on the old insert and passed after a single targeted retry within the same transaction. Final run had no unexpected errors. Do not infer the retry fixed the isolated 500 from two samples.

### Local browser · customer discovery

Chrome 158.0.8127.108, Vite preview of the built customer site proxying to each seeded API, fresh browser context per observation, 390 × 844 viewport, 100 ms emulated latency, 200,000 B/s download and 100,000 B/s upload. Measured navigation to first visible store link, including Playwright polling. These are desktop emulation results. No device CPU throttling or field LCP. Other portals were outside this page measurement.

|Local build|Encoded initial JS bytes|Five cold observations in ms|Median ms|
|---|---:|---|---:|
|Before|194,703|2210, 2133, 2122, 2149, 2109|2133|
|After|141,012|1954, 1853, 1858, 1866, 1843|1858|

At this bandwidth the original JS alone required about 974 ms of transfer. Deferred non-discovery routes saved 53,691 bytes and median time fell 275 ms. Later navigation may pay a chunk download. The 160 KiB gzip regression budget is a local engineering check. It failed on the original build and passed after splitting.

**Run selection.** Tables use the complete baseline and the final successful rerun. An intermediate updated run produced 104.5 ms peak discovery p95, 365.9 ms p99 and a 1,861 ms browser median. While it was running I edited the shell wrapper to verify resource limits and clean up the image. That invocation reported a shell parsing error after measurements. Its containers were removed. I reran the committed wrapper end to end before using the final numbers below. Table headings identify app revisions. Baseline used the same workload before wrapper cleanup and formatting.

## Local Docker · Before · c934ba8

API image 40ab66c037f2. InnoDB recorded 4241 row lock waits and 54902 cumulative ms waiting across all sessions.

|Level|Operation|Clients|Attempts|p50 ms|p95 ms|p99 ms|Req/s|Errors|Sold out|API/DB cores|
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
|warm|stores|5|20|22.6|43|43|173.2|0|0|—|
|normal|stores|10|300|24.4|43.9|51.1|357.3|0|0|1.57/3.42|
|normal|hot|10|10|64|67.3|67.3|146.5|0|5|—|
|normal|spread|10|10|23.2|23.4|23.4|415.2|0|0|—|
|normal|checkout|15|15|33.1|36.9|36.9|399|0|0|—|
|normal|webhook|15|15|60.7|89.9|89.9|160|0|0|—|
|normal|qr|15|15|32.2|45.9|45.9|322.3|0|0|—|
|normal|collect|15|15|51.6|67.9|67.9|219.1|0|0|—|
|peak|stores|50|1000|100.3|153.8|282.2|458.4|0|0|1.41/4.8|
|peak|hot|200|200|242.2|278.8|281|696.3|0|175|—|
|peak|spread|200|200|196|263.8|264.7|735.2|0|0|—|
|peak|checkout|225|225|182.4|248.5|251.3|865.8|0|0|—|
|peak|webhook|225|225|416.5|448.2|458.4|474.9|0|0|—|
|peak|qr|225|225|144.4|181.9|183.4|1194|0|0|—|
|peak|collect|225|225|213.8|309.8|321.7|679|0|0|—|
|stress400|stores|400|800|731.9|905|965|491.9|0|0|1.48/4.82|
|stress400|hot|400|400|306.4|383.5|388.6|983|0|375|—|
|stress400|spread|400|400|358.1|496.2|504.2|772.6|0|0|1.14/0.96|
|stress400|checkout|425|425|348.1|471.9|493|838.7|0|0|1.32/0.89|
|stress400|webhook|425|425|825.7|860.1|863.3|484.7|0|0|0.96/1.2|
|stress400|qr|425|425|440.5|491.7|497|829.4|0|0|1.63/0.87|
|stress400|collect|425|425|375.9|536.1|544.3|762|0|0|1.2/1.11|
|stress800|stores|800|800|958.6|1555.2|1628.5|482|0|0|1.34/4.97|
|stress800|hot|800|800|524.7|654.2|664.2|1140.7|0|775|1.13/0.65|
|stress800|spread|800|800|625|914.3|942.6|817|0|0|1.41/0.94|
|stress800|checkout|825|825|707.4|973.4|989.7|799.8|0|0|1.08/0.84|
|stress800|webhook|825|825|2104.6|2163.4|2174|367.3|0|0|1.11/1.16|
|stress800|qr|825|825|850.9|961.7|971.9|828.7|0|0|1.31/0.69|
|stress800|collect|825|825|868.1|1182.6|1204.6|662.1|0|0|1.3/0.94|
|stress1000|stores|1000|1000|1394.9|2276.9|2337.8|420|0|0|1.31/4.67|
|stress1000|hot|1000|1000|1036.9|1217.7|1232.8|779|0|975|1.17/0.46|
|stress1000|spread|1000|1000|1180.2|1631.4|1661.7|584.4|1|0|1.18/0.73|
|stress1000|checkout|1024|1024|1838.8|2448.6|2488.3|402.7|0|0|1.17/0.89|
|stress1000|webhook|1024|1024|2915.4|3140.8|3149.8|317.7|0|0|1.01/1.35|
|stress1000|qr|1024|1024|1003.4|1148.5|1158.2|852.3|0|0|1.36/0.53|
|stress1000|collect|1024|1024|1154.4|1600.4|1636.7|607.9|0|0|1.19/1.06|

Cumulative collected orders and processed events matched at 15, 240, 665, 1490, 2514 across the five levels. Zero stock or ledger mismatches.

## Local Docker · After · efa3559

API image 07ead17d1cf5. InnoDB recorded 4312 row lock waits and 71714 cumulative ms waiting across all sessions.

|Level|Operation|Clients|Attempts|p50 ms|p95 ms|p99 ms|Req/s|Errors|Sold out|API/DB cores|
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
|warm|stores|5|20|25.1|38.5|39.4|167.1|0|0|—|
|normal|stores|10|300|15.7|27.9|42.9|576.8|0|0|1.79/1.54|
|normal|hot|10|10|70.6|73.8|73.8|132.3|0|5|—|
|normal|spread|10|10|38.2|40.4|40.4|247.4|0|0|—|
|normal|checkout|15|15|104.6|122.6|122.6|120.3|0|0|—|
|normal|webhook|15|15|55.7|87.9|87.9|158.9|0|0|—|
|normal|qr|15|15|91.1|107.3|107.3|137.2|0|0|—|
|normal|collect|15|15|315.9|359.3|359.3|41.3|0|0|—|
|peak|stores|50|1000|67|119.3|407.8|627.1|0|0|1.66/1.69|
|peak|hot|200|200|298.5|345.3|347.2|562|0|175|—|
|peak|spread|200|200|199.4|284.2|285.7|684.7|0|0|—|
|peak|checkout|225|225|250|345.3|348.3|629.4|0|0|—|
|peak|webhook|225|225|497.3|518.3|527.7|413.6|0|0|1.03/1.05|
|peak|qr|225|225|155|185.7|188.1|1166.6|0|0|—|
|peak|collect|225|225|316|456.5|475.5|451.9|0|0|—|
|stress400|stores|400|800|526.2|1260.5|1379.1|563.3|0|0|1.63/1.68|
|stress400|hot|400|400|346.9|429.1|433.2|896.1|0|375|—|
|stress400|spread|400|400|407.6|561|567.3|672.2|0|0|1.13/0.82|
|stress400|checkout|425|425|499.8|644.2|651.3|639.3|0|0|1.3/0.99|
|stress400|webhook|425|425|1073.6|1170.8|1180.2|354.4|0|0|1.12/1.13|
|stress400|qr|425|425|322.9|382.3|386.3|1068.9|0|0|—|
|stress400|collect|425|425|487.8|677.9|698.1|593.4|0|0|1.45/1.16|
|stress800|stores|800|800|663.6|1046.9|1082.4|719.6|0|0|1.62/1.7|
|stress800|hot|800|800|785.4|923.2|935.3|790.1|0|775|1.36/0.67|
|stress800|spread|800|800|868.9|2223.5|2422.1|323.9|0|0|1.09/0.86|
|stress800|checkout|825|825|1126.5|1452.2|1484.2|525.9|0|0|1.18/0.96|
|stress800|webhook|825|825|4209.2|4350.3|4361.2|187|0|0|1.19/1.32|
|stress800|qr|825|825|933.3|1039.8|1058.4|754.3|0|0|1.22/0.58|
|stress800|collect|825|825|1303.7|1976.6|2100.4|384.1|0|0|1.12/0.9|
|stress1000|stores|1000|1000|2456.4|2971.5|3028.7|307.3|0|0|1.51/1.12|
|stress1000|hot|1000|1000|1021.1|1194.3|1208.7|795.9|0|975|1.15/0.46|
|stress1000|spread|1000|1000|1381.3|1774.6|1804.4|538.4|0|0|1.19/0.74|
|stress1000|checkout|1025|1025|1336.3|1636.6|1663.8|594|0|0|1.22/0.69|
|stress1000|webhook|1025|1025|2343.7|2503.6|2519.8|395.2|0|0|1.16/1.32|
|stress1000|qr|1025|1025|978|1112.1|1123.5|877.1|0|0|1.24/0.52|
|stress1000|collect|1025|1025|1219.6|1655.8|1697.1|587.2|0|0|1.27/0.97|

Cumulative collected orders and processed events matched at 15, 240, 665, 1490, 2515 across the five levels. Zero stock or ledger mismatches.

## Phase 8 cleanup comparison

**Local Apple M2, 20–21 December 2026 IST.** No pre-cleanup tag was available. Compared the last pre-cleanup commit 9475432 with the cleaned application from the staged export before this report. Only documentation and comparison data changed after that tree. The interim build included TypeScript and failed the production image assertion. Its completed measurements appear separately below. See [verification](docs/review/CLEANUP.md) for install, boot and test details.

The baseline, interim and final builds each used a fresh Git export and npm install. The repeat reused the unchanged final export. Each benchmark created fresh Docker services and volumes. All four runs used Node 26.4.0 on macOS arm64 with 8 GiB, Docker Desktop engine 29.10.1 with 8 CPUs and 4,106,539,008 bytes, the production API image in staging mode limited to two CPUs and 4 GiB, MySQL image 2eefa3710282, simulated Razorpay and console SMS. Used the [same driver, data and wave definitions](#environment-and-workload-for-every-local-result) and `BENCH_PAGE=1 npm run test:bench`. The browser was desktop Chrome 159.0.8154.112 with the same network emulation. Compare only within this group. These are single runs, subject to host noise, without a live network or real payments.

| Local Docker run | API image | Initial JS bytes | Cold times to first store link, ms | Median ms | Row lock waits | Total wait ms | Connected threads | Waves over diagnostic threshold at 400 / 800 / 1000 |
|---|---|---:|---|---:|---:|---:|---:|---|
| 9475432 | b6baa60525e9 | 141012 | 1945, 1828, 1853, 1846, 1848 | 1848 | 4278 | 53313 | 21 | 0 / 3 / 6 |
| Interim | 86439deb9918 | 140942 | 1917, 1850, 1872, 1867, 1861 | 1867 | 4272 | 54714 | 21 | 1 / 4 / 7 |
| Cleanup | ab767f61cb26 | 140942 | 1938, 1836, 1856, 1851, 1832 | 1851 | 4243 | 55301 | 21 | 0 / 4 / 7 |
| Cleanup repeat | 13887a57ace6 | 140942 | 1980, 1864, 1859, 1850, 1856 | 1859 | 4277 | 53555 | 21 | 1 / 4 / 7 |

**The repeat exited 1 on reconciliation.** All runs met the normal and peak gates. The first cleanup stress run lost 35 of 800 store searches to ECONNRESET (4.375%). Only 765 returned HTTP 200 in that wave. The baseline and interim build had no unexpected errors. Stress errors are diagnostic in the [driver](apps/api/test/benchmarks/run.mjs). The command can exit successfully despite those failures. Latency and throughput include failed attempts, so a faster percentile in that wave cannot establish better service.

At peak the first cleanup run recorded lower p95 for discovery (129.9 → 108.3 ms), hot reservations (241.9 → 235.5), spread reservations (272.5 → 269.5) and QR reads (192.6 → 176.2). Checkout (255.7 → 259.4), webhooks (496.9 → 546.3) and collection (287.5 → 315.0) were slower. Initial JavaScript fell by 70 bytes. Median time to first store link increased by 3 ms.

Expected sold-out responses were 5, 175, 375, 775 and 975 in the respective hot-stock waves. The 200-buyer peak had 25 winners and the separate spread wave had 200. Cumulative collections and receipts matched at 15, 240, 665 and 1,490 in all four runs. Baseline, interim and first cleanup runs ended at 2,515 collections and processed receipts with zero stock and ledger mismatches.

The repeat had no search resets. At stress1000, one of 1,025 signed webhooks returned HTTP 500 INTERNAL_ERROR and only 1,024 orders proceeded to QR read and collection. The final audit saw 2,515 order rows, 2,514 processed receipts, two ledger exceptions and one stock exception. The [audit](apps/api/test/benchmarks/run.mjs#L130-L208) counts uncollected orders and missing receipts separately and checks for zero reserved units. A single incomplete flow can trip all three checks. The output cannot establish an oversale, a financial loss or the cause of the 500. No further failures were recorded. See [findings 65 and 66](docs/review/FINDINGS.md#workspace-cleanup).

### Local Docker wave comparison

Cells show **9475432 → cleanup**. CPU estimates are API/DB cores. The driver omits CPU samples for waves below 500 ms. QR means customer order read. Collection is a separate write. The benchmark does not time the staff inspection query removed by cleanup.

| Level | Operation | Clients | Attempts | p50 ms | p95 ms | p99 ms | Requests/s | API/DB cores |
|---|---|---:|---:|---:|---:|---:|---:|---|
| warm | stores | 5 | 20 | 15.9 → 16.2 | 31.9 → 33.2 | 33.2 → 34.9 | 227.5 → 225.9 | — → — |
| normal | stores | 10 | 300 | 16 → 16.8 | 32.3 → 29.5 | 39.2 → 44 | 563.1 → 532.6 | 1.96/1.4 → 1.94/1.3 |
| normal | hot | 10 | 10 | 54.3 → 41.5 | 57.2 → 44.4 | 57.2 → 44.4 | 171 → 218.3 | — → — |
| normal | spread | 10 | 10 | 21.6 → 22.7 | 23.1 → 23.2 | 23.1 → 23.2 | 424.4 → 419.6 | — → — |
| normal | checkout | 15 | 15 | 32.8 → 35.2 | 37 → 59.5 | 37 → 59.5 | 395.6 → 248.8 | — → — |
| normal | webhook | 15 | 15 | 44.5 → 51 | 69.4 → 81.9 | 69.4 → 81.9 | 209.9 → 179.1 | — → — |
| normal | qr | 15 | 15 | 19.8 → 21.1 | 22.8 → 24.5 | 22.8 → 24.5 | 638.1 → 598 | — → — |
| normal | collect | 15 | 15 | 34.9 → 32.7 | 46.6 → 43.4 | 46.6 → 43.4 | 314.1 → 339 | — → — |
| peak | stores | 50 | 1000 | 69.2 → 61 | 129.9 → 108.3 | 327.2 → 266.8 | 596.6 → 694.8 | 1.68/1.62 → 1.68/1.73 |
| peak | hot | 200 | 200 | 207.4 → 199.5 | 241.9 → 235.5 | 245 → 238 | 793.1 → 818.4 | — → — |
| peak | spread | 200 | 200 | 185.9 → 192.4 | 272.5 → 269.5 | 274.8 → 272.4 | 710.2 → 717.5 | — → — |
| peak | checkout | 225 | 225 | 192.7 → 194.1 | 255.7 → 259.4 | 257 → 260.5 | 849.9 → 839 | — → — |
| peak | webhook | 225 | 225 | 455.2 → 510 | 496.9 → 546.3 | 505.5 → 557.5 | 431.2 → 394.2 | 1.35/1.1 → 1.22/1 |
| peak | qr | 225 | 225 | 155.9 → 143.9 | 192.6 → 176.2 | 194.5 → 178.2 | 1128.3 → 1227.9 | — → — |
| peak | collect | 225 | 225 | 202.7 → 216.5 | 287.5 → 315 | 301.6 → 331.8 | 723.3 → 657.1 | — → — |
| stress400 | stores | 400 | 800 | 453.5 → 490.6 | 664.6 → 589.4 | 1007.1 → 936.9 | 741.8 → 739.1 | 1.67/1.73 → 1.7/1.56 |
| stress400 | hot | 400 | 400 | 358.8 → 291.4 | 444.1 → 349.5 | 447.8 → 353.4 | 866.6 → 1091.8 | — → — |
| stress400 | spread | 400 | 400 | 351.1 → 365.6 | 509.8 → 509 | 519.1 → 518.5 | 743.1 → 742.9 | 1.15/0.9 → 1.18/0.89 |
| stress400 | checkout | 425 | 425 | 348.6 → 376.8 | 461.2 → 512.5 | 470.5 → 520.7 | 872.3 → 796.4 | — → 1.1/0.89 |
| stress400 | webhook | 425 | 425 | 813.4 → 851.5 | 853.2 → 889.7 | 858.3 → 898.1 | 486.8 → 465.4 | 1.12/1.1 → 1.12/1.15 |
| stress400 | qr | 425 | 425 | 295.6 → 269.2 | 361.5 → 319 | 366.8 → 323.5 | 1125.4 → 1255.4 | — → — |
| stress400 | collect | 425 | 425 | 326.7 → 381.6 | 473.4 → 537.5 | 483.1 → 541.1 | 835.1 → 756.4 | 1.16/1.12 → 1.32/1.14 |
| stress800 | stores | 800 | 800 | 643.4 → 639.1 | 1045.7 → 975.2 | 1087.2 → 1004.7 | 712.3 → 774.4 | 1.74/1.57 → 1.69/1.66 |
| stress800 | hot | 800 | 800 | 519.1 → 571.8 | 658.9 → 716.5 | 669.4 → 730.3 | 1129.6 → 1042 | 1.17/0.69 → 1.2/0.69 |
| stress800 | spread | 800 | 800 | 642 → 782.3 | 914 → 1112.8 | 946.8 → 1138.5 | 815.8 → 682.1 | 1.32/0.91 → 1.12/0.69 |
| stress800 | checkout | 825 | 825 | 638.5 → 651.1 | 840.2 → 840.8 | 857.2 → 859.7 | 925.3 → 921 | 1.07/0.89 → 1.07/0.9 |
| stress800 | webhook | 825 | 825 | 1562.9 → 1731.5 | 1656 → 1887.4 | 1668.8 → 1903.1 | 484.2 → 424.6 | 1.12/1.25 → 1.02/1.13 |
| stress800 | qr | 825 | 825 | 677.4 → 713.7 | 779.8 → 811.2 | 789.6 → 817.9 | 1014.9 → 972.7 | 1.26/0.58 → 1.21/0.61 |
| stress800 | collect | 825 | 825 | 839.4 → 861.1 | 1107.6 → 1155.8 | 1139.4 → 1211.2 | 703.6 → 663.1 | 1.26/0.99 → 1.25/1 |
| stress1000 | stores | 1000 | 1000 | 896.5 → 1003.8 | 1336.5 → 1411.2 | 1383.3 → 1440.5 | 699.4 → 675 | 1.49/1.57 → 1.57/1.53 |
| stress1000 | hot | 1000 | 1000 | 949.4 → 1021.8 | 1124.2 → 1248.9 | 1136.1 → 1271.7 | 845 → 754.1 | 1.27/0.49 → 1.31/0.52 |
| stress1000 | spread | 1000 | 1000 | 1235.1 → 1174 | 1590.7 → 1544.2 | 1617.5 → 1570.7 | 600.6 → 616.1 | 1.2/0.72 → 1.23/0.82 |
| stress1000 | checkout | 1025 | 1025 | 1237.6 → 1425 | 1531.5 → 1901 | 1554.8 → 1923.4 | 638.1 → 514.2 | 1.1/0.69 → 1.18/0.76 |
| stress1000 | webhook | 1025 | 1025 | 2391.4 → 2202.5 | 2529.9 → 2349.1 | 2546.7 → 2372.9 | 393.9 → 422.4 | 1.14/1.38 → 1.09/1.31 |
| stress1000 | qr | 1025 | 1025 | 841.5 → 1106.8 | 949 → 1249 | 959.9 → 1263 | 1022.4 → 790.3 | 1.27/0.54 → 1.29/0.58 |
| stress1000 | collect | 1025 | 1025 | 1061 → 1125.5 | 1458.3 → 1582.5 | 1501.9 → 1618.9 | 662.1 → 616 | 1.23/1.09 → 1.2/1.07 |

<details>
<summary>Interim image measurements on the same local environment, 9475432 → interim</summary>

| Level | Operation | Clients | Attempts | p50 ms | p95 ms | p99 ms | Requests/s | API/DB cores |
|---|---|---:|---:|---:|---:|---:|---:|---|
| warm | stores | 5 | 20 | 15.9 → 34.2 | 31.9 → 58.2 | 33.2 → 59.7 | 227.5 → 128.6 | — → — |
| normal | stores | 10 | 300 | 16 → 15.5 | 32.3 → 33.5 | 39.2 → 45.9 | 563.1 → 544.3 | 1.96/1.4 → 1.89/1.45 |
| normal | hot | 10 | 10 | 54.3 → 57 | 57.2 → 59.9 | 57.2 → 59.9 | 171 → 164 | — → — |
| normal | spread | 10 | 10 | 21.6 → 19.8 | 23.1 → 20.6 | 23.1 → 20.6 | 424.4 → 474 | — → — |
| normal | checkout | 15 | 15 | 32.8 → 33.8 | 37 → 38.8 | 37 → 38.8 | 395.6 → 376 | — → — |
| normal | webhook | 15 | 15 | 44.5 → 44 | 69.4 → 67.7 | 69.4 → 67.7 | 209.9 → 214.6 | — → — |
| normal | qr | 15 | 15 | 19.8 → 17.9 | 22.8 → 21.5 | 22.8 → 21.5 | 638.1 → 682.1 | — → — |
| normal | collect | 15 | 15 | 34.9 → 32.9 | 46.6 → 44.3 | 46.6 → 44.3 | 314.1 → 333.7 | — → — |
| peak | stores | 50 | 1000 | 69.2 → 62.1 | 129.9 → 87.6 | 327.2 → 339.9 | 596.6 → 693.7 | 1.68/1.62 → 1.7/1.74 |
| peak | hot | 200 | 200 | 207.4 → 197.8 | 241.9 → 237.7 | 245 → 241 | 793.1 → 808.9 | — → — |
| peak | spread | 200 | 200 | 185.9 → 210 | 272.5 → 299.2 | 274.8 → 300.5 | 710.2 → 648.3 | — → — |
| peak | checkout | 225 | 225 | 192.7 → 231.5 | 255.7 → 312.1 | 257 → 314.8 | 849.9 → 696.2 | — → — |
| peak | webhook | 225 | 225 | 455.2 → 457.2 | 496.9 → 482.3 | 505.5 → 491.3 | 431.2 → 446.8 | 1.35/1.1 → 1.13/1.01 |
| peak | qr | 225 | 225 | 155.9 → 140.3 | 192.6 → 172.7 | 194.5 → 175.1 | 1128.3 → 1248.9 | — → — |
| peak | collect | 225 | 225 | 202.7 → 198 | 287.5 → 282.7 | 301.6 → 296.4 | 723.3 → 725.8 | — → — |
| stress400 | stores | 400 | 800 | 453.5 → 496.3 | 664.6 → 1105.6 | 1007.1 → 1217.7 | 741.8 → 632.1 | 1.67/1.73 → 1.76/1.7 |
| stress400 | hot | 400 | 400 | 358.8 → 324.6 | 444.1 → 404.4 | 447.8 → 408.1 | 866.6 → 950.8 | — → — |
| stress400 | spread | 400 | 400 | 351.1 → 341 | 509.8 → 518.1 | 519.1 → 529.3 | 743.1 → 729.5 | 1.15/0.9 → 1.15/0.95 |
| stress400 | checkout | 425 | 425 | 348.6 → 373.2 | 461.2 → 498.3 | 470.5 → 510.3 | 872.3 → 811.2 | — → 1.28/0.85 |
| stress400 | webhook | 425 | 425 | 813.4 → 908.1 | 853.2 → 948.6 | 858.3 → 951.7 | 486.8 → 439.4 | 1.12/1.1 → 1.14/1.11 |
| stress400 | qr | 425 | 425 | 295.6 → 299 | 361.5 → 354.2 | 366.8 → 358.4 | 1125.4 → 1150.3 | — → — |
| stress400 | collect | 425 | 425 | 326.7 → 344 | 473.4 → 521.6 | 483.1 → 533.2 | 835.1 → 779.2 | 1.16/1.12 → 1.49/1.11 |
| stress800 | stores | 800 | 800 | 643.4 → 670.1 | 1045.7 → 1006.9 | 1087.2 → 1039 | 712.3 → 746.4 | 1.74/1.57 → 1.62/1.78 |
| stress800 | hot | 800 | 800 | 519.1 → 519.9 | 658.9 → 677 | 669.4 → 692.3 | 1129.6 → 1096.4 | 1.17/0.69 → 1.38/0.63 |
| stress800 | spread | 800 | 800 | 642 → 610.5 | 914 → 910.9 | 946.8 → 932.1 | 815.8 → 826.3 | 1.32/0.91 → 1.24/0.94 |
| stress800 | checkout | 825 | 825 | 638.5 → 722.9 | 840.2 → 1048.1 | 857.2 → 1069.1 | 925.3 → 740.7 | 1.07/0.89 → 1.3/0.79 |
| stress800 | webhook | 825 | 825 | 1562.9 → 2245.5 | 1656 → 2348.8 | 1668.8 → 2362.3 | 484.2 → 342.9 | 1.12/1.25 → 1.17/1.18 |
| stress800 | qr | 825 | 825 | 677.4 → 762.2 | 779.8 → 904.4 | 789.6 → 915.2 | 1014.9 → 877.3 | 1.26/0.58 → 1.32/0.59 |
| stress800 | collect | 825 | 825 | 839.4 → 861.8 | 1107.6 → 1155.9 | 1139.4 → 1178.8 | 703.6 → 676 | 1.26/0.99 → 1.29/1.02 |
| stress1000 | stores | 1000 | 1000 | 896.5 → 907.4 | 1336.5 → 1370 | 1383.3 → 1417 | 699.4 → 685.1 | 1.49/1.57 → 1.6/1.65 |
| stress1000 | hot | 1000 | 1000 | 949.4 → 1352 | 1124.2 → 1596 | 1136.1 → 1608.7 | 845 → 599.7 | 1.27/0.49 → 1.29/0.44 |
| stress1000 | spread | 1000 | 1000 | 1235.1 → 1599.3 | 1590.7 → 2008.7 | 1617.5 → 2055.8 | 600.6 → 473.5 | 1.2/0.72 → 1.29/0.83 |
| stress1000 | checkout | 1025 | 1025 | 1237.6 → 1318.3 | 1531.5 → 1595 | 1554.8 → 1619.4 | 638.1 → 612.9 | 1.1/0.69 → 1.16/0.69 |
| stress1000 | webhook | 1025 | 1025 | 2391.4 → 1992 | 2529.9 → 2123.2 | 2546.7 → 2135 | 393.9 → 467.7 | 1.14/1.38 → 1.21/1.26 |
| stress1000 | qr | 1025 | 1025 | 841.5 → 1024.4 | 949 → 1172.1 | 959.9 → 1185.7 | 1022.4 → 842.1 | 1.27/0.54 → 1.42/0.55 |
| stress1000 | collect | 1025 | 1025 | 1061 → 1059.2 | 1458.3 → 1516.1 | 1501.9 → 1558.2 | 662.1 → 634.3 | 1.23/1.09 → 1.28/1.03 |

</details>

<details>
<summary>Repeat on the unchanged cleanup tree, 9475432 → repeat</summary>

| Level | Operation | Clients | Attempts | p50 ms | p95 ms | p99 ms | Requests/s | API/DB cores |
|---|---|---:|---:|---:|---:|---:|---:|---|
| warm | stores | 5 | 20 | 15.9 → 17 | 31.9 → 36 | 33.2 → 37.1 | 227.5 → 223.5 | — → — |
| normal | stores | 10 | 300 | 16 → 15.5 | 32.3 → 31.2 | 39.2 → 36.6 | 563.1 → 567.8 | 1.96/1.4 → 1.81/1.45 |
| normal | hot | 10 | 10 | 54.3 → 67.7 | 57.2 → 71 | 57.2 → 71 | 171 → 139.1 | — → — |
| normal | spread | 10 | 10 | 21.6 → 21.1 | 23.1 → 22.6 | 23.1 → 22.6 | 424.4 → 436.6 | — → — |
| normal | checkout | 15 | 15 | 32.8 → 32 | 37 → 38 | 37 → 38 | 395.6 → 385 | — → — |
| normal | webhook | 15 | 15 | 44.5 → 59.4 | 69.4 → 89.5 | 69.4 → 89.5 | 209.9 → 160.3 | — → — |
| normal | qr | 15 | 15 | 19.8 → 26.6 | 22.8 → 29.2 | 22.8 → 29.2 | 638.1 → 507.3 | — → — |
| normal | collect | 15 | 15 | 34.9 → 38.2 | 46.6 → 49.7 | 46.6 → 49.7 | 314.1 → 298.3 | — → — |
| peak | stores | 50 | 1000 | 69.2 → 71.6 | 129.9 → 105.6 | 327.2 → 390.5 | 596.6 → 603.9 | 1.68/1.62 → 1.71/1.63 |
| peak | hot | 200 | 200 | 207.4 → 220.8 | 241.9 → 257.2 | 245 → 259.9 | 793.1 → 747.5 | — → — |
| peak | spread | 200 | 200 | 185.9 → 194.7 | 272.5 → 268.6 | 274.8 → 269.6 | 710.2 → 725 | — → — |
| peak | checkout | 225 | 225 | 192.7 → 191.4 | 255.7 → 262.4 | 257 → 277.2 | 849.9 → 792.4 | — → — |
| peak | webhook | 225 | 225 | 455.2 → 539.7 | 496.9 → 566.3 | 505.5 → 579.2 | 431.2 → 379.3 | 1.35/1.1 → 1.11/1.08 |
| peak | qr | 225 | 225 | 155.9 → 170.8 | 192.6 → 212.1 | 194.5 → 214.7 | 1128.3 → 1023.5 | — → — |
| peak | collect | 225 | 225 | 202.7 → 196.6 | 287.5 → 283.1 | 301.6 → 300.2 | 723.3 → 724.6 | — → — |
| stress400 | stores | 400 | 800 | 453.5 → 426.3 | 664.6 → 980.1 | 1007.1 → 1074.7 | 741.8 → 706.4 | 1.67/1.73 → 1.79/1.7 |
| stress400 | hot | 400 | 400 | 358.8 → 316.2 | 444.1 → 388 | 447.8 → 392.4 | 866.6 → 989.1 | — → — |
| stress400 | spread | 400 | 400 | 351.1 → 552.1 | 509.8 → 723.7 | 519.1 → 752.2 | 743.1 → 516.4 | 1.15/0.9 → 1.24/0.82 |
| stress400 | checkout | 425 | 425 | 348.6 → 397.5 | 461.2 → 553.2 | 470.5 → 565.4 | 872.3 → 731.1 | — → 1.49/0.92 |
| stress400 | webhook | 425 | 425 | 813.4 → 958.7 | 853.2 → 1015.5 | 858.3 → 1019.5 | 486.8 → 410.8 | 1.12/1.1 → 1.03/1.16 |
| stress400 | qr | 425 | 425 | 295.6 → 277.9 | 361.5 → 325.7 | 366.8 → 331.8 | 1125.4 → 1242.9 | — → — |
| stress400 | collect | 425 | 425 | 326.7 → 417.2 | 473.4 → 574.5 | 483.1 → 583 | 835.1 → 710.6 | 1.16/1.12 → 1.57/1.08 |
| stress800 | stores | 800 | 800 | 643.4 → 622.6 | 1045.7 → 980.8 | 1087.2 → 1014.6 | 712.3 → 764.5 | 1.74/1.57 → 1.5/1.69 |
| stress800 | hot | 800 | 800 | 519.1 → 564.1 | 658.9 → 748.2 | 669.4 → 761.1 | 1129.6 → 999.8 | 1.17/0.69 → 1.35/0.63 |
| stress800 | spread | 800 | 800 | 642 → 745.4 | 914 → 1064.3 | 946.8 → 1088.8 | 815.8 → 699.7 | 1.32/0.91 → 1.21/0.92 |
| stress800 | checkout | 825 | 825 | 638.5 → 788.3 | 840.2 → 1053.8 | 857.2 → 1084.1 | 925.3 → 733.6 | 1.07/0.89 → 1.22/0.82 |
| stress800 | webhook | 825 | 825 | 1562.9 → 1711.4 | 1656 → 1788.3 | 1668.8 → 1803.2 | 484.2 → 448.7 | 1.12/1.25 → 1.04/1.22 |
| stress800 | qr | 825 | 825 | 677.4 → 690.6 | 779.8 → 810 | 789.6 → 837.1 | 1014.9 → 956.5 | 1.26/0.58 → 1.3/0.58 |
| stress800 | collect | 825 | 825 | 839.4 → 858 | 1107.6 → 1163 | 1139.4 → 1189.7 | 703.6 → 671.7 | 1.26/0.99 → 1.27/1.05 |
| stress1000 | stores | 1000 | 1000 | 896.5 → 1035.3 | 1336.5 → 1529.9 | 1383.3 → 1565.9 | 699.4 → 623.6 | 1.49/1.57 → 1.53/1.49 |
| stress1000 | hot | 1000 | 1000 | 949.4 → 939 | 1124.2 → 1113.4 | 1136.1 → 1125.3 | 845 → 849.3 | 1.27/0.49 → 1.28/0.47 |
| stress1000 | spread | 1000 | 1000 | 1235.1 → 1276.9 | 1590.7 → 1667.2 | 1617.5 → 1697.2 | 600.6 → 571.9 | 1.2/0.72 → 1.22/0.81 |
| stress1000 | checkout | 1025 | 1025 | 1237.6 → 1269.8 | 1531.5 → 1531.1 | 1554.8 → 1550 | 638.1 → 636.3 | 1.1/0.69 → 1.09/0.69 |
| stress1000 | webhook | 1025 | 1025 | 2391.4 → 2132.5 | 2529.9 → 2279.1 | 2546.7 → 2287 | 393.9 → 438 | 1.14/1.38 → 1.16/1.27 |
| stress1000 | qr | 1025 → 1024 | 1025 → 1024 | 841.5 → 958 | 949 → 1096.2 | 959.9 → 1109.9 | 1022.4 → 891.2 | 1.27/0.54 → 1.43/0.55 |
| stress1000 | collect | 1025 → 1024 | 1025 → 1024 | 1061 → 1094.8 | 1458.3 → 1503.8 | 1501.9 → 1539.6 | 662.1 → 644.5 | 1.23/1.09 → 1.23/1.01 |

</details>
