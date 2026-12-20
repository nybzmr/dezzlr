# Security model

The [Compose deployment](../docker-compose.yml) trusts the host, its operators and one reverse proxy. Customer devices, portal input, pickup credentials and incoming payment events all cross trust boundaries. A host compromise exposes the API, its configuration, local database and mounted files together.

## Request boundaries

| Boundary | Enforcement | Residual risk |
|---|---|---|
| Internet to [Caddy](../deploy/Caddyfile) | Publish HTTPS through Caddy. Each portal has its own origin, static assets and content security policy. Proxy API requests to the private Nest service. | The API trusts one proxy hop. Revisit IP attribution before adding another proxy. Inline styles are allowed. |
| Browser to [auth](../apps/api/src/modules/auth) | Bearer access tokens, rotating refresh tokens and host-only HttpOnly, SameSite=Lax refresh cookies scoped to the auth path with Secure enabled in production. Browser auth POSTs check the configured origins. | Origin checks complement server authorization. A stolen active session or compromised page can still act as its user. |
| Expo to API | [SecureStore](../apps/customer-mobile/src/lib/storage.ts) stores the session. Refresh sends the token in the request body. Clients without browser origin or fetch-site headers use JSON for auth POSTs. | Device storage, deep links and hosted checkout still need physical-device validation. |
| Provider to API | [Payment handlers](../apps/api/src/modules/payments) verify webhook signatures over the raw body. Verify checkout details against gateway records and local amount, currency and order. Deduplicate receipts and charges independently. | A signed event can be delayed or repeated. See [reconciliation](CONSISTENCY.md#lost-messages-and-retries). |

## Who may act

The global guard checks identity and role. Handlers must also bind each record to its customer, merchant or permitted location. See the [route inventory](review/ROUTES.md) and [guard implementation](../apps/api/src/modules/auth/auth.guard.ts).

- Visitors can browse published inventory. Customers need verified phones to reserve. Production Compose uses SMS verification, disables email delivery and supplies no Google client IDs. Existing password login remains available.
- Owners manage their shop, staff and payout destination. Staff collect within their assigned scope. [Collection](../apps/api/src/modules/qr-collection) checks merchant, location, time and order state. QR verification also checks signature, nonce and stored token hash. Keep both QR and manual code private. Someone who sees a valid credential could present it first.
- Admins review private documents, resolve disputes and record refunds and payouts. Audit records support investigation. Role checks alone cannot establish cross-account isolation for every handler.

## Data and abuse controls

- [SMS controls](DEPLOYMENT.md#sms-and-push-delivery) share a MySQL cap of 200 paid requests per IST day, with warnings at 150 and critical status at 200. These are configured policy limits. A timeout can consume budget. IP counters and same-number in-flight protection are process-local.
- Private KYC files and public media use separate volumes. Authorized document responses disable caching. File signature checks leave full content validation open. Restrict access to stored webhook payloads, audit records, uploads and backups.
- Bank account numbers use AES-256-GCM. Holder names, IFSC, last four digits and UPI addresses lie outside that field. [Offline key rotation](DEPLOYMENT.md#offline-bank-account-key-rotation) requires stopped writers and retention of recovery keys.
- Use distinct production secrets and keep them outside Git. Protect metrics and database access on the private network. Structured diagnostics use request IDs and reviewed fields. Never copy OTPs, bearer tokens, pickup codes or raw payment payloads into support tickets.

## Phase 2 evidence

16 December 2026, hardening through a2a0fb9. These observations describe that revision and its local or mocked integrations. See [findings](review/FINDINGS.md) for the corresponding fixes. The [route inventory](review/ROUTES.md#route-test-and-result) supersedes the earlier route counts.

The original review exercised separate customer and merchant teams, location-scoped counter access, concurrent collection and payout access. QR and manual pickup checks included both inclusive window boundaries and requests one millisecond outside. The rotation test checked encrypted bank numbers and unchanged account metadata. Guard tests stop before controller execution. Exhaustive cross-account read and write coverage remains open.

### Provider and platform assumptions

- [Nest raw bodies](https://docs.nestjs.com/faq/raw-body) and [Razorpay webhook validation](https://razorpay.com/docs/webhooks/validate-test/) require preserving the original bytes. The controller now rejects absent or empty buffers. Existing tests cover signatures, duplicate events, amount mismatch, expiry, refund idempotency and reconciliation with simulated data. A signed USD event for the same numeric amount left the INR order pending. A subsequent INR capture followed by delayed authorization and an older failure produced one confirmation, unchanged payment and pickup data and no refund.
- [Razorpay Checkout](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/) uses the hosted script. The page has a fresh [Helmet nonce](https://helmet.js.org/) and no-store. Inline styles remain allowed on checkout and portal HTML for compatibility. Only the customer portal permits the payment script. Verify the full browser and device payment flow before launch. The merchant policy allows the two existing geocoding services. Google client scripts are outside the SMS-only launch policy.
- [MSG91](https://docs.msg91.com/en/sms/send-sms) describes Flow requests with a template, recipients and authkey. The [shared cap](DEPLOYMENT.md#sms-and-push-delivery) includes timeouts and rejections. Mocked tests observed 200 calls before midnight IST, including a timeout, then one in the next day. Dashboard and webhook tests covered 150 and 200 on synthetic data. The daily increment determines which call owns the threshold. Webhook delivery is asynchronous and best effort. No live endpoint was contacted. DLT approval, template variables and real delivery remain external. [Google verification](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token) requires checking the intended client audience. Google is disabled in Compose. [Expo tickets](https://docs.expo.dev/push-notifications/sending-notifications/) represent provider acceptance. The API schedules a receipt lookup after 15 minutes using ticket IDs, token row IDs and registration times. Missing results are unknown. A later registration is protected against a stale DeviceNotRegistered result. See finding 14.
- [Express proxy trust](https://expressjs.com/en/guide/behind-proxies/) is set to one hop in Compose. Keep the API private and reassess before adding a CDN or another proxy. The TLS boot test checks published services and compares the customer registration audit IP with the client socket address. It also checks correlation ID, CORS origin and the Secure, HttpOnly, SameSite=Lax and /api/v1/auth path attributes of the refresh cookie. The auth POST check uses the exact CORS list and a JSON-only fallback for clients without browser headers. See [OWASP origin checks](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html).
- HTTP diagnostics use registered route patterns and UUID correlation. Authentication delivery failures log event names only. The structured logger allows reviewed fields per event. Unknown events keep only the event name and standard envelope. OTP previews are limited to development. Audit retention, infrastructure logs and provider-side storage remain separate work. See [OWASP logging guidance](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html).
- New KYC directories use mode 0700 and files 0600. Existing directories retain their previous modes. Both download handlers set private no-store and [same-origin resource policy](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Cross-Origin-Resource-Policy). File signature checks do not establish that the entire file is valid. Full content validation and browser rendering remain open.
- Bank account numbers use AES-256-GCM. [Offline rotation](DEPLOYMENT.md#offline-bank-account-key-rotation) requires stopping all writers and retaining both keys. The CLI checks or re-encrypts all bank numbers in one transaction. It has no online mixed-key mode. UPI addresses, holder names, IFSC and last four digits remain outside the encrypted field. No production key was changed.

### Verification limits

The browser check covered initial rendering of the three portals in Chrome at 390 and 1280 pixels. It excluded signed-in journeys, hosted payment and native devices. The HTTPS checks used a local CA and one proxy. No live provider requests or production changes were made.

Security sign-off remains open. The evidence above covers defensive regression tests and selected business flows. It does not establish exhaustive cross-merchant or per-record authorization, account and session safety, input and file safety, hosted token handling, pickup credential safety or proxy behavior under hostile traffic. No offensive testing or fresh dependency audit was performed in this pass. See [STATUS](review/STATUS.md) for the handoff.
