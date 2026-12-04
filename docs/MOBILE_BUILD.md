# Mobile Build & Release Guide (`apps/customer-mobile`)

## 1. Stack & Architecture

- **Framework**: React Native `0.88.1` + **Expo SDK 58** (`expo@~58.1.1`) + **Expo Router** (`~58.0.34`)
- **State, Forms & Security**:
  - `@tanstack/react-query` for cached API queries and mutations
  - `react-hook-form` + `zod` (`@hookform/resolvers`) for typed auth, OTP, and support forms
  - `expo-secure-store` for hardware-backed access & refresh token storage
  - `expo-location` for GPS radius search (with fallback to Lakhimpur localities)
  - `expo-notifications` for Expo Push Token registration (`POST /notifications/push-tokens`)
  - `react-native-qrcode-svg` for offline-friendly pickup QR rendering
  - `src/i18n/translations.ts` for English (`en`) / Hindi (`hi`) UI switching

## 2. Environment Configuration

Create `apps/customer-mobile/.env` or configure EAS build environment variables:

```bash
# For Android Emulator talking to host API: http://10.0.2.2:3001/api/v1
# For iOS Simulator on same Mac:       http://127.0.0.1:3001/api/v1
# For physical phone on same LAN:       http://<your-mac-lan-ip>:3001/api/v1
# For staging / production:             https://api.dezzlr.in/api/v1
EXPO_PUBLIC_API_URL=https://api.dezzlr.in/api/v1
```

Notice `apps/customer-mobile/metro.config.js` is configured for this npm workspaces monorepo (`watchFolders` pointing to workspace root so `@dezzlr/shared` resolves cleanly).

## 3. Local Development & Verification

```bash
# TypeScript strict verification
npm run typecheck --workspace=@dezzlr/customer-mobile

# Export production Android & iOS Hermes JS bundles locally (no cloud needed)
EXPO_OFFLINE=1 npm run export:android --workspace=@dezzlr/customer-mobile
EXPO_OFFLINE=1 npm run export:ios --workspace=@dezzlr/customer-mobile

# Generate native android/ios Xcode & Gradle projects via Expo prebuild
EXPO_OFFLINE=1 npm run prebuild --workspace=@dezzlr/customer-mobile -- --platform android
```

Start development bundler:

```bash
npm run dev:customer-mobile
```

## 4. Building Signed `.apk`, `.aab`, and `.ipa` via EAS Build

Build profiles are defined in `apps/customer-mobile/eas.json`:
- `development`: Development client build for physical-device testing (`distribution: internal`)
- `preview`: Installable Android `.apk` for QA testing (`buildType: apk`)
- `production`: Signed Google Play `.aab` (`buildType: app-bundle`) and App Store `.ipa` (`autoIncrement: true`)

Steps on a build workstation or CI runner with Expo/EAS credentials:

```bash
npm install -g eas-cli
eas login
cd apps/customer-mobile

# Android internal QA APK
eas build --platform android --profile preview

# Android Play Store AAB & iOS App Store IPA
eas build --platform android --profile production
eas build --platform ios --profile production
```

> [!NOTE]
> **Verified Local Workstation Limitation**: On the current macOS build host, neither full **Xcode** + CocoaPods (`xcodebuild` reported Command Line Tools only) nor **Android SDK / Gradle / `adb`** is installed, and `eas` CLI is not authenticated. Consequently, TypeScript checks, offline Metro Hermes exports for both Android and iOS (`4.4 MB` `.hbc` bundles), and Android `expo prebuild --no-install` succeeded locally, while final `.apk`/`.aab`/`.ipa` native binary compilation must run either on a machine with Android Studio / Xcode installed or via `eas build` in Expo Application Services.
