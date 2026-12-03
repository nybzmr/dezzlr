# ADR-005: Payment Idempotency, Delayed Webhooks & Reservation Expiry

- **Status**: Accepted
- **Date**: 2026-12-04

## Context

In surplus food reservations, inventory is scarce (often 1–10 items). Payment gateways (like Razorpay) deliver webhooks asynchronously, can retry identically multiple times, or can deliver `payment.captured` slightly after a 5-minute reservation window expires.

## Decision

1. **Idempotent Payment Attempts**: Every checkout initialization takes/generates a client `idempotencyKey` (`UNIQUE` per attempt) and creates a `gateway_order_id`. Retrying checkout returns the existing active payment intent instead of creating duplicate charges.
2. **Webhook Deduplication & Signature Verification**:
   - All Razorpay webhook payloads are verified against the raw request body using `HMAC-SHA256` (`X-Razorpay-Signature`) and `crypto.timingSafeEqual`.
   - `payment_webhook_events` enforces `UNIQUE (provider, provider_event_id)`. Duplicate deliveries immediately return `200 OK` (`deduplicated: true`) without side effects.
3. **Grace Window & Delayed Capture Protection**:
   - Reservations hold inventory for `RESERVATION_TTL_SECONDS` (300s). The expiry worker sweeps holds once `NOW(3) > reservation_expires_at + RESERVATION_EXPIRY_GRACE_SECONDS` (10s grace for in-flight checkout callbacks).
   - If a `payment.captured` event arrives while order is still `RESERVED` (or `PAYMENT_PENDING`), the transaction locks the order row (`FOR UPDATE`), transitions `orders.status -> CONFIRMED`, generates `qr_nonce` + `pickup_code`, and schedules customer notification.
   - If a delayed `payment.captured` arrives **after** the reservation already moved to `EXPIRED` and stock returned to the public pool, we **never oversell**: the order moves to `REFUND_REQUIRED` and an atomic `AUTO_REFUND` background job refunds the payment and notifies the customer.
4. **Failure Release**: If `payment.failed` arrives while `RESERVED`, inventory is released immediately (`available_qty += qty`, `reserved_qty -= qty`), preventing artificial stock starvation.
