# ADR-006: Single-Use Cryptographic QR Credentials & Staff Isolation

- **Status**: Accepted
- **Date**: 2026-12-04

## Decision

1. **Issued Only After Confirmation**: QR tokens (`qr_nonce`, `qr_token_hash`, 6-char `pickup_code`) are generated exclusively inside the confirmation transaction when `orders.status` transitions to `CONFIRMED`. Unpaid reservations never receive a pickup credential.
2. **Token Structure**: `DZ1.<base64url(payload)>.<base64url(hmac_sha256)>` where `payload` contains `{ v: 1, oid, mid, lid, nonce, exp }`.
3. **Defense-in-Depth Verification**:
   - **Authentication & RBAC**: Endpoint requires valid JWT with `MERCHANT_OWNER` or `MERCHANT_STAFF`.
   - **Merchant & Location Isolation**: Verifies an active `merchant_staff` record (or `merchants.owner_user_id`) linking `actor.id` to `order.merchant_id` (and `order.location_id` when staff is location-scoped). Cross-merchant scans fail with `403 Forbidden`.
   - **Signature & Nonce Match**: Verifies HMAC signature via `timingSafeEqual` and checks `nonce === order.qr_nonce`.
   - **Atomic Single-Use Lock**: Inside an InnoDB transaction, `SELECT ... FROM orders WHERE id = ? FOR UPDATE` validates `status === 'CONFIRMED'` and pickup window bounds (`pickup_start - early_grace <= NOW <= pickup_end + late_grace`). Only then does it update `status = 'COLLECTED'`, increment `food_listings.collected_qty`, and append `order_events` + `audit_logs`.
   - **Concurrency Guarantee**: Concurrent scans of the same token serialize on the `orders` row lock; the first returns `200 OK`, and all subsequent/concurrent scans return `409 Conflict (ORDER_ALREADY_COLLECTED)`.
