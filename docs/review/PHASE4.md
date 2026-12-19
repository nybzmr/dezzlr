# Phase 4 · product and UX checks

19 December 2026 · hardening · 2b14775 through b744e58. See [findings 43–51](FINDINGS.md) and [run totals](STATUS.md). The web walks used headless Chrome with local services, synthetic accounts, simulated Razorpay and external requests blocked. They used temporary Playwright scripts. Repeatable browser automation belongs to Phase 5.

## Customer and pickup journeys

| Journey | Check and result |
| --- | --- |
| New customer | Created a synthetic account through the web UI and verified a phone with a development OTP. Opened sign-out and pressed Escape. Checked the deletion acknowledgement, typed DELETE and cancelled the final prompt. Integration case 16 also tests actual deletion on test records and rejection with active work. |
| Discovery | Delayed the shops response by 750 ms and checked the loading status. Switched to Hindi and exercised an injected sold-out response with ordering unavailable. Component tests cover paused stock, retry and a bell independent of the shop link. |
| Price and timing | Browsed a shop, selected an item and checked the basket and checkout. ₹150 food plus ₹8 fee came to ₹158. Quantity tests with an exclusive-tax fixture show ₹300 plus ₹15 and ₹2.70 tax, or ₹317.70. The unchanged reservation can open payment. A changed total, fee or window requires review in Orders. Disjoint windows block submission. No pricing rule changed. |
| Payment failure | Declined a simulated payment, retried on the same hold and reached a confirmed pickup ticket. Web unit tests also cover an SDK load failure and non-confirmed verification responses. |
| Counter and dispute | Staff entered the six-character pickup code. Inspect and collect returned 200, then repeat inspection returned 409. The customer reported missing food from Past orders (201). An admin approved a full refund (200). Customer order data showed REFUNDED and 15,800 of 15,800 paise returned. |
| Closed shop and no-show | Started with a seeded missed pickup with an open STORE_CLOSED dispute. Admin approval returned 200. Refreshed customer history showed REFUNDED and 18,900 of 18,900 paise returned. Integration cases 11, 12 and 14 cover ordinary missed pickup settlement, payout accounting, freezing and dispute adjustments. |

## Merchant, staff and admin

- The owner opened Past Slots, used Relist, selected tomorrow at 20:45 IST for 45 minutes and published. MySQL showed an ACTIVE ₹140 listing with those times. Failed source loads offer retry or a way back. The owner chose 15 minutes to 12 hours in 15-minute steps. Shared validation is in packages/shared/src/schemas.ts around line 540. Case 19 uses one-hour fixtures and checks HTTP 409 on shifting a confirmed window, preservation of the booked snapshot and archive restrictions. The API lock is in apps/api/src/modules/catalog/catalog.service.ts around line 1104.
- The public shop shows the approved profile. Case 20 posts a name and cover change, checks the previous public name before review, then verifies the approved name and cover in discovery. It also checks the fee fields and price filter on both shop and item results. The merchant overview in OverviewAnalyticsPage.tsx has no sustainability counters. The customer's separate Impact page remains.
- The owner walkthrough included inventory, editor, team creation, profile, verification, no-shows, payouts and security. Staff opened scanner, listings and security. Admin navigation included orders/refunds, disputes, payouts, finance, merchant checks, profile requests, listing moderation, users, food safety, support, jobs, audit and settings. Financial and profile mutations beyond the refund walks were checked through integration tests. No bank transfers were sent.
- The sampled screens at 360 CSS pixels had no document-level horizontal overflow. Checked desktop and narrow navigation, account security, help, orders and the buying path. This does not establish every control fits, especially with text enlargement. Keyboard tests check Tab containment and focus return on shared confirmations and short reason dialogs.

## Interaction choices and limits

- Web task pages replace the current work area in place, so parent state survives. They do not each have a new URL. Recovery, OTP and password entry, dispute reporting and review, merchant verification, branch and staff creation use page layouts. Expo uses full-screen presentations for longer forms. Short confirmations, reasons, navigation and filters can still use dialogs.
- Expo now opens shops before their catalogues. It retains its existing single-listing quantity and price review before reservation, then the order and hosted payment flow. Web supports multiple items from one shop. React component tests use native UI stand-ins. Both Expo bundles exported. No physical device, screen-reader, camera scan or live provider test was run.
- Hindi checks include basket actions, inactive stock, sign-out and deletion, OTP, pickup instructions, fee and policy copy. Every English mobile dictionary key has a Hindi value. Hard-coded English remains in parts of product details, account settings, help, terms and partner tools. Admin remains English. This is not a full translation or legal review.
- Implementation references were [Expo Router navigation](https://docs.expo.dev/router/basics/navigation/) for push and replace and [Razorpay Standard Checkout](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/) for the script and payment callbacks. The owner's previous Razorpay trial is separate from the local checks here.
