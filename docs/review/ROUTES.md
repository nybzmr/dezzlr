# HTTP inventory · Phase 2

134 distinct controller method and path pairs. Links point to the method decorators. Owner and Staff mean MERCHANT_OWNER and MERCHANT_STAFF. Signed in means any authenticated role. Public means no application session required. The scope column describes how the application associates records with actors. This static inventory does not certify isolation.

The global guard is registered in `modules/auth/auth.module.ts:18–21`. Handler metadata overrides class defaults in `auth.guard.ts:26,80`. The default prefix and exceptions come from `config/env.ts:58` and `app.bootstrap.ts:120–139`. Express also serves GET /assets/* and development or staging Swagger UI at /docs with generated API documents. Framework-generated HEAD and OPTIONS responses are outside this controller count.

| Verb | Default path | Role | Record scope or input | Controller |
|---|---|---|---|---|
| GET | `/api/v1/admin/analytics` | Admin | Platform-wide administrative action or query | [admin.controller:47](../../apps/api/src/modules/admin/admin.controller.ts#L47) |
| GET | `/api/v1/admin/sms-usage` | Admin | Current IST day aggregate paid SMS count | [admin.controller:228](../../apps/api/src/modules/admin/admin.controller.ts#L228) |
| GET | `/api/v1/admin/merchants` | Admin | Platform-wide administrative action or query | [admin.controller:52](../../apps/api/src/modules/admin/admin.controller.ts#L52) |
| GET | `/api/v1/admin/profile-requests` | Admin | Platform-wide administrative action or query | [admin.controller:57](../../apps/api/src/modules/admin/admin.controller.ts#L57) |
| POST | `/api/v1/admin/profile-requests/:id/review` | Admin | Platform-wide administrative action or query | [admin.controller:63](../../apps/api/src/modules/admin/admin.controller.ts#L63) |
| GET | `/api/v1/admin/merchants/:id/no-show-stats` | Admin | Platform-wide administrative action or query | [admin.controller:77](../../apps/api/src/modules/admin/admin.controller.ts#L77) |
| GET | `/api/v1/admin/disputes` | Admin | Platform-wide administrative action or query | [admin.controller:82](../../apps/api/src/modules/admin/admin.controller.ts#L82) |
| POST | `/api/v1/admin/disputes/:id/resolve` | Admin | Platform-wide administrative action or query | [admin.controller:88](../../apps/api/src/modules/admin/admin.controller.ts#L88) |
| GET | `/api/v1/admin/documents/:docId/file` | Admin | Platform-wide administrative action or query | [admin.controller:102](../../apps/api/src/modules/admin/admin.controller.ts#L102) |
| POST | `/api/v1/admin/merchants/:id/verify` | Admin | Platform-wide administrative action or query | [admin.controller:117](../../apps/api/src/modules/admin/admin.controller.ts#L117) |
| GET | `/api/v1/admin/listings` | Admin | Platform-wide administrative action or query | [admin.controller:131](../../apps/api/src/modules/admin/admin.controller.ts#L131) |
| POST | `/api/v1/admin/listings/:id/moderate` | Admin | Platform-wide administrative action or query | [admin.controller:136](../../apps/api/src/modules/admin/admin.controller.ts#L136) |
| GET | `/api/v1/admin/orders` | Admin | Platform-wide administrative action or query | [admin.controller:150](../../apps/api/src/modules/admin/admin.controller.ts#L150) |
| GET | `/api/v1/admin/users` | Admin | Platform-wide administrative action or query | [admin.controller:155](../../apps/api/src/modules/admin/admin.controller.ts#L155) |
| PATCH | `/api/v1/admin/users/:id/status` | Admin | Platform-wide administrative action or query | [admin.controller:160](../../apps/api/src/modules/admin/admin.controller.ts#L160) |
| GET | `/api/v1/admin/tickets` | Admin | Platform-wide administrative action or query | [admin.controller:174](../../apps/api/src/modules/admin/admin.controller.ts#L174) |
| PATCH | `/api/v1/admin/tickets/:id` | Admin | Platform-wide administrative action or query | [admin.controller:179](../../apps/api/src/modules/admin/admin.controller.ts#L179) |
| GET | `/api/v1/admin/incidents` | Admin | Platform-wide administrative action or query | [admin.controller:193](../../apps/api/src/modules/admin/admin.controller.ts#L193) |
| PATCH | `/api/v1/admin/incidents/:id` | Admin | Platform-wide administrative action or query | [admin.controller:198](../../apps/api/src/modules/admin/admin.controller.ts#L198) |
| GET | `/api/v1/admin/jobs` | Admin | Platform-wide administrative action or query | [admin.controller:212](../../apps/api/src/modules/admin/admin.controller.ts#L212) |
| POST | `/api/v1/admin/jobs/:id/retry` | Admin | Platform-wide administrative action or query | [admin.controller:217](../../apps/api/src/modules/admin/admin.controller.ts#L217) |
| GET | `/api/v1/admin/audit-logs` | Admin | Platform-wide administrative action or query | [admin.controller:222](../../apps/api/src/modules/admin/admin.controller.ts#L222) |
| POST | `/api/v1/auth/register/customer` | Public | New account | [auth.controller:116](../../apps/api/src/modules/auth/auth.controller.ts#L116) |
| POST | `/api/v1/auth/register/merchant` | Public | New account | [auth.controller:131](../../apps/api/src/modules/auth/auth.controller.ts#L131) |
| POST | `/api/v1/auth/login` | Public | Account credentials | [auth.controller:147](../../apps/api/src/modules/auth/auth.controller.ts#L147) |
| POST | `/api/v1/auth/google` | Public | Google identity and client surface | [auth.controller:159](../../apps/api/src/modules/auth/auth.controller.ts#L159) |
| POST | `/api/v1/auth/email/request-otp` | Signed in | Current user ID | [auth.controller:175](../../apps/api/src/modules/auth/auth.controller.ts#L175) |
| POST | `/api/v1/auth/email/verify-otp` | Signed in | Current user ID | [auth.controller:190](../../apps/api/src/modules/auth/auth.controller.ts#L190) |
| POST | `/api/v1/auth/email/change/request-otp` | Signed in | Current user ID | [auth.controller:205](../../apps/api/src/modules/auth/auth.controller.ts#L205) |
| POST | `/api/v1/auth/email/change/confirm` | Signed in | Current user ID | [auth.controller:220](../../apps/api/src/modules/auth/auth.controller.ts#L220) |
| POST | `/api/v1/auth/password/forgot/request-otp` | Public | Recovery identity or proof for supplied account | [auth.controller:237](../../apps/api/src/modules/auth/auth.controller.ts#L237) |
| POST | `/api/v1/auth/password/forgot/verify-otp` | Public | Recovery identity or proof for supplied account | [auth.controller:251](../../apps/api/src/modules/auth/auth.controller.ts#L251) |
| POST | `/api/v1/auth/password/forgot/google` | Public | Recovery identity or proof for supplied account | [auth.controller:265](../../apps/api/src/modules/auth/auth.controller.ts#L265) |
| POST | `/api/v1/auth/password/reset` | Public | Password reset token | [auth.controller:279](../../apps/api/src/modules/auth/auth.controller.ts#L279) |
| POST | `/api/v1/auth/password/change/request-otp` | Signed in | Current user ID | [auth.controller:293](../../apps/api/src/modules/auth/auth.controller.ts#L293) |
| POST | `/api/v1/auth/password/change` | Signed in | Current user ID | [auth.controller:308](../../apps/api/src/modules/auth/auth.controller.ts#L308) |
| POST | `/api/v1/auth/refresh` | Public | Presented refresh session | [auth.controller:325](../../apps/api/src/modules/auth/auth.controller.ts#L325) |
| POST | `/api/v1/auth/logout` | Public | Presented session and client surface | [auth.controller:341](../../apps/api/src/modules/auth/auth.controller.ts#L341) |
| GET | `/api/v1/auth/me` | Signed in | Current user ID | [auth.controller:356](../../apps/api/src/modules/auth/auth.controller.ts#L356) |
| PATCH | `/api/v1/auth/me` | Signed in | Current user ID | [auth.controller:362](../../apps/api/src/modules/auth/auth.controller.ts#L362) |
| POST | `/api/v1/auth/referral/redeem` | Customer | Current user ID | [auth.controller:378](../../apps/api/src/modules/auth/auth.controller.ts#L378) |
| POST | `/api/v1/auth/phone/request-otp` | Signed in | Current user ID | [auth.controller:392](../../apps/api/src/modules/auth/auth.controller.ts#L392) |
| POST | `/api/v1/auth/phone/verify-otp` | Signed in | Current user ID | [auth.controller:403](../../apps/api/src/modules/auth/auth.controller.ts#L403) |
| POST | `/api/v1/auth/phone/change/request-otp` | Signed in | Current user ID | [auth.controller:414](../../apps/api/src/modules/auth/auth.controller.ts#L414) |
| POST | `/api/v1/auth/phone/change/confirm` | Signed in | Current user ID | [auth.controller:429](../../apps/api/src/modules/auth/auth.controller.ts#L429) |
| PATCH | `/api/v1/auth/preferences` | Signed in | Current user ID | [auth.controller:443](../../apps/api/src/modules/auth/auth.controller.ts#L443) |
| DELETE | `/api/v1/auth/me` | Customer | Current user ID | [auth.controller:454](../../apps/api/src/modules/auth/auth.controller.ts#L454) |
| GET | `/api/v1/merchant/listings` | Owner, Staff | Associated merchant | [catalog.controller:20](../../apps/api/src/modules/catalog/catalog.controller.ts#L20) |
| POST | `/api/v1/merchant/listings` | Owner, Staff | Associated merchant and staff location | [catalog.controller:30](../../apps/api/src/modules/catalog/catalog.controller.ts#L30) |
| POST | `/api/v1/merchant/listings/:id/republish` | Owner, Staff | Associated merchant and staff location | [catalog.controller:42](../../apps/api/src/modules/catalog/catalog.controller.ts#L42) |
| PATCH | `/api/v1/merchant/listings/:id` | Owner, Staff | Associated merchant and staff location | [catalog.controller:59](../../apps/api/src/modules/catalog/catalog.controller.ts#L59) |
| POST | `/api/v1/merchant/listings/:id/pause` | Owner, Staff | Associated merchant | [catalog.controller:72](../../apps/api/src/modules/catalog/catalog.controller.ts#L72) |
| POST | `/api/v1/merchant/listings/:id/publish` | Owner, Staff | Associated merchant | [catalog.controller:84](../../apps/api/src/modules/catalog/catalog.controller.ts#L84) |
| POST | `/api/v1/merchant/listings/:id/resume` | Owner, Staff | Associated merchant | [catalog.controller:96](../../apps/api/src/modules/catalog/catalog.controller.ts#L96) |
| POST | `/api/v1/merchant/listings/:id/withdraw` | Owner, Staff | Associated merchant | [catalog.controller:108](../../apps/api/src/modules/catalog/catalog.controller.ts#L108) |
| POST | `/api/v1/merchant/listings/:id/archive` | Owner, Staff | Associated merchant and staff location | [catalog.controller:120](../../apps/api/src/modules/catalog/catalog.controller.ts#L120) |
| DELETE | `/api/v1/merchant/listings/:id` | Owner, Staff | Associated merchant and staff location | [catalog.controller:132](../../apps/api/src/modules/catalog/catalog.controller.ts#L132) |
| GET | `/api/v1/merchant/products` | Owner, Staff | Associated merchant product catalogue | [products.controller:24](../../apps/api/src/modules/catalog/products.controller.ts#L24) |
| GET | `/api/v1/merchant/products/:id` | Owner, Staff | Associated merchant product catalogue | [products.controller:34](../../apps/api/src/modules/catalog/products.controller.ts#L34) |
| POST | `/api/v1/merchant/products` | Owner, Staff | Associated merchant product catalogue | [products.controller:39](../../apps/api/src/modules/catalog/products.controller.ts#L39) |
| PATCH | `/api/v1/merchant/products/:id` | Owner, Staff | Associated merchant product catalogue | [products.controller:51](../../apps/api/src/modules/catalog/products.controller.ts#L51) |
| POST | `/api/v1/merchant/products/:id/archive` | Owner, Staff | Associated merchant product catalogue | [products.controller:64](../../apps/api/src/modules/catalog/products.controller.ts#L64) |
| DELETE | `/api/v1/merchant/products/:id` | Owner, Staff | Associated merchant product catalogue | [products.controller:76](../../apps/api/src/modules/catalog/products.controller.ts#L76) |
| GET | `/api/v1/discovery/stores` | Public | Public catalogue, media or configuration | [discovery.controller:25](../../apps/api/src/modules/discovery/discovery.controller.ts#L25) |
| GET | `/api/v1/discovery/stores/:locationId` | Public | Public catalogue, media or configuration | [discovery.controller:32](../../apps/api/src/modules/discovery/discovery.controller.ts#L32) |
| GET | `/api/v1/discovery/listings` | Public | Public catalogue, media or configuration | [discovery.controller:40](../../apps/api/src/modules/discovery/discovery.controller.ts#L40) |
| GET | `/api/v1/discovery/listings/:id` | Public | Public catalogue, media or configuration | [discovery.controller:47](../../apps/api/src/modules/discovery/discovery.controller.ts#L47) |
| GET | `/api/v1/favorites` | Customer | Current user and location | [favorites.controller:16](../../apps/api/src/modules/discovery/favorites.controller.ts#L16) |
| POST | `/api/v1/favorites/:locationId` | Customer | Current user and location | [favorites.controller:21](../../apps/api/src/modules/discovery/favorites.controller.ts#L21) |
| DELETE | `/api/v1/favorites/:locationId` | Customer | Current user and location | [favorites.controller:29](../../apps/api/src/modules/discovery/favorites.controller.ts#L29) |
| POST | `/api/v1/orders/:id/dispute` | Customer | Customer ID on order or customer aggregate | [disputes.controller:20](../../apps/api/src/modules/disputes/disputes.controller.ts#L20) |
| GET | `/api/v1/merchant/media` | Owner, Staff | Associated merchant | [media.controller:48](../../apps/api/src/modules/merchants/media.controller.ts#L48) |
| POST | `/api/v1/merchant/media/upload` | Owner, Staff | Associated merchant | [media.controller:79](../../apps/api/src/modules/merchants/media.controller.ts#L79) |
| GET | `/api/v1/media/:id` | Public | Public catalogue, media or configuration | [media.controller:189](../../apps/api/src/modules/merchants/media.controller.ts#L189) |
| GET | `/api/v1/merchant/me` | Owner, Staff | Associated merchant | [merchants.controller:51](../../apps/api/src/modules/merchants/merchants.controller.ts#L51) |
| PATCH | `/api/v1/merchant/me` | Owner | Associated merchant | [merchants.controller:57](../../apps/api/src/modules/merchants/merchants.controller.ts#L57) |
| POST | `/api/v1/merchant/documents/upload` | Owner | Associated merchant documents | [merchants.controller:70](../../apps/api/src/modules/merchants/merchants.controller.ts#L70) |
| POST | `/api/v1/merchant/documents` | Owner | Associated merchant documents | [merchants.controller:100](../../apps/api/src/modules/merchants/merchants.controller.ts#L100) |
| GET | `/api/v1/merchant/documents/:docId/file` | Owner | Associated merchant documents | [merchants.controller:110](../../apps/api/src/modules/merchants/merchants.controller.ts#L110) |
| POST | `/api/v1/merchant/locations` | Owner | Associated merchant pickup locations | [merchants.controller:127](../../apps/api/src/modules/merchants/merchants.controller.ts#L127) |
| PATCH | `/api/v1/merchant/locations/:locationId` | Owner | Associated merchant pickup locations | [merchants.controller:140](../../apps/api/src/modules/merchants/merchants.controller.ts#L140) |
| PATCH | `/api/v1/merchant/locations/:locationId/status` | Owner | Associated merchant pickup locations | [merchants.controller:154](../../apps/api/src/modules/merchants/merchants.controller.ts#L154) |
| POST | `/api/v1/merchant/staff` | Owner | Associated merchant staff records | [merchants.controller:164](../../apps/api/src/modules/merchants/merchants.controller.ts#L164) |
| PATCH | `/api/v1/merchant/staff/:staffId` | Owner | Associated merchant staff records | [merchants.controller:177](../../apps/api/src/modules/merchants/merchants.controller.ts#L177) |
| GET | `/api/v1/merchant/profile-requests` | Owner | Associated merchant | [merchants.controller:191](../../apps/api/src/modules/merchants/merchants.controller.ts#L191) |
| POST | `/api/v1/merchant/profile-requests` | Owner | Associated merchant | [merchants.controller:197](../../apps/api/src/modules/merchants/merchants.controller.ts#L197) |
| GET | `/api/v1/merchant/analytics` | Owner, Staff | Associated merchant | [merchants.controller:210](../../apps/api/src/modules/merchants/merchants.controller.ts#L210) |
| GET | `/api/v1/merchant/no-shows` | Owner, Staff | Associated merchant and staff location where assigned | [no-show.controller:24](../../apps/api/src/modules/no-show/no-show.controller.ts#L24) |
| POST | `/api/v1/merchant/no-shows/:orderId/decision` | Owner, Staff | Associated merchant and staff location where assigned | [no-show.controller:34](../../apps/api/src/modules/no-show/no-show.controller.ts#L34) |
| GET | `/api/v1/notifications` | Signed in | Current user inbox or device token | [notifications.controller:23](../../apps/api/src/modules/notifications/notifications.controller.ts#L23) |
| PATCH | `/api/v1/notifications/read-all` | Signed in | Current user inbox or device token | [notifications.controller:28](../../apps/api/src/modules/notifications/notifications.controller.ts#L28) |
| PATCH | `/api/v1/notifications/:id/read` | Signed in | Current user inbox or device token | [notifications.controller:33](../../apps/api/src/modules/notifications/notifications.controller.ts#L33) |
| POST | `/api/v1/notifications/push-tokens` | Signed in | Current user inbox or device token | [notifications.controller:38](../../apps/api/src/modules/notifications/notifications.controller.ts#L38) |
| DELETE | `/api/v1/notifications/push-tokens` | Signed in | Current user inbox or device token | [notifications.controller:47](../../apps/api/src/modules/notifications/notifications.controller.ts#L47) |
| GET | `/health` | Public | Liveness | [health.controller:48](../../apps/api/src/modules/observability/health.controller.ts#L48) |
| GET | `/ready` | Public | Configured metrics token and DB ping | [health.controller:58](../../apps/api/src/modules/observability/health.controller.ts#L58) |
| GET | `/metrics` | Public | Configured metrics token | [health.controller:75](../../apps/api/src/modules/observability/health.controller.ts#L75) |
| POST | `/api/v1/orders/:orderId/payment/initiate` | Customer | Customer ID on order or customer aggregate | [payments.controller:61](../../apps/api/src/modules/payments/payments.controller.ts#L61) |
| GET | `/api/v1/checkout/:attemptId` | Public | Checkout token bound to attempt and customer | [payments.controller:80](../../apps/api/src/modules/payments/payments.controller.ts#L80) |
| POST | `/api/v1/checkout/:attemptId/complete` | Public | Checkout token bound to attempt and customer | [payments.controller:96](../../apps/api/src/modules/payments/payments.controller.ts#L96) |
| POST | `/api/v1/orders/:orderId/payment/verify` | Customer | Customer ID on order or customer aggregate | [payments.controller:122](../../apps/api/src/modules/payments/payments.controller.ts#L122) |
| POST | `/api/v1/orders/:orderId/payment/simulate` | Customer | Own order, simulated provider in development or test | [payments.controller:135](../../apps/api/src/modules/payments/payments.controller.ts#L135) |
| POST | `/api/v1/payments/webhooks/razorpay` | Public | Provider signature and event identifiers | [payments.controller:147](../../apps/api/src/modules/payments/payments.controller.ts#L147) |
| POST | `/api/v1/orders/:orderId/refund` | Admin | Platform-wide administrative action or query | [payments.controller:166](../../apps/api/src/modules/payments/payments.controller.ts#L166) |
| GET | `/api/v1/admin/payouts/eligible-preview` | Admin | Platform-wide administrative action or query | [admin-payouts.controller:36](../../apps/api/src/modules/payouts/admin-payouts.controller.ts#L36) |
| GET | `/api/v1/admin/payouts/lines` | Admin | Platform-wide administrative action or query | [admin-payouts.controller:41](../../apps/api/src/modules/payouts/admin-payouts.controller.ts#L41) |
| POST | `/api/v1/admin/payouts/batches` | Admin | Platform-wide administrative action or query | [admin-payouts.controller:46](../../apps/api/src/modules/payouts/admin-payouts.controller.ts#L46) |
| GET | `/api/v1/admin/payouts/batches` | Admin | Platform-wide administrative action or query | [admin-payouts.controller:59](../../apps/api/src/modules/payouts/admin-payouts.controller.ts#L59) |
| GET | `/api/v1/admin/payouts/batches/:id` | Admin | Platform-wide administrative action or query | [admin-payouts.controller:64](../../apps/api/src/modules/payouts/admin-payouts.controller.ts#L64) |
| GET | `/api/v1/admin/payouts/batches/:id/export.csv` | Admin | Platform-wide administrative action or query | [admin-payouts.controller:69](../../apps/api/src/modules/payouts/admin-payouts.controller.ts#L69) |
| POST | `/api/v1/admin/payouts/batches/:id/mark-paid` | Admin | Platform-wide administrative action or query | [admin-payouts.controller:89](../../apps/api/src/modules/payouts/admin-payouts.controller.ts#L89) |
| POST | `/api/v1/admin/merchants/:id/payout-account/verify` | Admin | Platform-wide administrative action or query | [admin-payouts.controller:104](../../apps/api/src/modules/payouts/admin-payouts.controller.ts#L104) |
| GET | `/api/v1/admin/finance/summary` | Admin | Platform-wide administrative action or query | [admin-payouts.controller:118](../../apps/api/src/modules/payouts/admin-payouts.controller.ts#L118) |
| GET | `/api/v1/merchant/payout-account` | Owner | Associated merchant | [merchant-payouts.controller:21](../../apps/api/src/modules/payouts/merchant-payouts.controller.ts#L21) |
| PUT | `/api/v1/merchant/payout-account` | Owner | Associated merchant | [merchant-payouts.controller:27](../../apps/api/src/modules/payouts/merchant-payouts.controller.ts#L27) |
| GET | `/api/v1/merchant/payouts` | Owner, Staff | Associated merchant | [merchant-payouts.controller:40](../../apps/api/src/modules/payouts/merchant-payouts.controller.ts#L40) |
| GET | `/api/v1/merchant/settlements` | Owner, Staff | Associated merchant | [merchant-payouts.controller:59](../../apps/api/src/modules/payouts/merchant-payouts.controller.ts#L59) |
| GET | `/api/v1/config/public` | Public | Public catalogue, media or configuration | [platform.controller:20](../../apps/api/src/modules/platform/platform.controller.ts#L20) |
| GET | `/api/v1/admin/settings` | Admin | Platform-wide administrative action or query | [platform.controller:27](../../apps/api/src/modules/platform/platform.controller.ts#L27) |
| PATCH | `/api/v1/admin/settings` | Admin | Platform-wide administrative action or query | [platform.controller:34](../../apps/api/src/modules/platform/platform.controller.ts#L34) |
| POST | `/api/v1/merchant/qr/inspect` | Owner, Staff | Associated merchant and staff location where assigned | [qr-collection.controller:25](../../apps/api/src/modules/qr-collection/qr-collection.controller.ts#L25) |
| POST | `/api/v1/merchant/qr/collect` | Owner, Staff | Associated merchant and staff location where assigned | [qr-collection.controller:35](../../apps/api/src/modules/qr-collection/qr-collection.controller.ts#L35) |
| POST | `/api/v1/merchant/qr/verify` | Owner, Staff | Associated merchant and staff location where assigned | [qr-collection.controller:49](../../apps/api/src/modules/qr-collection/qr-collection.controller.ts#L49) |
| POST | `/api/v1/reservations` | Customer | Verified customer creates own hold on available listings | [reservations.controller:24](../../apps/api/src/modules/reservations/reservations.controller.ts#L24) |
| POST | `/api/v1/orders/:id/cancel` | Customer | Customer ID on order or customer aggregate | [reservations.controller:34](../../apps/api/src/modules/reservations/reservations.controller.ts#L34) |
| GET | `/api/v1/orders/my` | Customer | Customer ID on order or customer aggregate | [reservations.controller:43](../../apps/api/src/modules/reservations/reservations.controller.ts#L43) |
| GET | `/api/v1/orders/impact` | Customer | Customer ID on order or customer aggregate | [reservations.controller:49](../../apps/api/src/modules/reservations/reservations.controller.ts#L49) |
| GET | `/api/v1/orders/:id` | Customer | Customer ID on order or customer aggregate | [reservations.controller:55](../../apps/api/src/modules/reservations/reservations.controller.ts#L55) |
| GET | `/api/v1/merchant/orders` | Owner, Staff | Associated merchant and staff location where assigned | [reservations.controller:64](../../apps/api/src/modules/reservations/reservations.controller.ts#L64) |
| POST | `/api/v1/merchant/orders/:id/cancel` | Owner, Staff | Associated merchant and staff location where assigned | [reservations.controller:83](../../apps/api/src/modules/reservations/reservations.controller.ts#L83) |
| POST | `/api/v1/reviews` | Customer | Own collected order | [reviews.controller:20](../../apps/api/src/modules/reviews/reviews.controller.ts#L20) |
| POST | `/api/v1/support/tickets` | Signed in | Caller as author, customer order match when supplied by customer | [support.controller:22](../../apps/api/src/modules/support/support.controller.ts#L22) |
| GET | `/api/v1/support/tickets/my` | Signed in | Caller as author | [support.controller:65](../../apps/api/src/modules/support/support.controller.ts#L65) |
| POST | `/api/v1/incidents` | Signed in | Reporter ID from session, supplied incident references | [support.controller:90](../../apps/api/src/modules/support/support.controller.ts#L90) |
