# Reservation Fee, Cancellation & Direct Payment Policy

## 1. Two-Stream Commercial Separation

Dezzlr operates strictly as a **pickup reservation & discovery intermediary**:

- **Online Payment to Dezzlr**: Only the small platform **Reservation Fee** (`reservation_fee_paise` + any configured tax `reservation_fee_tax_paise`). Dezzlr issues a standalone fee receipt (`DZ-FEE-YYYYMMDD-XXXXXX`).
- **Offline Payment to Merchant**: The **Discounted Food Price** (`food_subtotal_paise`) is paid **100% directly by the customer to the merchant at pickup** via UPI, cash, or the merchant's counter terminal. The merchant issues the direct food invoice to the customer.
- **No Food Settlements**: Dezzlr never collects, custodies, splits, or settles food-order revenue (`POST /api/v1/admin/settlements/generate` is permanently retired with `410 Gone`).

## 2. Reservation Fee Formula (Integer Paise)

All fee math executes strictly on the backend (`packages/shared/src/money.ts`) in integer paise, once per reservation order (not per item), using a live snapshot from `platform_settings`:

```text
rawFeePaise = roundHalfUp((foodSubtotalPaise * feePercentBps) / 10000)
roundedRupees = roundHalfUp(rawFeePaise / 100)
clampedPaise = clamp(roundedRupees * 100, feeMinPaise, feeMaxPaise)
```

Default configuration (`5%`, minimum `₹5`, maximum `₹15`, nearest rupee rounding):

| Discounted Food Subtotal | 5% Raw | Nearest-Rupee Clamped Reservation Fee | Customer Pays Now (Dezzlr) | Customer Pays at Pickup (Store) |
|---|---|---|---|---|
| ₹60 (`6000` p) | ₹3.00 | **₹5** (`500` p) — min applied | **₹5** | **₹60** |
| ₹100 (`10000` p) | ₹5.00 | **₹5** (`500` p) | **₹5** | **₹100** |
| ₹150 (`15000` p) | ₹7.50 | **₹8** (`800` p) — half-up rounded | **₹8** | **₹150** |
| ₹200 (`20000` p) | ₹10.00 | **₹10** (`1000` p) | **₹10** | **₹200** |
| ₹300 (`30000` p) | ₹15.00 | **₹15** (`1500` p) — max applied | **₹15** | **₹300** |
| ₹500 (`50000` p) | ₹25.00 | **₹15** (`1500` p) — max cap | **₹15** | **₹500** |

### Configuration Isolation & Tax Separation

- Admin updates via `PATCH /api/v1/admin/settings` mutate future reservations only. Every created order saves `fee_config_snapshot_json` on `orders`.
- Tax handling (`tax_mode`) defaults to **`UNCONFIGURED_PENDING_CA_REVIEW`** (`tax_rate_bps = 0`). No unverified GST percentages are hardcoded; once a Chartered Accountant approves the applicable GST mode (`GST_EXCLUSIVE` or `GST_INCLUSIVE` + SAC code), the Admin Settings panel enables explicit tax-line rendering separately from the base fee.

## 3. Cancellations, No-Shows, and Food Safety Refunds

| Scenario | Inventory Action | Reservation Fee Treatment |
|---|---|---|
| **Unpaid / Expired Hold** (`5m` TTL elapsed) | Released back to `ACTIVE` | No charge captured (`UNPAID`) |
| **Payment Failed (`payment.failed` webhook)** | Released immediately | No charge captured (`FAILED`) |
| **Delayed Fee Capture After Expiry** | Not re-allocated (zero overselling) | Order -> `REFUND_REQUIRED`; `AUTO_REFUND` worker refunds full reservation fee |
| **Customer Cancels Before Cutoff** (`>= 30 mins` before `pickupSlotStart`, configurable) | Released back to merchant stock | Automatic full reservation-fee refund (`AUTO_REFUND`) |
| **Customer Cancels Inside Cutoff** (`< 30 mins` before pickup start) | Released back to merchant stock | Reservation fee **non-refundable** (disclosed before checkout) |
| **Customer No-Show (pickup window closes)** | Marked expired/uncollected | Reservation fee **non-refundable** |
| **Merchant Cancels (Stock Unavailable)** | Released / cancelled | Automatic full reservation-fee refund + customer notification |
| **Merchant / Admin Stops for Unsafe Food** | Listing blocked (`MODERATED_BLOCKED`), stock **not** returned | Automatic full reservation-fee refund + urgent customer notification & safety incident log |
