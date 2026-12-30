# Pilot go/no-go and evidence

**NO-GO for real orders or customer data.** Phase 1 covers local engineering. The owner chose one always-on Mumbai t4g.small, a separate temporary t4g.small and a wave-one cap of 15 committed reservations per IST day. The proposed first wave uses three outlets and ₹300 all-in per order, subject to owner review. Keep reservations paused and invitations enforced. Review the cap after wave one. Cancellations and refunds still consume a slot.

## Phase 1 local evidence

Local change set on `deploy/pilot-phase-1`, based on main `1aad0a4`. This working tree includes unpublished deployment changes. Retest the exact eventual release SHA and ECR digests before approving it. No AWS resources, hosted CI runs, external notifications or paid provider operations were initiated by this phase.

| Check run | Observed result |
|---|---|
| Clean temporary copy, offline npm install, full workspace build, typecheck, lint and dependency check | 1,158 packages installed, six workspaces typechecked, 696 package references checked. Large web bundle warnings remain |
| Unit and MySQL integration suites | 199 unit tests and 81 integration tests passed, simulated providers |
| Domains, monitoring and release tests | 15 deployment, mobile and bundle checks passed including crossed environments, tag substitution, schema mismatch and missing archive tail. Four offline Lambda tests passed for healthy, down, stale and missing signals |
| Local ARM64 Docker exercise | 8 checks passed including local HTTPS, exact image IDs, rollback to cached 50eb0c9 images and switching forward, fresh installation, denied runtime DDL, paused invite-only defaults, 60 connections, 256 MiB buffer pool and 12 API slots in Compose |
| Local recovery | Stopped writers for maintenance, restored both users and private/public file probes to empty volumes, replayed a post-dump marker from an encrypted local Restic archive. No S3 or EC2 timing claim |
| Source secret scan | Gitleaks reported no findings in the clean candidate source snapshot. No Git history audit in this phase |
| Image secret scan | Gitleaks 8.24.2 on configs and regular files from 28 distinct layers. One V8 integer constant reviewed and narrowly excluded. Repeat scan reported no findings |
| Infrastructure | Both CloudFormation templates linted in ap-south-1 using cfn-lint 1.64.0. No deployment or service-access check |

Local image IDs are evidence for the disposable drill only. Registry manifests use different digests.

| Image | Local SHA-256 |
|---|---|
| Candidate API | `ef0e4289339a9577a4fae0fa7b01781259c7d07e9d6a9e8c2f454ccae81d592c` |
| Candidate web | `534161ce2b3b3437396936f75615ef40c015dc01f3f2189ee875eedac4a76939` |
| Previous API | `0ad97f2e58cce113dfcdc83b3f2b31f6e2aa5afaa7cb0675a9776a54ef4416bb` |
| Previous web | `8493d784db66248dc1b2dd73165935773bf6400edec8cff1fbbac86b98356f8b` |

## Phase 3A local rehearsal

Working tree based on `1df54d1`. These observations cover local preparation only. Retest the approved revision and its published digests.

| Check run | Observed result |
|---|---|
| Offline dependency install, workspace build, typecheck, lint, unit tests | 213 tests passed across shared, API, web and portal suites |
| Disposable MySQL integration suite | 81 passed with simulated payments, including duplicates, delayed capture and refunds |
| Deployment, production configuration, mobile and benchmark bundle checks | 16 contract checks and four offline monitoring probe tests passed |
| Isolated HTTPS checks via `node scripts/staging-edge.test.mjs` | 140 passed with a local CA and mock upstream. Covered four staging hosts, a missing tester address, spoofed headers, raw callback forwarding and production routes |

The disposable Docker boot and recovery suite passed all eight tests. It checked the paused, invite-only 15-reservation setting and verified two log rotations. After losing the local cache and application volumes it restored two users and both upload probes, then replayed the post-dump marker from the encrypted log. The backup repository was a separate local volume.

Live DNS, public certificates, the actual tester network, provider delivery, phone journeys, a 24-hour soak, S3 costs and timed remote restore remain untested for this candidate. Keep real orders paused.

## Before public staging

- [x] Owner confirmed MFA on the AWS project owner's Builder ID and retained 15 committed reservations per IST day. Builder ID MFA is owner-attested. The IAM root MFA field does not apply to this sign-in.
- [ ] Owner approves spending, activation dates and any plan change separately. Confirm account recovery, operator MFA, effective project permissions, recipient list, forecast alerts, remaining credits, launch and replacement capacity, egress controls and IAM isolation.
- [x] Owner confirmed dezzlr.com registration, registrant verification and registrar 2FA.
- [ ] Confirm a dedicated [tester exit](PILOT_SETUP.md#tester-access-for-public-staging), the staging server address and the authorized teardown window. Approve the [DNS records](DEPLOYMENT.md#dns-plan-for-dezzlrcom). Confirm independent support mailbox delivery and replies.
- [ ] Approve the release commit and hosted workflow. Review runtime advisories, remaining development findings and image scans. Preserve hosted checks, archive checksum and immutable image digests.
- [ ] Provision isolated staging, only synthetic data and test keys. Verify no public SSH, MySQL, Node, readiness or metrics. Test TLS on all names and deny cross-environment origins. Confirm operator access and secret rotation.

## Before any live payment

Each open item is untested for the release or awaits owner evidence. Track reviewer, UTC timestamp, candidate and sanitized evidence privately. Follow the [original register](review/FINDINGS.md#nine-p1-workstreams), [owner decisions](PILOT.md#owner-checklist) and [acceptance matrix](STAGING_TESTS.md).

- [ ] Rehearse protected deployment and rollback with open payments. Verify the migration register, original DDL failure controls, digests and storage. Freeze the schema or rehearse an interrupted upgrade on a protected clone.
- [ ] Run 24 hours of staged peak waves, backup overlap and jobs. No unreconciled sales, OOM kills, failed jobs, runaway credit charges or sustained memory below 400 MiB.
- [ ] Disable the source host for a timed drill. Recover on fresh EC2 from remote backups and independent keys. Prove order/payment loss ≤15 minutes and service recovery ≤60 minutes. Verify file hashes and report their separate recovery point.
- [ ] Prove alerts reach the AWS account email only during host loss, missed backups, bad webhooks, stuck refunds, low memory, disk pressure, credit depletion and spend warnings. Configure independent gateway notifications and reconcile missing events.
- [ ] Obtain written Razorpay approval for actual marketplace settlement, KYC and refund flows. In test mode prove duplicate and delayed callbacks, closed-client capture, failed payment, partial/full refunds and reconciliation. Confirm no duplicate sale, ticket, payout or refund.
- [ ] Complete MSG91 and DLT onboarding. Approve a small paid SMS sample on consenting phones separately. Simulate the 150 warning, 200 hard stop and midnight IST reset. Coordinate across environments because the counters are per database.
- [ ] Verify signed Android and iOS builds on real mobile data, QR and manual pickup, late charge, cross-device recovery, push, both languages, dispute windows and revocation. Repeat the two original safety blockers with real devices, including sibling ticket recall and buyer-only credentials.
- [ ] Approve named operators, grievance officer and backup, contact delivery, tester list, staff and document access, merchant and platform food compliance, CA tax treatment, privacy and retention including backups, consumer terms, incident staffing and payout reconciliation.
- [ ] Verify the same tested manifest in a paused production environment. Require separate live-key and launch approval. Follow the [shift checklist](LAUNCH_DAY.md) and [runbook](PILOT_RUNBOOK.md).
