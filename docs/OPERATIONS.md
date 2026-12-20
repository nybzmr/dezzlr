# Pilot operations

## Hosting decision pending

Indicative monthly USD from [Lightsail pricing](https://aws.amazon.com/lightsail/pricing/), before taxes, staging, backup storage, monitoring, provider fees and overages. Verify region, engine availability and final quote before purchase.

| Design | Base cost per environment | Failure impact |
|---|---:|---|
| 4 GB Linux IPv4 VM, local MySQL | $24 | One disk or host loss stops everything. Restore from external storage. |
| Same VM plus encrypted 2 GB managed database | $54 | Database survives app host loss. Single database instance can go down. |
| Same VM plus encrypted HA database | $84 | Database failover reduces database downtime. API and uploads still depend on the VM. |

Recommend the first for a small pilot if maintenance downtime and daily recovery points are acceptable. An identical always-on staging VM adds $24. Only the single-host path is implemented. Managed options require validating MySQL version, TLS and privileges, changing Compose and the recovery commands, and testing again. No capacity guarantee until benchmarks.

## Prepare an isolated environment

Follow [installation and DNS](DEPLOYMENT.md). Use the same explicit Compose project name, absolute environment file and release directory for install, cron, recovery and upgrades. Changing project names selects different volumes. For example on Linux, set COMPOSE_PROJECT_NAME=dezzlr-staging and COMPOSE_ENV_FILES=/etc/dezzlr/staging.env before first boot. Do not rename an existing project. Keep environment files outside the build context. Use Docker Compose v2.24.4+, Node 22, Bash, flock and an encrypted disk. Only trusted operators may access Docker.

In a root-only /etc/dezzlr/ops.sh export those two settings, OPS_ALERT_URL (private HTTPS JSON receiver unique per environment), RESTIC_REPOSITORY (s3:https://ENDPOINT/BUCKET/PREFIX), AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY and RESTIC_PASSWORD. Use shell-safe quoting. Never source an untrusted file. Use a private off-host bucket and separate repository per environment. Restrict permissions to the required prefix. Protect prior object versions from the writer with independent retention controls. Keep recovery credentials, repository password, application secrets including PAYOUT_DATA_KEY and release IDs separately recoverable. Confirm retention and storage budget before scheduling. See [Restic repository setup](https://restic.readthedocs.io/en/stable/030_preparing_a_new_repo.html).

From the installed release, source the protected exports and run once for a **new** repository only.

```sh
. /etc/dezzlr/ops.sh
bash deploy/recovery.sh init
bash deploy/recovery.sh backup
bash deploy/recovery.sh snapshots
bash deploy/recovery.sh check
```

Example root crontab after successful staging rehearsal. Set PATH to include Node and Docker. Schedule uses host time, here IST.

```cron
SHELL=/bin/bash
PATH=/usr/local/bin:/usr/bin:/bin
*/5 * * * * cd /opt/dezzlr/current && . /etc/dezzlr/ops.sh && bash deploy/operate.sh watch
15 3 * * * cd /opt/dezzlr/current && . /etc/dezzlr/ops.sh && bash deploy/operate.sh backup
```

Backup stops the API including jobs during SQL dump and tar capture of both upload trees. Expect temporary 502s. Ensure no other writers. API restarts before encrypted upload. Allow disk space for an uncompressed copy. A crash can leave sensitive scratch volumes or the API stopped. Inspect and securely retire orphaned scratch storage after identifying it. Check snapshot age externally every day and page on a missed backup or age over 26 hours. No automatic pruning. Review retention and run check weekly. Rehearse recovery monthly. Daily backups can lose a day's writes even when working. Reconcile external money events before resuming.

## Restore drill and disaster recovery

1. Fence the old host. Use a separate, empty project on an isolated recovery host with the matching release, environment and recovery keys. Block public ingress and outbound provider traffic. Never attach production volumes to a drill. Start only MySQL. Select the exact snapshot ID by environment and time.
2. Run the following with the recovery environment exported. The helper rejects running API containers, existing tables and nonempty upload directories. On partial failure preserve evidence and start again on fresh volumes.

```sh
docker compose build
docker compose up --wait mysql
bash deploy/recovery.sh snapshots
bash deploy/recovery.sh restore "$SNAPSHOT_ID"
```

3. Verify migration filenames, record counts, ledger balances, file hashes and node ownership against independent records. Check payout decryption with the offline rotation check in the deployment guide. Review queued jobs before API startup. Reconcile captures, refunds, payouts and SMS usage since the snapshot against provider records. Ensure only one worker can act. Check readiness, all four hosts and sign-in before approved cutover. Caddy state is separate and may require certificate reissuance. Record elapsed time and actual data loss.

## Release and rollback

CI packages the checked commit on pushes to hardening and main. Operator approval controls deployment. Confirm the CI run and SHA, obtain its artifact, run `sha256sum -c release.sha256` and extract into a new empty release directory. Keep the previous release, image IDs, migration list and configuration. Inspect migration compatibility first. Rehearse in staging. Initial install follows the deployment guide.

For upgrades, block writes at the edge, coordinate with cron, source the protected exports and run `bash deploy/operate.sh release` from the new directory. It builds, backs up, waits for Compose and probes failures. Review any existing incidents first. A failed post-deploy probe can leave the new version running. Verify each portal, config, TLS and logs. Switch /opt/dezzlr/current only after acceptance. Record the snapshot ID and commit. No automatic production connection from CI.

On failure keep traffic closed. Stop the API if data integrity is uncertain. For a compatible schema return to the previous directory and environment, run `docker compose up --build --wait`, verify readiness and smoke tests, then switch the current link back. Builds can change with floating base tags. Preserve known-good images for exact rollback. For incompatible or partial DDL, inspect schema_migrations and actual tables, choose a reviewed forward repair or isolated restore and reconcile subsequent writes. Never blindly replay SQL or delete deployed volumes.

## Alerts and incident response

The five-minute watch reads internal readiness, gateway container state, SQL counts and ten minutes of structured API logs. HTTP 5xx, recent failed payment attempts and failed webhook processing use overlapping windows. Failed or overdue pending refunds including duplicate captures, dead letters, retry errors and stalled jobs remain visible while unresolved. Receiver should group repeats by environment and category. A recovered transient failure may disappear between polls. Exit 1 signals an incident and 2 a notification failure. Use `node deploy/watch.mjs check` for local counts without delivery. Configure independent external HTTPS checks on all four config URLs and monitor cron failures. Host loss disables local alerts. Limit Docker log size with host rotation and retain enough for the window.

- Acknowledge, assign an incident lead, note UTC start, affected environment, release, symptom and scope. Protect evidence and keep personal information out of tickets. Use `docker compose ps` and restricted `docker compose logs --since 15m api`. Correlate requestId, route, status and unhandled_exception. Check disk, database readiness and certificate validity.
- For payment or webhook spikes compare gateway and internal attempts by ID. Pause affected checkout traffic if state diverges. For refunds verify provider status and existing references before any retry. Never repeat a charge or refund on timeout alone.
- For stuck jobs inspect type, lease, attempts and dedupe key. Resolve the cause and confirm prior side effects before a controlled retry. For failed backups confirm API recovery and last valid remote snapshot immediately.
- Escalate unresolved money or data exposure to the owner. Restore service only after reconciliation and clean probes. Record impact, timeline, mitigation, outstanding customer actions and prevention owner.
