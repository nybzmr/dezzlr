# Dezzlr · First paid evening

**HOLD until [release gates](review/FINDINGS.md#phase-9-open-register) close.** Print one copy per shift. Times are IST relative to pickup.

Date ______  Release ______  Prior release ______  Recovery snapshot ______

Lead / phone ______  Backup ______  Support ______  Finance reviewer ______

### T−60 min · Lead and backup

- [ ] Confirm signed release, merchant approvals, gateway arrangement, live account identity, on-call coverage and tested admission stop. Freeze changes.
- [ ] From the confirmed release directory with protected environment loaded, run `docker compose ps` and `node deploy/watch.mjs check`. Require healthy API and DB, running web and zero alerts. Check public HTTPS and `/api/v1/config/public` on customer, merchant, admin and API hosts.
- [ ] Confirm fresh off-host full snapshot, continuous binlogs, keys, external alerts and rollback images. Check SMS usage, grievance phone and inbox.

### T−30 min · Shop leads

- [ ] Call three counters. Confirm verified staff, stock, batch, storage, safe times, fees, no extra payment and emergency stop. Close any unready shop.
- [ ] Check invite-only, 30,000 paise including fees, three active locations and 15 reservations across all shops. Open one counter first. Observe the first paid confirmation before admitting the next shop.

### During service · Every 15 minutes

- [ ] Check holds, captures, webhooks, refunds, jobs, stock and complaints. Inspect the customer's ticket online, match order and items, confirm handover once. Never accept a payment screenshot.
- [ ] At 150 SMS requests stop invitations. Stop immediately for any safety, data, money, cap, backup or handover failure. Apply [pause thresholds](PILOT.md#pause-and-rollback) for outages.

### Stop or close · Lead owns the decision

- [ ] Halt affected handovers. Save Pause new reservations, verify denial everywhere, block unsafe listings, preserve safe callbacks, freeze transfers and record time and IDs. Trace affected buyers, contact shops, support customers and track refunds individually.
- [ ] For regression use [rollback](OPERATIONS.md#release-and-rollback) with compatible schema only. Otherwise fence writes and recover separately. Never erase volumes.
- [ ] After grace reconcile stock, gateway, ledger, disputes and bank references. Carry pending items forward. Require two signatures before reopening.

Incident / next update ______  Lead ______  Reviewer ______
