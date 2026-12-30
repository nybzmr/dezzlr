# Security model

Developers and operators use this guide to identify trust boundaries, permissions and sensitive data.

A one-time password (OTP) verifies access to a phone or email address. Know Your Customer (KYC) records contain private merchant documents.

The [Compose deployment](../docker-compose.yml) trusts the host, its operators and one reverse proxy. Customer devices, portal input, pickup credentials and incoming payment events all cross trust boundaries. A host compromise exposes the API, its configuration, local database and mounted files together.

## Request boundaries

| Boundary | Enforcement | Residual risk |
|---|---|---|
| Internet to [Caddy](../deploy/Caddyfile) | Publish HTTPS through Caddy. Each portal has its own origin, static assets and content security policy. Proxy API requests to the private Nest service. | The API trusts one proxy hop. Revisit IP attribution before adding another proxy. Inline styles are allowed. |
| Browser to [auth](../apps/api/src/modules/auth) | Bearer access tokens, rotating refresh tokens and host-only HttpOnly, SameSite=Lax refresh cookies scoped to the auth path with Secure enabled in production. Browser auth POSTs check the configured origins. | Origin checks complement server authorization. A stolen bearer token or compromised page can still act as its user. |
| Expo to API | [SecureStore](../apps/customer-mobile/src/lib/storage.ts) stores credentials. Refresh sends the token in the request body. Clients without browser origin or fetch-site headers use JSON for auth POSTs. | Device storage, deep links and hosted checkout still need physical-device validation. |
| Provider to API | [Payment handlers](../apps/api/src/modules/payments) verify webhook signatures over the raw body. Verify checkout details against gateway records and local amount, currency and order. Deduplicate receipts and charges independently. | A signed event can be delayed or repeated. See [reconciliation](../ARCHITECTURE.md#lost-messages-and-retries). |

## Who may act

The global guard checks identity and role. Handlers must also bind each record to its customer, merchant or permitted location. See the [guard implementation](../apps/api/src/modules/auth/auth.guard.ts).

- Visitors can browse published inventory. Customers need verified phones to reserve. Production Compose uses SMS verification, disables email delivery and supplies no Google client IDs. Existing password login remains available.
- Shop managers manage their shop, staff and payout destination. Staff collect within their assigned scope. [Collection](../apps/api/src/modules/qr-collection) checks merchant, location, time and order state. QR verification also checks signature, nonce and stored token hash. Keep both QR and manual code private. Only the buyer receives their ticket from the application. Manual attempts across all staff, inspection and collection share ten failed or outstanding requests per merchant per UTC hour. A valid QR remains usable during a manual lockout. Rejections are audited without the credential. Store staff and equipment necessarily receive what the buyer presents. A copied ticket can be used first. Protect devices, never request tickets remotely and escalate disputed collection immediately.
- Admins inspect private documents, resolve disputes and record refunds and payouts. Audit records support investigation. Role checks alone cannot establish cross-account isolation for every handler.

## Data and abuse controls

- [SMS controls](DEPLOYMENT.md#sms-and-push-delivery) share a MySQL cap of 200 paid requests per IST day, with warnings at 150 and critical status at 200. These are configured policy limits. A timeout can consume budget. IP counters and same-number in-flight protection are process-local.
- Private KYC files and public media use separate volumes. Authorized document responses disable caching. File signature checks leave full content validation open. Restrict access to stored webhook payloads, audit records, uploads and backups.
- Bank account numbers use AES-256-GCM. Holder names, IFSC, last four digits and UPI addresses lie outside that field. [Offline key rotation](DEPLOYMENT.md#offline-bank-account-key-rotation) requires stopped writers and retention of recovery keys.
- Use distinct production secrets and keep them outside Git. Protect metrics and database access on the private network. Structured diagnostics use request IDs and selected fields. Never copy OTPs, bearer tokens, pickup codes or raw payment payloads into support tickets.

## Limitations

A compromise of the host exposes local data and configuration. File signature checks cannot validate all document contents. Rate limits held in memory apply to one process. Device storage, live provider callbacks and remote recovery require separate verification. The [identifier register](../ARCHITECTURE.md#identifier-allocation) specifies the scope of each token and reference.

## Pilot administrator

The API requires a six-digit authenticator code for admin password login in staging and production. Enroll one operator offline. Create a random 20-byte seed, encode as 32 uppercase Base32 characters, and provision the authenticator with SHA-1, six digits and a 30-second period. Put that seed in ADMIN_TOTP_SECRET and the matching user UUID in ADMIN_TOTP_USER_ID via protected runtime configuration. Use independent credentials in each environment. Missing settings block administrator access. Seed rotation invalidates prior administrator sessions. Keep a secured recovery copy and test rotation before opening reservations.

Login locks the user row and counts failed credentials across IPs in MySQL. Five denials in five minutes block further guesses until the oldest denial expires. The API accepts a clock offset of one step and rejects a used or older step. Keep the host clock synchronized. Production portals send one year of host-only HSTS. The temporary public gate uses one day.
