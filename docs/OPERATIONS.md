# Pilot operations

Operators use this runbook for infrastructure sizing, backup schedules, restoration, release and incident response.

## Mumbai pilot

The Mumbai pilot plan places Caddy, three web clients, the API, worker and MySQL on one Lightsail VM with 4 GB RAM, two vCPUs and 80 GB SSD. The production address stays reserved. Backups reside outside the host failure domain.

### Disposable staging

A separate 2 GB VM supports functional tests. Its memory budget differs from production. Images can come from a trusted builder of matching architecture.

The staging operator provisions a fresh VM, independent secrets and disposable data. Outbound traffic is limited to test providers. The four [staging names](DEPLOYMENT.md#dns-plan-for-dezzlrcom) point to the temporary address. The rehearsal covers TLS, readiness, portal journeys, backup and isolated recovery.

Teardown starts with staging DNS removal. The team retains the address until the DNS time to live expires. It disables probes and scheduled jobs, revokes temporary credentials and releases unused staging resources. Billing checks include retained disks, snapshots and addresses.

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

The root-only file `/etc/dezzlr/ops.sh` has mode 0600 and stays outside the repository. It exports both Compose settings and the following secrets.

- `OPS_ALERT_URL` points to a private HTTPS receiver for one environment.
- `RESTIC_REPOSITORY` selects a separate [Restic repository](https://restic.readthedocs.io/en/stable/030_preparing_a_new_repo.html) per environment. The S3 endpoint, bucket and prefix identify the target.
- `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` authorize only that prefix. Independent retention protects prior versions from the writer.
- `RESTIC_PASSWORD` unlocks repository keys. A password manager with multifactor authentication and a separate offline copy protect access after host loss.

The recovery kit includes independent storage access, release identifiers, application secrets and the correct versions of `PAYOUT_DATA_KEY`. That key decrypts bank fields. It cannot unlock backups. A clean-machine restore validates the kit after rotation and before key removal.

Initialization runs once from the installed release for a new repository only.

```sh
. /etc/dezzlr/ops.sh
bash deploy/recovery.sh init
bash deploy/recovery.sh backup
bash deploy/recovery.sh snapshots
bash deploy/recovery.sh check
```

### Schedule and data loss

The verification job runs at minutes 12, 27, 42 and 57. For this Compose project it checks a full snapshot within 90 minutes, a subsequent binlog snapshot within 15 minutes, matching source UUIDs and continuous filenames from the dump coordinate through the latest included log. A fresh rotation during a slow upload or more than 16 required logs may page the operator even if older archives can fill the gap. Investigate the complete chain. This metadata check cannot verify every byte or detect a stopped host. Require independent schedule, freshness and alert-delivery checks and timed replacement restores.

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

Actual data loss depends on the last recoverable off-host point. The following deadlines are planning assumptions.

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
docker compose build
docker compose up --wait mysql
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

The operator extracts each required closed log once. The sequence starts at `SOURCE_LOG_FILE` and stops at a gap, reset or source change. A compatible mysqlbinlog client identifies the last safe transaction. For a logical incident, replay must stop before the offending transaction. For complete files, one invocation uses `SOURCE_LOG_POS` as `START_POS`. This example covers two consecutive files on the isolated replacement.

```sh
mysqlbinlog --no-defaults --verify-binlog-checksum --start-position="$START_POS" "$FIRST_FILE" "$NEXT_FILE" |
  docker compose exec -T mysql sh -ec 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -u root --binary-mode'
```

A replay error requires a fresh restore. Retrying in place can duplicate writes. An incomplete chain limits recovery to the last verified commit. The operator records the lost interval and removes sensitive extracts after validation.

The disposable local drill requires mysqlbinlog on the host.

```sh
node scripts/production.test.mjs --boot --replay
```

4. **Acceptance.** The operator verifies migration filenames, counts, ledger balances, file hashes, file permissions and payout decryption. Gateway records establish outstanding captures and refunds. The operator reconciles bank transfers and SMS usage and inspects queued jobs before enabling one worker. Readiness, four public hosts and sign-in must pass. Caddy may require fresh certificates. The drill records elapsed time and data loss.

## Release and rollback

CI runs on pull requests and pushes to main. Only a successful main push produces a release archive and SHA-256 checksum. The release engineer checks the commit and verifies the artifact checksum before extraction into an empty directory. A rollback requires the prior release, image IDs, migration list and configuration. Staging rehearsal covers migration compatibility.

```sh
sha256sum -c release.sha256
```

The operator blocks writes at the edge and coordinates with cron. The release helper runs from the new directory with protected exports. It builds images, backs up data and checks readiness. A failed probe can leave the new version running. The operator checks the portals, configuration, TLS and logs before switching `/opt/dezzlr/current`. The release record includes the snapshot ID and commit.

```sh
bash deploy/operate.sh release
```

Rollback keeps traffic closed. The operator stops the API if integrity is uncertain. A compatible schema permits the prior directory and configuration. The current link changes only after readiness and smoke tests pass. Floating image tags can change rebuilds. Retained images allow exact rollback.

Partial or incompatible schema changes require comparison of the migration register with actual tables. A forward repair or isolated restore must account for subsequent writes. Deployment volumes remain intact.

```sh
docker compose up --build --wait
```

## Alerts and incident response

The five-minute monitor checks readiness, gateway state, SQL counts and ten minutes of structured logs. Overlapping windows can repeat alerts. The receiver groups them by environment and category. Exit status 1 indicates an incident. Status 2 indicates notification failure.

Provision external checks for cron and all four public configuration URLs. Configure local log rotation to retain the observation window. The payment signal adds recently FAILED attempts and signed, processed payment.failed receipts, even when attempts stay CREATED or later succeed. Counts are signals, not unique charges. Compare gateway declines separately and check [alert coverage](review/FINDINGS.md#phase-9-open-register). The following commands inspect counts and restricted logs without sending alerts.

```sh
node deploy/watch.mjs check
docker compose ps
docker compose logs --since 15m api
```

- The incident lead records UTC start, environment, release and scope. Request IDs, route patterns and status codes allow correlation without personal data. First checks cover disk space, certificates and database readiness.
- Payment discrepancies require a comparison of attempts and gateway records by ID. Affected checkout traffic stays paused during reconciliation. A timeout alone never justifies repeating a charge or refund.
- Job recovery starts with the type, lease, attempt count, deduplication key and existing side effects. A backup failure also requires an API health check and confirmation of the last remote snapshot.
- Unresolved financial or data exposure escalates to the incident lead. Recovery requires clean probes and reconciled records. The incident record includes customer actions and assigned follow-up.

## Limitations

Host loss disables local monitoring. Remote recovery depends on usable keys, complete archives and external checks. Scheduling targets provide no guaranteed recovery time.
