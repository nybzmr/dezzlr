# Mobile Build & Release Guide (`apps/customer-mobile`)

## 1. Stack & Architecture

- **Framework**: React Native `0.88.1` + **Expo SDK 58** (`expo@~58.1.1`) + **Expo Router** (`~58.0.34`)
- **Platform Identifiers & Deep Linking** (`apps/customer-mobile/app.json`):
  - **iOS Bundle Identifier**: `com.dezzlr.customer`
  - **Android Package**: `com.dezzlr.customer`
  - **Custom URL Scheme**: `dezzlr://` (used by `expo-web-browser` `openAuthSessionAsync` for hosted Razorpay checkout redirect `dezzlr://payment-result?orderId=...&status=success|failed`)
- **Key Modules**:
  - `@tanstack/react-query` for cached queries/mutations and checkout polling
  - `expo-web-browser` (`openAuthSessionAsync`) for Chrome Custom Tabs (Android) and `ASWebAuthenticationSession` (iOS)
  - `expo-secure-store` for hardware-backed access & refresh token storage
  - `expo-location` for GPS search with automatic fallback to Lakhimpur preset localities when permission is denied
  - `expo-notifications` for Expo Push Token registration (`POST /api/v1/notifications/push-tokens`)
  - `react-native-qrcode-svg` for high-contrast, sunlight-readable pickup QR rendering
  - `react-native-safe-area-context` for notched iOS and edge-to-edge Android safe areas

## 2. Environment Configuration (`EXPO_PUBLIC_API_URL`)

Build-profile API URLs are declared in `apps/customer-mobile/eas.json`:

| Profile | Distribution | Android Artifact | iOS Artifact | `EXPO_PUBLIC_API_URL` |
|---|---|---|---|---|
| `development` | `internal` (`developmentClient: true`) | Dev client `.apk` | Ad-hoc dev `.ipa` | `http://127.0.0.1:3001/api/v1` (override with Mac LAN IP for physical devices, e.g. `http://192.168.1.x:3001/api/v1`) |
| `preview` | `internal` | Internal `.apk` | Ad-hoc `.ipa` | `https://staging-api.dezzlr.com/api/v1` |
| `production` | `store` (`autoIncrement: true`) | Signed `.aab` | App Store `.ipa` | `https://api.dezzlr.com/api/v1` |

For local Metro runs without EAS, create `apps/customer-mobile/.env`:

```bash
# Android Emulator -> host API: http://10.0.2.2:3001/api/v1
# iOS Simulator    -> host API: http://127.0.0.1:3001/api/v1
# Physical device  -> host API: http://<your-mac-lan-ip>:3001/api/v1
EXPO_PUBLIC_API_URL=http://127.0.0.1:3001/api/v1
```

## 3. Local Verification

```bash
# TypeScript strict verification
npm run typecheck --workspace=@dezzlr/customer-mobile

# Export Android & iOS Hermes JS bundles locally
EXPO_OFFLINE=1 npm run export:android --workspace=@dezzlr/customer-mobile
EXPO_OFFLINE=1 npm run export:ios --workspace=@dezzlr/customer-mobile

# Generate native android/ios projects via Expo prebuild
EXPO_OFFLINE=1 npm run prebuild --workspace=@dezzlr/customer-mobile -- --platform android
EXPO_OFFLINE=1 npm run prebuild --workspace=@dezzlr/customer-mobile -- --platform ios

# Start Metro bundler
npm run dev:customer-mobile
```

## 4. Push Credentials Setup (Android FCM v1 & iOS APNs)

Expo Push Delivery requires platform push credentials configured in EAS before building `preview` or `production` binaries:

### Android — Firebase Cloud Messaging (FCM v1 Service Account)

1. In Firebase Console, create/open the project for `com.dezzlr.customer` and download a **Service Account JSON** (`Project Settings -> Service Accounts -> Generate new private key`).
2. Upload the FCM v1 service account key to EAS:

```bash
cd apps/customer-mobile
eas credentials --platform android
# Select profile (preview / production) -> Push Notifications (FCM V1) -> Upload Service Account Key JSON
```

### iOS — Apple Push Notification Service (APNs Key)

1. Ensure `com.dezzlr.customer` has the **Push Notifications** capability enabled in Apple Developer Portal.
2. Let EAS create or upload your **APNs `.p8` key** (Team ID + Key ID):

```bash
cd apps/customer-mobile
eas credentials --platform ios
# Select profile (preview / production) -> Push Notifications -> Manage your Apple Push Notifications Key
```

3. For internal iOS `preview` builds (ad-hoc distribution), register your test iPhone UDIDs first:

```bash
eas device:create
```

## 5. EAS Build & Store Submit Commands (Android & iOS)

Install and authenticate EAS CLI once:

```bash
npm install -g eas-cli
eas login
cd apps/customer-mobile
```

Run builds per platform and profile:

```bash
# Development client (Android APK + iOS internal ad-hoc)
eas build --platform android --profile development
eas build --platform ios --profile development

# Preview internal testing (Android APK + iOS internal/ad-hoc IPA)
eas build --platform android --profile preview
eas build --platform ios --profile preview

# Production store binaries (Android Play Store AAB + iOS App Store IPA)
eas build --platform android --profile production
eas build --platform ios --profile production

# Store submission (after production builds complete)
eas submit --platform android --profile production
eas submit --platform ios --profile production
```
