# App Store & Google Play Submission Checklist (`apps/customer-mobile`)

Unified pre-submission checklist covering **Google Play Console** and **Apple App Store Connect** for `com.dezzlr.customer`.

## 1. App Identity & Store Links

- **App Name**: `Dezzlr` (`slug: dezzlr-customer`)
- **Android Package**: `com.dezzlr.customer` (`eas build --platform android --profile production` -> signed `.aab`)
- **iOS Bundle Identifier**: `com.dezzlr.customer` (`eas build --platform ios --profile production` -> signed `.ipa`, `ITSAppUsesNonExemptEncryption: false`)
- **URL Scheme**: `dezzlr://` (used by hosted Razorpay checkout redirect `dezzlr://payment-result`)
- **Required Live HTTPS URLs** (enter in both Play Console & App Store Connect):
  - **Privacy Policy URL**: `https://dezzlr.in/privacy` (must match `/config/public` grievance contact & disclose prepay payment, optional location, OTP phone verification, and account deletion)
  - **Terms of Service / Cancellation & No-Show Policy URL**: `https://dezzlr.in/terms`
  - **Support & Grievance Contact URL**: `https://dezzlr.in/support`
  - **Web Account Deletion URL** (Google Play requirement alongside in-app deletion): `https://dezzlr.in/account/delete` (in-app deletion is implemented via `DELETE /api/v1/auth/me` under **Account -> Delete my account**)

## 2. Permissions & Business Model Disclosure

- **Business Model (Full Prepay)**: Customer pays `food price + platform fee (+ tax if configured)` online via Razorpay to reserve surplus food. **Nothing is paid at the store counter.**
- **Location Permission** (`ACCESS_FINE_LOCATION` / `NSLocationWhenInUseUsageDescription`): Optional foreground location for nearby store distance calculation; denying permission cleanly falls back to selecting a Lakhimpur locality preset.
- **Push Notifications** (`POST_NOTIFICATIONS` / APNs): Order confirmation tickets, 30-minute pickup reminders, refund status updates, and safety cancellation alerts.
- **Apple IAP Exception (Guideline 3.1.3(e))**: Explain clearly in **App Review Notes** that Dezzlr sells physical surplus food collected in person at local stores, so Apple In-App Purchase does not apply (Razorpay processes physical goods payment).

## 3. Google Play Console Data Safety & Apple Privacy Nutrition Labels

| Data Category | Collected | Purpose | Linked to Identity | Encrypted in Transit | Notes |
|---|---|---|---|---|---|
| **Name, Email, Verified Phone** | Yes | Account, OTP verification, order pickup code | Yes | Yes (HTTPS/TLS) | Required to reserve; deleted/anonymised via `DELETE /auth/me` |
| **Approximate / Precise Location** | Optional | Hyperlocal deal discovery & distance | No (query only) | Yes (HTTPS/TLS) | Never sold or shared with ad SDKs; manual locality fallback |
| **Purchase History & Order IDs** | Yes | Reservations, refunds, no-show & dispute history | Yes | Yes (HTTPS/TLS) | Card/UPI credentials handled strictly by Razorpay; never stored on device |
| **Device Push Token (FCM / APNs)** | Optional | Order & pickup push notifications | Yes | Yes (HTTPS/TLS) | Removed on logout and `DELETE /auth/me` |
| **Tracking Across Apps/Websites** | **No** | — | — | — | Declare **No Tracking** in App Store Connect and Play Data Safety |

## 4. Reviewer Test Login & Demo Flow

Provide a non-admin verified customer reviewer account in **App Access** (Play Console) and **Sign-In Information** (App Store Review):
- **Test Customer Email**: `<reviewer-customer-email>` (must have `verified_phone` set so reviewer can reserve directly without SMS delivery blockers, plus provide OTP test steps if testing phone verification)
- **Test Customer Password**: `<reviewer-customer-password>`
- **Checkout Mode**: Hosted Razorpay **TEST** mode (`PAYMENT_PROVIDER=razorpay` with `rzp_test_...`) and sample test UPI/card credentials (`success@razorpay` / Razorpay test Visa card) in Review Notes so reviewers can complete a reservation and verify the pickup QR screen.
- **Account Deletion Verification**: Include a disposable reviewer test account or register flow instructions showing **Account -> Delete my account** (note active holds/confirmed orders return HTTP 409 until closed, after which deletion succeeds and logs the user out).

## 5. Store Screenshots & Binary Submission Checklist

- [ ] **Google Play**: Upload production `.aab`, opt into **Play App Signing**, attach phone screenshots (`1080x1920`+) plus 7"/10" tablet if enabled.
- [ ] **App Store Connect**: Upload production `.ipa` (`eas submit --platform ios --profile production`), attach **6.7" iPhone** and **6.1" iPhone** screenshots (`supportsTablet: false`).
- [ ] **Required Screenshot Coverage**:
  1. Lakhimpur discovery feed showing prepay pricing (`Food + Platform fee` / total) and locality presets.
  2. Listing detail screen showing transparent `Food price`, `Platform fee`, `Total to pay now`, missed-pickup policy summary, and FSSAI/allergen disclosures.
  3. Hosted Razorpay checkout flow returning to app.
  4. Confirmed order screen with sunlight-readable QR ticket, backup pickup code, and pickup window countdown.
  5. Account tab showing verified phone status, language switcher (`English` / `हिन्दी`), and **Delete my account**.
- [ ] **Push Credentials Verified**: FCM v1 service account uploaded (`eas credentials --platform android`) and APNs `.p8` key active (`eas credentials --platform ios`).
