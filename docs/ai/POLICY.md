PRODUCT POLICY (do not deviate; if a phase seems to conflict, stop and report)

Terminology: the DB columns reservation_fee_paise / reservation_fee_tax_paise keep their names but now mean the PLATFORM FEE. In API responses and UI use platformFeePaise / platformFeeTaxPaise.

1. Pay now = food subtotal + platform fee (+ tax if configured). The customer pays the full amount online to reserve. Nothing is paid at the counter.
2. Platform fee = existing formula (percent of food subtotal, clamped between min and max paise), stored in a per-order snapshot as today.
3. Customer cancels at least cancellation_refund_cutoff_minutes before pickup slot start: full refund (food + fee) if refund_fee_on_early_cancel = 1 (default), otherwise food only.
4. Customer cancels later than that cutoff, or never collects: the order goes to the seller-decision flow (rule 6).
5. Merchant cancels, stock unavailable, or unsafe food: always a full refund including the platform fee.
6. NO-SHOW: when pickup_slot_end + QR_LATE_GRACE_MINUTES has passed and the order is still CONFIRMED, it becomes NO_SHOW. The seller has seller_decision_hours (default 12) to choose:
   - RESOLD (I sold this stock elsewhere): refund the FOOD portion to the customer. The platform fee is kept by the platform.
   - UNSOLD (I could not sell it): the seller keeps the food portion. The platform fee is kept by the platform.
   - No decision by the deadline: apply no_show_default_outcome (default REFUND_CUSTOMER, which behaves like RESOLD).
7. The customer can dispute within 24 hours of a no-show settlement. An open dispute freezes the merchant payout for that order until an admin resolves it.
8. Merchants are paid out for COLLECTED orders and for FORFEITED (UNSOLD) orders, after payout_hold_hours (default 24) with no open dispute. Payouts are manual UPI/bank transfers recorded by an admin in batches. The platform never refunds its own fee in the no-show path.
9. Conservation invariant for every order: amount_charged = refunded + merchant_share + platform_retained. Tests must assert this.