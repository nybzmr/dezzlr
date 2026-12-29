# Pricing, Cancellation & Settlement Policy

Developers and finance operators use this policy to calculate checkout totals, refunds and merchant earnings.

The full online prepay model charges the food price, platform fee and applicable fee tax at checkout. The ledger records merchant liabilities. External transfer execution and [permission to operate the payment arrangement](PILOT.md#payment-decision) require independent verification.

---

## 1. Checkout Pricing Breakdown

Pricing is calculated strictly in integer paise by [`calculateOrderTotals`](../packages/shared/src/money.ts):

1. **Food Price (`foodSubtotalPaise`)**: `sum(quantity * listing.discountedPricePaise)`.
2. **Platform Fee (`platformFeePaise`)**: Configured percentage (`feePercentBps`) rounded to the nearest whole rupee (`100` paise) and clamped between `feeMinPaise` and `feeMaxPaise` (default config: `5%`, minimum `₹5`, maximum `₹15`).
3. **Platform Fee Tax (`platformFeeTaxPaise`)**: Computed from `platform_settings.tax_mode` and `tax_rate_bps` (`0` when the tax configuration is pending or `EXEMPT`; exclusive GST on the platform fee when `GST_EXCLUSIVE`).
4. **Total Paid Online (`totalPayablePaise`)**: `foodSubtotalPaise + platformFeePaise + platformFeeTaxPaise`.

No balance is collected at the pickup counter.

---

## 2. Cancellation and late payments

**No cancellation after payment.** Customers can release an unpaid hold. Expiry also returns held stock after the configured hold and expiry grace. Releasing a hold closes it. A capture arriving after release is refunded in full.

If a store cancels or cannot fulfil an order, including a food safety stop, refund the full amount charged, including the platform fee and applicable tax. This is the required outcome. [A listing block alone does not protect all paid orders](REGULATORY_COMPLIANCE.md#food-listings).

After expiry, the API checks the booked slot and every listing under lock. It can confirm only if the food is still valid and every quantity is available. If recovery fails, leave an authorization uncaptured or queue a full refund of a captured charge. Replaying the same capture changes nothing. A distinct verified capture for the same order is refunded once in full.

## 3. Missed pickups

After pickup ends and the configured QR grace period elapses, `DETECT_NO_SHOWS` moves an uncollected confirmed order directly to `NO_SHOW_FORFEITED`. The customer gets no refund for missing pickup. The merchant earns the food price through the normal payout hold and the platform retains its fee. Reserved units are consumed. No merchant action is required.

## 4. Disputes

Customers have 24 hours from collection to report wrong or unsafe food. For missed pickups the 24 hours start at the recorded missed pickup. Customers may report a closed shop, an on-time arrival, wrong or unsafe food, or another issue. Open disputes hold eligible merchant funds. Admins can choose `UPHELD` or `REFUND_FULL`. If the customer wins, refund the full charge including the fee. Void the merchant payable or record a negative adjustment for a batched or paid amount. The manual refund API cannot override dispute resolution.

## 5. Accounting

For each settled sale, charged paise equal processed refunds plus the net merchant payable plus retained platform fees and tax. Pending refunds reserve the refundable balance and stay out of processed totals. Duplicate charges and their reversals are counted separately in `duplicateCharges` on the finance summary. Every extra charge is either outstanding or refunded. A failed refund needs follow-up through the jobs queue.

## Limitations

The bank transfer occurs outside the application. An unconfigured tax rate requires confirmation before live billing.
