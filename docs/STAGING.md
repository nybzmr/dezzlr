# Dezzlr staging in Mumbai

The selected test host is EC2 `t4g.small` in `ap-south-1`. Production sizing is also t4g.small. Launch is deferred. The [current setup](PILOT_SETUP.md) supersedes the historical private access procedure below. See the [decision record](#decision-record) and [private test report](benchmarks/mumbai-2026-12-29.md) for the first run.

## Scope and approvals

Ask the owner before each execution phase. Identify the target, cost, duration, external effects and cleanup in the request. Stop on a change in scope. Keep account identifiers, credentials, addresses and raw logs out of Git.

| Phase | Proposed work | Completion evidence |
|---|---|---|
| Local checks | Start Docker if needed. Export tracked release files into a clean directory. Build Linux ARM64 images away from EC2. Exercise disposable MySQL, HTTPS, migrations, persistence, restore and application tests. | Commit, image digests, architecture and checks with failures recorded |
| AWS read-only | Confirm account, identity, plan, remaining credits, expiry, trial usage, region, network placement, quota and existing resources. | Approved target and updated cost estimate |
| Private deployment | Approve the exact EC2, access, encrypted disk and cleanup scope. Install trusted images and migrate a new empty schema. Use only synthetic data. | Health, isolation, container status and restricted access verified |
| Workload | Approve the schedule and load below. Prefer an external client. When simulating on the same VM, measure total resource use and test ingress separately. Limit traffic to staging. | Per-wave measurements, functional results and reconciliation |
| Provider rehearsal | Separate approval for DNS, HTTPS exposure, Razorpay test account, any SMS, push, alerts or device distribution. | [Acceptance matrix](STAGING_TESTS.md) with gaps left open |
| Recovery | Approve off-host storage, retention and temporary restore capacity. Time a clean replacement restore and replay. | Restored order, ledger and media checks, measured recovery time and loss window |
| Close | Confirm teardown scope if not included in provisioning approval. Remove only the resources recorded for this exercise. | Sanitized report, final resource inventory and cost check |

## Host and cost proposal

- One On-Demand Ubuntu 24.04 LTS ARM64 VM, 2 vCPUs, 2 GiB, 30 GiB encrypted gp3 root disk, default storage performance, retain until approved cleanup. Require IMDSv2. Start with Unlimited CPU credits and record the initial balance. Avoid Spot, paid AMIs, NAT gateways, load balancers and managed databases.
- Use an existing permitted public subnet with one temporary public IPv4 for outbound access. Prefer Session Manager port forwarding with an approved managed-instance role and no inbound security group rules. If unavailable, stop and repair SSM access. Keep SSH closed. Keep the application on loopback behind a tunnel. Never publish MySQL, Node, metrics or readiness.
- Tag resources with project, environment, run ID and expiry. Record the exact cleanup time in IST and UTC. Tags do not delete resources. Agree who will terminate the instance and how the deadline is enforced before launch.
- Plan around the owner's current $100. Additional credits are contingent. For 168 hours, IPv4 at $0.005/hour and gp3 at $0.0912/GiB-month cost about $1.47 together. Compute adds about $1.88 at $0.0112/hour if all hours are billable. Verify the shared [T4g offer](https://aws.amazon.com/ec2/faqs/), [Mumbai rates](https://aws-pricing.com/ap-south-1.html) and [IPv4 pricing](https://aws.amazon.com/vpc/pricing/) before launch. Allow $5 for the initial week including contingency. Exclude separately approved external services, recovery hosts and taxes. Review daily and pause for approval if the forecast exceeds the allowance.

## Deployment checks

1. Pin the release revision and record any staging-only files separately. Transfer only the required configuration and image artifacts. Exclude local environment files, working databases, KYC and existing uploads. Keep independently generated secrets protected outside the release directory. Use a unique Compose project and fresh volumes.
2. Private simulation requires a separate configuration. Set `NODE_ENV=staging`, simulated Razorpay, console SMS, disabled email and push, no alert URL and no provider credentials. Block app egress. Keep all simulation endpoints behind the tunnel. Staging can return OTP previews. The interactive simulated payment shortcut is disabled in staging. Use the existing signed synthetic webhook flow for machine tests.
3. Start MySQL 8.4, one API with migrations and jobs, and Caddy serving all three sites. Start with a 256 MiB InnoDB buffer pool, 60 MySQL connections maximum and 12 API pool slots. Treat these as experimental settings. Rotate logs, monitor disk and capture the exact effective settings without secrets. Avoid builds on the test host.
4. Check internal health and authenticated readiness, then verify HTTPS, cookies, origin checks, provider mode and isolation. Confirm each portal and API hostname resolves through the intended path. Check that restarts preserve the database and both upload trees. On failure keep ingress closed, preserve sanitized diagnostics and redeploy the prior known-good images with compatible data or rebuild the disposable environment.
5. Before public rehearsal use a separate isolated provider configuration. The [existing template](../deploy/staging.env.example) uses production-mode Compose. Verify the Razorpay test account and distinct webhook secret. Disable outbound channels until explicitly approved. Restrict all hosts to authorized testers except the [exact probe and signed webhook routes](PILOT_SETUP.md#tester-access-for-public-staging). Test denials and keep new reservations paused and invite-only until controlled admission tests. Never expose the simulated stack.

## Private simulation commands

Use [private-staging.yml](../deploy/private-staging.yml) alone. Do not layer it over production Compose. On a trusted builder use a clean export of the approved revision. Keep the private deployment files from this plan with the release and record their checksums. Transfer the two built images and ARM64 MySQL 8.4 through the approved channel, verify checksums and load them before starting. Pulling during deployment is disabled.

```sh
# On the builder, with REV set to the approved Git revision in hexadecimal
docker build --platform linux/arm64 -f apps/api/Dockerfile -t "dezzlr-staging-api:$REV" .
docker build --platform linux/arm64 -f deploy/web.Dockerfile -t "dezzlr-staging-web:$REV" .
docker image inspect --format '{{.Os}}/{{.Architecture}} {{.Id}}' \
  "dezzlr-staging-api:$REV" "dezzlr-staging-web:$REV" mysql:8.4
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

## Workload and acceptance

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

## Recovery and cleanup

Keep the production crontab inactive. The [recovery helper](../deploy/recovery.sh) currently disables Restic caching. Measure request counts and costs and rehearse retention without breaking log continuity before enabling unattended S3 schedules. Use the [recovery checklist](STAGING_TESTS.md#off-server-restore-and-operations) for an independently approved drill.

Stop traffic and scheduled jobs. Save sanitized evidence outside the VM. If used, unregister test webhooks and remove only staging DNS records while retaining control of the address through TTL expiry. Revoke temporary credentials. Terminate the tagged instance and check disks, IPs, snapshots, access rules, roles and test storage against the starting inventory. Follow approved retention rules. Check billing again after usage posts.

## Decision record

Record release, region, test times, resource settings, cost, source of traffic and evidence for each wave. Mark unrun checks pending. Distinguish simulation from provider and device results. Compare memory pressure, CPU credits, storage growth, reliability and cost with the owner before choosing any production host.

| Evidence | Result |
|---|---|
| Local preflight | ARM64 build and type checks passed for app revision `50eb0c9`. 199 unit/portal and 81 MySQL integration tests passed. Local HTTPS, migration, encrypted restore and binary log replay passed. |
| Local simulation | Docker Desktop ARM64, about 3.82 GiB available to the VM. Only 127.0.0.1:8443 published. API and MySQL on an internal network. Synthetic registration, 60 discovery requests at 30 clients, 5 of 50 contested holds, 50 distributed holds, 55 captures and collections. Zero unexpected errors or reconciliation mismatches. 55 collected orders after API restart. |
| Limits of local evidence | Temporary adaptation of the [benchmark driver](../apps/api/test/benchmarks/run.mjs) with raised test caps, simulated payments and direct Docker traffic. No sustained EC2 capacity claim. |
| AWS inventory | Read-only console check on 29 December 2026 IST. Free plan, $100 remaining, displayed plan end 29 June 2027. Default VPC in Mumbai, 3 zones, 1 security group, no EC2 instances, volumes, snapshots, key pairs or Elastic IPs. Confirm offer usage, launch permissions and instance availability at provisioning. |
| Private host and ingress | Ubuntu 24.04 ARM64, 30 GiB encrypted gp3, temporary IPv4, Standard CPU credits. All three AWS checks passed. Verified pinned SSH host key, no SSH passwords, internal database and API network, 24 migrations, HTTPS registration and four origins. Owner approved temporary key-only SSH from all IPv4 addresses for this run after a client IP change. No inbound web or database rules. |
| Functional and load results | [Private test report](benchmarks/mumbai-2026-12-29.md). All three 30-minute stages passed on the host. Synchronized traffic was slower. 345 collected orders reconciled. Five winners for five items. |
| Restart and pending checks | API healthy after 11 seconds. Both file markers and all order counts survived. Public provider, mobile, 24-hour soak, backup overlap and off-host restore checks remain open. |
| Teardown and billed cost | Instance terminated, disk removed, temporary key and dedicated security group deleted. Only the default security group remained. Approximately $0.06 before tax if compute is billed. Final billing pending. |
| Production decision | [Three-month recommendation](PILOT_HOSTING.md) awaiting owner decision and launch checks. |
