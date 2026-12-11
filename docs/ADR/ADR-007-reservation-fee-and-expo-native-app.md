# ADR-007: Reservation-Fee Model & Native Expo Customer App

- **Status**: Superseded for commercial payment collection and itemized UX by [ADR-008](ADR-008-prepay-noshow-payouts-and-itemized-dietary-ux.md) (Expo mobile architecture decision remains active)
- **Date**: 2026-12-04

## Context

1. **Commercial & Regulatory Model Shift**: Collecting 100% of surplus food GMV online creates heavy working-capital float, merchant payout reconciliation risk, split-payment complexity, and multi-party GST/TCS burdens during early city launch (**Lakhimpur, Uttar Pradesh**). Instead, merchants prefer collecting their food price directly at the pickup counter (UPI / cash / store terminal), while Dezzlr charges a small refundable-under-policy **Reservation Fee** (`5%` rounded to nearest rupee, clamped `[₹5, ₹15]`) solely to eliminate frivolous holds and fund platform operations.
2. **Native Consumer App**: While the existing React PWA served well for desktop browser demos, distributing Dezzlr on Google Play and Apple App Store requires a native React Native codebase with native GPS permissions, push notifications (`expo-notifications`), encrypted token persistence (`expo-secure-store`), and offline-readable QR display.

## Decision

1. **Reservation-Fee Ledger Separation**:
   - Rework reservations around `FEE_PENDING -> PAYMENT_PENDING -> CONFIRMED -> COLLECTED`.
   - Calculate `reservationFeePaise` strictly on the backend using integer paise and snapshot active `platform_settings` on each order.
   - Retire food-order commissions and merchant payouts (`POST /admin/settlements/generate` returns `410 Gone`; historical `merchant_settlements` rows preserved read-only via forward-only migrations).
   - Implement a **2-step counter QR flow**: `POST /merchant/qr/inspect` previews due food and safety info; `POST /merchant/qr/collect` atomically records merchant-confirmed offline food payment (`UPI`, `CASH`, `CARD_OTHER`) + handover.
2. **Native Expo App (`apps/customer-mobile`) + Web Fallback (`apps/customer-web`)**:
   - Build a genuine React Native / Expo SDK 58 application (`apps/customer-mobile`) using Expo Router, React Hook Form + Zod, TanStack Query, SecureStore, Location, Push, and SVG QR tickets, configured with `eas.json` for EAS Android/iOS production builds.
   - Rename `apps/customer` -> `apps/customer-web` as a clean web fallback/demo client without throwing away working UI.
3. **Security Hardening**:
   - Move web SPAs off `localStorage` tokens to in-memory access tokens + `HttpOnly` refresh cookies (`dezzlr_refresh`), add fixed-window IP rate limits, fail closed on weak production secrets or `simulated_razorpay`, and move merchant KYC documents to private magic-byte-checked binary uploads (`PrivateStorageService`).

## Consequences

- Zero food-order money ever touches Dezzlr's payment gateway; Razorpay charges and refunds apply strictly to the ₹5–₹15 reservation fee.
- Native `.apk`/`.aab`/`.ipa` compilation still requires Android SDK / Xcode or EAS cloud access, while Metro Hermes exports and full API/MySQL integration suites run deterministically on any developer machine.
