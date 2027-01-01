# Pilot operations

Operators use this runbook for infrastructure sizing, backup schedules, restoration, release and incident response.

## Mumbai pilot

Start with the [short runbook](#operator-checklist) and [setup](DEPLOYMENT.md#mumbai-infrastructure). The [three-month recommendation](../BENCHMARKS.md#hosting-budget) uses a Mumbai EC2 `t4g.small` and temporary isolated staging based on the [staging results](DEPLOYMENT.md#decision-record). The earlier Lightsail 4 GB proposal remains a comparison option. The [single-host design](ADR/ADR-012-single-vm-backups.md) keeps Caddy, three web clients, API, worker and MySQL together with encrypted backups off-host. Reserve a production address only after a separate launch decision.

### Disposable staging

The owner selected one temporary EC2 `t4g.small` in Mumbai for staging. Follow the [staging plan and approval steps](DEPLOYMENT.md#private-staging) before provisioning. Build Linux ARM64 images off-host. Measure the whole 2 GiB host during checkout, jobs and backups.

Use a fresh VM, independent secrets and disposable data. Keep simulation private. Only the separately approved provider rehearsal uses the four [staging names](DEPLOYMENT.md#dns-plan-for-dezzlrcom) and restricted test-provider traffic. The rehearsal covers TLS, readiness, portal journeys, backup and isolated recovery.

For public rehearsals, remove staging DNS first and retain the address until the DNS time to live expires. For every run, disable probes and scheduled jobs, revoke temporary credentials and release unused staging resources. Billing checks include retained disks, snapshots and addresses.

### When to move MySQL

The operations team checks these planning thresholds weekly and after incidents. Any one of the following signals starts migration planning.

- The business needs guaranteed failover, a recovery point tighter than the backup schedule supports, or the monthly drill exceeds a proposed 60-minute recovery time. Select a managed tier with the specific required capabilities and verify them in a drill.
- Two database-related interruptions in 30 days, two consecutive missed backup deadlines, or a recovery drill with an unrecoverable log gap.
- After query and index tuning, database load drives host CPU above 75% or available RAM below 15% for 15 minutes on three peak days in a week, or repeated pool timeouts coincide with database saturation.
- Disk usage reaches 70% with projected exhaustion within 30 days, or available space cannot hold the next dump, upload archive and log scratch copies. Check whether media growth is responsible before moving the database.
- Maintaining patches, backups and on-call response exceeds the team's capacity. A managed database still leaves the API and files on one VM.

### Managed MySQL cutover checklist

The bundled stack assumes local MySQL on port 3306. Changing the endpoint alone leaves the Compose dependency in place. The recovery helper and SQL monitor reject external endpoints.

1. **Compatibility.** The database engineer tests engine version, InnoDB, UTF-8 support, UTC, migration privileges, connection limits and point-in-time recovery. Only the application network reaches the private database.
2. **Transport.** The API image must verify the provider certificate and hostname. A private certificate authority requires a read-only bundle configured through `NODE_EXTRA_CA_CERTS`. The rehearsal includes a wrong certificate and a failover.
3. **Services.** A managed configuration removes the local database, its root secret and the API dependency on MySQL startup. It retains Caddy and upload volumes. TLS probes and managed recovery replace local database checks and schedules. The release gate still requires a backup and independent media copies.
4. **Transfer.** The operator blocks ingress and stops writers and workers. A coordinated backup records the source position. The export contains only application schema and rows, without replication directives or global transaction identifiers. The import targets an empty schema over verified TLS.
5. **Acceptance.** The operator compares migration records, tables, counts, order totals and ledger balances. Protected settings supply `DB_HOST`, `DB_PORT`, `DB_SSL_MODE=required`, database name and credentials. One migrator runs. Readiness, probes and recovery must pass before a single writer resumes.

The source stays offline. Rollback before the first write restores the source configuration. After writes, both databases stay fenced until reconciliation or reverse migration completes.

## Prepare an isolated environment

The [deployment guide](DEPLOYMENT.md) covers DNS and installation. The release host requires Docker Compose v2.24.4 or later, Node 22, Bash, flock and encrypted storage. Docker access is restricted to trusted operators.

Installation, scheduled jobs and recovery use the same release directory, `COMPOSE_PROJECT_NAME` and absolute `COMPOSE_ENV_FILES` path. A changed project name selects different volumes.

### Key custody before initialization

The root-only file `/etc/dezzlr/ops.sh` has mode 0600 and stays outside the repository. Source the release’s `deploy/host.sh` to validate the manifest and load the project settings. The operations file exports the stage and the following secrets.

- `OPS_ALERT_URL` points to a private HTTPS receiver for one environment.
- `RESTIC_REPOSITORY` selects a separate [Restic repository](https://restic.readthedocs.io/en/stable/030_preparing_a_new_repo.html) per environment. The S3 endpoint, bucket and prefix identify the target.
- Restic uses short-lived instance role credentials. Restrict the role to its own bucket and permit deletion only for repository locks. Keep version recovery permissions separate.
- `RESTIC_PASSWORD` unlocks repository keys. A password manager with multifactor authentication and a separate offline copy protect access after host loss.

The recovery kit includes independent storage access, release identifiers, application secrets and the correct versions of `PAYOUT_DATA_KEY`. That key decrypts bank fields. It cannot unlock backups. A clean-machine restore validates the kit after rotation and before key removal.

Initialization runs once from the installed release for a new repository only.

```sh
. deploy/host.sh
docker pull "$RESTIC_IMAGE"
bash deploy/recovery.sh init
```

### Schedule and data loss

Backups use Restic `--force` to read the newly created scratch files without searching historical snapshots for a parent. Restic still deduplicates repository data. A private Docker volume named `<project>-restic-cache` holds the reusable metadata cache and the two latest successful snapshot IDs. Include this volume in disk monitoring and teardown inventories. Keep it separate from application containers.

The scheduled verifier requests only those two snapshot records from the repository with caching disabled, then checks the archived coordinates and file list. Missing, mismatched or stale pointers must stop the healthy signal. On a healthy source after cache loss, investigate the alert and run a fresh hourly backup, binlog backup and verification in order. Never copy pointers between environments. On a replacement host discover the original archives with `snapshots` and follow the restore drill before starting any new backups. Recovery does not need the lost cache.

During the soak, record backup duration, cache growth and S3 request costs. Index and object listings can still grow. Check an aged repository before signing off on the three-month cost. Retention changes and deletions require separate approval.

The binlog job verifies the recovery chain after each five-minute upload. For this Compose project it checks a full snapshot within 90 minutes, a subsequent binlog snapshot and rotation under ten minutes old, matching source UUIDs and continuous filenames from the dump coordinate through the latest included log. A fresh rotation during a slow upload or more than 16 required logs may page the operator even if older archives can fill the gap. Investigate the complete chain. This metadata check cannot verify every byte or detect a stopped host. Require independent schedule, freshness and alert-delivery checks and timed replacement restores.

After staging rehearsal, merge [production.crontab](../deploy/production.crontab) into the production root crontab. Verify paths, environment, logging and notifications. The template is inactive until installed. The operator verifies both archive tags after a trial run.

```sh
bash deploy/recovery.sh hourly
bash deploy/recovery.sh binlog
bash deploy/recovery.sh verify
bash deploy/recovery.sh snapshots
```

| Operation | Schedule | What survives loss of the VM |
|---|---|---|
| hourly | Minute 02 every hour | Encrypted full InnoDB dump with [binary log coordinates](https://dev.mysql.com/doc/refman/8.4/en/mysqldump.html) and both upload trees. API stays online. |
| binlog | Every five minutes | MySQL rotates the log and archives up to 16 most recent closed files, with overlap. Only a gap-free chain from a matching full snapshot advances database recovery. |
| backup | Before release or manual maintenance | Coordinated full copy while the API and jobs are stopped. Expect temporary 502s. Stop other writers too. |

### Recovery exposure

The pilot requires an order and payment loss window of at most 15 minutes and a recovery time of at most 60 minutes. Validate both on a fresh server. The following estimates are planning assumptions.

- A gap-free five-minute log chain with one minute for upload implies up to six minutes of database exposure.
- Hourly dumps with ten minutes for completion imply up to 70 minutes of exposure. The same estimate applies to stable files. Binary logs contain no file bytes.
- Delayed jobs, missing keys or unusable backups can extend loss indefinitely. Files can change during an online dump. A maintenance backup coordinates the database and uploads.

The dump requires InnoDB and a brief global read lock for log coordinates. Schema changes stay paused. The helper expects default MySQL binary log names and directories, with readable log files on encrypted storage. Rotation uses the container root account. The API needs no extra database grants.

The operator reserves space for the dump, upload archive and 16 log files. Scratch volumes hold temporary plaintext. An interrupted job requires checks for orphaned storage and a stopped API.

Operators must provision independent monitoring for remote completion and continuous numbering per source server UUID. Configure and test alerts for a missing heartbeat, log gap, failed job or missed deadline. Weekly integrity and growth checks complement monthly recovery drills. Retention must preserve each full snapshot with its log chain. No automatic pruning runs.

## Restore drill and disaster recovery

1. **Isolation.** The recovery operator fences the source and creates a separate empty project on an isolated host. Public ingress and provider traffic stay blocked. Drills use independent volumes. Only MySQL starts.
2. **Base restore.** The operator selects the full snapshot by environment and time. A log archive cannot serve as the base. The helper rejects a running API, existing tables and nonempty upload directories. Partial restores require fresh targets.

```sh
. deploy/host.sh
docker compose pull
docker pull "$RESTIC_IMAGE"
docker compose up --no-build --wait mysql
node deploy/schema.mjs prepare-restore
bash deploy/recovery.sh check
bash deploy/recovery.sh snapshots
bash deploy/recovery.sh restore "$SNAPSHOT_ID"
```

3. **Log selection.** For [point-in-time recovery](https://dev.mysql.com/doc/refman/8.4/en/point-in-time-recovery-binlog.html), the API remains stopped. The operator compares the source UUID and coordinates with the archive server UUID. The replacement server has a distinct UUID. Extraction uses encrypted scratch storage.

```sh
umask 077
set -euo pipefail
bash deploy/recovery.sh extract "$SNAPSHOT_ID" source > source.txt
bash deploy/recovery.sh extract "$LOG_SNAPSHOT_ID" server > server.txt
bash deploy/recovery.sh extract "$LOG_SNAPSHOT_ID" "$LOG_FILE" > "$LOG_FILE"
```

Use full 64-character snapshot IDs from the intended project. The server file records the source UUID, UTC rotation timestamp and last required file. The operator extracts each required closed log once. The sequence starts at `SOURCE_LOG_FILE` and stops at a gap, reset or source change. A compatible mysqlbinlog client identifies the last safe transaction. For a logical incident, replay must stop before the offending transaction. For complete files, one invocation uses `SOURCE_LOG_POS` as `START_POS`. This example covers two consecutive files on the isolated replacement.

```sh
mysqlbinlog --no-defaults --verify-binlog-checksum --start-position="$START_POS" "$FIRST_FILE" "$NEXT_FILE" |
  docker compose exec -T mysql sh -ec 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -u root --binary-mode'
```

A replay error requires a fresh restore. Retrying in place can duplicate writes. An incomplete chain limits recovery to the last verified commit. The operator records the lost interval and removes sensitive extracts after validation.

The disposable local drill requires mysqlbinlog on the host. It writes nonempty private and public file probes and a synthetic payout field encrypted with a temporary key. After restoring to fresh volumes, it compares SHA-256 hashes, checks owner-only file permissions and API read/write access, decrypts the restored field and verifies a post-dump row after log replay. This checks local recovery mechanics. Independent key custody, off-host storage and public failover require separate rehearsal.

```sh
node scripts/production.test.mjs --boot --replay
```

4. **Acceptance.** Run `node deploy/schema.mjs check` before starting the API. Restore the pause and invite-only settings while fenced. The operator verifies migration filenames, counts, ledger balances, file hashes, file permissions and payout decryption. Gateway records establish outstanding captures and refunds. The operator reconciles bank transfers and SMS usage and inspects queued jobs before enabling one worker. Readiness, four public hosts and sign-in must pass. Caddy may require fresh certificates. The drill records elapsed time and data loss.

## Release and rollback

Follow the [short runbook](#deploy). Verify the identical protected archive and manifest checksum on both environments. Production Compose has no build sections. One explicit migrator runs on a new target. A database engine or migration hash change requires a separately approved rehearsal on a restored copy.

Confirm the active directory after switching. For a failed application release use the [rollback procedure](#roll-back) while keeping the database and file volumes intact. Never clear migration intent, downgrade SQL or restore over existing data.

## Alerts and incident response

The five-minute monitor checks readiness, gateway state, SQL counts and ten minutes of structured logs. Overlapping windows can repeat alerts. The receiver groups them by environment and category. Exit status 1 indicates an incident. Status 2 indicates notification failure.

Provision external checks for cron and all four public configuration URLs. Configure local log rotation to retain the observation window. The payment signal adds recently FAILED attempts and signed, processed payment.failed receipts, even when attempts stay CREATED or later succeed. Counts are signals, not unique charges. Compare gateway declines separately and check [alert coverage](LAUNCH_PLAN.md#release-gates). The following commands inspect counts and restricted logs without sending alerts.

```sh
node deploy/watch.mjs check
docker compose ps
node deploy/schema.mjs check
```

- The incident lead records UTC start, environment, release and scope. Request IDs, route patterns and status codes allow correlation without personal data. First checks cover disk space, certificates and database readiness.
- Payment discrepancies require a comparison of attempts and gateway records by ID. Affected checkout traffic stays paused during reconciliation. A timeout alone never justifies repeating a charge or refund.
- Job recovery starts with the type, lease, attempt count, deduplication key and existing side effects. A backup failure also requires an API health check and confirmation of the last remote snapshot.
- Unresolved financial or data exposure escalates to the incident lead. Recovery requires clean probes and reconciled records. The incident record includes customer actions and assigned follow-up.

## Limitations

Host loss disables local monitoring. Remote recovery depends on usable keys, complete archives and external checks. Scheduling targets provide no guaranteed recovery time.

## Missing capture callback

First inspect the order, pending jobs, provider dashboard and webhook delivery history. The worker checks attempts after two minutes, at expiry and during periodic sweeps. If an order remains unpaid locally, investigate reconciliation before accepting pickup. Never fabricate a callback.

For settled sales still missing a signed capture after ten minutes, run from the verified release with the correct Compose environment.

```sh
docker compose exec -T api node - < deploy/verify-capture.cjs
# After reviewing every candidate, append verification evidence and check the monitor.
docker compose exec -T api node - record < deploy/verify-capture.cjs
node deploy/watch.mjs check
```

The tool checks up to ten outstanding attempts against Razorpay over HTTPS and stops on a mismatch. It appends a separate audit record for each matching capture with zero refunded. It leaves orders, refunds and webhook receipts unchanged. A retry skips prior evidence. Check the next CloudWatch period and repair callback delivery even when settlement is correct.

## Operator checklist

### Deploy

1. Follow [environment setup](DEPLOYMENT.md#mumbai-infrastructure) once per environment. Use a reviewed, root-owned release directory on the intended host. Verify the archive checksum against the protected CI run before extraction. Save the independently approved **release.env SHA-256** as a single line in `approved.sha256`. Production requires the identical bundle and checksum that passed staging. Keep the last known good directory and its configuration version.
2. Pause reservations in Admin. Confirm invite-only and 15 daily holds. Drain active writes and jobs, fence external traffic, coordinate callback retries and suspend overlapping maintenance. Confirm off-host recovery freshness. From the candidate directory run `EDGE_FENCED=yes bash deploy/operate.sh bootstrap` **only on first install** after repository initialization. Otherwise run `EDGE_FENCED=yes bash deploy/operate.sh release`. The flag records the operator's confirmation. It does not close ingress.
3. The helper validates the target and pins, pulls images, checks schema, verifies local readiness and archives recovery data. On upgrades it stops writers for a coordinated backup first. Database image or migration changes block normal upgrades and rollback. Follow the [database review](DATABASE.md#if-a-migration-stops) and rehearse a separate upgrade on a restored copy. Never clear an interrupted file automatically.
4. Check the three portal bundles and public configuration on all four names over HTTPS, including a probe from mobile data. Keep reservations paused. Verify one worker, payments, files, DNS, certificates and the alert receiver. Activate with the commands below from the verified directory. Recheck cron and the remote recovery signal. Only the designated owner can approve reopening.

```sh
set -euo pipefail
cd -P .
ln -s "$PWD" "/opt/dezzlr/.next-$$"
mv -Tf "/opt/dezzlr/.next-$$" /opt/dezzlr/current
```

### Roll back

Fence traffic and pause as above. Preserve the failed release and record its digest. From the previous verified directory run `EDGE_FENCED=yes bash deploy/operate.sh rollback`. Check the same smoke tests, ledger, worker and callback backlog, then activate the previous directory. Never revert the data volume. If the API is already down, the maintenance backup cannot run. Require a verified pre-change copy, no intervening writes and a clean `node deploy/schema.mjs gate` after sourcing the prior `deploy/host.sh`. Only then may the incident lead start the prior images with `docker compose up --no-build --wait`. If any condition is uncertain, keep writers stopped and recover separately.

### Restore

Start the clock at simulated loss. Fence the source and provision an isolated replacement with fresh volumes, the same project name and scoped access to the original environment's repository. Keep public ingress, worker, provider calls and cron disabled. Recover keys from independent custody. Follow [the restore commands](#restore-drill-and-disaster-recovery) using explicit snapshot IDs. Verify chain, timestamps and checksums. Replay each log once. Reconcile gateway transactions, liabilities, stock, upload hashes, keys, deletion requests and jobs before enabling one worker. Check HTTPS and sign-in, then reassign the production address only after approval. Record newest recovered transaction and service-ready time. Stop if loss exceeds 15 minutes or recovery exceeds 60 minutes. Files have a separate hourly schedule.

### Incident response

| Signal | Immediate action |
|---|---|
| Site down, memory below 400 MiB, disk at 75% or 85%, low or charged CPU credits | Acknowledge externally. Check EC2 status, SSM, container health, OOM events, disk and backup overlap. Fence writes before recovery. Never purge logs or volumes without approval. |
| Recovery point approaching 10 minutes, gap or missing heartbeat | Pause new reservations immediately, escalate to both operators, protect payment evidence, investigate cron, disk and S3. Fence further writes before the 15-minute limit where safe. Account separately for in-flight charges. |
| Decline, stuck or missing webhook, failed refund | Keep callbacks reachable where safe. Compare provider IDs against attempts, receipts, refunds and payables. Pause affected sales and payouts. Never retry a charge on timeout alone. |
| Food recall or compromised ticket | Stop physical distribution and block every affected listing. Contact earlier buyers, protect ticket access and reconcile refunds and payout adjustments. |
| Spend warning or credential exposure | Check gross service use, credits and unexpected resources. Escalate immediately. Obtain approval for teardown or plan changes. Isolate affected credentials and coordinate rotation. |

Log impact and corrective action. Require independent confirmation of healthy alerts, fresh backups and reconciled balances before reopening.
