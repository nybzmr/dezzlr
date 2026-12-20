# Consistency and failure handling

The [checkout sequence](../ARCHITECTURE.md#checkout-sequence) crosses two independent systems. MySQL decides which buyer owns stock and which charge settles an order. A gateway call can succeed even when the API never receives its response. A missing response therefore leaves an outcome to reconcile.

## Where changes become durable

| Operation | Transaction and invariant | On conflict or interruption |
|---|---|---|
| [Reserve](../apps/api/src/modules/reservations/reservations.service.ts) | Lock the customer, check phone and hold limits, validate the shop and lock listing rows in ID order. Check quantity, price and pickup overlap. Move available units to reserved and write the order, snapshots, items, event and expiry job together. | A losing buyer sees a stock conflict. A failed transaction rolls back the basket. Only a duplicate order number gets one targeted insert retry. After a lost response inspect existing holds before reserving again. |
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

- [Webhook receipts](../apps/api/src/modules/payments/webhook-receipts.ts) use provider and event ID. Local-only effects can share the receipt transaction. Capture handling claims the event, settles synchronously and records the result. A matching redelivery can reclaim a retryable receipt or a processing claim older than one minute. Concurrent deliveries briefly wait and can return `WEBHOOK_IN_PROGRESS`. A crash after settlement is safe to revisit because settlement also checks payment identity.
- [Reconciliation](../apps/api/src/modules/payments/payment-reconciliation.ts) checks gateway payments across attempts, prioritizing captures. The recurring sweep selects up to 50 orders per pass from attempts aged three minutes to 24 hours. Its cursor resets on restart. For longer gaps compare gateway records with attempts, duplicate reversals and refunds separately. Retain gateway IDs for review.
- [Worker leases](../apps/api/src/modules/jobs/jobs-worker.service.ts) use `FOR UPDATE SKIP LOCKED`. Stale work returns to pending. Completion checks worker and attempt ownership. Errors back off exponentially up to five minutes, then exhaust the job's attempt budget into `DEAD_LETTER`. Inspect the cause and existing side effects before admin retry. A crash after an external push can produce another send.

## Money after capture

Use [integer paise and the order's pricing snapshot](PRICING_AND_SETTLEMENT.md). For a settled sale, **charged = processed refunds + net merchant payable + retained fee and tax**. Check extra captures against their own reversal records.

[Refund requests](../apps/api/src/modules/payments/refunds.service.ts) lock the order and attempt, deduplicate by order and kind and reserve the remaining balance. Pending or failed work blocks overlapping requests. The gateway adapter sends the refund UUID as the idempotency reference. Only processed amounts enter refunded totals. Check the existing refund and job before retrying an uncertain outcome.

[Payables](../apps/api/src/modules/payouts/payouts.service.ts) become eligible after the configured hold, subject to disputes and refunds. A customer win voids an unpaid payable or creates a negative adjustment for batched or paid funds. Export and mark-paid compare batch counts and amounts with the ledger. Stop on `PAYOUT_LEDGER_MISMATCH` and reconcile the batch against its payables. A recorded transfer reference is an operator entry. Bank execution is external.
