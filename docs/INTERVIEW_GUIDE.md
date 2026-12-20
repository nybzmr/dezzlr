# Explaining Dezzlr in an interview

A bakery can sell the last portion only once. Payment can arrive after the customer closes the browser, and two staff members can scan the same ticket. Dezzlr handles these races by checking stock, payment identity and pickup state at different points in the sale. Use the [sequence diagram](../ARCHITECTURE.md#checkout-sequence) to walk through one order.

## Hard decisions in plain language

**Who gets the last portion?** Browsing shows a snapshot. At reservation time MySQL locks the listing so the next buyer must wait for the first transaction to finish. Every item in a basket must qualify together. The winner gets a temporary hold. Returning a sold-out response to the next buyer protects the first order. The cost is a queue of writers on popular listings.

**Why check stock twice?** A gateway can take long enough for a hold to expire. The API checks before requesting capture, releases its database locks during capture and checks again afterward. If another buyer got the last portion, the first buyer needs a full reversal. An expired hold can recover while all items are valid and available. An explicitly released hold stays closed.

**Why keep three IDs?** The event ID identifies a message, the payment ID identifies money and the order ID identifies the sale. The same charge arriving through two channels earns one ticket. Two actual charges for the same order require one sale and a separate reversal. A unique database constraint backs up the application checks.

**Why keep a queue in MySQL?** If the API committed a hold and crashed before scheduling expiry, that stock could remain tied up. Saving the job with the hold closes this gap. A worker can reclaim abandoned work. A crash after sending a push can still cause a repeat, so describe the guarantee for each operation separately.

**How does an admin refund a paid-out order?** Keep the transfer history. A customer-favour dispute returns the full charge. A negative adjustment recovers the merchant portion from a later batch if the original payable was already batched or paid. The operator still has to execute transfers outside the app.

## Four suggested résumé bullets

Use only contributions you can explain personally. All measurements come from the [local benchmark report](../BENCHMARKS.md). Keep the environment in each bullet.

- Optimized MySQL store discovery by computing distance per nearby location. At 50 clients on local Apple M2 Docker with simulated payments, p95 fell from 153.8 to 119.3 ms while p99 rose from 282.2 to 407.8 ms.
- Tested MySQL reservation locking on local Apple M2 Docker with simulated payments. In a 200-buyer race for 25 units, 25 reservations succeeded and 175 returned expected stock conflicts.
- Reconciled 2,515 cumulative QR collections against inventory and merchant payables in a local Apple M2 Docker run with simulated Razorpay, observing zero stock or ledger mismatches.
- Deferred secondary React routes, reducing initial encoded JavaScript from 194,703 to 141,012 bytes. In local Apple M2 desktop Chrome with network emulation, median time to the first visible store link fell from 2,133 to 1,858 ms across five cold loads per build.

## Claims to avoid

- Production traffic, customer adoption, revenue, food waste prevented or deployed cloud capacity. Accounts and shops were synthetic.
- A sustained request rate, a maximum user count, a crash threshold, uniformly faster latency or statistical significance. The driver ran sequential waves and peak search p99 worsened.
- Guaranteed zero overselling, exactly-once payment delivery or failure-free operation. The baseline included an unexplained HTTP 500. Do not attribute its disappearance to the collision fix.
- Real Razorpay settlement, bank payouts, refund performance, SMS delivery or end-to-end provider latency from this benchmark. The run used simulated payments and console SMS and skipped login.
- Real-device speed, field LCP or a published mobile app. The page metric used desktop Chrome with emulation.
- Complete security coverage, compliance certification, high availability or guaranteed recovery times. See [limitations](SCALING.md#known-limitations).
