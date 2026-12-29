# Lakhimpur pilot plan

See the [current deployment gates](PILOT_GATES.md) and [short operations runbook](PILOT_RUNBOOK.md).

**NO-GO for money or real customer data.** The [current findings](review/FINDINGS.md#phase-9-open-register) separate local fixes from owner decisions and staging evidence. Only the owner can clear the release after those checks. No deployment, purchase, application or live lookup took place during this review.

**After the review**, a [private Mumbai staging deployment](STAGING.md#decision-record) used a temporary `t4g.small`. The owner selected an always-on Mumbai t4g.small and a separate temporary t4g.small. Keep the first wave at 15 reservations across all shops per IST day, then review. The checklist below covers the paid pilot. Private staging does not authorize a paid plan upgrade, a public launch or real orders.

See the [individual product decisions](#product-decisions-for-approval) before approving the operating limits.

## Owner checklist

The owner makes the decisions and holds credentials. Operators can perform technical steps under authorization. Lead times are rough scheduling allowances in working days or elapsed weeks after prerequisites are ready, not verified provider SLAs, statutory deadlines or quotes. Start independent applications early. Do not set a public date from these ranges. Current rules and domain availability could not be checked offline.

| Order | Owner action and evidence to keep privately | Allow |
|---|---|---|
| 1 | Confirm legal entity, authorized signatory, business bank account, identity and address records, tax identifiers as applicable, named grievance contact and backup operator. Prepare a diagram of who sells, collects, holds, refunds and pays. Use it consistently with the bank, gateway, lawyer and CA. | 1–3 days if ready, weeks if forming an entity |
| 2 | Check availability and rights to **dezzlr.com**. Purchase only after review, enable account MFA, registrar lock and renewal. Inventory DNS, delegate, preserve existing records and set provider verification and MX. Forward support and grievance aliases to a monitored mailbox. Configure an authenticated domain reply path and SPF/DKIM/DMARC with the mail provider. Verify receipt and reply externally. Set real name, email and phone in Admin Settings and check public config, Help and legal pages. Forwarding alone does not test replies. | Same day to 2 days plus DNS propagation |
| 3 | Start gateway eligibility review before promising settlements. Submit the exact [funds flow](#payment-decision) for written approval. Ask what entity, seller KYC, agreements and published policies are needed. Start counsel and CA work at the same time. | 1–3 weeks or longer for underwriting |
| 4 | Review the existing AWS account and credit expiry. Obtain separate approval for any plan change. Verify identity and payment method, protect root with MFA, create limited operator access, secure recovery contacts. Approve a monthly INR budget, send actual and forecast alerts at proposed 50/80/100% plus anomaly notifications to two recipients and test delivery. Check bills daily, including snapshots, storage, IPs and teardown. Treat alerts as warnings, never a hard spend cap. | Hours to 2 days, longer if reviewed |
| 5 | Register the business as principal entity through the selected telecom DLT process. Confirm the current OTP category, sender header, exact content and variable positions, telemarketer chain and any consent templates with the operator and MSG91. Map approvals into an MSG91 Flow, confirm sender and Flow template ID, test each OTP purpose with permission. Check [adapter fields](../apps/api/src/common/sms/msg91-sms.provider.ts#L88-L112). Keep marketing separate. | 1–3 weeks including corrections |
| 6 | Check every outlet against current FSSAI/FoSCoS records. Match business, premises, activity, registration or licence type, number, status and validity. Obtain evidence and renewal reminders. Confirm with a food compliance professional the marketplace's own e-commerce licensing, display, packaging, surplus resale and recall obligations. Exclude unresolved, expired or mismatched shops. | 1–2 days per documented shop, reserve 4–8+ weeks if licensing is needed |
| 7 | Obtain a written GST opinion from an Indian CA on the actual seller model, e-commerce operator registration, section 9(5) classification by supply, TCS and other withholding where applicable, tax on food and platform fee, invoicing, credit notes, payouts and filings. Approve sample sale, no-show and full reversal to the paise. The [fee calculator](../packages/shared/src/money.ts) can leave fee tax at zero. Change the implementation if the required treatment exceeds it. | 3–10 days for advice, registrations additional |
| 8 | Ask Indian counsel to check the DPDP Act, applicable Rules and commencement dates at launch, consumer and e-commerce obligations and payment terms. Approve the [policy review](#policy-review) and merchant agreements. Require implementation evidence before signing off. | 1–3 weeks plus fixes |
| 9 | Authorize a separate staging host, database, file stores, secrets, backups and test accounts. Use the [four staging names](DEPLOYMENT.md#dns-plan-for-dezzlrcom) with public HTTPS and valid certificates. Restrict portals to testers and keep the signed webhook reachable. Allow only necessary test traffic. Use Razorpay **test** keys, separate webhook secret, controlled MSG91 numbers, no customer records. Verify alert receiver, replacement restore, previous release and admission controls. | 1–3 days after DNS and credentials, plus 1–2 days for rehearsal |
| 10 | Run the [manual staging matrix](STAGING_TESTS.md) with real devices. Complete account KYC and live activation only with approved public policies, written approval of the exact payment model and matching implementation. Confirm account, capture mode, bank beneficiary and separate live webhook configuration before any live opening. No test result grants live permission. | 2–5 days for tests, allow 1–3+ weeks for activation and re-review |
| 11 | Own Play Console and Apple developer enrollment, signing, privacy disclosures, account deletion instructions, support URL, review accounts and review responses. Test the signed builds and [submission checklist](STORE_SUBMISSION.md). Keep the agreed customer web, Expo, merchant and admin scope. Internal signed distribution for invited phones requires owner approval and a permitted distribution route. Public store launch waits for acceptance. | 2–4+ weeks including account, testing and review delays |
| 12 | Verify corrected commit, P0/P1 closures, reconciled sample payouts, two trained operators, five shop files and drill records. Sign a dated decision naming included outlets, access method, limits, hours and stop authority. | 1 day after all gates pass |

### Payment decision

**Permission to collect for independent shops and pay them later is unconfirmed. Do not enable this flow.** The [gateway](../apps/api/src/modules/payments/razorpay.gateway.ts#L188-L217) creates one INR order with manual capture requested. The [payout service](../apps/api/src/modules/payouts/payouts.service.ts#L1286-L1447) prepares a CSV and records external transfer references. No linked-account onboarding or split transfer integration was identified.

Ask Razorpay underwriting in writing whether this entity may accept the whole basket, retain a fee, defer merchant earnings through the dispute hold and pay independent shops by external bank transfer. Include no-shows, negative adjustments, refund funding, chargebacks and failed settlements. Ask whether Route or another approved marketplace product, linked accounts, submerchant KYC, segregated funds or a different settlement schedule is required. Obtain a separate legal opinion on the structure under current RBI/payment rules and seller contracts. Gateway activation alone answers none of these questions. If an approved product is mandatory, implement and retest that flow before opening. If refused, keep sales closed pending a newly approved model.

### Policy review

**LAWYER REVIEW REQUIRED for every item below. No final legal text.** [Original code and screen comparison](review/PHASE9.md#claims-checked-against-implementation) and [current changes](review/FINDINGS.md#phase-9-open-register). Recheck English, Hindi, web and signed mobile screens, receipts, Help, emails and messages after each change.

- **Terms** — identify contracting parties, seller, operator and grievance details. Review eligibility, fee and tax presentation, slot guarantees versus shop failure, food claims, allergy disclosures and customer remedies. Validate the FSSAI claim shop by shop.
- **Privacy and consent** — inventory signup, phone, location, dietary preferences, KYC, payouts, audit data, telemetry, messages, external map services, provider payloads and backups. Document purposes, recipients, processing grounds, retention and deletion exceptions. Check first-name display, optional alerts off at signup and the remaining linked records in the [API guide](API.md#pilot-controls). Review age handling and children's data, optional permissions, clear notices in supported languages, consent evidence and withdrawal, access, correction, erasure, grievance and escalation, processor terms, transfers and breach response. Test refusal, withdrawal and deletion end to end. OTP verifies a phone only. Record the applicable notice version and decision where needed.
- **Refunds** — reconcile store failure, unsafe batch, duplicate and late charges, buyer wins, tax, destination, pending/failed status, support escalation and realistic provider timing. The in-app dispute window runs from collection or recorded no-show. Ask counsel how to preserve remedies beyond that window. Avoid promising immediate credit.
- **No cancellation** — review the paid boundary, unpaid release, uncaptured authorization, grace period, forfeiture and exceptions for fairness and enforceability. Verify disclosure before the first payment and every retry. Today the rule is embedded in terms and refunds. Check that Expo opens the correct customer web policies from staging and production builds.

## Proposed limits

The following expansion schedule needs owner approval. Start with **three shops**, one location each, one supervised 60-minute pickup slot per evening, invited adults only, no public promotion. Use all-in charged value including fee and tax.

| Stage | Maximum per order | Daily ceiling in IST | Maximum planned gross |
|---|---:|---:|---:|
| Days 1–3, shops 1–3 | ₹300 | 15 total | ₹4,500 |
| Days 4–7, add shop 4 after three clean closes | ₹300 | 20 total | ₹6,000 |
| Days 8–14, add shop 5 after another three clean closes and first reconciled payout | ₹300 | 25 total | ₹7,500 |

**Set up admission before giving anyone access.** In Admin → Settings select Pause new reservations and Invited customers only. Save, reload and test a denial. Both switches start off on a new database. In Users allow pilot orders only for verified adult testers. Revoking permission stops the next reservation. Access to registration and browsing still needs a separate staging perimeter. Admit only after a denial and a success on staging and owner approval.

| Server rule | Operating decision |
|---|---|
| Maximum per order defaults to 30,000 paise | Includes food, platform fee and tax. Test the actual checkout total on each side of the limit. |
| Daily reservations default to 15 across all shops | A committed hold uses a place for its creation day in IST, including later failures, cancellation or refund. Rejected transactions use none. Reconcile payments crossing midnight separately. |
| Active verified locations default to 5 | Set 3 before verifying the first wave. A second branch counts separately. Raise to 4 or 5 only after approval. Disable excess outlets before lowering. |
| Global pause | Blocks new reservations on every surface. Open payments, collection, support and callbacks continue. Trace every open attempt during a stop. |

Plan five orders per outlet for staffing. This is a planning allocation within the shared total. There is no individual shop quota. Leave the daily limit at 15 until the owner signs a change. Changes apply to new admissions. A previously admitted hold keeps its booked amount and day. The gross column bounds initial orders booked that day. Late and duplicate charges need separate refund liquidity. Monitoring and two-person reconciliation continue through every outstanding charge.

## Product decisions for approval

Each ID can be approved or changed separately. **Implemented** means observable in the candidate. **Proposed** means a human operating decision, with no automatic change on a given day. The requested safety, credential and capacity guarantees must survive any change. The existing unpaid release, paid no-cancellation, pickup grace, dispute, payment deduplication and fee rules remain in force.

### Implemented · Recall and refunds

| ID | Rule and consequence |
|---|---|
| S1 | Every Admin Block is a permanent safety recall. Use Pause for a temporary stop. Restore cannot reopen recalled food. A safe replacement needs a new listing. Migration 024 treats previous moderation blocks conservatively and startup reconciles outstanding tickets. |
| S2 | Owners and active staff in the assigned scope can stop a listing from an order. Ordinary merchant cancellation affects that order alone. A report alone starts a case. An admin must explicitly block the matching listing to trigger recall from the case. |
| S3 | One listing is the recall boundary. A single line identifies it automatically. A multi-line order requires selection of the affected listing. Repeat for each listing sharing the physical batch. |
| S4 | Cancel the whole uncollected basket containing the affected item. Release reserved quantities once, keep affected stock off sale and return eligible unaffected lines. Other orders containing only safe items remain valid. |
| S5 | Inspection never guarantees later handover. A collection committed first stands and requires direct buyer follow-up. A recall committed first bars all further handovers and no-show forfeitures. Best-before time overrides pickup grace. Expiry of freshness alone denies collection and needs safety follow-up. |
| S6 | Mark uncollected orders for safety even after expiry, cancellation or no-show. Notify affected buyers to avoid collection. No refund is due on an uncharged hold. Refund any later capture in full. |
| S7 | Refund through the entire original charge including fee and applicable tax. Deduct amounts already refunded. An outstanding or failed refund retains its claim. Complete it before requesting the balance. Separate provider entries can therefore add up to one full refund. Repeated blocks or callbacks must not pay twice. |
| S8 | On recall remove a prior no-show from the buyer's 30-day count and retain its event history. Zero the merchant share and immediately void the unbatched pending, eligible or dispute-held payable. |
| S9 | Preserve a batched or paid entry. The refund path creates a single negative adjustment on processing. Freeze outgoing transfers and reconcile the bank separately. A database adjustment cannot recall a bank payment. |

### Implemented · Ticket and access

| ID | Rule and consequence |
|---|---|
| T1 | Only the authenticated buyer receives the ticket from the product. Customer messages direct them to Orders. Staff must receive the QR or manual code from the buyer at handover. Only the ticket verification flow accepts the code. Order search and notification copy exclude it. Support and administrators cannot override handover. |
| T2 | Keep the existing six-character random manual format and collision fallback. Rotate existing confirmed manual codes to twelve hexadecimal characters during upgrade. Reload the buyer ticket. Existing signed QR tickets survive rotation unless the order becomes ineligible. |
| T3 | Keep online inspection separate from final confirmation. Mask and clear manual input. The scanner temporarily holds the presentation to confirm collection. A copied bearer ticket can win first use. Keep counter devices trusted. |
| T4 | Ten failed or outstanding manual requests per merchant per fixed UTC hour, shared across branches, staff, inspect, collect and verify. Successful requests release their slots. A failed credit can leave the limit stricter until rollover. UTC hour boundaries fall at half past the hour in IST. |
| T5 | Reject excess manual requests with HTTP 429. Signed QR remains available. Record rejected handler attempts including lockouts with actor, merchant, route, method and request ID. Omit submitted credentials. |
| T6 | Merchant order and inspection views use the first name token and omit the buyer's phone. Staff profile, listings and status changes respect assignment. Active staff without a branch assignment have merchant-wide scope. Staff profiles omit the roster, private verification details and pending profile requests. |
| T7 | Private documents download as attachments for authorized owners and administrators. Review in isolation. A support order must be in scope. Incident merchant, listing and order references must agree when supplied. Reporting a listing without an order remains possible. |

### Implemented · Admission

| ID | Rule and consequence |
|---|---|
| L1 | ₹300 is inclusive of fee and tax. Amounts exactly at the cap pass. Admin enters positive integer paise. The API accepts up to 2,147,483,647 paise. |
| L2 | Count one committed reservation per basket, irrespective of quantity or payment. Use the creation date in IST, resetting at midnight. Failed transactions cost zero slots. Payment retries cost no extra slot. Expiry, cancellation, refund and safety recall never replenish capacity. Historical orders count on upgrade. |
| L3 | Default 15 across the marketplace, configurable from 1 to 1,000,000 per day. Lowering the ceiling to or below existing use stops new admissions. Earlier bookings and late captures keep their amount and original day. The daily cap cannot bound cash arriving that day. |
| L4 | Default five active locations, configurable from 1 to 10,000. Count active outlets of verified merchants, including multiple branches. Inactive or unverified locations do not count. Reject excess verification or activation and refuse to lower the limit below current use. Existing over-cap data blocks new reservations until corrected. |
| L5 | Invite-only and pause start **off**. Invitations start ungranted and are per customer, independent of suspension. A revocation stops their next reservation when invite-only is enabled. Browsing, registration and existing bookings continue. Adult eligibility is a manual check. |
| L6 | Pause blocks new reservations globally. Existing payments, callbacks, ticket checks, support and refunds continue. Use a safety block to stop collection. Merchants see the shared count, caps and pause state. The server makes the final admission decision. |

### Implemented · Privacy and communications

| ID | Rule and consequence |
|---|---|
| D1 | Require acknowledgement of draft notice `pilot-1` for new email and Google accounts and before customer reservations. Existing users can acknowledge in Account. A new notice version requires fresh acknowledgement. OTP and notice acknowledgement do not authorize optional alerts. |
| D2 | Optional customer alerts start off, including on upgrade. Record opt-in and withdrawal separately from the notice. Require opt-in before customer device registration. Withdrawal deletes push registrations. Transactional inbox messages continue. Delivery already in progress may finish. |
| D3 | Active holds, confirmed pickups and open disputes block customer deletion. Deletion revokes sessions, suspends the internal identity permanently, clears contact and preference data and removes the invitation, referral links, tokens, inbox and queued personal notifications. |
| D4 | Scrub reviews' comment text, closed ticket content, dispute descriptions, linked audit payloads and linked gateway bodies as detailed in the [API guide](API.md#pilot-controls). Keep ratings, IDs, consent history, financial references and case history. Open reports, free text, processors and backups can retain identifiable data. No automatic expiry period was chosen. |
| D5 | Hide incomplete or placeholder grievance details and direct customers to tickets. A valid-looking number cannot prove the officer is reachable. Expo links to customer web policies. No-cancellation remains part of terms and refunds. All policy wording needs lawyer review. |
| D6 | Alert on any recent failed payment attempt or signed, processed decline, including a retryable decline followed by success. Five-minute polls examine ten minutes. Count signals separately from unique charges and reconcile repeated alerts. |

### Proposed · Human operating decisions

| ID | Owner choice |
|---|---|
| O1 | Invited adults only, three verified outlets initially, one supervised 60-minute evening slot, no promotion. Plan five orders per outlet for staffing. The shared cap governs. |
| O2 | Approve or hold each [expansion wave](#proposed-limits) separately. Require three clean closes per step and the first reconciled payout before shop five. Review day 14 before any wider launch. |
| O3 | Approve [coverage, response times, SMS thresholds and two-person payout checks](#daily-operation-and-disputes). Set named leads, backups and delegated stop authority. A ticket alone does not freeze funds. |
| O4 | Approve the [pause thresholds and restart procedure](#pause-and-rollback). A safety, money, privacy, backup or admission incident overrides expansion. Restart with one outlet after reconciliation and two approvals. |
| O5 | Approve retention, external heartbeat and [recovery targets](STAGING_TESTS.md#off-server-restore-and-operations). The local archive alarm checks a full copy within 90 minutes and a subsequent log copy within 15 minutes, plus identity and sequence. These alarm thresholds do not establish actual recovery time or data loss. |

## First five shops

Keep one private checklist per outlet numbered 1–5. All five rehearse before their wave. A failed outlet stays closed.

1. Owner verifies legal seller, FSSAI evidence, tax position, business bank ownership independently, escalation phone, backup contact and signed settlement, refund and recall responsibilities.
2. Manager registers, verifies phone and recovery, uploads documents, checks the map pin, counter, public photo, hours and fixed slot. Admin compares originals, saves validity and verifies the payout destination separately. Give each operator an individual location-scoped account after access review.
3. Manager creates one low-value item with portion, dietary category, allergens, prep and best-before times, storage, batch reference, collection instructions and accurate stock. Check the all-in cart and ticket. Keep the safe service window beyond any permitted grace. Never collect extra cash.
4. Rehearse one sale, rejection of a reused ticket, shop cancellation, **two orders on one stopped batch**, closed-shop dispute, customer win and no-show. Staff must demonstrate how to refuse unsafe food, call support and stop the line. Verify both refund and payable outcomes.
5. Finance compares a sample export to approved payee, hold and ledger. Support calls the counter before unlocking its slot. Record sign-off and review the first three handovers individually. No shared credentials or customer screenshots.

## Daily operation and disputes

- **Before opening** the incident lead checks the [launch sheet](LAUNCH_DAY.md), officer coverage, remote backup freshness, alerts, shop attendance, licence validity, food declarations and caps. Support covers one hour before through one hour after pickup and monitors urgent reports between sessions.
- **During service** review status every 15 minutes and each exception immediately. Track holds, failed payments, captures without confirmation, refund work, queue age, stock, timeouts and SMS. At 150 paid SMS requests stop invitations and investigate. The 200-request IST cap includes timeouts and resets at midnight.
- **Support** records order ID, time, issue, assigned operator and next update in a restricted case. Never ask for OTP, QR, code or card information. Acknowledge urgent cases immediately and ordinary service-time cases within 15 minutes. Contact the shop independently. Give an update within two hours and aim for a reasoned decision within 24 hours. Escalate delays to the owner daily until reconciled.
- **Disputes** use Report a problem within 24 hours of collection for wrong or unsafe food, or recorded missed pickup for closed shop, attendance or other eligible complaints. Record reports immediately even if the button is unavailable. A support ticket alone does not hold money. Verify the dispute hold and freeze affected transfers. Admin reviews timestamps, order events and shop evidence. UPHELD favors the store. REFUND_FULL favors the buyer. Verify reversal or adjustment, processed refund and customer communication. Route late complaints and gateway chargebacks to the owner without a second refund.
- **Close** compare gateway order, payment and refund IDs with Admin Finance, orders, duplicate liabilities, stock, no-shows after grace and payables. Match each captured paise to pending obligations or processed refunds, merchant share and retained fee/tax. Use order dates and also carry older unresolved items forward. Keep disputed money on hold. Two people verify approved destination and amount before any authorized transfer. Check bank confirmation before mark-paid, retain reference, protect and dispose of CSV per policy. Sign the daily exceptions log.
- **Expansion** requires zero unexplained differences, no overdue urgent complaints, successful archives, functioning delivery, no active safety cases and the stated clean days. At day 14 review all 14 closes, actual settlements, refunds, incidents, support load and latency. Public launch requires a new owner decision.

## Pause and rollback

1. **Stop immediately** for a credible food hazard, invalid licence, false handover, privacy incident, unexpected live/test crossover, duplicate or unexplained financial difference, oversell, lost backup chain, cap breach or absent support. Pause new work for two consecutive failed OTP or checkout journeys, two failed readiness checks, any failed refund, unacknowledged capture or stale refund beyond ten minutes, or SMS exhaustion. Stop one shop only if the issue is demonstrably isolated.
2. Save Pause new reservations in Admin → Settings, then check every origin. If Admin is unavailable, fence new reservation requests at ingress. Stop invitations and pause inventory. Verify a fresh reservation fails. Keep signed callbacks, status, support and necessary reconciliation available if safe. Do not rely on hiding listings. Identify open attempts and account for late charges. For integrity compromise isolate the system, fence writers and arrange provider reconciliation before reopening.
3. For safety, stop physical handover first, isolate the batch, trace every related listing and order including already collected food, notify affected people and escalate to the food-safety lead and competent authorities per the approved plan. Select the unsafe listing on the order or use Admin Block. A block permanently recalls that listing. Repeat for each related listing and record an incident separately. Verify every sibling ticket is rejected and every charge reaches a processed full refund. Check no-show reversals and withhold affected transfers. An order collected before the block requires direct follow-up. Ordinary store cancellation affects one order.
4. Record UTC time, release, incident owner and sanitized IDs. Preserve evidence, stop affected transfers and coordinate scheduled jobs. Never roll back to code that discloses codes, bypasses admission or accepts recalled food. For a release regression use the [rollback procedure](OPERATIONS.md#release-and-rollback). With a compatible schema, restore retained prior images and matching configuration on the same project and volumes. For incompatible or partial DDL stop writes and use reviewed forward repair or [isolated recovery](OPERATIONS.md#restore-drill-and-disaster-recovery). Never drop production volumes, restore over live data or replay payments blindly.
5. Reconcile subsequent writes, gateway, bank, SMS and jobs before one worker resumes. Verify TLS, readiness, rejection of unsafe tickets, stock and payment status. Notify customers and shops, document the fix and have the owner and a second reviewer authorize a single-shop restart.
