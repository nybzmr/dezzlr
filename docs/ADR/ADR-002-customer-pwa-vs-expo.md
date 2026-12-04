# ADR-002: Mobile-First Customer React PWA vs React Native (Expo)

- **Status**: Superseded in Phase 2 by [ADR-007](ADR-007-reservation-fee-and-expo-native-app.md) (`apps/customer` renamed to `apps/customer-web`; native `apps/customer-mobile` added on Expo SDK 58)
- **Date**: 2026-12-04
- **Context**: The brief prefers React Native with Expo for the Customer Mobile Application and React for Merchant and Admin web dashboards. Inspection of the local environment shows neither Xcode (iOS Simulator) nor Android Studio / `adb` (Android Emulator) is installed.

## Options Evaluated

1. **React Native with Expo**
   - Pros: Native mobile store distribution (`.ipa`/`.apk`), native camera/push SDKs.
   - Cons: Cannot build or verify native iOS/Android binaries locally without Xcode/Android SDK; running under Expo Web (`react-native-web`) adds Metro bundler complexity and CSS/SVG differences while still running in a browser.
2. **Mobile-First React 19 + Vite PWA (`apps/customer`)**
   - Pros:
     - Runs natively in desktop and mobile browsers (with responsive 430px mobile app shell, bottom navigation, touch controls, Web Geolocation API, PWA manifest, and high-contrast QR ticket screen).
     - Shares `@dezzlr/shared` Zod schemas, types, pricing, and state constants directly with `apps/merchant` and `apps/admin`.
     - Enables deterministic end-to-end verification across Customer -> Merchant -> Admin in real browsers on ports `5173`, `5174`, and `5175` with zero session cookie/storage collisions.
   - Cons: Does not compile to App Store / Play Store binaries directly.

## Decision

Build **`apps/customer`** as a **Mobile-First React + TypeScript + Vite PWA** for the MVP, keeping 100% of business logic, pricing, reservation countdown rules, and QR token formatting in the versioned REST API (`/api/v1`) and `@dezzlr/shared`.

## Consequences

- A React Native / Expo client can be added in Phase 2 against the exact same `/api/v1` endpoints with zero backend rework.
