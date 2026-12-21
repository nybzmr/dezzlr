# Store submission

Mobile release engineers use this checklist for Google Play and App Store Connect submissions.

## Identity and public pages

The signed application uses `com.dezzlr.customer` and the `dezzlr://` scheme. The release engineer verifies the build number, signing credentials and environment against the [build configuration](MOBILE_BUILD.md). The release engineer checks each [customer route](../apps/customer-web/src/App.tsx) on the configured HTTPS origin. The planned customer origin is `https://dezzlr.com`.

| Purpose | Route | Access |
|---|---|---|
| Privacy | `/legal/privacy` | Public |
| Terms | `/legal/terms` | Public |
| Refunds | `/legal/refunds` | Public |
| Support | `/help` | Contact information is public |
| Account deletion | `/account/delete` | Sign-in required |

## Device checks

1. The tester signs in with a dedicated customer account. The account has a verified phone and no administrative privileges. Store access instructions contain no production credentials.
2. Denying location permission leaves locality search available. Notification denial leaves order status accessible. Store disclosures cover account data, location, transactions, diagnostics and push tokens according to actual collection.
3. A physical food order uses hosted checkout. The return link opens the app. Server confirmation enables the pickup ticket. The counter collects no additional payment.
4. The tester verifies account deletion, support, dispute access and failed checkout recovery. Screenshots show synthetic data and match the signed build. Icons, splash assets and permission descriptions match the store listing.

## Limitations

The deletion screen redirects signed-out visitors to the account page. A public deletion instructions page requires separate verification. Submission requires working DNS, public pages, provider credentials and physical device testing. A successful export provides no store approval.
