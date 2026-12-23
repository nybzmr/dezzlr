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

Either payment signal can arrive first. A reconciliation job can also discover a payment. See [consistency and failure handling](docs/CONSISTENCY.md), [security boundaries](docs/SECURITY.md), [scaling and limitations](docs/SCALING.md) and [decisions](docs/ADR/).

## Limitations

The API and worker share a process. Gateway capture and MySQL commit have separate failure boundaries. Reconciliation covers uncertain outcomes.
