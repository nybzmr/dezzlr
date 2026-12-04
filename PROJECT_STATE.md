# Project State

**Last Updated**: 2026-12-04  
**Status**: Core Business-Model Transformation, Lakhimpur Launch Config, Native Expo App, Security Hardening & Verification Complete (Local Native Binary Compilation & Legal/CA Sign-Offs Pending — Details Below)

## Milestone Summary

| Phase | Scope | Status |
|---|---|---|
| Schema & Shared Domain | Forward-only SQL migrations `002` & `003`; integer-paise fee engine (`min(15, max(5, round(0.05 * foodSubtotal)))`), state machine, Lakhimpur presets, Zod schemas | Done |
| Backend Transformation | Reservation-fee checkout (`FEE_PENDING` -> fee-only gateway intent), 2-step QR inspect + offline food payment confirmation, all 5 job handlers + dead-lettering, retired settlements (`410`), Lakhimpur demo seeds | Done |
| Security & Ops Hardening | Prod fail-closed env validation, Helmet CSP, IP rate limits, HttpOnly cookies + in-memory web tokens, private multipart KYC upload (`PrivateStorageService`), DB backup/restore scripts & production Docker Compose | Done |
| Native Customer Mobile App | New `@dezzlr/customer-mobile` (Expo SDK 58, Expo Router, React Hook Form, Zod, TanStack Query, SecureStore, Location, Push, QR SVG, EN/HI toggle, EAS config) | Done (JS/Hermes exported; native `.apk`/`.ipa` requires Android SDK/Xcode or EAS cloud) |
| Web Applications | Renamed legacy web PWA -> `@dezzlr/customer-web`; reworked `@dezzlr/merchant` (2-step QR + offline pay confirm, private PDF upload, removed settlements) & `@dezzlr/admin` (Dezzlr fee vs store food metrics, Fee & Policy editor, Incidents desk) | Done |
| Automated Testing & Benchmarks | Expanded unit tests, rewritten integration/concurrency suite, updated Lakhimpur performance benchmarks | Done |
| Documentation & Compliance | Architecture, Reservation Fee Policy, API, Database, Regulatory Compliance, Deployment, Mobile Build & Store Submission guides | Done |

## Verified Automated Checks (Latest Run)

- **`npm run typecheck`**: Exited `0` across `@dezzlr/shared`, `@dezzlr/api`, `@dezzlr/customer-web`, `@dezzlr/customer-mobile`, `@dezzlr/merchant`, and `@dezzlr/admin`.
- **`npm run test:unit`**:
  - `@dezzlr/shared`: **6 / 6 passing** (`shared.test.ts` — fee calculation bounds, optional GST split, discount percent, state machine, listing & QR collection schemas).
  - `@dezzlr/api`: **7 / 7 passing** (`core.spec.ts` — scrypt auth, QR HMAC tamper check, Razorpay HMAC verification, pickup code format, TTL cache, prod env secret rejection, private storage magic-byte & HMAC query validation).
- **`npm run test:integration`**: **7 / 7 passing** against local MySQL (`dezzlr_test`) — full KYC-to-collection E2E, 80-buyer concurrency race (`0` overselling), 35-scan single-use QR race (`1` collected, `34` `409`), private KYC file isolation + staff location scoping, payment-failure/expiry/customer-cutoff/merchant-unsafe-food refunds, webhook deduplication + dead-letter job verification, dynamic fee snapshot isolation, phone OTP verification, and `429` rate limit enforcement.
- **`npm run test:bench`**: Measured `303.3 req/s` discovery (`p95 = 39.81 ms`), `0` oversell under 200 concurrent reservations (`p95 = 115.69 ms`), `1` collected / `49` `409` under 50 concurrent 2-step QR collections (`p95 = 32.83 ms`).
- **`npm run build`**: Full production build succeeded across `@dezzlr/shared`, `@dezzlr/api`, `@dezzlr/customer-web`, `@dezzlr/merchant`, and `@dezzlr/admin`.
- **Expo Mobile Bundle & Prebuild Verification**:
  - `EXPO_OFFLINE=1 npm run export:android --workspace=@dezzlr/customer-mobile` -> `4.4 MB` Android Hermes `.hbc` bundle + 45 assets exported cleanly (`exit 0`).
  - `EXPO_OFFLINE=1 npm run export:ios --workspace=@dezzlr/customer-mobile` -> `4.4 MB` iOS Hermes `.hbc` bundle + 42 assets exported cleanly (`exit 0`).
  - `EXPO_OFFLINE=1 npm run prebuild --workspace=@dezzlr/customer-mobile -- --platform android` generated native Android project cleanly (`exit 0`).
- **Database Backup / Restore**: `scripts/db-backup.sh` and `scripts/db-restore.sh` verified cleanly against local MySQL with SHA-256 verification and zero errors.

## Honest Gaps & Pre-Launch Blockers

1. **Native Mobile Binary Builds (`.apk`/`.aab`/`.ipa`)**: Cannot be compiled directly on this workstation because Android Studio / Android SDK / Gradle and full Xcode / CocoaPods are not installed (only Xcode Command Line Tools are present), and EAS CLI / store credentials are not configured.
2. **External Production Credentials**: Live Razorpay keys/webhook secret, SMS OTP provider gateway integration (currently dev/staging OTP returns preview outside `production`), and production Expo Push credentials are configuration dependencies before launch.
3. **Legal / CA Sign-Offs Required**: Reservation fee GST tax mode defaults to `UNCONFIGURED_PENDING_CA_REVIEW`; named Grievance Officer details and formal FSSAI / Consumer Protection (E-Commerce) Rules legal review are mandatory prior to public Lakhimpur launch. See [docs/REGULATORY_COMPLIANCE.md](docs/REGULATORY_COMPLIANCE.md).
