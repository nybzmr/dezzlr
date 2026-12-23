# Customer mobile builds

Mobile engineers use this guide to configure the Expo customer app, export bundles and prepare signed builds.

## Configuration

The [app configuration](../apps/customer-mobile/app.json) uses `com.dezzlr.customer` on both platforms. Expo Router handles the payment return at `dezzlr://payment-result`. The app fetches the order from the API before displaying a ticket. SecureStore holds credentials. Location denial leaves locality search available.

The [build profiles](../apps/customer-mobile/eas.json) select the public API address. A rebuild applies URL changes. Public variables must contain no secrets.

| Profile | Distribution | Android Artifact | iOS Artifact | `EXPO_PUBLIC_API_URL` |
|---|---|---|---|---|
| `development` | `internal` (`developmentClient: true`) | Dev client `.apk` | Ad-hoc dev `.ipa` | `http://127.0.0.1:3001/api/v1` (override with Mac LAN IP for physical devices, e.g. `http://192.168.1.x:3001/api/v1`) |
| `preview` | `internal` | Internal `.apk` | Ad-hoc `.ipa` | `https://staging-api.dezzlr.com/api/v1` |
| `production` | `store` (`autoIncrement: true`) | Signed `.aab` | App Store `.ipa` | `https://api.dezzlr.com/api/v1` |

## Local verification

Metro reads `apps/customer-mobile/.env`. The iOS simulator uses loopback. The Android emulator reaches the host at `10.0.2.2`. A physical device requires a reachable host address.

```dotenv
EXPO_PUBLIC_API_URL=http://127.0.0.1:3001/api/v1
```

The repository root supplies the workspace commands.

```sh
npm run typecheck -w @dezzlr/customer-mobile
EXPO_OFFLINE=1 npm run export:android -w @dezzlr/customer-mobile
EXPO_OFFLINE=1 npm run export:ios -w @dezzlr/customer-mobile
npm run dev:customer-mobile
```

## Signed distribution

The release engineer configures Firebase Cloud Messaging v1 for Android and an Apple push key for iOS. The signing account must match the application identifier. Private keys stay in the credential service. The EAS CLI runs from the app directory.

```sh
cd apps/customer-mobile
eas credentials --platform android
eas credentials --platform ios
eas build --platform android --profile preview
eas build --platform ios --profile preview
eas build --platform android --profile production
eas build --platform ios --profile production
```

The [submission checklist](STORE_SUBMISSION.md) applies to the exact signed build.

```sh
eas submit --platform android
eas submit --platform ios
```

## Limitations

JavaScript exports do not validate signing, physical device permissions, store acceptance, deep links or push delivery.
