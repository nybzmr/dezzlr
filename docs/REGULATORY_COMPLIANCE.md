# Regulatory & Operational Compliance Readiness (India / Lakhimpur Launch)

> [!IMPORTANT]
> Software controls implemented in this repository **support** regulatory readiness but **do not substitute for qualified legal counsel, Chartered Accountant tax opinions, statutory registrations, or corporate appointments**. The legal items listed below as **Pending Sign-Off** MUST be completed before public launch.

## 1. Food Safety & FSSAI Requirements (incl. FSSAI Order Dated 18 March 2026)

### Implemented Technical Controls
- Every merchant stores mandatory `fssai_license_no`, `fssai_status` (`PENDING`, `VERIFIED`, `EXPIRED`, `SUSPENDED`), `fssai_valid_until`, and `contact_phone`.
- Listing publication (`CatalogService`) enforces `verification_status = 'VERIFIED'`, `fssai_status = 'VERIFIED'`, and unexpired `fssai_valid_until >= CURDATE()`. Discovery (`DiscoveryService`) automatically hides expired FSSAI listings.
- Every food listing captures mandatory `prepared_at`, `best_before`, `pickup_start`, `pickup_end`, `allergens_json`, `dietary_tags_json`, `storage_instructions`, `collection_instructions`, and optional `batch_code`, with an immutable snapshot frozen into `order_items.food_safety_snapshot_json`.
- Merchant KYC files upload privately (`POST /merchant/documents/upload`) with magic-byte verification (`application/pdf`, JPEG, PNG, WEBP) and admin review.
- Consumers and merchants can flag unsafe batches (`POST /incidents` or `POST /merchant/orders/:id/cancel` with `unsafeFood=true`), halting collection, blocking the listing (`MODERATED_BLOCKED`), logging `food_safety_incidents`, and refunding reservation fees.

### Mandatory Legal / Operational Sign-Offs Pending
- Confirm Dezzlr's own **FSSAI E-Commerce FBO registration** vs Pure Marketplace/Discovery classification with food-law counsel under applicable **FSSAI orders (including 18 March 2026 directions on shelf-life, batch traceability, and e-commerce food display)**.
- Define periodic administrative re-verification workflows when a merchant's FSSAI license nears expiry.

## 2. Consumer Protection (E-Commerce) Rules, 2020 & Amendment Rules, 2026 (Effective 1 Jan 2027)

### Implemented Technical Controls
- Transparent price split across API, Customer Mobile App, and Web Checkout: online reservation fee (`Pay now`) is visually and contractually separated from food price payable directly to the merchant (`Pay at pickup`), alongside clear cancellation refund cutoffs and no-show disclosures.
- Merchant identity (`businessName`), `fssaiLicenseNo`, and store contact info appear on customer order tickets.
- Configurable Grievance Officer contact fields exist in `platform_settings` (`grievance_officer_name`, `grievance_officer_email`, `grievance_officer_phone`) and are surfaced publicly via `GET /config/public`.
- Persistent support ticketing (`support_tickets`) records timestamps (`created_at`, `updated_at`) to audit adherence to SLA targets (e.g., 48-hour acknowledgement / 1-month resolution).

### Mandatory Legal / Operational Sign-Offs Pending
- Appoint an India-resident **Grievance Officer** and **Nodal Contact Person** with real company email/phone and update `platform_settings` via `PATCH /admin/settings`.
- Publish lawyer-drafted **Terms of Service**, **Cancellation & Refund Policy**, and **Partner Merchant Agreement** clarifying direct merchant food supply vs Dezzlr booking service.

## 3. GST & Indirect Tax Compliance

### Implemented Technical Controls
- Integer-paise fee engine supports independent tax tracking (`reservation_fee_paise` vs `reservation_fee_tax_paise`) and fee-only receipt numbers (`DZ-FEE-...`).
- Tax calculation defaults safely to `tax_mode = 'UNCONFIGURED_PENDING_CA_REVIEW'` (`tax_rate_bps = 0`) rather than assuming an unverified GST slab.

### Mandatory CA / Tax Sign-Off Pending
- Obtain formal written Chartered Accountant sign-off covering:
  1. Applicable GST rate and SAC code for Dezzlr's reservation fee (e.g., 18% GST applicability under GST registration thresholds).
  2. Confirmation that Section 9(5) / Section 52 TCS rules on restaurant food value do not apply when Dezzlr does not collect or settle consideration for the food supply — or operational adjustments if any tax authority interpretation requires otherwise.
  3. Compliant e-invoicing / tax invoice template once `GST_EXCLUSIVE` is enabled in Admin Settings.

## 4. Digital Personal Data Protection (DPDP) Act & Information Security

### Implemented Technical Controls
- Password hashing via per-user salted `scrypt`; web access tokens stored in memory with `HttpOnly` refresh cookies; mobile tokens stored via `expo-secure-store`.
- KYC documents saved outside static web roots (`chmod 0600`) with strict owner/admin RBAC (`404` on cross-tenant downloads).
- Role-based audit logs (`audit_logs`) tracking verification, moderation, fee settings changes, refunds, and QR collections.

### Mandatory Legal / Operational Sign-Off Pending
- Publish explicit DPDP-compliant **Privacy Notice** covering phone OTP, precise location usage, push tokens, grievance rights, and automated data deletion/anonymization retention schedules.
- Execute Data Processing Agreements (DPAs) with cloud host, MySQL backup storage, Razorpay, Expo Push, and SMS gateway vendors.
