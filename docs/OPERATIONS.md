# Pilot operations

## Mumbai pilot

Production uses one **$24/month Linux IPv4 Lightsail VM** in [Mumbai, ap-south-1](https://docs.aws.amazon.com/lightsail/latest/userguide/understanding-regions-and-availability-zones-in-amazon-lightsail.html), 4 GB RAM, 2 vCPUs and 80 GB SSD. MySQL 8.4, API, jobs, Caddy and three web clients share the host. Reserve a stable production IPv4 address. VM or disk loss stops the entire service. Keep backups outside this failure domain. [Bundle prices](https://aws.amazon.com/lightsail/pricing/) exclude taxes, backup storage, monitoring, excess traffic and provider fees.

### Disposable staging

Use a separate **2 GB, $12/month capped Linux IPv4 VM** in Mumbai only during tests. [Lightsail charges for stopped instances until deletion](https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-frequently-asked-questions-faq-billing-and-account-management.html). Budget for provisioned hours, plus any retained resources. This smaller host is for functional checks. Its memory headroom is unverified. Build images sequentially or transfer matching-architecture images from a trusted builder if needed.

1. Create a fresh VM from the same OS baseline. Use a distinct staging project, staging template, independent secrets and disposable synthetic data. Restrict outbound provider access. Never restore production KYC, real accounts or payment data here.
2. At approved setup, use only the four staging names in [DNS](DEPLOYMENT.md). Record the temporary address. Test TLS, API readiness, portal journeys, backup and isolated recovery. Retain the release SHA and sanitized results off-host.
3. After tests remove **only** staging DNS entries before releasing the IP. Wait out the TTL while controlling the IP. Disable staging probes and scheduled jobs, revoke ephemeral credentials, delete the staging VM and release unneeded staging IPs, disks and snapshots. Check billing. Recreate from the template next time. Do not remove production records, keys or backups.

### When to move MySQL

These are proposed decision thresholds for the pilot, not measured capacity. Review weekly and after incidents. Start migration planning on any one of these signals.

- The business needs guaranteed failover, a recovery point tighter than demonstrated below, or the monthly drill exceeds a proposed 60-minute recovery time. Select a managed tier with the specific required capabilities and verify them in a drill.
- Two database-related interruptions in 30 days, two consecutive missed backup deadlines, or a recovery drill with an unrecoverable log gap.
- After query and index review, database load drives host CPU above 75% or available RAM below 15% for 15 minutes on three peak days in a week, or repeated pool timeouts coincide with database saturation.
- Disk usage reaches 70% with projected exhaustion within 30 days, or available space cannot hold the next dump, upload archive and log scratch copies. Check whether media growth is responsible before moving the database.
- Maintaining patches, backups and on-call response exceeds the team's capacity. A managed database still leaves the API and files on one VM.

### Managed MySQL cutover checklist

The API and startup migrator accept DB_HOST, DB_PORT and DB_SSL_MODE. Defaults are mysql, 3306 and disabled on the private Compose network. **Changing the endpoint alone is insufficient.** The current Compose dependency, recovery scripts and SQL monitor assume bundled MySQL. Recovery and monitoring fail closed on an external endpoint. Do not point the current stack at a managed host and leave local backups running.

1. Rehearse on a separate synthetic environment. Confirm regional engine compatibility, InnoDB, utf8mb4, UTC, privileges for migrations, connection limits and a tested provider backup/PITR window. Keep port 3306 private and restrict inbound access to the app. Test the provider CA chain and DNS identity from the API image. Mount a trusted CA bundle read-only and set NODE_EXTRA_CA_CERTS inside the container if necessary.
2. Prepare a managed Compose variant that removes the mysql service, its root secret and api.depends_on.mysql. Preserve upload and Caddy volumes. Replace local SQL probes with authenticated TLS queries to the selected endpoint. Replace local dump/binlog jobs with tested managed recovery, retain separate encrypted media snapshots and update the pre-release backup gate. Test loss of connectivity, incorrect CA and failover.
3. Before switching, block ingress and stop all writers and workers. Record the source position, take a coordinated full backup and verify it. Export the application schema and data only, omitting GTID state and replication directives. Import into an empty managed schema over verified TLS. Compare schema_migrations, tables, row counts, order totals and ledger balances. Preserve the original database offline.
4. Supply the private provider DNS name as DB_HOST, assigned DB_PORT, DB_SSL_MODE=required and new DB_NAME, DB_USER and DB_PASSWORD via protected configuration. Run one migrator, check readiness and probes, and confirm recovery works against this target. Resume a single writer and reopen traffic after checks.
5. Before new writes, rollback can restore the original stack and secrets. After new writes, fence both databases and reconcile or reverse-migrate changes before reverting. Never let two job workers act on divergent databases.

## Prepare an isolated environment

Follow [installation and DNS](DEPLOYMENT.md). Use the same explicit Compose project name, absolute environment file and release directory for install, cron, recovery and upgrades. Changing project names selects different volumes. For example on Linux, set COMPOSE_PROJECT_NAME=dezzlr-staging and COMPOSE_ENV_FILES=/etc/dezzlr/staging.env before first boot. Do not rename an existing project. Keep environment files outside the build context. Use Docker Compose v2.24.4+, Node 22, Bash, flock and an encrypted disk. Only trusted operators may access Docker.

In a root-only /etc/dezzlr/ops.sh export those two settings, OPS_ALERT_URL (private HTTPS JSON receiver unique per environment), RESTIC_REPOSITORY (s3:https://ENDPOINT/BUCKET/PREFIX), AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY and RESTIC_PASSWORD. Use shell-safe quoting. Never source an untrusted file. Use a private off-host bucket and separate repository per environment. Restrict permissions to the required prefix. Protect prior object versions from the writer with independent retention controls. Keep recovery credentials, repository password, application secrets including PAYOUT_DATA_KEY and release IDs separately recoverable. Confirm retention and storage budget before scheduling. See [Restic repository setup](https://restic.readthedocs.io/en/stable/030_preparing_a_new_repo.html).

### Key custody before initialization

Generate a long random RESTIC_PASSWORD in an MFA-protected password manager **outside Lightsail**. This password unlocks the [Restic repository keys](https://restic.readthedocs.io/en/stable/030_preparing_a_new_repo.html). Losing every usable password permanently loses the backup. Keep a second offline encrypted recovery copy or sealed recovery kit in a secure location, accessible to the designated recovery owner even if the VM and cloud account are lost. Store the repository URL, independent recovery access instructions, cloud MFA recovery material and the correct PAYOUT_DATA_KEY versions securely as well. The payout key decrypts bank fields after restoring the database. It cannot unlock Restic.

Only after off-server custody is confirmed, install a working copy in root-owned /etc/dezzlr/ops.sh with mode 0600, outside the repo and backup paths. Do not put the only copy on the VM, in its snapshots, inside Restic or beside the bucket. Separate repository passwords and storage access credentials. Before retiring any key verify a restore from a clean machine using only the recovery kit. Recheck after rotation.

From the installed release, source the protected exports and run once for a **new** repository only.

```sh
. /etc/dezzlr/ops.sh
bash deploy/recovery.sh init
bash deploy/recovery.sh backup
bash deploy/recovery.sh snapshots
bash deploy/recovery.sh check
```

### Schedule and data loss

After staging rehearsal, merge [production.crontab](../deploy/production.crontab) into the production root crontab. Verify paths, environment, logging and notifications. The template is inactive until installed. Run `bash deploy/recovery.sh hourly` and `bash deploy/recovery.sh binlog` once and verify both tags in `snapshots`.

| Operation | Schedule | What survives loss of the VM |
|---|---|---|
| hourly | Minute 02 every hour | Encrypted full InnoDB dump with [binary log coordinates](https://dev.mysql.com/doc/refman/8.4/en/mysqldump.html) and both upload trees. API stays online. |
| binlog | Every five minutes | MySQL rotates the log and archives up to 16 most recent closed files, with overlap. Only a gap-free chain from a matching full snapshot advances database recovery. |
| backup | Before release or manual maintenance | Coordinated full copy while the API and jobs are stopped. Expect temporary 502s. Stop other writers too. |

**Maximum exposure at failure equals elapsed time since the last recoverable off-host point.** If jobs start on time, no run fails, the log chain is intact and upload completion takes at most one minute after rotation, up to **six minutes** of committed database changes could be lost. With only hourly dumps and a ten-minute maximum from snapshot start to remote completion, allow **70 minutes**. These are conditional examples, not measured guarantees. Five minutes and one hour are capture intervals. Include additional scheduling or lock delays. No finite upper bound exists during prolonged failures, lost credentials or unusable backups. Before the first verified remote backup all data is at risk.

Files are captured hourly, outside the database transaction. Under the same ten-minute assumption allow 70 minutes for stable uploads. Concurrent changes can produce mismatched files and rows. Binary logs cannot recover file bytes. Check references, reconcile missing media and request re-upload as necessary. For a strictly coordinated point use a maintenance backup. Reconcile gateway transactions since the last recovered point before resuming payments.

Keep all application tables InnoDB. Avoid DDL during hourly dumps. A brief global read lock establishes coordinates. Use a dedicated MySQL 8.4 container with default binlog filenames, directory and unencrypted MySQL log format on encrypted storage. Rotation uses the local root account inside the database container. No extra grants to the API user. Check disk space for local logs, tar, SQL and up to 16 copied logs. Scratch volumes hold plaintext temporarily. A crash can strand them or leave a maintenance stop in effect. Inspect and securely retire identified orphaned storage.

Independently monitor remote completion, capture timestamps and contiguous log numbers per source UUID. Page immediately on failure, gaps, missing cron heartbeat, no recoverable log point within six minutes or full point within 70 minutes. These are suggested deadlines to validate during staging. Local notifications alone cannot detect host loss. Frequent rotations, remote requests and retention increase cost. There is no automatic pruning. Review growth and run `check` weekly. Preserve complete log chains with their base snapshots. Rehearse monthly.

## Restore drill and disaster recovery

1. Fence the old host. Use a separate, empty project on an isolated recovery host with the matching release, environment and recovery keys. Block public ingress and outbound provider traffic. Never attach production volumes to a drill. Start only MySQL. Select the exact full snapshot ID by environment and time. Never select a binlog snapshot as a base.
2. Run the following with the recovery environment exported. The helper rejects running API containers, existing tables and nonempty upload directories. On partial failure preserve evidence and start again on fresh volumes.

```sh
docker compose build
docker compose up --wait mysql
bash deploy/recovery.sh snapshots
bash deploy/recovery.sh restore "$SNAPSHOT_ID"
```

3. For [point-in-time recovery](https://dev.mysql.com/doc/refman/8.4/en/point-in-time-recovery-binlog.html), keep the API stopped. Work on an isolated empty replacement with encrypted scratch storage. Use explicit snapshot IDs from step 2. Read the full snapshot's original UUID and coordinates, and compare with the archive's server UUID. The replacement MySQL server has its own new UUID.

```sh
umask 077
set -euo pipefail
bash deploy/recovery.sh extract "$SNAPSHOT_ID" source > source.txt
bash deploy/recovery.sh extract "$LOG_SNAPSHOT_ID" server > server.txt
bash deploy/recovery.sh extract "$LOG_SNAPSHOT_ID" "$LOG_FILE" > "$LOG_FILE"
```

Repeat extraction for each required closed file, using earlier archive IDs if needed. Verify UUID, order and uninterrupted numbering from SOURCE_LOG_FILE. Skip overlapping copies. Never cross a reset, gap or UUID change. Inspect events with a compatible mysqlbinlog client on the recovery host. Stop before the offending transaction for a logical incident. To replay complete files, set START_POS from SOURCE_LOG_POS and pass all files in sequence in one invocation. Example for two files on the dedicated isolated database only.

```sh
mysqlbinlog --no-defaults --verify-binlog-checksum --start-position="$START_POS" "$FIRST_FILE" "$NEXT_FILE" |
  docker compose exec -T mysql sh -ec 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -u root --binary-mode'
```

On error discard the failed recovery target and restart from a clean restore. Never retry a partial replay in place. If logs are incomplete, stop at the last verified commit and report the actual lost interval. Remove sensitive exports after validation. The disposable local drill is `node scripts/production.test.mjs --boot --replay` with mysqlbinlog installed on the host.

4. Verify migration filenames, record counts, ledger balances, file hashes and node ownership against independent records. Check payout decryption with the offline rotation check in the deployment guide. Review queued jobs before API startup. Reconcile captures, refunds, payouts and SMS usage since the snapshot against provider records. Ensure only one worker can act. Check readiness, all four hosts and sign-in before approved cutover. Caddy state is separate and may require certificate reissuance. Record elapsed time and actual data loss.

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
