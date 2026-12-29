# Consistency and failure handling

Backend developers use this guide to trace transaction boundaries, identifier allocation and recovery after interrupted work.

The [checkout sequence](../ARCHITECTURE.md#checkout-sequence) crosses two independent systems. MySQL decides which buyer owns stock and which charge settles an order. A gateway call can succeed even when the API never receives its response. A missing response therefore leaves an outcome to reconcile.

## Where changes become durable

| Operation | Transaction and invariant | On conflict or interruption |
|---|---|---|
| [Reserve](../apps/api/src/modules/reservations/reservations.service.ts) | Lock the customer, check phone and hold limits, validate the shop and lock listing rows in ID order. Check quantity, price and pickup overlap. Move available units to reserved and write the order, snapshots, items, event and expiry job together. | A losing buyer sees a stock conflict. A failed transaction rolls back the basket. The insert retries only generated order ID or order number conflicts. After a lost response inspect existing holds before reserving again. |
| [Initiate](../apps/api/src/modules/payments/payments.service.ts) | Lock the customer's order. Reuse an existing key for that order or a current created attempt. Reject a key belonging to another order. Creating a gateway order happens inside this transaction. | A slow call extends the lock. A remote order can outlive a local rollback. Reuse the key and check persisted attempts before treating a retry as a new charge. |
| [Settle](../apps/api/src/modules/payments/settlement.ts) | Lock order and relevant attempts, check customer when supplied, payment identities, integer amount and currency. Check user and sorted listing rows for fulfilment. Capture an eligible authorization outside the transaction. Recheck under lock before issuing a ticket. | A mismatch raises a conflict and audit event. A competing expiry or cancellation can change the result between checks. Follow the table below. |
| [Collect](../apps/api/src/modules/qr-collection/qr-collection.service.ts) | Inspection is read-only. Handover locks the order, checks scope, credential and time again, consumes reserved units and writes the collection event and payable in the transaction. | Replaying the QR or manual code encounters an order that has already left `CONFIRMED`. Refresh the order after a lost response. |
| [Missed pickup](../apps/api/src/modules/no-show) | After the pickup window and grace, a still-confirmed order consumes reserved units and earns a merchant payable. | A dispute may hold or reverse that money. Merchant history has no no-show decision step. |

## When payment and stock disagree

[Stock recovery](../apps/api/src/modules/payments/settlement-stock.ts) checks the booked end, each listing's state, archive flag, pickup end, best-before and quantity. An active hold uses reserved quantity. An expired hold must reclaim available quantity for every item under lock.

| Observation | Action |
|---|---|
| Expired, everything still available and valid | Return to `PAYMENT_PENDING` and continue settlement. If the capture call fails after recovery, release the reclaimed hold and reconcile the gateway outcome. |
| Released, cancelled, unsafe or impossible to fulfil | Leave an authorization uncaptured. For a verified capture, record the charge and request a full refund including fee and tax. Never issue a ticket for unavailable food. |
| Same charge delivered again | Return the existing result. [The unique settlement index](../apps/api/migrations/019_payment_settlement.sql) keeps the sale slot occupied even after refund. |
| Different verified capture for the same sale | Save the extra payment by unique gateway payment ID and enqueue its own full reversal. Track it outside the primary sale totals. |

## Lost messages and retries

- [Webhook receipts](../apps/api/src/modules/payments/webhook-receipts.ts) use provider and event ID. Local-only effects can share the receipt transaction. Capture handling claims the event, settles synchronously and records the result. A matching redelivery can reclaim a retryable receipt or a processing claim older than one minute. Concurrent deliveries briefly wait and can return `WEBHOOK_IN_PROGRESS`. A crash after settlement is safe to reconcile because settlement also checks payment identity.
- [Reconciliation](../apps/api/src/modules/payments/payment-reconciliation.ts) checks gateway payments across attempts, prioritizing captures. The recurring sweep selects up to 50 orders per pass from attempts aged three minutes to 24 hours. Its cursor resets on restart. For longer gaps compare gateway records with attempts, duplicate reversals and refunds separately. Retain gateway IDs for investigation.
- [Worker leases](../apps/api/src/modules/jobs/jobs-worker.service.ts) use `FOR UPDATE SKIP LOCKED`. Stale work returns to pending. Completion checks worker and attempt number. Errors back off exponentially up to five minutes, then exhaust the job's attempt budget into `DEAD_LETTER`. Inspect the cause and existing side effects before admin retry. A crash after an external push can produce another send.

## Money after capture

Use [integer paise and the order's pricing snapshot](PRICING_AND_SETTLEMENT.md). For a settled sale, **charged = processed refunds + net merchant payable + retained fee and tax**. Check extra captures against their own reversal records.

[Refund requests](../apps/api/src/modules/payments/refunds.service.ts) lock the order and attempt, deduplicate by order and kind and reserve the remaining balance. Pending or failed work blocks overlapping requests. The gateway adapter sends the refund UUID as the idempotency reference. Only processed amounts enter refunded totals. Check the existing refund and job before retrying an uncertain outcome.

[Payables](../apps/api/src/modules/payouts/payouts.service.ts) become eligible after the configured hold, subject to disputes and refunds. A customer win voids an unpaid payable or creates a negative adjustment for batched or paid funds. Export and mark-paid compare batch counts and amounts with the ledger. Stop on `PAYOUT_LEDGER_MISMATCH` and reconcile the batch against its payables. A recorded transfer reference is an operator entry. Bank execution is external.

## Identifier allocation

A universally unique identifier (UUID) here uses version 4 with 122 random bits. A primary key identifies one row. A business key identifies an operation that can arrive more than once. The [allocation helpers](../apps/api/src/database/identifiers.ts) allow up to three attempts per named unique constraint. MySQL error 1062 must identify the expected index. Only the failed statement runs again. Exhaustion and unrelated errors propagate. The transaction rolls back on failure. An identifier retry never repeats a transfer, gateway call, message delivery or stock mutation.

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

[Identifier tests](../apps/api/test/unit/identifiers.spec.ts) cover key selection, retry bounds, referral assignment and exclusive file creation. [MySQL tests](../apps/api/test/integration/marketplace.spec.ts) exercise inventory, pickup races, gateway references, receipt exhaustion and redelivery.

## Limitations

A gateway order can survive a database rollback. A crash after push delivery can cause a repeated send. Automatic payment sweeps cover a bounded time window. A collision that exhausts retries propagates to the caller. The [mobile Google flow](../apps/customer-mobile/src/lib/googleAuth.ts) lacks a local nonce comparison. Google sign-in is disabled in the production Compose configuration.
