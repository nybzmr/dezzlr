# App Store & Google Play Submission Checklist

## 1. App Identifiers & Metadata (`apps/customer-mobile/app.json`)

- **App Name**: `Dezzlr` (`slug: dezzlr-customer`)
- **Android Package**: `com.dezzlr.customer` (configured in `app.json`)
- **iOS Bundle Identifier**: `com.dezzlr.customer` (configured in `app.json`; enable Push Notifications capability in Apple Developer Portal)
- **URL Scheme**: `dezzlr://`

## 2. Permissions Justification

| Permission | API Used | Store Justification Copy |
|---|---|---|
| `ACCESS_FINE_LOCATION` / `NSLocationWhenInUseUsageDescription` | `expo-location` | Show nearby verified surplus food stores and compute pickup distance in km. Users can also pick Lakhimpur neighborhoods manually without granting GPS. |
| Push Notifications | `expo-notifications` | Send reservation confirmation receipts, 30-minute pickup window reminders, refund updates, and urgent food-safety cancellation alerts. |
| Encrypted Device Storage | `expo-secure-store` | Store rotating session refresh tokens securely on-device (no sensitive payment card/UPI credentials stored). |

## 3. Google Play Console Checklist

1. Build signed Android App Bundle via `eas build --platform android --profile production`.
2. Opt into **Play App Signing** and upload Play Upload Key certificate.
3. **Data Safety Form**:
   - **Location (Precise / Approximate)**: Optional; app functionality (hyperlocal pickup search); not sold or shared with third-party ad SDKs.
   - **Personal Info (Name, Email, Phone)**: Required for reservation account, pickup verification, and OTP; encrypted in transit (HTTPS/TLS).
   - **Financial Info**: Reservation fee checkout handled by PCI-DSS Level 1 Razorpay SDK/Gateway; Dezzlr never stores raw card/UPI credentials; food payments occur offline at store pickup.
   - **Account Deletion URL**: Provide web account deletion / grievance contact link as required by Play policy.
4. **Store Listing Copy**: Explicitly state that Dezzlr collects only a small pickup reservation fee online and the food price is paid directly at the store counter upon pickup.
5. **App Access / Test Credentials**: Supply a non-production reviewer account or live Lakhimpur test store reservation instructions + Razorpay test card/UPI sandbox toggle if submitting a review build.

## 4. Apple App Store Connect Checklist

1. Build `.ipa` via `eas build --platform ios --profile production` and submit with `eas submit --platform ios`.
2. **Privacy Nutrition Labels**: Declare Email, Name, Phone Number, Precise/Coarse Location (Linked to User, App Functionality), and Push Device ID; mark **No Tracking** across third-party apps/websites.
3. **Review Guidelines 3.1.1 / 3.1.3(e) (Goods & Services Outside App)**: Physical surplus food consumed offline qualifies under physical goods/services (Reader/Physical Goods exception to Apple In-App Purchase), **never** use Apple IAP for food reservation fees or physical food orders. Clearly explain this in App Review Notes.
4. **App Store Screenshots & Metadata**: Provide 6.7" & 6.1" iOS screenshots showing transparent fee split (`Pay now` vs `Pay at pickup`), Lakhimpur store pickup hours, allergen disclosures, and QR ticket screen.
5. **Pre-Submission Legal Links**: Live HTTPS URLs for Privacy Policy, Terms of Service, Support URL, and Grievance Officer contact.
