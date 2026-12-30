# Dezzlr architecture

Developers use these diagrams to trace requests, data relationships and order transitions.

One NestJS application owns the business rules. MySQL holds the order, inventory, money and work queue. The diagrams describe the repository's [Compose configuration](docker-compose.yml) and code paths. Hosting and provider connections are deployment choices, with no live deployment implied.

## Context

```mermaid
flowchart LR
    C[Customer] -->|Find food, pay, show ticket, dispute| D[Dezzlr]
    M[Shop manager] -->|Publish stock and manage staff| D
    S[Counter staff] -->|Inspect and collect| D
    A[Admin] -->|Verify, resolve, export batches| D
    D -->|Orders, captures, refunds| R[Razorpay]
    R -->|Signed events| D
    D -->|Phone verification| T[MSG91]
    D -->|Push and receipts| P[Expo push]
    A -->|Transfer outside Dezzlr| B[Bank]
```

## Containers

```mermaid
flowchart TB
    W[Customer web] --> G
    M[Merchant portal] --> G
    A[Admin console] --> G
    X[Expo app] -->|API origin| G
    subgraph Host[Single host]
        G[Caddy HTTPS and static sites] -->|API proxy| N
        subgraph Process[NestJS process]
            N[HTTP controllers and domain services]
            J[Polling worker] --> N
        end
        N --> DB[(MySQL InnoDB)]
        J -->|Claim due jobs| DB
        N --> K[(Private documents)]
        N --> F[(Public media)]
    end
    N --> E[Payment, SMS and push adapters]
```

[Caddy](deploy/Caddyfile) serves the three built React applications on distinct origins and proxies `/api/*`. Mobile uses the API host and hosted checkout. The worker calls application services in process. Root health and metrics paths belong on the internal API. [Shared TypeScript](packages/shared/src) supplies contracts, validation and money functions. Server-side checks decide what can be sold, charged and collected.

## Core relationships

```mermaid
erDiagram
    users ||--o{ orders : places
    merchants ||--o{ merchant_locations : operates
    merchants ||--o{ merchant_staff : assigns
    merchant_locations ||--o{ food_listings : offers
    merchant_locations ||--o{ orders : fulfils
    orders ||--|{ order_items : contains
    food_listings ||--o{ order_items : supplies
    orders ||--o{ order_events : records
    orders ||--o{ payment_attempts : retries
    payment_attempts ||--o{ refunds : reverses
    payment_attempts ||--o{ duplicate_payment_refunds : tracks
    orders ||--o| order_disputes : concerns
    orders ||--o{ merchant_payables : accrues
    merchants ||--o{ merchant_payables : earns
    payout_batches |o--o{ merchant_payables : includes
    merchants ||--o{ payout_batch_items : receives
    payout_batches ||--o{ payout_batch_items : groups
```

Logical sale relationships only. A batch item aggregates transfers by merchant. Webhook receipts correlate by gateway identifiers and jobs carry payloads. See the [migration history](docs/DATABASE.md) for physical constraints.

## Order lifecycle

```mermaid
stateDiagram-v2
    [*] --> FEE_PENDING
    FEE_PENDING --> PAYMENT_PENDING : initiate full checkout
    PAYMENT_PENDING --> CONFIRMED : verified capture and valid stock
    PAYMENT_PENDING --> PAYMENT_PENDING : retry checkout
    FEE_PENDING --> CANCELLED : release
    PAYMENT_PENDING --> CANCELLED : release unpaid
    FEE_PENDING --> EXPIRED : deadline plus grace
    PAYMENT_PENDING --> EXPIRED : deadline plus grace
    EXPIRED --> PAYMENT_PENDING : reclaim every item
    EXPIRED --> REFUND_REQUIRED : capture cannot be fulfilled
    CANCELLED --> REFUND_REQUIRED : late capture
    CONFIRMED --> COLLECTED : handover
    CONFIRMED --> NO_SHOW_FORFEITED : missed after grace
    CONFIRMED --> MERCHANT_CANCELLED : shop cancels
    CONFIRMED --> FOOD_SAFETY_BLOCKED : unsafe food
    MERCHANT_CANCELLED --> REFUND_REQUIRED : charged
    FOOD_SAFETY_BLOCKED --> REFUND_REQUIRED : charged
    COLLECTED --> REFUND_REQUIRED : approved refund
    NO_SHOW_FORFEITED --> REFUND_REQUIRED : approved refund
    REFUND_REQUIRED --> REFUNDED : refund processed
```

