# App Store & Google Play Submission Checklist (`apps/customer-mobile`)

Unified pre-submission checklist covering **Google Play Console** and **Apple App Store Connect** for `com.dezzlr.customer`.

## 1. App Identity & Public Policy URLs

- **App Name**: `Dezzlr` (`slug: dezzlr-customer`)
- **Android Package**: `com.dezzlr.customer` (`eas build --platform android --profile production` -> signed `.aab`)
- **iOS Bundle Identifier**: `com.dezzlr.customer` (`eas build --platform ios --profile production` -> signed `.ipa`, `ITSAppUsesNonExemptEncryption: false`)
- **URL Scheme**: `dezzlr://` (used by hosted Razorpay checkout redirect `dezzlr://payment-result`)
- **Required Live HTTPS URLs**:
  - **Privacy Policy URL**: `https://dezzlr.in/privacy`
  - **Terms of Service / Cancellation & No-Show Policy URL**: `https://dezzlr.in/terms`
  - **Support & Grievance Contact URL**: `https://dezzlr.in/support`
  - **Web Account Deletion URL**: `https://dezzlr.in/account/delete` (in-app deletion triggers `DELETE /api/v1/auth/me` from **You -> Delete my account**)

## 2. Permissions & Business Model Disclosure

- **Full Online Prepay**: Customers pay `food price + platform fee (+ tax if configured)` via Razorpay upfront and present their QR or 6-character code at the counter. No money is collected at pickup.
- **Location Permission** (`ACCESS_FINE_LOCATION` / `NSLocationWhenInUseUsageDescription`): Optional foreground location for nearby distance calculation; denying permission falls back to manual city/locality selection.
- **Push Notifications** (`POST_NOTIFICATIONS` / APNs): Order confirmation tickets, pickup reminders, refund notifications, and followed store batch alerts.
- **Apple IAP Guideline 3.1.3(e)**: Explain in **App Review Notes** that Dezzlr fulfills physical food items collected in person at local bakeries/stores, exempting checkout from Apple In-App Purchase.

## 3. Data Safety & Privacy Disclosures

| Data Category | Collected | Purpose | Linked to Identity | Encrypted in Transit | Notes |
| --- | --- | --- | --- | --- | --- |
| **Name, Email, Verified Phone** | Yes | Account authentication, OTP check, order pickup code | Yes | Yes (HTTPS/TLS) | Anonymized via `DELETE /auth/me` |
| **Approximate / Precise Location** | Optional | Nearby listing search & distance display | No (query only) | Yes (HTTPS/TLS) | Manual locality selection supported |
| **Order & Refund History** | Yes | Bookings, pickup verification, disputes, refunds | Yes | Yes (HTTPS/TLS) | Card/UPI secrets handled strictly by Razorpay |
| **Device Push Token (FCM / APNs)** | Optional | Order and pickup notifications | Yes | Yes (HTTPS/TLS) | Deleted on logout and `DELETE /auth/me` |
| **Tracking Across Apps/Websites** | **No** | — | — | — | Declare **No Tracking** in both consoles |

## 4. App Review Test Account

Supply a dedicated non-admin customer reviewer account in **App Access** (Google Play) and **Sign-In Information** (App Store Connect):
- **Reviewer Email**: `<reviewer-customer-email>` (pre-verified phone attached so checkout can be tested end-to-end without SMS blockers, plus OTP test instructions if reviewing verification)
- **Reviewer Password**: `<reviewer-customer-password>`
- **Checkout Mode**: Hosted Razorpay test mode (`PAYMENT_PROVIDER=razorpay` with test key credentials) and test UPI/card instructions in Review Notes.
- **Account Deletion Test Note**: Provide a disposable test account or registration flow instructions demonstrating **You -> Delete my account** (blocked with `409 Conflict` if active holds, confirmed orders, no-show decisions, or open disputes exist).

## 5. Binary & Visual Asset Checklist

- [ ] **Google Play**: Upload production `.aab`, configure **Play App Signing**, and attach phone screenshots (`1080x1920`+).
- [ ] **App Store Connect**: Upload production `.ipa` (`eas submit --platform ios --profile production`) and attach **6.7" iPhone** and **6.1" iPhone** screenshots (`supportsTablet: false`).
- [ ] **Screenshot Coverage**:
  1. `Tonight` feed showing itemized Veg (Eggless) / Contains Egg / Non-Veg badges, pickup time slots, and transparent prepay pricing.
  2. Listing detail view with item breakdown, fee lines, missed-pickup summary, and FSSAI/allergen disclosures.
  3. Hosted Razorpay checkout flow returning to `Orders`.
  4. `Orders` tab (`Active` / `Past`) with sunlight-readable QR pass, 6-character code, pickup window banner, and countdown.
  5. `You` profile view with profile editor, diet preference (`Veg (Eggless)`, `Veg + Egg`, `Non-Veg`), invite code, language toggle (`English` / `हिन्दी`), and **Delete my account**.
- [ ] **Push Credentials Verified**: FCM v1 service account configured (`eas credentials --platform android`) and APNs `.p8` key active (`eas credentials --platform ios`).
