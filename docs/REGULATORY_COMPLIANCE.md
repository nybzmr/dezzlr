# Launch controls

Developers and operations staff use this guide to identify food safety, billing and privacy controls that need operational validation.

## Food listings

Require a documented outlet and validity check before approval. A verified flag alone cannot establish that check. Review portions, dietary tags, allergens, handling instructions and pickup times manually. Portion labels are optional in the schema.

A food safety block stops uncollected tickets on the selected listing and queues full refunds for paid orders. A report alone does not block a listing. The operator must trace other listings in the same physical batch, reach prior buyers and verify processed refunds. See the [recall procedure](PILOT.md#pause-and-rollback).

## Payments and taxes

The [pricing policy](PRICING_AND_SETTLEMENT.md) defines the prepaid total and merchant earnings. An unconfigured tax mode yields zero fee tax. A qualified adviser must confirm the applicable tax configuration and receipt requirements before live billing. The operator reconciles external transfers with exported batch items.

## Personal data

Access to private documents and payout details follows the [security model](SECURITY.md). The operator verifies the [grievance mailbox](DEPLOYMENT.md#support-mailbox-prerequisite), public policies, account deletion flow and retention requirements before release.

## Limitations

Application checks cannot establish licence authenticity, safe handling, legal compliance or tax approval.
