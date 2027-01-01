# Dezzlr production Compose deployment

Release engineers use this guide to configure DNS, provision the Compose stack, verify providers and rotate payout keys.

For a gated provider test use [temporary browser staging](#temporary-browser-staging). For offline simulation use [private staging](#private-staging). The clean installation below starts production-mode adapters. Changing the environment filename alone does not enable simulation.

## DNS plan for dezzlr.com

Proposed records only. Inventory existing DNS and services first. Leave occupied names and mail records untouched until an approved cutover. Use DNS-only A records with TTL 300 seconds initially. Use the production VM's reserved IPv4 address and the [temporary staging VM's current address](OPERATIONS.md#disposable-staging). Remove staging records before releasing its IP.

| Caddy setting | Production record | Staging record |
|---|---|---|
| CUSTOMER_DOMAIN | @ (dezzlr.com) | staging |
| MERCHANT_DOMAIN | merchant | staging-merchant |
| ADMIN_DOMAIN | admin | staging-admin |
| API_DOMAIN | api | staging-api |

Add AAAA only for working public IPv6 on the same host. No wildcard, www, separate checkout, assets, database or monitoring record is needed. Mail needs separate configuration below.

Use [production](../deploy/production.env.example) or [staging](../deploy/staging.env.example) on **separate hosts**, with isolated secrets, data, provider accounts and backups. For staging substitute .env.staging throughout and use an internal Expo build, test credentials and restricted egress. Follow the [tester access procedure](#tester-access-for-public-staging). Public staging uses Razorpay test mode with SMS, email and push disabled. For fully local checks use the disposable test below.

Caddy takes the four names directly from Compose. Each portal uses its own /api/v1 proxy. Allow just that environment's three web origins. Keep Secure, HttpOnly refresh cookies host-only (omit Domain). All eight names share a browser site, so retain explicit Origin checks. Expo uses the API host directly. Use the same environment's API host for the payment webhook. See [operations](OPERATIONS.md) for recovery and releases.

## Support mailbox prerequisite

The public grievance address requires a registered domain, working delegation, provider verification and inbound MX records. The deployment operator checks DNS before enabling mail.

```sh
dig dezzlr.com NS
dig dezzlr.com MX
```

A monitored mailbox or forwarding alias must receive an external test and deliver a reply. The administrator then sets **Settings → Grievance Officer Email**. The database default is `grievance@dezzlr.local`. The public configuration field `grievanceOfficer.email` and both Help screens must show the working address.

## Clean installation

Follow the [environment setup](#mumbai-infrastructure) and [deploy runbook](OPERATIONS.md#deploy). Only the reviewed ARM64 release bundle belongs on a pilot host. Source `deploy/host.sh` from the verified release root before using Compose. Keep the database on the internal network. Install runtime files outside the repository.

1. Use the four DNS names above with matching HTTPS origins. The API host must match the signed Expo build.
2. Register `https://<API_DOMAIN>/api/v1/payments/webhooks/razorpay` separately in each environment. Use only test credentials during staging. Require separate approval for live keys or paid MSG91 delivery.
3. The fresh-target migrator records each file. Migration 022 removes columns and jobs. No routine release applies schema changes to populated databases. Keep the database paused and invite-only while verifying the candidate.

## First admin and checks

The operator exports ADMIN_EMAIL, ADMIN_FULL_NAME and ADMIN_PASSWORD temporarily in a protected shell. The password requires at least 12 characters. Public password recovery excludes administrators.

```sh
docker compose exec -T -e ADMIN_EMAIL -e ADMIN_FULL_NAME -e ADMIN_PASSWORD api node apps/api/dist/database/cli-create-admin.js
unset ADMIN_EMAIL ADMIN_FULL_NAME ADMIN_PASSWORD
```

Bind the new user UUID to the [operator authenticator](SECURITY.md#pilot-administrator) in protected runtime configuration. Recreate the API with the updated configuration while ingress is fenced. Confirm that password-only login fails and a fresh code works.

Open each portal and fetch `/api/v1/config/public` on all four hosts. Check for Razorpay mode and disabled Google auth. Production uses existing email/password credentials with SMS verification and SMS recovery for eligible verified phones. Email OTP and Google sign-in are off. Forgot-password screens default to phone and use the public email availability flag. The reviewed signed-in account controls also use the availability flag. Test the signed mobile build separately.

Inside the API container, use `/health` for liveness and `/ready` for database readiness on port 3001. Send X-Metrics-Token to `/ready` and `/metrics` when METRICS_TOKEN is set. These probe endpoints are internal. Caddy proxies API paths and food illustrations. It serves Vite assets and SPA routes on the web origins.

## SMS and push delivery

The customer apps read `smsOtpEnabled` and `emailOtpEnabled` from public configuration. With both disabled and Google unavailable, recovery directs testers to the person who invited them. Use a preverified disposable customer for checkout. Registration does not bypass phone verification. Keep local OAuth clients and secrets out of public staging.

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
docker compose run --rm --no-deps -T -e PAYOUT_DATA_KEY_NEXT api node apps/api/dist/database/cli-rotate-payout-key.js --check
```

4. Once approved, repeat the same command with `--apply` in place of `--check`. A row error aborts the transaction. If the result is uncertain, keep writers stopped. Check each key as the current key using check mode with the other as the candidate. Resolve any database or key errors before restarting.
5. After a confirmed commit, set PAYOUT_DATA_KEY to the new value and check again with the old key as the candidate. Verify the same count. Clear PAYOUT_DATA_KEY_NEXT, recreate the API with the new configuration and verify readiness. To reverse a completed rotation while offline, repeat the procedure with the keys exchanged. Never revert only the application key after a commit.

## Limitations

Live delivery, domain delegation and upgrades of populated volumes require environment-specific validation. Local TLS checks cover only the disposable stack.

## Two GiB host limits

Compose caps MySQL at 768 MiB, the API including its worker at 352 MiB and Caddy at 96 MiB. Swap cannot extend these limits. Leave headroom for the kernel, Docker, monitoring, backup and staging gateway. Confirm the effective limits with Docker inspection and check OOM events and restart counts before and after a full backup and peak traffic. Stop the pilot for any OOM or sustained available memory below 400 MiB. Enroll the [administrator](SECURITY.md#pilot-administrator) before admitting testers.

## Mumbai infrastructure

### Account and release preparation

The owner uses [AWS projects](https://docs.aws.amazon.com/accounts/latest/reference/sign-up-for-aws.html). [Project accounts have no usable root sign-in](https://docs.aws.amazon.com/accounts/latest/reference/root-user.html). The IAM root MFA indicator does not describe Builder ID protection. Review team membership and effective workload permissions before public staging. Confirm the staging role cannot read production secrets or backups and the monitoring role cannot read application data. If project defaults grant broader access, stop and review isolation with the owner before enabling public traffic.

1. Verify Builder ID MFA in AWS Settings, recovery contacts, operator permissions, SSM session access and identity. Check Free plan restrictions and remaining credits. Keep the Free plan. Create the [standalone budget](../deploy/budget.yml) first, or its equivalent in Billing, then verify it before provisioning anything else. Send only to the AWS account email. The proposed $5 gross monthly account budget excludes credits and refunds. Alert on actual costs over $0.50, $2.50, $4 and $5, and forecast over $4. Forecasts may need more history. The Phase 2 authorization is $5 total from credits across sessions and months. Track cumulative usage independently, reserve for delayed charges and pause before crossing the limit. Never rely on alerts to cap charges. Review billing daily, including credits, retained volumes and S3 requests.
2. After verifying budget alerts and approval, review a CloudFormation change set in `ap-south-1` for [foundation.yml](../deploy/foundation.yml). Supply the existing GitHub OIDC provider ARN with audience `sts.amazonaws.com` if present. An empty parameter registers a new provider with the approved foundation. Before creating the stack verify the owner and repository IDs in the trust policy. The role requires main, the pilot-images environment and both IDs for either GitHub subject format. Configure GitHub environment `pilot-images` with required reviewer, deployment restricted to protected main, and variable `PILOT_PUBLISHER_ARN` from the output. Verify ARM64 runner availability and billing.
3. After an approved merge, dispatch **CI** on the exact main SHA. The publish job waits for tests and environment approval. It builds Linux ARM64 images, scans their layers, pushes immutable tags, pulls by digest and runs the disposable tests. Review ECR scan results separately. Preserve the successful run, digest, archive and both printed SHA-256 values independently. A source archive alone cannot deploy. Promote the same tarball through staging and production.
4. Review [pilot.yml](../deploy/pilot.yml) separately for each environment. Supply a verified Canonical Ubuntu 24.04 ARM64 AMI with current SSM agent, VPC and public subnet with an internet gateway. Check available capacity and no unintended security groups. Keep ingress closed. No key pair or port 22. Use SSM with named MFA-protected operators. Check IMDSv2 and host clock. The template retains the host, disk, production IP and backup bucket. **Stopping or deleting a stack is insufficient cleanup.** Obtain separate approval for teardown with an inventory and remove staging DNS before address release.
5. Verify SSM registration, including the minimum agent channel permissions. Install reviewed ARM64 Docker Engine with Compose v2.24.4+, ECR credential helper, AWS CLI v2, Node 22, flock and compatible mysqlbinlog. Configure the root Docker credential helper for the account's Mumbai registry. Confirm Docker logs are bounded, the root disk is encrypted and the host has no other workloads. No application build runs on EC2. OS provisioning and SSM connectivity still need rehearsal.

### Runtime material

Use the separate [staging](../deploy/staging.env.example) and [production](../deploy/production.env.example) templates. Generate distinct random 64-character lower-case hex passwords for root, migration and runtime MySQL accounts, plus independent signing secrets. Preserve the payout encryption key and versions separately. The app uses only the runtime DB user. Only the one-shot migration receives the DDL credential. The pilot schema is frozen after bootstrap.

Supply single-environment SecureStrings under `/dezzlr/<stage>/runtime` and `/dezzlr/<stage>/operations`. Use the default SSM encryption key or review separate key grants. Retrieve directly to new root-only files under `/etc/dezzlr` with umask 077 and mode 0600. Never display their contents. Use a protected operator session with shell tracing disabled. Runtime dotenv content goes in `runtime.env`. The reviewed `ops.sh` is executable shell input, so restrict its authors to trusted administrators. It exports the following variables.

| Variable | Source |
|---|---|
| PILOT_STAGE | staging or production |
| RESTIC_REPOSITORY | Stack Repository output for this environment |
| RESTIC_PASSWORD | Unique high-entropy password with an independent recovery copy |
| OPS_ALERT_URL | Private HTTPS incident receiver, approved and tested for this environment |

Use dedicated staging test credentials and consenting test phones. Restrict egress and access to testers before any public rehearsal. The security group controls inbound ports only. Enforce approved destinations and a provider-side send limit separately. Never give staging production access. Keep a separate copy of each environment's secrets and release bundle outside the instance. No long-lived AWS access keys are required. Restic uses the EC2 role through host networking. Verify actual metadata and S3 access before trusting that path.

### Tester access for public staging

The separate [browser gate](#temporary-browser-staging) is the preferred rehearsal path. The direct proxy below is an alternative for a fixed tester address only. Its monitoring and ingress rules differ.

1. Choose one fixed public IPv4 exit controlled exclusively by approved testers. Record it privately in `STAGING_TESTER_IP`. This value identifies the tester network. The four [DNS records](#dns-plan-for-dezzlrcom) point to the staging **server** IP. For mobile data, route test traffic through the approved private VPN exit. A shared carrier address, an open proxy or a commercial shared VPN would admit strangers. If a dedicated exit is unavailable, keep ingress closed. Recheck ownership before each session and close ingress before any address change.
2. Keep direct DNS to Caddy. It checks the TCP peer, ignores forwarded client IPs for admission and returns 403 to outsiders. The only public application requests are exactly `GET /api/v1/config/public` on all four names for monitoring and `POST /api/v1/payments/webhooks/razorpay` on the staging API for signed callbacks. Keep public configuration free of private data. The API must verify the signature over the original body. A reachable callback alone proves no payment.
3. Use production security settings with the staging database and exact staging origins. Provide only dedicated Razorpay test credentials through the protected runtime file. Verify the test dashboard separately. Keep SMS, email and push disabled. Omit all MSG91 fields and the SMS alert URL. Use pre-provisioned synthetic accounts. SMS signup and recovery cannot complete in this mode. A later paid SMS rehearsal requires separate approval and a reviewed configuration change.
4. Run `node scripts/staging-edge.test.mjs` locally with cached Node 22 Alpine and Caddy 2 Alpine images. It creates disposable offline containers, uses a local CA and mock upstream, and removes its own test files. Repeat the network checks from both sides of the actual boundary after approved provisioning. Confirm Caddy sees the dedicated exit as the peer. Reject spoofed forwarded headers, verify the probe and require an invalid callback signature to fail at the API. If an unexpected route opens, close ingress immediately and investigate.
5. On approved teardown, pause writes, stop sending test webhooks, fence ingress and remove only the approved staging DNS records. Check authoritative DNS and wait out the previous TTL before releasing the address. Inventory retained disks, backups, versions and keys for separate owner decisions.

### Installation and monitoring

Use a clean root-owned directory under `/opt/dezzlr/releases` per artifact. Compare the tarball SHA-256 with the protected CI record before extracting. Place the approved manifest checksum as described in the [short runbook](OPERATIONS.md#operator-checklist). From that directory run the following once for an empty repository.

```sh
. deploy/host.sh
docker pull "$RESTIC_IMAGE"
bash deploy/recovery.sh init
```

Bootstrap with external access closed. Configure [DNS](#dns-plan-for-dezzlrcom) only after approval. Open 80 and 443 for certificate issuance and smoke checks with paused reservations. Confirm the single AWS account email subscription, test the independent alert receiver and the Lambda probe, and register Razorpay webhook failure notifications. The probe expects all four public config URLs to return JSON and the S3 rotation marker to be under ten minutes old. Missing telemetry also alarms. Expect alarms during closed setup. Never silence incident coverage to obtain a green check.

Install [the cron entries](../deploy/production.crontab) after activation. Review role access to S3 locks and immutable-by-version backup objects, verify the backup reader cannot read another environment and test version recovery using an independent role. No pruning is scheduled. Measure growth, S3 API charges, freshness and alert delivery during the soak. Approve retention and cleanup separately.

For a host-loss drill use a fresh host with a **recovery role scoped to the existing vault**, not the original host's volumes or a new empty bucket. Preserve the project name, grant only the original backup prefix plus lock operations, recover credentials independently and isolate provider egress. Do not create a second active worker, activate duplicate schedules or publish health markers from the drill.

## Temporary browser staging

This separate edge runs only on isolated staging. The regular release proxy stays private. Publish only HTTPS on this edge. Use the web image with this Caddyfile and the API image running Node with gate.cjs on the internal network as dz4-gate. Set STAGING_EXPIRES_AT to the teardown time in ISO UTC. Mount the hex SHA-256 digest of a random high-entropy access code at /gate/verifier and the independent raw test webhook signing secret at /gate/hook, read-only and outside the images. Never expose the gate port. Restarting the gate invalidates its in-memory sessions.

The form needs a single same-origin referrer policy for Firefox. The trailing question mark in the forward_auth URI clears the internal query only. Verify that authenticated filters reach the API unchanged, anonymous queries are rejected, cookies cannot cross hosts, and only the exact signed test callback is exempt. Run node scripts/staging-edge.test.mjs with the cached Docker images. Verify the rendered portal data separately in a real browser.

Keep all application ports unpublished on an internal network and run a second HTTPS proxy with the [edge configuration](../deploy/staging-edge/Caddyfile) and [gate](../deploy/staging-edge/gate.cjs). Use only test payment credentials, no SMS, push or mail, and allow only the provider TLS destination. The outside probe must see 401 with the gate marker on all four hosts. Validate private HTTPS separately. Never run the public release helper unchanged on this topology.

## Private staging

### Private simulation commands

Use [private-staging.yml](../deploy/private-staging.yml) alone. Do not layer it over production Compose. On a trusted builder use a clean export of the approved revision. Keep the private deployment files from this plan with the release and record their checksums. Transfer the two built images and ARM64 MySQL 8.4 through the approved channel, verify checksums and load them before starting. Pulling during deployment is disabled.

```sh
# On the builder, with REV set to the approved Git revision in hexadecimal
docker build --platform linux/arm64 -f apps/api/Dockerfile -t "dezzlr-staging-api:$REV" .
docker build --platform linux/arm64 -f deploy/web.Dockerfile -t "dezzlr-staging-web:$REV" .
docker image inspect --format '{{.Os}}/{{.Architecture}} {{.Id}}' \
  "dezzlr-staging-api:$REV" "dezzlr-staging-web:$REV" mysql:8.4@sha256:40cbe63f35f4ebcf8261d4bf3eceabce8a7d0043fef38b36315206a0c91a60ea
```

On the approved disposable host use a fresh shell without exported STAGE variables. Keep the env file outside the repository in an operator-only directory. Set STAGE_ENV to an absolute path ending in `.env.private-staging`, REV to the same tag and RUN_ID to a unique lowercase suffix. The [initializer](../deploy/init-private-staging.sh) refuses to overwrite existing secrets. Do not log rendered configuration.

```sh
bash deploy/init-private-staging.sh "$REV" "$STAGE_ENV"
private_stage() {
  docker compose -p "dezzlr-check-${RUN_ID:?}" --env-file "${STAGE_ENV:?}" \
    -f deploy/private-staging.yml "$@"
}
private_stage config --quiet
private_stage up -d --wait --wait-timeout 200
private_stage ps
ca=$(private_stage exec -T web cat /data/caddy/pki/authorities/local/root.crt)
private_stage exec -T api node -e "$(cat deploy/check-https.cjs)" -- "$ca" --private-staging
```

The probe creates a synthetic customer and checks cookies, configuration and HTTPS across four names. Use the deployment's public test CA only in an isolated test client. Never transfer its private key or disable TLS verification. Forward local port 8443 to host loopback 8443 through the approved tunnel. The hosts are `shop.localhost`, `merchant.localhost`, `admin.localhost` and `api.localhost` over HTTPS on port 8443. No public DNS is needed. Simulation exposes development sign-in and OTP previews. Keep real accounts, devices with real tokens and provider credentials out of it.

### Workload and acceptance

Use synthetic accounts, a fixed inventory seed and identical image digests for comparisons. First test the real pilot limits, including the 15th and 16th daily holds. For higher throughput, isolate the test customers and use explicitly raised admission caps only on the disposable database. Record expected rate limits, sold-out responses and pilot denials separately from unexpected errors. Keep rate limits enabled on the acceptance path. Avoid treating a shared test IP limit as server saturation.

| Stage | Workload |
|---|---|
| Baseline | Observe idle host for 15 minutes. Confirm time sync, worker progress, CPU credit balance and memory. |
| Typical and peak | 10 then 30 active shoppers for 30 minutes each, with realistic pauses, merchant polling and an admin session. Mix search, reserve, simulated checkout, webhook, ticket and pickup. |
| Headroom | 50 active shoppers for 30 minutes. If stable, run a 100-shopper burst for 60 seconds. Repeat 50 buyers racing for five units. |
| Resilience | Duplicate and delayed callbacks, failed payment, expiry, cancellation, refund, recall, repeated pickup, API restart and overlap with approved backups. No load generation against external providers. |
| Soak | If the above pass, observe at least one full day with repeated evening traffic and scheduled jobs within the approved window. Record CPU credit recovery. |

Capture request counts, p50/p95/p99, throughput, errors by cause, CPU, available RAM, swap activity, OOM events, disk, MySQL waits, worker delay and backup duration. Stop escalation on any accounting discrepancy, unexpected external traffic, OOM, repeated failures or runaway queue. Preserve evidence before retrying.

Proposed criteria at 30 and 50 users are search p95 below 300 ms, signed synthetic webhook p95 below one second, unexpected errors under 1%, at least 400 MiB host memory available during sustained load, no sustained swapping, no OOM or unplanned restarts, no accumulating overdue jobs and no overselling, duplicate collection or ledger discrepancy. Exactly five buyers must succeed in the five-unit race. Report the 100-user burst separately. The [repository benchmark](../BENCHMARKS.md) runs a different topology and cannot establish these results.

### Decision record

The [Mumbai measurements](../BENCHMARKS.md#mumbai-measurements) support a small host for further testing. Recheck the [hosting budget](../BENCHMARKS.md#hosting-budget) before provisioning.

## Customer mobile builds

Mobile engineers use this guide to configure the Expo customer app, export bundles and prepare signed builds.

### Configuration

The [app configuration](../apps/customer-mobile/app.json) uses `com.dezzlr.customer` on both platforms. Expo Router handles the payment return at `dezzlr://payment-result`. The link selects an order only. Ignore legacy status parameters. Invalid or expired checkout links offer a return to Orders. On return the app fetches the authenticated order before showing a new ticket. Web and mobile check unresolved payments for up to 90 seconds at elevated frequency. A timeout or browser dismissal does not establish failure. If debited, avoid retrying and check Orders and the test dashboard for capture or refund. Test warm and cold returns, dismissal, expired links and delayed webhooks. SecureStore holds credentials. Location denial leaves locality search available.

The [build profiles](../apps/customer-mobile/eas.json) select the public API address. A rebuild applies URL changes. Public variables must contain no secrets.

| Profile | Distribution | Android Artifact | iOS Artifact | `EXPO_PUBLIC_API_URL` |
|---|---|---|---|---|
| `development` | `internal` (`developmentClient: true`) | Dev client `.apk` | Ad-hoc dev `.ipa` | `http://127.0.0.1:3001/api/v1` (override with Mac LAN IP for physical devices, e.g. `http://192.168.1.x:3001/api/v1`) |
| `preview` | `internal` | Internal `.apk` | Ad-hoc `.ipa` | `https://staging-api.dezzlr.com/api/v1` |
| `production` | `store` (`autoIncrement: true`) | Signed `.aab` | App Store `.ipa` | `https://api.dezzlr.com/api/v1` |

### Local verification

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

### Android staging test

Use the locally signed **Dezzlr Staging** APK on an invited ARM64 Android phone. This is a separate test package, `com.dezzlr.customer.staging`. Keep the tester code and disposable account credentials separate from the APK. The staging build uses the [temporary browser gate](#temporary-browser-staging) and verifies the API cookie before loading account data. Enter the code again after expiry. A failed write must be checked in Orders before retrying.

1. Transfer the verified APK privately by USB. Open it in Files, allow installation from that source only if needed, install and revoke that permission. Do not disable device protection. Install 1.0.8 (build 9) over an earlier signed staging build using **Update**. If the signature conflicts, stop and check the package and signing key. Check the leaf on the launcher, splash and tab header.
2. Switch to mobile data. Enter the tester code, deny optional permissions and choose a Lakhimpur locality. In **You**, sign in with the invited test customer. Check **Orders**, reopen the app, switch languages and test sign-out and sign-in. Use synthetic details only.
3. Chrome and the app have separate cookie stores. Open checkout from the app. If Chrome asks for the staging code, enter it there. The gate should return to the same hosted payment attempt. A one-use handle keeps the signed URL server-side for at most ten minutes, subject to the earlier hold, token and staging deadlines. There are at most 256 pending handles. Restarting the gate clears these and the login sessions. If interrupted, return to **Orders → Active** and check payment status before retrying on that order. The [customer portal](https://staging.dezzlr.com/) needs its own gate session for policies. Never share checkout URLs or put a code in a URL.
4. On **Tonight**, find Marigold in Civil Lines or Moonrise on Station Road. Switch list and map views. Apply a diet or allergen filter, open the store and confirm the results still match. Clear filters and check pickup date, price and food details. A sold-out item must show its stock status and prevent adding it. Test a legacy inbox link with the app closed and again with it running. Both should open Help. In Settings, check that account removal needs acknowledgment and typing DELETE before the final confirmation. Cancel and close Settings to clear both fields. Follow and unfollow a test shop.
5. Add two items with different windows at one counter. Checkout should block the incompatible pair. Try adding from another store and choose **Keep basket**. Remove the mismatched item, add a matching one, adjust quantities and check the food subtotal plus fees. These checks use no reservations.
6. Use a pair from one cell below. Choose **Reserve & review** once and check the held order, exact time, expiry and total. A committed hold counts toward the shared 15 per IST day even after cancellation. Keep the total within ₹300. Choose **Pay Now** only on staging. Continue only if Razorpay shows **Test Mode** and use a test instrument. Never enter real payment details or request paid messages. If the browser closes or the connection drops, check **Orders → Active** before retrying. Expect exactly one paid order and a pickup ticket.
7. On a second device pass the separate [merchant portal](https://staging-merchant.dezzlr.com/) gate and use the matching disposable counter login. During the listed window open **Orders & Pickup Handover**, scan the QR or enter the manual code, check the basket and confirm one simulated handover. A repeat verification must refuse another collection. Refresh **Orders → Past** and **Impact** on the phone. Check **Help** for updates and the related-order selector. Do not travel to these fictional shops.
8. Record pass/fail and IST time privately without codes, tickets or payment details. Follow the [physical device and counter matrix](LAUNCH_PLAN.md#physical-devices-and-shop-counter) for remaining checks. At the end of testing, sign out, clear staging browser site data and uninstall the app. The operator should pause reservations and reconcile all attempts before [authorized cleanup](LAUNCH_PLAN.md#staging-teardown).

On Android and web, check labels and contrast with the system in dark mode, then return from sign-in to the basket. For a pickup ending at 21:30 IST, verify booking closes at 21:20 and settlement closes at 21:25. An authorization after that boundary should show no capture. A late capture must have one full refund and no ticket, even on replay. Check the daily reservation allowance before testing. Cancelled and expired holds use capacity too.

Check that a search for an item shows direct links and carries the query into the shop. Shop-only matches should keep the full catalogue. Choose GPS, open **You** and change language. Confirm the selected point stays in place during the session. Only explicitly saved locations persist. Older guessed street labels appear as saved GPS pins. Check profile payment and collection counts separately. Savings use collected items only. Help shows three updates and three tickets per page within the API history window (latest 50 updates). Check individual read actions, the unread filter and recovery after a failed refresh.

The 1–2 January 2027 staging stock is disposable. Times are IST. Pick the same date on both items. Prices below exclude the order fee. Expired listings drop out automatically.

| Window | Marigold Bakehouse · Test | Moonrise Oven · Test |
|---|---|---|
| 1 January 01:15–02:15 | Butter bun duo ₹45 and Cocoa brownie ₹65 | Masala cheese rolls ₹69 and Vanilla pastry ₹85 |
| 1 January 19:00–20:00 | Garlic knots ₹59 and Cardamom cake ₹79 | Sesame loaf ₹55 and Honey tea loaf ₹99 |
| 2 January 19:00–20:00 | Butter bun duo ₹45 and Cocoa brownie ₹65 | Masala cheese rolls ₹69 and Vanilla pastry ₹85 |

### Signed distribution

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

The [submission checklist](LAUNCH_PLAN.md#store-submission) applies to the exact signed build.

```sh
eas submit --platform android
eas submit --platform ios
```

### Limitations

JavaScript exports do not validate signing, physical device permissions, store acceptance, deep links or push delivery.
