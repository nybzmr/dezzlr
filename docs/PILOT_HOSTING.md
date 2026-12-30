# Dezzlr hosting proposal · three-month pilot

Original estimate dated 29 December 2026. Use the [current gates](PILOT_GATES.md) and a $61–76 planning range before credits and taxes. No production deployment or AWS plan change has been approved. Use the existing $100 balance for planning. Treat further earned credits as upside.

## Recommended setup

Keep one always-on Mumbai EC2 `t4g.small` for the invite-only pilot after the [launch checks](PILOT.md). Use a second, isolated `t4g.small` on demand for pre-release and recovery tests. Use local Docker for routine development. Recreate staging from versioned deployment files, prebuilt images and synthetic fixtures. Delete the temporary machine, disk, public address and dedicated access rules after testing. A stopped instance can still retain billable storage.

The [Mumbai benchmark](benchmarks/mumbai-2026-12-29.md) sustained 30 shoppers at 8.7% average active CPU and a minimum 645 MiB available, including a local generator. At 50 shoppers 608 MiB remained. All 345 sales reconciled. Simultaneous traffic was slower. The 30-request HTTPS tunnel wave took 410 ms at p95. Test a coordinated bakery release on real phones. The default daily cap is 15 holds across all shops, independent of server capacity.

## January to March 2027 illustration

UTC billing months of 744, 672 and 744 hours. Each running EC2 host has 30 GiB gp3 and one public IPv4 address. Temporary staging uses 40 hours per month with disk and address released between test windows. The figures below are before applying account credits, taxes, backups, DNS, monitoring, chargeable transfer, domains and external services. Round only the final amounts.

| Infrastructure for three months | Shared offer applies | List price |
|---|---:|---:|
| One small, production only | $19.01 | $43.20 |
| One small plus temporary small | $20.83 | $45.60 |
| Two smalls always running | $61.20 | $86.40 |
| One medium plus temporary small | $68.45 | $69.79 |
| Lightsail 2 GB or 4 GB IPv4, production only | $36 or $72 | $36 or $72 |

The [EC2 FAQ](https://aws.amazon.com/ec2/faqs/) lists Mumbai through December 2027 with a single 750-hour monthly pool across eligible small instances. That leaves six hours in a 31-day month and 78 in February 2027. Confirm the zero-rate line item on the bill. The [Free account rules](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/free-tier-plans.html) restrict promotions and suspend access at expiry or exhaustion. Budget at list price until verified.

Use [Mumbai rates](https://aws-pricing.com/ap-south-1.html) of $0.0112 per small hour, $0.0224 per medium hour and $0.0912 per GiB-month gp3. Add [IPv4](https://aws.amazon.com/vpc/pricing/) at $0.005/hour. A $5/month operating allowance adds $15, giving a conservative $60.60 target for the recommended pair. This allowance is a budget target. Verify actual S3 storage and request counts, retention, monitoring and traffic during rehearsal. Review spending weekly and investigate a projected total above $75.

## Alternatives

- [Lightsail](https://aws.amazon.com/lightsail/pricing/) includes disk, IP and transfer. The 2 GB bundle saves $7.20 over full-price EC2 for three months of production. Revalidate architecture, images and recovery on that host. The earlier 4 GB plan gives more RAM. The [old introductory trial](https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-frequently-asked-questions-faq-billing-and-account-management.html) is unavailable to new customers.
- [Amplify](https://aws.amazon.com/amplify/pricing/) can host the portals. Its bundled PostgreSQL backend would require porting the MySQL schema and queries. Frontend-only migration leaves the API, worker, uploads and database to operate.
- [Lambda](https://aws.amazon.com/lambda/pricing/) can be inexpensive per request. Moving this app would require a replacement for the in-process worker, durable object storage, HTTP integration, and database connection management. A [Mumbai Single-AZ RDS MySQL micro](https://instances.aunomay.com/aws/rds/db.t4g.micro) alone at $0.021/hour would be $45.36 before database storage and any applicable discounts. Revisit managed MySQL at the [operational triggers](OPERATIONS.md#when-to-move-mysql).

## Conditions before live payments

1. Obtain owner approval for the AWS plan, budget, provider rehearsal and launch separately. Review upgrading before accepting real money to avoid an unexpected Free plan shutdown. [AWS](https://aws.amazon.com/free/free-tier-faqs/) carries remaining eligible credits forward on ordinary upgrade, bills excess usage and does not allow downgrading. Configure cost alerts before launch.
2. Build ARM64 images off-host and promote the same image digests with separate secrets. The [release helper](../deploy/operate.sh) now pulls digests. The [production Compose file](../docker-compose.yml) sets the tested limits. Rehearse the tested 60 connections, 256 MiB InnoDB buffer pool and 12 API slots. Never use simulated adapters or the private staging configuration for production.
3. Use an encrypted gp3 disk, stable production IPv4, Caddy HTTPS and restricted management access. Keep MySQL, the API port and metrics private. Separate staging data, backups, domains and provider credentials. Keep SSH closed to the public. Never use staging as a live standby.
4. Test public HTTPS, payment and refund webhooks with test credentials, SMS with consenting testers and QR pickup on phones. Rehearse 24 hours of jobs with hourly encrypted backups and five-minute binlog copies, verify retention costs and restore to a clean host. A single host has no automatic failover. Follow the [acceptance matrix](STAGING_TESTS.md).
5. Use Unlimited with low-balance and surplus-charge alarms. Review recurring memory dips under 400 MiB, OOM events, credit exhaustion and backup interference. If memory is tight, retest a medium. Both sizes have two vCPUs and [the same CPU baseline](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/burstable-credits-baseline-concepts.html). Trace database waits and slow requests before assuming more RAM will fix burst latency.
