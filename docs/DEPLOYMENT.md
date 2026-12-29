# Dezzlr production Compose deployment

Release engineers use this guide to configure DNS, provision the Compose stack, verify providers and rotate payout keys.

## DNS plan for dezzlr.com

Proposed records only. Inventory existing DNS and services first. Leave occupied names and mail records untouched until an approved cutover. Use DNS-only A records with TTL 300 seconds initially. Use the production VM's reserved IPv4 address and the [temporary staging VM's current address](OPERATIONS.md#disposable-staging). Remove staging records before releasing its IP.

| Caddy setting | Production record | Staging record |
|---|---|---|
| CUSTOMER_DOMAIN | @ (dezzlr.com) | staging |
| MERCHANT_DOMAIN | merchant | staging-merchant |
| ADMIN_DOMAIN | admin | staging-admin |
| API_DOMAIN | api | staging-api |

Add AAAA only for working public IPv6 on the same host. No wildcard, www, separate checkout, assets, database or monitoring record is needed. Mail needs separate configuration below.

Use [production](../deploy/production.env.example) or [staging](../deploy/staging.env.example) on **separate hosts**, with isolated secrets, data, provider accounts and backups. For staging substitute .env.staging throughout and use an internal Expo build, test credentials and restricted egress. Production-mode Compose selects real provider adapters even on staging. Never run it with live credentials for a rehearsal. For fully local checks use the disposable test below.

Caddy takes the four names directly from Compose. Each portal uses its own /api/v1 proxy. Allow just that environment's three web origins. Keep Secure, HttpOnly refresh cookies host-only (omit Domain). All eight names share a browser site, so retain explicit Origin checks. Expo uses the API host directly. Use the same environment's API host for the payment webhook. See [operations](OPERATIONS.md) for recovery and releases.

## Support mailbox prerequisite

The public grievance address requires a registered domain, working delegation, provider verification and inbound MX records. The deployment operator checks DNS before enabling mail.

```sh
dig dezzlr.com NS
dig dezzlr.com MX
```

A monitored mailbox or forwarding alias must receive an external test and deliver a reply. The administrator then sets **Settings → Grievance Officer Email**. The database default is `grievance@dezzlr.local`. The public configuration field `grievanceOfficer.email` and both Help screens must show the working address.

## Clean installation

Use the [Mumbai pilot plan](OPERATIONS.md#mumbai-pilot) with DB_HOST=mysql, DB_PORT=3306 and DB_SSL_MODE=disabled for the internal database. Follow the [migration checklist](OPERATIONS.md#managed-mysql-cutover-checklist) before changing hosts. Install Docker Engine and Docker Compose v2.24.4+ or newer. The image builds install their own dependencies. One API runs the jobs and migrations. MySQL 8.4 and the API have no published ports. Caddy serves three separate web origins and an API hostname for Expo and webhooks.

```sh
umask 077
cp -n deploy/production.env.example .env.production
```

1. Point four distinct DNS names at the host. Open inbound TCP 80 and 443 for [Caddy automatic HTTPS](https://caddyserver.com/docs/automatic-https). Use bare hostnames in the domain fields. Set CORS_ORIGINS to the three exact HTTPS web origins without trailing slashes.
2. From the repository root, prepare a **new** file from the environment template with restricted permissions. Fill it from a secret manager. Use distinct random values as indicated. Keep an independent protected copy of PAYOUT_DATA_KEY. Losing it prevents decryption of bank details. Avoid conflicting exported shell variables, which take precedence over the file. Never print rendered Compose configuration with real values.
3. Supply live Razorpay credentials and the matching webhook secret for `https://<API_DOMAIN>/api/v1/payments/webhooks/razorpay`. Configure an approved [MSG91 SMS flow](https://docs.msg91.com/en/sms/send-sms) with matching sender and template variables. Verify delivery and payment events separately before launch. Boot checks do not validate provider credentials.
4. Match API_DOMAIN to the production EXPO_PUBLIC_API_URL in [eas.json](../apps/customer-mobile/eas.json), currently `https://api.dezzlr.com/api/v1`. Rebuild after URL changes. [Expo embeds public variables in bundles](https://docs.expo.dev/guides/environment-variables/). Keep secrets out of them. See [mobile builds](MOBILE_BUILD.md).
5. On a fresh installation run the following from the root.

```sh
docker compose --env-file .env.production config --quiet
docker compose --env-file .env.production up --build --wait --wait-timeout 180
docker compose --env-file .env.production ps
```

One API migrator applies pending SQL files in filename order. The migration register records completed files. Migration 022 removes seller decision columns and job types. A populated database requires a tested upgrade plan. Production excludes development fixtures. Partial DDL requires schema inspection before retry.

## First admin and checks

The operator exports ADMIN_EMAIL, ADMIN_FULL_NAME and ADMIN_PASSWORD temporarily in a protected shell. The password requires at least 12 characters. Public password recovery excludes administrators.

```sh
docker compose --env-file .env.production exec -T -e ADMIN_EMAIL -e ADMIN_FULL_NAME -e ADMIN_PASSWORD api node apps/api/dist/database/cli-create-admin.js
unset ADMIN_EMAIL ADMIN_FULL_NAME ADMIN_PASSWORD
```

Open each portal and fetch `/api/v1/config/public` on all four hosts. Check for Razorpay mode and disabled Google auth. This deployment uses existing email/password credentials with SMS verification and SMS recovery for eligible verified phones. Email OTP and Google sign-in are off. Forgot-password screens default to phone and use the public email availability flag. The reviewed signed-in account controls also use the availability flag. Test the signed mobile build separately.

Inside the API container, use `/health` for liveness and `/ready` for database readiness on port 3001. Send X-Metrics-Token to `/ready` and `/metrics` when METRICS_TOKEN is set. These probe endpoints are internal. Caddy proxies API paths and food illustrations. It serves Vite assets and SPA routes on the web origins.

## SMS and push delivery

The `sms_daily_usage` table stores durable counters. Phone verification, password reset and password change share **200 paid MSG91 requests per IST calendar day**. The API reserves each request in MySQL before sending. Provider errors and timeouts consume a slot. After 200, legitimate requests also receive HTTP 429 until midnight IST (18:30 UTC). Console messages are excluded. Keep the host clock synchronized. The limit covers this installation's requests, with no guarantee about message segments, external sends or rupee charges.

The operator reconciles daily usage against provider records after a restore and before enabling sends. Process counters reset on restart.

```sql
SELECT ist_day, requests FROM sms_daily_usage ORDER BY ist_day DESC LIMIT 2;
```

**Admin dashboard.** Signed-in admins see the current count on every tab. The display refreshes every minute while visible and on focus. A warning appears at 150–199. At 200, a critical notice explains that SMS codes are paused. Both show the next reset date at 00:00 IST. An unavailable reading is flagged, and any previous reading is marked as last known. The dashboard reads durable usage and needs no outgoing webhook.

**Optional HTTPS notification.** Set `SMS_ALERT_WEBHOOK_URL` on the API to a private HTTPS receiver that accepts JSON. Keep the URL in protected configuration. Leave it empty for dashboard-only delivery. The Razorpay webhook secret is for incoming payment events and has no role in SMS alerts. Each qualifying counter update makes at most one independent POST for that threshold on that IST day. The body contains only the event name, IST date, request count, limit, severity and reset timestamp.



At 200 the severity is `critical`. The sender refuses redirects, times out after five seconds and never waits for the receiver before sending an OTP. Check `dezzlr_sms_alert_sent_total` for HTTP acceptance and `dezzlr_sms_alert_failed_total` for failures. Delivery is best effort. There are no automatic retries or historical sends. A process exit or network failure can lose a notification. A receiver's 2xx response does not establish human receipt. The dashboard remains available if the receiver fails.

The worker runs `CHECK_PUSH_RECEIPTS` in the API process. New [Expo tickets](https://docs.expo.dev/push-notifications/sending-notifications/) with IDs get a receipt check after 15 minutes. Compare `dezzlr_push_tickets_total` and `dezzlr_push_receipts_total` by outcome. Investigate unknown results, failed jobs and any increase in `dezzlr_push_untracked_total` (receipt scheduling failed). A successful receipt confirms handoff only. Avoid resending solely because a receipt is missing.

## Persistence and upgrades

Retain the Compose project name and volumes for MySQL, private uploads, public media and Caddy state. Deployed volumes must survive shutdown. Before upgrades, back up MySQL and both upload trees together. Use the [coordinated recovery procedure](OPERATIONS.md). SQL-only backups omit uploads.

Before container replacement the operator verifies that both upload trees reside on persistent volumes. The node process requires read and write access as UID and GID 1000. An existing volume retains its permissions.

## Disposable verification

The disposable test boots the stack with local TLS, checks storage persistence and restores a backup with binary log replay.

```sh
npm ci
npm run build
node scripts/production.test.mjs --boot --replay
```

## Offline bank account key rotation

Use a maintenance window with an approved backup and recovery plan. Rehearse on a restored test copy first. This command covers merchant_payout_accounts.bank_account_enc only. It leaves verification, last four digits, holder details, IFSC and UPI unchanged. It needs both keys and room for all encrypted accounts in one transaction.

1. Keep the old key available for backups that still need it. Store a new, independently generated 32-byte base64 key in a secret manager. Supply it via the temporary environment variable PAYOUT_DATA_KEY_NEXT. Do not put either key in command arguments or terminal output.
2. Stop the API and all other writers, leave MySQL running and take a consistent backup. Keep the current PAYOUT_DATA_KEY in the deployment configuration during the check.
3. Use the release image to verify the entire set and compare the count to the number of bank destinations. The check locks rows and performs no updates.

```sh
docker compose --env-file .env.production run --rm --no-deps -T -e PAYOUT_DATA_KEY_NEXT api node apps/api/dist/database/cli-rotate-payout-key.js --check
```

4. Once approved, repeat the same command with `--apply` in place of `--check`. A row error aborts the transaction. If the result is uncertain, keep writers stopped. Check each key as the current key using check mode with the other as the candidate. Resolve any database or key errors before restarting.
5. After a confirmed commit, set PAYOUT_DATA_KEY to the new value and check again with the old key as the candidate. Verify the same count. Clear PAYOUT_DATA_KEY_NEXT, recreate the API with the new configuration and verify readiness. To reverse a completed rotation while offline, repeat the procedure with the keys exchanged. Never revert only the application key after a commit.

## Limitations

Live delivery, domain delegation and upgrades of populated volumes require environment-specific validation. Local TLS checks cover only the disposable stack.
