# Lakhimpur launch plan

**Hold real orders and customer data.** The pilot targets 25–30 invited shoppers and at most 15 reservations per IST day across all shops. Confirm the [release gates](#release-gates), [acceptance tests](#acceptance-tests) and [operating procedure](OPERATIONS.md#operator-checklist) on the exact candidate before opening one counter. The owner makes the release decision.

## Phase 5 · Staging validation in progress

The following results apply to the gated staging server candidate `2cef1c6` from 30 December 2026 through 1 January 2027 IST. Keep the underlying records private. Production, live credentials and paid messaging still require separate owner approvals.

| Completed check | Result | Remaining limit |
|---|---|---|
| 24-hour read soak | 1,440 waves, 6,912 reads, zero errors, no OOM kills or restarts. Available memory stayed above 400 MiB. Scheduled backups continued and the ledger reconciled. | Median p95 across 30-read bursts was 614 ms. The workload did not simulate sustained checkout traffic. |
| Fenced rollback and redeployment | Both releases passed private HTTPS checks. The ledger stayed unchanged and the admission controls held. | Still test rollback with open payment attempts and verify migration safeguards. |
| Fresh-host recovery from remote backups | Internal service ready in 5 min 30 s against a 60 min target. Database exposure was about 12 s against a 15 min limit. The replay restored the marker once and all five orders matched. The isolated drill stack was removed. | The file snapshot was about 15 s old but both upload trees were empty. Encrypted payout recovery and public failover remain unproven. |
| Single-client read check | All 93 gated reads passed. After three warm-up reads, one tester session sent three bursts of 30 concurrent requests over **one reused HTTP/2 connection**. Pooled p95 was 143 ms for the 60 discovery requests. | No independent users or fresh connections in the measured bursts. Test sustained independent clients and cellular devices before accepting the [performance targets](DEPLOYMENT.md#workload-and-acceptance). |
| Mobile API and Android rehearsal | The API client passed gate denial, cookie, login, refresh and logout checks. On an Android 13 ARM64 emulator, the [signed test APK](DEPLOYMENT.md#android-staging-test) opened the gated catalog and displayed collected and refunded orders. Sign-in persisted through restart and sign-out returned to login. | Retest on physical phones over cellular data, including browser return, payment and pickup. |
| Operations and payments | All four origins rejected reservations while paused. No open orders, pending refunds, failed or overdue jobs or retryable callbacks were found. All ten alarms were healthy. The notification service reported successful deliveries and no delivery failures in the three-day check. | Confirm actual inbox receipt and individual failure scenarios. Signed authorization, capture and refund success were present. Provider payment and refund failure deliveries remain unverified. |

### Independent staging clients

Each client had its own gate session and HTTP/2 connection from a single Mac. Each sent one concurrent discovery read on a new connection including setup, then four more waves over the same connections. All 400 reads succeeded in each run. The first run overlapped large downloads. The repeat followed those downloads. The clients read the catalog without signing into shopper accounts.

| Concurrent clients | First fresh p95 | First reused p95 | Repeat fresh p95 | Repeat reused p95 |
|---|---:|---:|---:|---:|
| 30 | 1,045 ms | 330 ms | 442 ms | 134 ms |
| 50 | 1,963 ms | 878 ms | 759 ms | 221 ms |

Only the repeat on reused connections met the proposed 300 ms target at both loads. These short bursts leave sustained mixed traffic, cellular performance and first-connection latency open.

### Phase 5 local results

All 229 unit and portal tests and 83 disposable MySQL integration tests passed, including simulated partial refunds, refund failure and delayed captures. Provider delivery still requires independent confirmation.

All nine [local deployment and recovery checks](OPERATIONS.md#restore-drill-and-disaster-recovery) passed. Fresh volumes contained both nonempty file probes with matching hashes, permissions and read/write access. The API decrypted the restored synthetic payout field and log replay recovered the post-dump row. The remote drill had no such fixtures, so the corresponding hosted checks remain open.

In disposable Docker tests, two simulated checkout waves overlapped logical database dumps. All 110 orders matched callback receipts, collections, payables and stock. Exactly five of 50 simultaneous requests secured the five available units. The benchmark used raised limits only in its own disposable database. Staging remained paused.

### Android and web customer flows

On 1 January the operator reopened reservations on **staging only** after checking that the sole invited customer was the intended tester. The pause control is global. Recheck the invitation list before admitting anyone else. Two fictional counters and 12 timed listings were added. The gate, payment test mode, ₹300 order cap, 15 holds per IST day and expiry remain in force. See the [Android test procedure](DEPLOYMENT.md#android-staging-test) for stock and pickup windows.

The comparison covers the web and native customer routes. An Android 13 ARM64 emulator upgraded in place from the original staging APK to 1.0.1 (build 2). The launcher, splash and header matched. Sign-in survived, both shops appeared and a two-item basket reached review without submitting a hold. Past orders, Impact and Help loaded. The emulator then upgraded to 1.0.2 (build 3). The listing status bar was readable and the reviewed basket displayed diet, allergens, pickup and itemized totals. Checkout errors appear above the reservation button. Local component tests covered filtering, incompatible windows, cross-shop confirmation, phone verification, repeated taps and price changes. Physical-device payment and handover remain open.

| Customer screen | Gap in the previous APK | Android candidate |
|---|---|---|
| Launch and access | Default Expo assets and an unbranded tester gate | Web leaf and gold tile on the launcher, splash, gate and tab header. Android controls icon masking and themed colors. |
| Navigation and location | Area and language controls were scattered | Common header with manual locality, optional GPS, landmark saving and language switch. Saved labels use the chosen coordinates. |
| Tonight and map | Limited filters and store presentation | Store cards, sort, search, followed shops, category, diet, allergen exclusions, price, time and radius. The native map shows relative pins and opens external directions. |
| Store | Discovery filters were lost and branch details were hard to find | Filters carry over. Added local filtering, branch links, hours, directions, follow control and expandable reviews. |
| Item | Immediate single-item reservation | Review food details, availability, pickup, quantity and reviews before adding to a basket. |
| Basket and checkout | No multi-item review | Edit one shop at a time, confirm replacement, check common pickup time, fees and policies, then reserve. Android keeps a separate payment action on the ticket so changed totals can be checked. The basket lasts for the app session. |
| Orders and ticket | Tabs lacked common navigation | Updated header. Active and past orders still open native payment, pickup, refund, review and support actions. |
| Impact | Missing food price comparison and community figures | Added original value, paid food value and estimated community impact. Refreshes on return. |
| Help | No unread filter, bulk read or related-order selection | Inbox first, unread and all views, mark all read, optional order on tickets, previous tickets, FAQs and grievance contact. |
| You and sign-in | Repeated header and limited saved location | Updated sign-in, saved landmark support and preset reset. Profile, security and deletion remain native tasks. Legal pages use the browser. |

On 1 January a tester reported that Chrome displayed API health JSON after entering the access code during payment. The staging gate now resumes the original hosted checkout. A fresh Chrome session returned to the exact synthetic checkout URL and reached API token validation. All four hosts still challenged unauthenticated requests. The mobile login flow and both catalogs passed a recheck. Retest with a valid test payment on a physical phone before marking checkout complete.

### Next checks

1. Use disposable data to test sustained mixed traffic, concurrent reservations, simulated checkout, jobs and backup overlap. Keep load off external providers. Verify external alert receipt independently of alarm state.
2. Finish [payment acceptance](#environment-and-real-delivery), especially provider failures, delayed delivery, partial refunds and recovery without double settlement. Complete [device and counter checks](#physical-devices-and-shop-counter) on signed builds.
3. Verify nonempty public and private file restores, permissions and synthetic payout decryption from off-host backups. The one-time host drill is complete. Obtain separate authorization before any additional cloud drill.

### Staging teardown

The hard deadline is **3 January 2027 at 07:30 IST (02:00 UTC)**. Start external cleanup by midnight IST on 3 January, recheck at 06:00 and finish before 07:00. Preserve the independent expiry and spending safeguards. Earlier cost or safety stops take precedence.

- **Wait for explicit owner confirmation before starting any voluntary early teardown**, including disabling the test webhook or removing DNS. The hourly check may report readiness when all host-dependent work is complete or explicitly deferred. Silence or a passing result does not authorize early cleanup. Keep unresolved launch checks open even if the environment expires.
- Stop test activity, pause writes, reconcile outstanding jobs, payments and refunds, and preserve private results and recovery material. Confirm ownership of the temporary stack and address.
- Disable only the staging Razorpay **test** webhook. Fence ingress and remove only the four matching temporary staging A records. Verify authoritative DNS, wait out the previous TTL and recheck before releasing the address. Escalate any access or verification failure immediately.
- Follow [approved teardown](DEPLOYMENT.md#tester-access-for-public-staging). Verify removal of temporary resources and check delayed charges. Inventory retained data and keys for separate approval. Leave shared infrastructure, budgets, images and unrelated DNS untouched.

## Owner checklist

The owner makes the decisions and holds credentials. Operators can perform technical steps under authorization. Lead times are rough scheduling allowances in working days or elapsed weeks after prerequisites are ready, not verified provider SLAs, statutory deadlines or quotes. Start independent applications early. Do not set a public date from these ranges. Current rules and domain availability could not be checked offline.

| Order | Owner action and evidence to keep privately | Allow |
|---|---|---|
| 1 | Confirm legal entity, authorized signatory, business bank account, identity and address records, tax identifiers as applicable, named grievance contact and backup operator. Prepare a diagram of who sells, collects, holds, refunds and pays. Use it consistently with the bank, gateway, lawyer and CA. | 1–3 days if ready, weeks if forming an entity |
| 2 | Confirm domain ownership, registrar MFA, lock and renewal. Inventory DNS, delegate, preserve existing records and set provider verification and MX. Forward support and grievance aliases to a monitored mailbox. Configure an authenticated domain reply path and SPF/DKIM/DMARC with the mail provider. Verify receipt and reply externally. Set real name, email and phone in Admin Settings and check public config, Help and legal pages. Forwarding alone does not test replies. | Same day to 2 days plus DNS propagation |
| 3 | Start gateway eligibility review before promising settlements. Submit the exact [funds flow](#payment-decision) for written approval. Ask what entity, seller KYC, agreements and published policies are needed. Start counsel and CA work at the same time. | 1–3 weeks or longer for underwriting |
| 4 | Review the existing AWS account and credit expiry. Obtain separate approval for any plan change. Verify identity and payment method, protect root with MFA, create limited operator access, secure recovery contacts. Approve a monthly INR budget, send actual and forecast alerts at proposed 50/80/100% plus anomaly notifications to two recipients and test delivery. Check bills daily, including snapshots, storage, IPs and teardown. Treat alerts as warnings, never a hard spend cap. | Hours to 2 days, longer if reviewed |
| 5 | Register the business as principal entity through the selected telecom DLT process. Confirm the current OTP category, sender header, exact content and variable positions, telemarketer chain and any consent templates with the operator and MSG91. Map approvals into an MSG91 Flow, confirm sender and Flow template ID, test each OTP purpose with permission. Check [adapter fields](../apps/api/src/common/sms/msg91-sms.provider.ts#L88-L112). Keep marketing separate. | 1–3 weeks including corrections |
| 6 | Check every outlet against current FSSAI/FoSCoS records. Match business, premises, activity, registration or licence type, number, status and validity. Obtain evidence and renewal reminders. Confirm with a food compliance professional the marketplace's own e-commerce licensing, display, packaging, surplus resale and recall obligations. Exclude unresolved, expired or mismatched shops. | 1–2 days per documented shop, reserve 4–8+ weeks if licensing is needed |
| 7 | Obtain a written GST opinion from an Indian CA on the actual seller model, e-commerce operator registration, section 9(5) classification by supply, TCS and other withholding where applicable, tax on food and platform fee, invoicing, credit notes, payouts and filings. Approve sample sale, no-show and full reversal to the paise. The [fee calculator](../packages/shared/src/money.ts) can leave fee tax at zero. Change the implementation if the required treatment exceeds it. | 3–10 days for advice, registrations additional |
| 8 | Ask Indian counsel to check the DPDP Act, applicable Rules and commencement dates at launch, consumer and e-commerce obligations and payment terms. Approve the [policy review](#policy-review) and merchant agreements. Require implementation evidence before signing off. | 1–3 weeks plus fixes |
| 9 | Authorize a separate staging host, database, file stores, secrets, backups and test accounts. Use the [four staging names](DEPLOYMENT.md#dns-plan-for-dezzlrcom) with public HTTPS and valid certificates. Restrict portals to testers and keep the signed webhook reachable. Allow only necessary test traffic. Use Razorpay **test** keys, separate webhook secret, controlled MSG91 numbers, no customer records. Verify alert receiver, replacement restore, previous release and admission controls. | 1–3 days after DNS and credentials, plus 1–2 days for rehearsal |
| 10 | Run the [manual staging matrix](#acceptance-tests) with real devices. Complete account KYC and live activation only with approved public policies, written approval of the exact payment model and matching implementation. Confirm account, capture mode, bank beneficiary and separate live webhook configuration before any live opening. No test result grants live permission. | 2–5 days for tests, allow 1–3+ weeks for activation and re-review |
| 11 | Own Play Console and Apple developer enrollment, signing, privacy disclosures, account deletion instructions, support URL, review accounts and review responses. Test the signed builds and [submission checklist](#store-submission). Keep the agreed customer web, Expo, merchant and admin scope. Internal signed distribution for invited phones requires owner approval and a permitted distribution route. Public store launch waits for acceptance. | 2–4+ weeks including account, testing and review delays |
| 12 | Verify corrected commit, release blockers, reconciled sample payouts, two trained operators, files for every participating shop and drill records. Sign a dated decision naming included outlets, access method, limits, hours and stop authority. | 1 day after all gates pass |

### Payment decision

**Permission to collect for independent shops and pay them later is unconfirmed. Do not enable this flow.** The [gateway](../apps/api/src/modules/payments/razorpay.gateway.ts#L188-L217) creates one INR order with manual capture requested. The [payout service](../apps/api/src/modules/payouts/payouts.service.ts#L1286-L1447) prepares a CSV and records external transfer references. No linked-account onboarding or split transfer integration was identified.

Ask Razorpay underwriting in writing whether this entity may accept the whole basket, retain a fee, defer merchant earnings through the dispute hold and pay independent shops by external bank transfer. Include no-shows, negative adjustments, refund funding, chargebacks and failed settlements. Ask whether Route or another approved marketplace product, linked accounts, submerchant KYC, segregated funds or a different settlement schedule is required. Obtain a separate legal opinion on the structure under current RBI/payment rules and seller contracts. Gateway activation alone answers none of these questions. If an approved product is mandatory, implement and retest that flow before opening. If refused, keep sales closed pending a newly approved model.

### Policy review

Have counsel review the following items against actual app behavior before publishing terms.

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
| O5 | Approve retention, external heartbeat and [recovery targets](#off-server-restore-and-operations). The local archive alarm checks a full copy within 90 minutes and a subsequent log copy within 15 minutes, plus identity and sequence. These alarm thresholds do not establish actual recovery time or data loss. |

## Outlet onboarding

Keep one private checklist per outlet. Rehearse each before its wave. Start with one counter and keep at most three active in the first wave. A failed outlet stays closed.

1. Owner verifies legal seller, FSSAI evidence, tax position, business bank ownership independently, escalation phone, backup contact and signed settlement, refund and recall responsibilities.
2. Manager registers, verifies phone and recovery, uploads documents, checks the map pin, counter, public photo, hours and fixed slot. Admin compares originals, saves validity and verifies the payout destination separately. Give each operator an individual location-scoped account after access review.
3. Manager creates one low-value item with portion, dietary category, allergens, prep and best-before times, storage, batch reference, collection instructions and accurate stock. Check the all-in cart and ticket. Keep the safe service window beyond any permitted grace. Never collect extra cash.
4. Rehearse one sale, rejection of a reused ticket, shop cancellation, **two orders on one stopped batch**, closed-shop dispute, customer win and no-show. Staff must demonstrate how to refuse unsafe food, call support and stop the line. Verify both refund and payable outcomes.
5. Finance compares a sample export to approved payee, hold and ledger. Support calls the counter before unlocking its slot. Record sign-off and review the first three handovers individually. No shared credentials or customer screenshots.

## Daily operation and disputes

- **Before opening** the incident lead checks the [launch sheet](#first-paid-evening), officer coverage, remote backup freshness, alerts, shop attendance, licence validity, food declarations and caps. Support covers one hour before through one hour after pickup and monitors urgent reports between sessions.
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

## Release gates

### Before public staging

- [x] Owner confirmed MFA on the AWS project owner's Builder ID and retained 15 committed reservations per IST day. Builder ID MFA is owner-attested. The IAM root MFA field does not apply to this sign-in.
- [ ] Owner approves spending, activation dates and any plan change separately. Confirm account recovery, operator MFA, effective project permissions, recipient list, forecast alerts, remaining credits, launch and replacement capacity, egress controls and IAM isolation.
- [x] Owner confirmed dezzlr.com registration, registrant verification and registrar 2FA.
- [ ] Confirm the staging access gate or a dedicated tester exit, the staging server address and the authorized teardown window. Approve the [DNS records](DEPLOYMENT.md#dns-plan-for-dezzlrcom). Confirm independent support mailbox delivery and replies.
- [ ] Approve the release commit and hosted workflow. Review runtime advisories, remaining development findings and image scans. Preserve hosted checks, archive checksum and immutable image digests.
- [ ] Provision isolated staging, only synthetic data and test keys. Verify no public SSH, MySQL, Node, readiness or metrics. Test TLS on all names and deny cross-environment origins. Confirm operator access and secret rotation.

### Before any live payment

Keep sanitized evidence with revision, digests, reviewer and UTC time. A previous release cannot qualify a new binary.

- [x] Rehearse fenced rollback and redeployment with ledger and admission checks.
- [ ] Verify rollback with open payments, the migration register, original DDL failure controls, digests and storage. Freeze the schema or rehearse an interrupted upgrade on a protected clone.
- [x] Complete the 24-hour read soak with scheduled jobs, backup overlap and reconciliation.
- [ ] Verify transactional peak waves with backup overlap. Require no unreconciled sales, OOM kills, failed jobs, runaway credit charges or sustained memory below 400 MiB.
- [x] Recover the database and internal service on fresh EC2 from remote backups within the 15-minute loss and 60-minute recovery limits.
- [ ] Verify nonempty file hashes, permissions, separate file recovery point, payout decryption and the remaining [recovery checks](#off-server-restore-and-operations).
- [ ] Prove alerts reach the AWS account email only during host loss, missed backups, bad webhooks, stuck refunds, low memory, disk pressure, credit depletion and spend warnings. Configure independent gateway notifications and reconcile missing events.
- [ ] Obtain written Razorpay approval for actual marketplace settlement, KYC and refund flows. In test mode prove duplicate and delayed callbacks, closed-client capture, failed payment, partial/full refunds and reconciliation. Confirm no duplicate sale, ticket, payout or refund.
- [ ] Complete MSG91 and DLT onboarding. Approve a small paid SMS sample on consenting phones separately. Simulate the 150 warning, 200 hard stop and midnight IST reset. Coordinate across environments because the counters are per database.
- [ ] Verify signed Android and iOS builds on real mobile data, QR and manual pickup, late charge, cross-device recovery, push, both languages, dispute windows and revocation. Repeat the two original safety blockers with real devices, including sibling ticket recall and buyer-only credentials.
- [ ] Approve named operators, grievance officer and backup, contact delivery, tester list, staff and document access, merchant and platform food compliance, CA tax treatment, privacy and retention including backups, consumer terms, incident staffing and payout reconciliation.
- [ ] Verify the same tested manifest in a paused production environment. Require separate live-key and launch approval. Follow the [shift checklist](#first-paid-evening) and [runbook](OPERATIONS.md#operator-checklist).

## Launch controls

Developers and operations staff use this guide to identify food safety, billing and privacy controls that need operational validation.

### Food listings

Require a documented outlet and validity check before approval. A verified flag alone cannot establish that check. Review portions, dietary tags, allergens, handling instructions and pickup times manually. Portion labels are optional in the schema.

A food safety block stops uncollected tickets on the selected listing and queues full refunds for paid orders. A report alone does not block a listing. The operator must trace other listings in the same physical batch, reach prior buyers and verify processed refunds. See the [recall procedure](#pause-and-rollback).

### Payments and taxes

The [pricing policy](DATABASE.md#pricing-and-settlement) defines the prepaid total and merchant earnings. An unconfigured tax mode yields zero fee tax. A qualified adviser must confirm the applicable tax configuration and receipt requirements before live billing. The operator reconciles external transfers with exported batch items.

### Personal data

Access to private documents and payout details follows the [security model](SECURITY.md). The operator verifies the [grievance mailbox](DEPLOYMENT.md#support-mailbox-prerequisite), public policies, account deletion flow and retention requirements before release.

### Limitations

Application checks cannot establish licence authenticity, safe handling, legal compliance or tax approval.

## Acceptance tests

See [Phase 5](#phase-5--staging-validation-in-progress) for completed checks. An unchecked row still needs at least one result. Run only after authorization on an isolated public HTTPS staging system. Use a corrected candidate, synthetic identities, non-sensitive sample documents, dedicated Razorpay test credentials and consenting test phones. Real SMS can cost money. No real bank transfers, customer data or production secrets. Keep a private record of commit, build, device, IST time, expected and observed state, sanitized reference IDs, operator and pass/fail. Never retain OTPs, QR images, signed URLs, raw payloads, keys, full phone numbers or bank details in evidence.

### Environment and real delivery

- [ ] **Public ingress.** From mobile data through the [dedicated tester exit](DEPLOYMENT.md#tester-access-for-public-staging) check certificates, redirects, all three portals, the API host and public configuration across all four. Verify the actual account in the provider dashboard. From an unapproved network check for 403 on each portal, static assets and non-public API routes even with a spoofed forwarding header. Confirm the public probes work and a bad callback signature fails. A public provider label cannot distinguish test from live. Confirm separate keys, database, callback and alert destinations. Ensure a tester restriction does not intercept signed webhooks. Check that readiness and metrics stay internal.
- [ ] **Razorpay checkout.** In test mode register `https://staging-api.dezzlr.com/api/v1/payments/webhooks/razorpay` with its own secret. Confirm supported dashboard events against [the handler](../apps/api/src/modules/payments/payments.service.ts#L674-L855) including payment.authorized, payment.captured, payment.failed, refund.processed and refund.failed. Check the account accepts the requested manual capture options. On a real browser and phone compare food, fee, applicable tax, INR total and gateway order. Test decline, close, retry, success and network loss after authorization. Require an independent decline alert even when the attempt stays CREATED. Confirm no console policy errors, extra charge, second ticket or counter balance.
- [ ] **Delivery independent of browser.** Close the client during a successful test payment. Compare actual provider delivery ID, HTTP response and timestamps with a signature-valid processed event, one settled attempt and the right order. Redeliver via the test dashboard where available. One sale, one stock movement and one ticket. Temporarily delay a staging callback, restore delivery and confirm recovery. Distinguish reconciliation from direct webhook success. Test expiry with available and unavailable stock, explicit unpaid release and delayed charge. No ticket for an unfulfillable order. Confirm any captured excess is reversed once.
- [ ] **Refund delivery.** Merchant cancels a paid order. Separately resolve a collected-order complaint for the buyer. Compare full amount including tax and fee, provider refund ID, status and payable adjustment. Pending remains pending until processed. Try a supported test failure and check the operator alert, safe recovery and absence of a second reversal. For unavailable provider scenarios record the gap and obtain provider evidence. Sandbox status cannot prove a real bank credit.
- [ ] **MSG91.** Blocked in the initial staging configuration. Obtain explicit paid SMS approval and review the required delivery changes first. Verify registered header, DLT text, Flow and variable placement against the actual received message. On a real Indian phone test signup/verification, changed phone, password change and recovery for eligible customer and merchant accounts. Check delivery latency against the visible timer, one-time use, resend cooldown, expiry, wrong code, correcting a number and cancellation. Compare provider delivery reports and Admin SMS counter. No OTP preview or email option. With synthetic staging usage near thresholds, verify 150 warning, 200 stop, alert receipt and IST reset without sending hundreds of messages.
- [ ] **Support.** From an unrelated mailbox send to the published aliases and reply from the monitored domain. Call the displayed number. Test signed out, signed in and configuration unavailable. Verify case receipt, customer-visible update and escalation to a second operator.

### Physical devices and shop counter

- [ ] Install signed internal Expo builds on real Android and iPhone hardware. Verify preview API origin, clean install, login, restart, session refresh, sign-out, phone recovery, and account deletion with and without an active order or dispute. Verify the reviewed policy links and language, privacy choices and withdrawal. Deny location and notifications, find a shop by locality and check order history still works.
- [ ] Open hosted checkout over cellular data. Switch apps, return via `dezzlr://payment-result`, try back/cancel, kill and reopen during payment, then reconnect. Only server-confirmed success unlocks a ticket. Check duplicate taps, a changed price, full policy before retry, Hindi and English, large text and screen reader navigation.
- [ ] With permission enabled, verify one actual push and in-app reminder, provider receipt after the scheduled check, and no stale delivery to a different user after logout. Test denied permission and expired device registration. No handover secret in the shop inbox or push. A provider ticket alone does not pass this check.
- [ ] On the merchant phone test camera permission, physical QR scan, manual entry, wrong location, early/late rejection, duplicate handover and loss of connectivity. One collected order and one payable. With two orders on one batch, repeat merchant safety stop and admin block separately. Both must stop **all** affected handovers, avoid forfeiture and initiate appropriate refunds. Trace customer notifications and incident handling.
- [ ] Test an actual missed window through grace and the dispute clock. Review open hold, store win and customer win separately. Verify a normal support ticket does not substitute for a dispute. Match a staged payout export and simulated bank confirmation to payables under two-person review. Rehearse admission caps, concurrent last slot, emergency closure across all hosts and rollback with open payments.

### Off-server restore and operations

1. [ ] Use the [operations procedure](OPERATIONS.md#restore-drill-and-disaster-recovery) and a staging-only remote repository. Create synthetic orders and payout data plus private and public file probes. Record counts and hashes. Observe scheduled hourly full backup, then create a post-dump marker. Verify five-minute log archives, remote tags and a continuous chain. Test a missed heartbeat and receipt of an external alert.
2. [ ] Treat the source host as unavailable. Recover the exact release, config, repository access, Restic password and payout key from separate custody. Start a timer. Use another host, empty project, fresh volumes and MySQL alone. Block public ingress, worker side effects and provider egress. Run repository integrity checks and restore by explicit full snapshot ID.
3. [ ] Confirm the later marker is absent. Verify source UUID, starting file and position and uninterrupted closed log numbering. Replay once to a known safe transaction on the isolated target. Stop on any error or gap and restart with a fresh target. Verify marker, migrations, stock, order/event counts, ledger, duplicate liabilities, both file hashes and permissions and payout decryption without displaying values.
4. [ ] Reconcile provider and SMS history, outstanding jobs and transfer references before allowing a single isolated worker. Test readiness, portal sign-in and synthetic file reads. Measure elapsed recovery and newest recoverable data separately for DB and files. Compare with proposed limits of 60 minutes to restore, 15 minutes maximum database loss (six minutes expected) and 70 minutes for stable files. A missing key, gap, orphan, failed alert or missed target blocks approval. Record remediation and repeat. Dispose of staging extracts securely and verify teardown costs.

### Corrected release gates

- [ ] Enable invite-only and deny an uninvited verified customer. Grant and revoke access. Check the value cap including tax, concurrent last slot and location activation, cancellation without replenishment, IST rollover and a pause during payment. Keep callbacks reachable. A signed decline should alert even when checkout remains retryable.
- [ ] Confirm both languages and devices show the approved notice before signup, including Google signup. Verify opt-out by default, opt-in, withdrawal and no delivery to the withdrawn device. Delete a synthetic account and inventory remaining identifiers on the live staging database and restored copy. Retest deleted-account restrictions after restore.
- [ ] With owner, manager, counter and admin access inspect notifications, search, file permissions, logs, exports and response bodies for unintended personal or ticket data. Use synthetic documents on an isolated review device. Verify a failed-code alert trail without credentials and that QR still works after a manual lockout. Review all listings implicated in one physical batch.

## Store submission

Mobile release engineers use this checklist for Google Play and App Store Connect submissions.

### Identity and public pages

The signed application uses `com.dezzlr.customer` and the `dezzlr://` scheme. The release engineer verifies the build number, signing credentials and environment against the [build configuration](DEPLOYMENT.md#customer-mobile-builds). The release engineer checks each [customer route](../apps/customer-web/src/App.tsx) on the configured HTTPS origin. The planned customer origin is `https://dezzlr.com`.

| Purpose | Route | Access |
|---|---|---|
| Privacy | `/legal/privacy` | Public |
| Terms | `/legal/terms` | Public |
| Refunds | `/legal/refunds` | Public |
| Support | `/help` | Contact information is public |
| Account deletion | `/account/delete` | Sign-in required |

### Device checks

1. The tester signs in with a dedicated customer account. The account has a verified phone and no administrative privileges. Store access instructions contain no production credentials.
2. Denying location permission leaves locality search available. Notification denial leaves order status accessible. Store disclosures cover account data, location, transactions, diagnostics and push tokens according to actual collection.
3. A physical food order uses hosted checkout. The return link opens the app. Server confirmation enables the pickup ticket. The counter collects no additional payment.
4. The tester verifies account deletion, support, dispute access and failed checkout recovery. Screenshots show synthetic data and match the signed build. Icons, splash assets and permission descriptions match the store listing.

### Limitations

The deletion screen redirects signed-out visitors to the account page. A public deletion instructions page requires separate verification. Submission requires working DNS, public pages, provider credentials and physical device testing. A successful export provides no store approval.

## First paid evening

**HOLD until [release gates](#release-gates) close.** Print one copy per shift. Times are IST relative to pickup.

Date ______  Release ______  Prior release ______  Recovery snapshot ______

Lead / phone ______  Backup ______  Support ______  Finance reviewer ______

#### T−60 min · Lead and backup

- [ ] Confirm signed release, merchant approvals, gateway arrangement, live account identity, on-call coverage and tested admission stop. Freeze changes.
- [ ] From the confirmed release directory with protected environment loaded, run `docker compose ps` and `node deploy/watch.mjs check`. Require healthy API and DB, running web and zero alerts. Check public HTTPS and `/api/v1/config/public` on customer, merchant, admin and API hosts.
- [ ] Confirm fresh off-host full snapshot, continuous binlogs, keys, external alerts and rollback images. Check SMS usage, grievance phone and inbox.

#### T−30 min · Shop leads

- [ ] Call three counters. Confirm verified staff, stock, batch, storage, safe times, fees, no extra payment and emergency stop. Close any unready shop.
- [ ] Check invite-only, 30,000 paise including fees, three active locations and 15 reservations across all shops. Open one counter first. Observe the first paid confirmation before admitting the next shop.

#### During service · Every 15 minutes

- [ ] Check holds, captures, webhooks, refunds, jobs, stock and complaints. Inspect the customer's ticket online, match order and items, confirm handover once. Never accept a payment screenshot.
- [ ] At 150 SMS requests stop invitations. Stop immediately for any safety, data, money, cap, backup or handover failure. Apply [pause thresholds](#pause-and-rollback) for outages.

#### Stop or close · Lead owns the decision

- [ ] Halt affected handovers. Save Pause new reservations, verify denial everywhere, block unsafe listings, preserve safe callbacks, freeze transfers and record time and IDs. Trace affected buyers, contact shops, support customers and track refunds individually.
- [ ] For regression use [rollback](OPERATIONS.md#release-and-rollback) with compatible schema only. Otherwise fence writes and recover separately. Never erase volumes.
- [ ] After grace reconcile stock, gateway, ledger, disputes and bank references. Carry pending items forward. Require two signatures before reopening.

Incident / next update ______  Lead ______  Reviewer ______
