# Launch controls

Developers and operations staff use this guide to identify food safety, billing and privacy controls that need operational validation.

## Food listings

Require a documented outlet and validity check before approval. A verified flag alone cannot establish that check. Review portions, dietary tags, allergens, handling instructions and pickup times manually. Portion labels are optional in the schema.

**Launch blocker.** A merchant safety cancellation blocks the listing and requests a refund for the selected paid order. Other confirmed tickets can still be collected. An incident and a listing block do not establish a batch recall. See the [two-order failure](review/PHASE9.md#additional-failure-outside-the-shipped-suite) and [required controls](PILOT.md#pause-and-rollback).

## Payments and taxes

The [pricing policy](PRICING_AND_SETTLEMENT.md) defines the prepaid total and merchant earnings. An unconfigured tax mode yields zero fee tax. A qualified adviser must confirm the applicable tax configuration and receipt requirements before live billing. The operator reconciles external transfers with exported batch items.

## Personal data

Access to private documents and payout details follows the [security model](SECURITY.md). The operator verifies the [grievance mailbox](DEPLOYMENT.md#support-mailbox-prerequisite), public policies, account deletion flow and retention requirements before release.

## Limitations

Application checks cannot establish licence authenticity, safe handling, legal compliance or tax approval.