Common paths through [reservations](apps/api/src/modules/reservations/reservations.service.ts) and [settlement](apps/api/src/modules/payments/payments.service.ts). A shop can also stop an unpaid hold. The [shared transition map](packages/shared/src/state-machine.ts) includes `RESERVED` and additional allowed edges. New holds start in `FEE_PENDING`. The state covers the full prepaid total. A collected or missed order can still be disputed.

## Payment attempt lifecycle

```mermaid
stateDiagram-v2
    [*] --> CREATED : gateway order saved
    CREATED --> CREATED : retryable decline
    CREATED --> FAILED : unusable authorization
    CREATED --> CAPTURED : verified charge
    FAILED --> CAPTURED : late verified charge
    CAPTURED --> PARTIALLY_REFUNDED : processed partial amount
    CAPTURED --> REFUNDED : processed full amount
    PARTIALLY_REFUNDED --> REFUNDED : remaining balance processed
```

A fresh attempt has its own row. Authorization is a gateway observation. A refund request sets the order's fee payment field to `REFUND_PENDING` and creates a separate refund record. The attempt's refunded total changes on processing. [Migration 019](apps/api/migrations/019_payment_settlement.sql) includes `REFUND_PENDING` among settled attempt values. A second distinct capture has its own reversal record and leaves the original sale intact.

## Checkout sequence

```mermaid
sequenceDiagram
    actor C as Customer
    participant API as NestJS
    participant DB as MySQL
    participant R as Gateway
    actor S as Counter
    C->>API: Reserve items at one location
    API->>DB: Lock customer and listings, save hold, items, event and expiry job
    DB-->>API: Commit
    C->>API: Initiate payment with order ID
    API->>DB: Lock order and look up attempt
    opt New attempt
        API->>R: Create gateway order while local transaction is open
        API->>DB: Save attempt and payment pending state
    end
    API-->>C: Checkout details after commit
    C->>R: Complete checkout
    alt Customer verification
        C->>API: Return signed checkout details
        API->>R: Fetch payment details
    else Webhook
        R->>API: Signed authorization or capture
        API->>DB: Claim event
    end
    API->>DB: Lock and check order, attempt, amount, currency and stock
    opt Fulfillable authorization only
        API->>R: Capture outside transaction
    end
    alt Verified capture
        API->>DB: Lock again and confirm with ticket or queue reversal
    else Unfulfillable authorization
        API->>DB: Record uncaptured outcome
    end
    opt Confirmed pickup
        C->>S: Present QR or code
        S->>API: Inspect then collect
        API->>DB: Consume reservation and create payable atomically
    end
```

