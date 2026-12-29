# Prepare Mumbai pilot infrastructure

Phase 1 supplies local definitions only. Require separate owner approval for provisioning, external notifications, hosted CI, merging to main, provider operations, AWS plan changes, live keys, paid SMS, deletions and public cutover. Keep a list of provisioned resources and actual spending. Never put cloud credentials in Git, user data, shell history, CI output or screenshots.

## Account and release preparation

The owner uses [AWS projects](https://docs.aws.amazon.com/accounts/latest/reference/sign-up-for-aws.html). [Project accounts have no usable root sign-in](https://docs.aws.amazon.com/accounts/latest/reference/root-user.html). The IAM root MFA indicator does not describe Builder ID protection. Review team membership and effective workload permissions before public staging. Confirm the staging role cannot read production secrets or backups and the monitoring role cannot read application data. If project defaults grant broader access, stop and review isolation with the owner before enabling public traffic.

1. Verify Builder ID MFA in AWS Settings, recovery contacts, operator permissions, SSM session access and identity. Check Free plan restrictions and remaining credits. Keep the Free plan. Create the [standalone budget](../deploy/budget.yml) first, or its equivalent in Billing, then verify it before provisioning anything else. Send only to the AWS account email. The proposed $5 gross monthly account budget excludes credits and refunds. Alert on actual costs over $0.50, $2.50, $4 and $5, and forecast over $4. Forecasts may need more history. The Phase 2 authorization is $5 total from credits across sessions and months. Track cumulative usage independently, reserve for delayed charges and pause before crossing the limit. Never rely on alerts to cap charges. Review billing daily, including credits, retained volumes and S3 requests.
2. After verifying budget alerts and approval, review a CloudFormation change set in `ap-south-1` for [foundation.yml](../deploy/foundation.yml). Supply the existing GitHub OIDC provider ARN with audience `sts.amazonaws.com` if present. An empty parameter registers a new provider with the approved foundation. Before creating the stack verify the owner and repository IDs in the trust policy. The role requires main, the pilot-images environment and both IDs for either GitHub subject format. Configure GitHub environment `pilot-images` with required reviewer, deployment restricted to protected main, and variable `PILOT_PUBLISHER_ARN` from the output. Verify ARM64 runner availability and billing.
3. After an approved merge, dispatch **CI** on the exact main SHA. The publish job waits for tests and environment approval. It builds Linux ARM64 images, scans their layers, pushes immutable tags, pulls by digest and runs the disposable tests. Review ECR scan results separately. Preserve the successful run, digest, archive and both printed SHA-256 values independently. A source archive alone cannot deploy. Promote the same tarball through staging and production.
4. Review [pilot.yml](../deploy/pilot.yml) separately for each environment. Supply a verified Canonical Ubuntu 24.04 ARM64 AMI with current SSM agent, VPC and public subnet with an internet gateway. Check available capacity and no unintended security groups. Keep ingress closed. No key pair or port 22. Use SSM with named MFA-protected operators. Check IMDSv2 and host clock. The template retains the host, disk, production IP and backup bucket. **Stopping or deleting a stack is insufficient cleanup.** Obtain separate approval for teardown with an inventory and remove staging DNS before address release.
5. Verify SSM registration, including the minimum agent channel permissions. Install reviewed ARM64 Docker Engine with Compose v2.24.4+, ECR credential helper, AWS CLI v2, Node 22, flock and compatible mysqlbinlog. Configure the root Docker credential helper for the account's Mumbai registry. Confirm Docker logs are bounded, the root disk is encrypted and the host has no other workloads. No application build runs on EC2. OS provisioning and SSM connectivity still need rehearsal.

## Runtime material

Use the separate [staging](../deploy/staging.env.example) and [production](../deploy/production.env.example) templates. Generate distinct random 64-character lower-case hex passwords for root, migration and runtime MySQL accounts, plus independent signing secrets. Preserve the payout encryption key and versions separately. The app uses only the runtime DB user. Only the one-shot migration receives the DDL credential. The pilot schema is frozen after bootstrap.

Supply single-environment SecureStrings under `/dezzlr/<stage>/runtime` and `/dezzlr/<stage>/operations`. Use the default SSM encryption key or review separate key grants. Retrieve directly to new root-only files under `/etc/dezzlr` with umask 077 and mode 0600. Never display their contents. Use a protected operator session with shell tracing disabled. Runtime dotenv content goes in `runtime.env`. The reviewed `ops.sh` is executable shell input, so restrict its authors to trusted administrators. It exports the following variables.

| Variable | Source |
|---|---|
| PILOT_STAGE | staging or production |
| RESTIC_REPOSITORY | Stack Repository output for this environment |
| RESTIC_PASSWORD | Unique high-entropy password with an independent recovery copy |
| OPS_ALERT_URL | Private HTTPS incident receiver, approved and tested for this environment |

Use dedicated staging test credentials and consenting test phones. Restrict egress and access to testers before any public rehearsal. The security group controls inbound ports only. Enforce approved destinations and a provider-side send limit separately. Never give staging production access. Keep a separate copy of each environment's secrets and release bundle outside the instance. No long-lived AWS access keys are required. Restic uses the EC2 role through host networking. Verify actual metadata and S3 access before trusting that path.

## Tester access for public staging

1. Choose one fixed public IPv4 exit controlled exclusively by approved testers. Record it privately in `STAGING_TESTER_IP`. This value identifies the tester network. The four [DNS records](DEPLOYMENT.md#dns-plan-for-dezzlrcom) point to the staging **server** IP. For mobile data, route test traffic through the approved private VPN exit. A shared carrier address, an open proxy or a commercial shared VPN would admit strangers. If a dedicated exit is unavailable, keep ingress closed. Recheck ownership before each session and close ingress before any address change.
2. Keep direct DNS to Caddy. It checks the TCP peer, ignores forwarded client IPs for admission and returns 403 to outsiders. The only public application requests are exactly `GET /api/v1/config/public` on all four names for monitoring and `POST /api/v1/payments/webhooks/razorpay` on the staging API for signed callbacks. Keep public configuration free of private data. The API must verify the signature over the original body. A reachable callback alone proves no payment.
3. Use production security settings with the staging database and exact staging origins. Provide only dedicated Razorpay test credentials through the protected runtime file. Verify the test dashboard separately. Keep SMS, email and push disabled. Omit all MSG91 fields and the SMS alert URL. Use pre-provisioned synthetic accounts. SMS signup and recovery cannot complete in this mode. A later paid SMS rehearsal requires separate approval and a reviewed configuration change.
4. Run `node scripts/staging-edge.test.mjs` locally with cached Node 22 Alpine and Caddy 2 Alpine images. It creates disposable offline containers, uses a local CA and mock upstream, and removes its own test files. Repeat the network checks from both sides of the actual boundary after approved provisioning. Confirm Caddy sees the dedicated exit as the peer. Reject spoofed forwarded headers, verify the probe and require an invalid callback signature to fail at the API. If an unexpected route opens, close ingress immediately and investigate.
5. On approved teardown, pause writes, stop sending test webhooks, fence ingress and remove only the approved staging DNS records. Check authoritative DNS and wait out the previous TTL before releasing the address. Inventory retained disks, backups, versions and keys for separate owner decisions.

## Installation and monitoring

Use a clean root-owned directory under `/opt/dezzlr/releases` per artifact. Compare the tarball SHA-256 with the protected CI record before extracting. Place the approved manifest checksum as described in the [short runbook](PILOT_RUNBOOK.md). From that directory run the following once for an empty repository.

```sh
. deploy/host.sh
docker pull "$RESTIC_IMAGE"
bash deploy/recovery.sh init
```

Bootstrap with external access closed. Configure [DNS](DEPLOYMENT.md#dns-plan-for-dezzlrcom) only after approval. Open 80 and 443 for certificate issuance and smoke checks with paused reservations. Confirm the single AWS account email subscription, test the independent alert receiver and the Lambda probe, and register Razorpay webhook failure notifications. The probe expects all four public config URLs to return JSON and the S3 rotation marker to be under ten minutes old. Missing telemetry also alarms. Expect alarms during closed setup. Never silence incident coverage to obtain a green check.

Install [the cron entries](../deploy/production.crontab) after activation. Review role access to S3 locks and immutable-by-version backup objects, verify the backup reader cannot read another environment and test version recovery using an independent role. No pruning is scheduled. Measure growth, S3 API charges, freshness and alert delivery during the soak. Approve retention and cleanup separately.

For a host-loss drill use a fresh host with a **recovery role scoped to the existing vault**, not the original host's volumes or a new empty bucket. Preserve the project name, grant only the original backup prefix plus lock operations, recover credentials independently and isolate provider egress. Do not create a second active worker, activate duplicate schedules or publish health markers from the drill.
