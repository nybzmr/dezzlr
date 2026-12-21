# Explaining Dezzlr in an interview

Developers preparing for interviews use this guide to explain trade-offs and distinguish measured results from design goals.

The [checkout sequence](../ARCHITECTURE.md#checkout-sequence) follows the last available portion through reservation, capture and handover. Stock locks, payment identity and pickup state protect different parts of that sale.

## Hard decisions in plain language

**Who gets the last portion?** Browsing shows a snapshot. At reservation time MySQL locks the listing so the next buyer must wait for the first transaction to finish. Every item in a basket must qualify together. The winner gets a temporary hold. Returning a sold-out response to the next buyer protects the first order. The cost is a queue of writers on popular listings.

**Why check stock twice?** A gateway can take long enough for a hold to expire. The API checks before requesting capture, releases its database locks during capture and checks again afterward. If another buyer takes the last portion, the first buyer needs a full reversal. An expired hold can recover while all items are valid and available. An explicitly released hold stays closed.

**Why keep three IDs?** The event ID identifies a message, the payment ID identifies money and the order ID identifies the sale. The same charge arriving through two channels earns one ticket. Two actual charges for the same order require one sale and a separate reversal. A unique database constraint backs up the application checks.

**Why keep a queue in MySQL?** The same transaction saves the hold and its expiry job. A crash cannot leave a committed hold without its scheduled expiry. A worker can reclaim abandoned work. A crash after push delivery can still cause a repeated send.

**How does an admin refund a paid-out order?** Transfer history stays intact. A customer-favour dispute returns the full charge. A negative adjustment recovers the merchant portion from a later batch if the original payable is already batched or paid. The operator still has to execute transfers outside the app.

## Four suggested résumé bullets

Each example describes a system property or a [recorded local measurement](benchmarks/results-2026-12-20.md).

- MySQL row locks protect the last portion. On local Apple M2 Docker with simulated payments, 200 buyers compete for 25 units. Exactly 25 succeed and 175 receive stock conflicts.
- Location-level distance calculation reduces search p95 from 154 to 119 ms at 50 clients on local Apple M2 Docker. The p99 increases from 282 to 408 ms.
- The local Apple M2 Docker workload with simulated Razorpay reconciles 2,515 collections with zero stock or ledger mismatches.
- Deferred React routes reduce initial encoded JavaScript from 194,703 to 141,012 bytes. Desktop Chrome on the local M2 with network emulation shows a median of 1,858 ms to the first store link versus 2,133 ms.

## Limitations

Synthetic data establishes no customer adoption, revenue or food waste savings. Burst measurements establish no sustained throughput, production capacity or universal latency improvement. The tests cannot guarantee exactly-once delivery or zero overselling in every deployment. Live provider settlement, bank execution, physical device performance, store publication, independent security assurance and guaranteed recovery times remain outside these results.