Either payment signal can arrive first. A reconciliation job can also discover a payment. See [consistency and failure handling](#consistency-and-failure-handling), [security boundaries](docs/SECURITY.md), [scaling and limitations](#scaling-decisions) and [decisions](docs/ADR).

## Limitations

The API and worker share a process. Gateway capture and MySQL commit have separate failure boundaries. Reconciliation covers uncertain outcomes.

## Consistency and failure handling

Backend developers use this guide to trace transaction boundaries, identifier allocation and recovery after interrupted work.

The [checkout sequence](#checkout-sequence) crosses two independent systems. MySQL decides which buyer owns stock and which charge settles an order. A gateway call can succeed even when the API never receives its response. A missing response therefore leaves an outcome to reconcile.

### Where changes become durable

| Operation | Transaction and invariant | On conflict or interruption |
|---|---|---|
| [Reserve](apps/api/src/modules/reservations/reservations.service.ts) | Lock the customer, check phone and hold limits, validate the shop and lock listing rows in ID order. Check quantity, price and pickup overlap. Move available units to reserved and write the order, snapshots, items, event and expiry job together. | A losing buyer sees a stock conflict. A failed transaction rolls back the basket. The insert retries only generated order ID or order number conflicts. After a lost response inspect existing holds before reserving again. |
| [Initiate](apps/api/src/modules/payments/payments.service.ts) | Lock the customer's order. Reuse an existing key for that order or a current created attempt. Reject a key belonging to another order. Creating a gateway order happens inside this transaction. | A slow call extends the lock. A remote order can outlive a local rollback. Reuse the key and check persisted attempts before treating a retry as a new charge. |
| [Settle](apps/api/src/modules/payments/settlement.ts) | Lock order and relevant attempts, check customer when supplied, payment identities, integer amount and currency. Check user and sorted listing rows for fulfilment. Capture an eligible authorization outside the transaction. Recheck under lock before issuing a ticket. | A mismatch raises a conflict and audit event. A competing expiry or cancellation can change the result between checks. Follow the table below. |
| [Collect](apps/api/src/modules/qr-collection/qr-collection.service.ts) | Inspection is read-only. Handover locks the order, checks scope, credential and time again, consumes reserved units and writes the collection event and payable in the transaction. | Replaying the QR or manual code encounters an order that has already left `CONFIRMED`. Refresh the order after a lost response. |
| [Missed pickup](apps/api/src/modules/no-show) | After the pickup window and grace, a still-confirmed order consumes reserved units and earns a merchant payable. | A dispute may hold or reverse that money. Merchant history has no no-show decision step. |

### When payment and stock disagree

[Stock recovery](apps/api/src/modules/payments/settlement-stock.ts) checks the booked end, each listing's state, archive flag, pickup end, best-before and quantity. An active hold uses reserved quantity. An expired hold must reclaim available quantity for every item under lock.

| Observation | Action |
|---|---|
| Expired, everything still available and valid | Return to `PAYMENT_PENDING` and continue settlement. If the capture call fails after recovery, release the reclaimed hold and reconcile the gateway outcome. |
| Released, cancelled, unsafe or impossible to fulfil | Leave an authorization uncaptured. For a verified capture, record the charge and request a full refund including fee and tax. Never issue a ticket for unavailable food. |
| Same charge delivered again | Return the existing result. [The unique settlement index](apps/api/migrations/019_payment_settlement.sql) keeps the sale slot occupied even after refund. |
| Different verified capture for the same sale | Save the extra payment by unique gateway payment ID and enqueue its own full reversal. Track it outside the primary sale totals. |

### Lost messages and retries

- [Webhook receipts](apps/api/src/modules/payments/webhook-receipts.ts) use provider and event ID. Local-only effects can share the receipt transaction. Capture handling claims the event, settles synchronously and records the result. A matching redelivery can reclaim a retryable receipt or a processing claim older than one minute. Concurrent deliveries briefly wait and can return `WEBHOOK_IN_PROGRESS`. A crash after settlement is safe to reconcile because settlement also checks payment identity.
- [Reconciliation](apps/api/src/modules/payments/payment-reconciliation.ts) checks gateway payments across attempts, prioritizing captures. The recurring sweep selects up to 50 orders per pass from attempts aged three minutes to 24 hours. Its cursor resets on restart. For longer gaps compare gateway records with attempts, duplicate reversals and refunds separately. Retain gateway IDs for investigation.
- [Worker leases](apps/api/src/modules/jobs/jobs-worker.service.ts) use `FOR UPDATE SKIP LOCKED`. Stale work returns to pending. Completion checks worker and attempt number. Errors back off exponentially up to five minutes, then exhaust the job's attempt budget into `DEAD_LETTER`. Inspect the cause and existing side effects before admin retry. A crash after an external push can produce another send.

### Money after capture

Use [integer paise and the order's pricing snapshot](docs/DATABASE.md#pricing-and-settlement). For a settled sale, **charged = processed refunds + net merchant payable + retained fee and tax**. Check extra captures against their own reversal records.

[Refund requests](apps/api/src/modules/payments/refunds.service.ts) lock the order and attempt, deduplicate by order and kind and reserve the remaining balance. Pending or failed work blocks overlapping requests. The gateway adapter sends the refund UUID as the idempotency reference. Only processed amounts enter refunded totals. Check the existing refund and job before retrying an uncertain outcome.

[Payables](apps/api/src/modules/payouts/payouts.service.ts) become eligible after the configured hold, subject to disputes and refunds. A customer win voids an unpaid payable or creates a negative adjustment for batched or paid funds. Export and mark-paid compare batch counts and amounts with the ledger. Stop on `PAYOUT_LEDGER_MISMATCH` and reconcile the batch against its payables. A recorded transfer reference is an operator entry. Bank execution is external.

### Identifier allocation

A universally unique identifier (UUID) here uses version 4 with 122 random bits. A primary key identifies one row. A business key identifies an operation that can arrive more than once. The [allocation helpers](apps/api/src/database/identifiers.ts) allow up to three attempts per named unique constraint. MySQL error 1062 must identify the expected index. Only the failed statement runs again. Exhaustion and unrelated errors propagate. The transaction rolls back on failure. An identifier retry never repeats a transfer, gateway call, message delivery or stock mutation.

| Identifier | Candidate space | Uniqueness boundary | Collision handling |
|---|---|---|---|
| Order ID and public order number | UUID and 2²⁴ suffixes per UTC day | Orders primary key and unique order number | The insert redraws both under the same inventory locks. A sequential order counter is unnecessary. |
| Pickup code | 32⁶ = 2³⁰ codes. The D-prefixed fallback has 2²⁸ suffixes. | Unique across orders | Up to 12 lookups precede the fallback. The unique index resolves concurrent claims. |
| Payment receipt number | 2⁸⁰ suffixes per UTC day | Unique order receipt number | The confirmation update redraws the ticket fields on a receipt, pickup or QR hash conflict. |
| QR ticket | 2¹²⁸ nonces plus signed order, merchant, location, customer and expiry | Unique 256-bit token hash on orders | Confirmation retries the local update only. A used ticket stays invalid. |
| Payment attempt and generated checkout key | UUID. The key combines order and attempt IDs. | Primary key and unique idempotency key | A fresh attempt ID replaces a conflicting generated value. A supplied key reuses its attempt or conflicts across orders. |
| Live gateway order, payment and refund references | Provider defined | Unique columns within attempts, refunds and duplicate reversals, with payment identity checks across tables | Provider IDs never change locally. The service reconciles uncertain outcomes. |
| Simulated order, payment, event and refund references | Order UUID, attempt UUID with distinct prefixes, refund ID | Unique order and payment IDs, provider plus event, refund ID | Only a simulated order ID can change on insert conflict. Payment, event and refund replays reuse their source IDs. |
| Refund request and duplicate reversal | UUID per row. The normal refund key combines order and kind. | Primary keys, unique refund key and unique extra payment ID | Local ID retry precedes job creation. The gateway receives the persisted reference. |
| Payout batch, CSV transfer reference, payable and payout account | UUID per row. No sequential batch number. | Primary keys, plus order and kind for payables and merchant for accounts | Each insert retries before its ID appears in another row or export. Bank transfer references come from the operator. |
| Webhook row, event and claim | Row and claim UUIDs. Provider event ID or 256-bit keyed digest of the raw body. | Primary key and unique provider/event pair. Claims are scoped to the event. | A duplicate row ID gets a new UUID. Only the event index signals redelivery. Completion checks the claim. |
| Job ID, schedule and notification keys | UUID per job. Keys derive from the operation, source ID or job UUID. | Primary key and unique non-null deduplication key | A new row ID resolves primary conflicts. An existing operation key suppresses duplicate work. Generated keys retry. Favorite alerts use the persisted notification ID. |
| Worker and request IDs | Process ID plus UUID, caller request ID or UUID | No global unique constraint | Worker completion also checks job ID and attempt. Request IDs only correlate logs. |
| Referral code | DZ plus 2⁶⁴ possible suffixes | Unique user referral code | Conditional assignment retries a duplicate and reads the stored winner on concurrent assignment. Existing codes stay valid. |
| Refresh token and family | UUID token ID. The initial token ID names the family. | Primary key and unique token hash. Family membership repeats by design. | The insert regenerates the token and signature. Rotation preserves the family. |
| Password reset link | 2²⁵⁶ secrets and a UUID row ID | Primary key and unique token hash | The insert redraws both before returning the secret. |
| Phone, email and password verification | 900,000 six-digit values per challenge and a UUID row ID | Primary key. Codes are scoped to the account, target and purpose. | Only the row ID changes on conflict. A hash bound to that ID is recalculated without sending another message. |
| Access token, hosted checkout and document link | Deterministic signed claims or resource ID and expiry | No independent unique key | Identical inputs can repeat. Validation checks signature, expiry and applicable identity or resource scope. |
| Private document path and public image key | UUID per private file. Public content uses a 256-bit digest. | Exclusive file creation for private files. Unique merchant and digest for public metadata. | A private path conflict retries up to three times. Matching public content reuses its key. |
| Remaining application rows | UUID per user, merchant, staff link, location, document, profile request, product, listing, media asset, favorite, order line, event, rating, dispute, ticket, incident, audit entry, notification and push registration | Table primary keys plus business indexes such as email, verified phone and device token | The insert replaces only a duplicate primary key. Identity and business conflicts retain their own checks. |
| Browser policy nonce, password salt, encryption IV and generated password secret | 2²⁵⁶, 2¹²⁸, 2⁹⁶ and 2²⁵⁶ respectively | No lookup index | Independent cryptographic draws. These values do not select application records. |
| Mobile Google nonce and development subject | Millisecond time plus a variable-length JavaScript random fraction, or 96 digest bits for a simulated email | No nonce index. Unique Google subject on users. | The mobile nonce has no guaranteed random space or local replay check. Identity conflicts must not assign a different identity. |
| Fixture identifiers and migration backfills | Fixed fixture keys, UUIDs and counters. Migration 008 uses 32 digest bits, 013 uses 120 digest bits and 015 uses eight UUID hex characters. | Target schema constraints | Fixtures run in isolated databases. Applied migrations remain immutable. A backfill conflict requires investigation before deployment. |

[Identifier tests](apps/api/test/unit/identifiers.spec.ts) cover key selection, retry bounds, referral assignment and exclusive file creation. [MySQL tests](apps/api/test/integration/marketplace.spec.ts) exercise inventory, pickup races, gateway references, receipt exhaustion and redelivery.

### Limitations

A gateway order can survive a database rollback. A crash after push delivery can cause a repeated send. Automatic payment sweeps cover a bounded time window. A collision that exhausts retries propagates to the caller. The [mobile Google flow](apps/customer-mobile/src/lib/googleAuth.ts) lacks a local nonce comparison. Google sign-in is disabled in the production Compose configuration.

## Scaling decisions

Operators use these thresholds to choose between query tuning, vertical scaling, worker isolation and database migration.

The [pilot topology](#containers) shares one VM across the proxy, API, worker, database and uploads. The [local Docker workload](BENCHMARKS.md) establishes a repeatable comparison. A sizing decision also requires sustained traffic on representative infrastructure.

### When to change the system

The following are **proposed decision triggers**, separate from measured results. Repeat the [isolated workload](BENCHMARKS.md#running-the-benchmark) on representative hardware and add sustained mixed traffic before sizing. Compare the same dataset, build settings and percentiles after each change.

| Trigger | First action | Escalation if it persists |
|---|---|---|
| Any stock or ledger mismatch | Stop the run and trace affected order, event, attempt and payable IDs. | Correct the invariant before increasing concurrency. Keep authoritative writes on MySQL. |
| Discovery p95 at least 300 ms at 50 clients, or unexpected errors at least 1% in a normal or peak wave | Check plans, join cardinality, CPU, pool waits and p99. Separate the load generator from the host. | Tune indexes or increase host resources. Consider caching public catalogue data only if repeated reads dominate. Recheck availability under lock. |
| Repeated p95 of at least one second for signed events or a growing queue of overdue jobs | Trace receipt, settlement and lock times separately. Check lease recovery and the age of pending work. | Isolate worker resources if jobs starve HTTP. Consider asynchronous acknowledgement only after durable receipt and replay are proven. |
| API saturation persists with database headroom | Profile the process and size the host first. | Before adding replicas, coordinate rate limits and worker schedules, share uploads and bound total database connections. Introduce Redis only for a demonstrated coordination or load need. |
| Database pressure, disk or recovery trigger | Apply the [operations thresholds](docs/OPERATIONS.md#when-to-move-mysql). Examples include database-driven CPU above 75% or available memory below 15% for 15 minutes on three peak days in a week after tuning. | Plan managed MySQL with tested TLS, recovery and rollback. An unrecoverable log gap or a failover requirement also triggers planning independently of traffic. |

### Limitations

- A host failure affects all local services. Remote recovery, scheduled backup delivery, external alerts and actual restoration time remain unverified. A partially applied SQL file may require manual repair before resuming migrations.
- Gateway creation can hold a database lock. Hot inventory serializes writers. The [payment sweep](#lost-messages-and-retries) has a bounded window. External sends may repeat. Bank transfers are manual.
- The web basket supports multiple items. Expo supports one listing with quantity. Native device behavior, live payments, SMS and push delivery remain unverified. The customer page measurement excludes merchant and admin bundles.
- Domain, mailbox and live integration checks remain deployment prerequisites. The [security model](docs/SECURITY.md) covers trust boundaries.
