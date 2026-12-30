# Lakhimpur pilot runbook

**NO-GO for real orders.** Use the [launch checklist](PILOT_GATES.md) and the [staging tests](STAGING_TESTS.md). Record the incident lead, backup operator, UTC start, staging evidence, exact release and approvals in a private log. Never record credentials, payloads, OTPs or customer identifiers here.

## Deploy

1. Follow [environment setup](PILOT_SETUP.md) once per environment. Use a reviewed, root-owned release directory on the intended host. Verify the archive checksum against the protected CI run before extraction. Save the independently approved **release.env SHA-256** as a single line in `approved.sha256`. Production requires the identical bundle and checksum that passed staging. Keep the last known good directory and its configuration version.
2. Pause reservations in Admin. Confirm invite-only and 15 daily holds. Drain active writes and jobs, fence external traffic, coordinate callback retries and suspend overlapping maintenance. Confirm off-host recovery freshness. From the candidate directory run `EDGE_FENCED=yes bash deploy/operate.sh bootstrap` **only on first install** after repository initialization. Otherwise run `EDGE_FENCED=yes bash deploy/operate.sh release`. The flag records the operator's confirmation. It does not close ingress.
3. The helper validates the target and pins, pulls images, checks schema, verifies local readiness and archives recovery data. On upgrades it stops writers for a coordinated backup first. Database image or migration changes block normal upgrades and rollback. Follow the [database review](DATABASE.md#if-a-migration-stops) and rehearse a separate upgrade on a restored copy. Never clear an interrupted file automatically.
4. Check the three portal bundles and public configuration on all four names over HTTPS, including a probe from mobile data. Keep reservations paused. Verify one worker, payments, files, DNS, certificates and the alert receiver. Activate with the commands below from the verified directory. Recheck cron and the remote recovery signal. Only the designated owner can approve reopening.

```sh
set -euo pipefail
cd -P .
ln -s "$PWD" "/opt/dezzlr/.next-$$"
mv -Tf "/opt/dezzlr/.next-$$" /opt/dezzlr/current
```

## Roll back

Fence traffic and pause as above. Preserve the failed release and record its digest. From the previous verified directory run `EDGE_FENCED=yes bash deploy/operate.sh rollback`. Check the same smoke tests, ledger, worker and callback backlog, then activate the previous directory. Never revert the data volume. If the API is already down, the maintenance backup cannot run. Require a verified pre-change copy, no intervening writes and a clean `node deploy/schema.mjs gate` after sourcing the prior `deploy/host.sh`. Only then may the incident lead start the prior images with `docker compose up --no-build --wait`. If any condition is uncertain, keep writers stopped and recover separately.

## Restore

Start the clock at simulated loss. Fence the source and provision an isolated replacement with fresh volumes, the same project name and scoped access to the original environment's repository. Keep public ingress, worker, provider calls and cron disabled. Recover keys from independent custody. Follow [the restore commands](OPERATIONS.md#restore-drill-and-disaster-recovery) using explicit snapshot IDs. Verify chain, timestamps and checksums. Replay each log once. Reconcile gateway transactions, liabilities, stock, upload hashes, keys, deletion requests and jobs before enabling one worker. Check HTTPS and sign-in, then reassign the production address only after approval. Record newest recovered transaction and service-ready time. Stop if loss exceeds 15 minutes or recovery exceeds 60 minutes. Files have a separate hourly schedule.

## Incident response

| Signal | Immediate action |
|---|---|
| Site down, memory below 400 MiB, disk at 75% or 85%, low or charged CPU credits | Acknowledge externally. Check EC2 status, SSM, container health, OOM events, disk and backup overlap. Fence writes before recovery. Never purge logs or volumes without approval. |
| Recovery point approaching 10 minutes, gap or missing heartbeat | Pause new reservations immediately, escalate to both operators, protect payment evidence, investigate cron, disk and S3. Fence further writes before the 15-minute limit where safe. Account separately for in-flight charges. |
| Decline, stuck or missing webhook, failed refund | Keep callbacks reachable where safe. Compare provider IDs against attempts, receipts, refunds and payables. Pause affected sales and payouts. Never retry a charge on timeout alone. |
| Food recall or compromised ticket | Stop physical distribution and block every affected listing. Contact earlier buyers, protect ticket access and reconcile refunds and payout adjustments. |
| Spend warning or credential exposure | Check gross service use, credits and unexpected resources. Escalate immediately. Obtain approval for teardown or plan changes. Isolate affected credentials and coordinate rotation. |

Log impact and corrective action. Require independent confirmation of healthy alerts, fresh backups and reconciled balances before reopening.
