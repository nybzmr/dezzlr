# Pricing, Cancellation & Settlement Policy

Dezzlr operates a full online prepay model where food price, platform fee, and applicable fee tax are collected at checkout and settled cleanly between customers, merchants, and the platform.

---

## 1. Checkout Pricing Breakdown

Pricing is calculated strictly in integer paise by [`calculateOrderTotals`](../packages/shared/src/money.ts):

1. **Food Price (`foodSubtotalPaise`)**: `sum(quantity * listing.discountedPricePaise)`.
2. **Platform Fee (`platformFeePaise`)**: Configured percentage (`feePercentBps`) rounded to the nearest whole rupee (`100` paise) and clamped between `feeMinPaise` and `feeMaxPaise` (default config: `5%`, minimum `₹5`, maximum `₹15`).
3. **Platform Fee Tax (`platformFeeTaxPaise`)**: Computed from `platform_settings.tax_mode` and `tax_rate_bps` (`0` when `UNCONFIGURED_PENDING_CA_REVIEW` or `EXEMPT`; exclusive GST on the platform fee when `GST_EXCLUSIVE`).
4. **Total Paid Online (`totalPayablePaise`)**: `foodSubtotalPaise + platformFeePaise + platformFeeTaxPaise`.

No balance is collected at the pickup counter.

---

## 2. Cancellation Rules

- **Hold Expiry**: Unpaid holds release inventory automatically after `RESERVATION_TTL_SECONDS` (`600s` default) without capture.
- **Early Customer Cancellation**: Cancelling strictly before `pickupStart - cancellationRefundCutoffMinutes` queues an automated refund (`FULL` or `FOOD_ONLY`, governed by `refundFeeOnEarlyCancel`).
- **Late Customer Cancellation**: Cancelling inside the cutoff window enters the Seller Decision workflow (`seller_decision = 'PENDING'`) so the merchant determines whether the batch was resold.
- **Merchant / Food-Safety Cancellation**: Issues a `100%` `FULL` refund (`amountChargedPaise`), writes an audit entry, and when flagged `unsafeFood: true`, blocks the listing and opens a safety incident.

---

## 3. Missed Pickup (No-Show) Settlement

1. Once `pickupEnd + QR_LATE_GRACE_MINUTES` elapses without collection, `DETECT_NO_SHOWS` transitions `CONFIRMED` -> `NO_SHOW` and opens the configured `sellerDecisionHours` decision window (`12h` default).
2. **`RESOLD`**: Food price is refunded to the customer; the platform fee is retained.
3. **`UNSOLD`**: Food price is credited to the merchant's payable ledger (`NO_SHOW_FORFEITED`); the platform fee is retained.
4. **Decision Timeout**: Applies `platform_settings.no_show_default_outcome` (`REFUND_CUSTOMER` or `KEEP_FOR_MERCHANT`).

---

## 4. Customer Disputes & Accounting Invariant

Customers may submit a dispute (`I_WAS_THERE`, `STORE_CLOSED`, `WRONG_FOOD`, `OTHER`) within 24 hours of terminal state transitions (`COLLECTED`, `NO_SHOW`, `NO_SHOW_FORFEITED`, `CANCELLED`). Filing a dispute moves non-batched payables into `HELD_DISPUTE` until Admin resolves (`REFUND_FULL`, `REFUND_FOOD_ONLY`, or `UPHELD`).

Across all settled outcomes:
`amount_charged_paise = refunded_paise + merchant_gross_payable_paise + platform_fee_kept_paise`.
