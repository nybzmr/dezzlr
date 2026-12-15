import { ArrowLeft, FileText, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuthCart } from '../context/AuthCartContext';

function PolicyShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  const { publicConfig } = useAuthCart();

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 pt-4 md:px-0 md:pt-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          to="/account"
          className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0B5D3B] hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Account
        </Link>
        <div className="flex gap-3 text-xs font-bold">
          <Link to="/legal/privacy" className="text-stone-600 hover:text-[#0B5D3B]">
            Privacy
          </Link>
          <Link to="/legal/terms" className="text-stone-600 hover:text-[#0B5D3B]">
            Terms
          </Link>
          <Link to="/legal/refunds" className="text-stone-600 hover:text-[#0B5D3B]">
            Cancellation & Refunds
          </Link>
        </div>
      </div>

      <article className="space-y-6 rounded-3xl border border-[#E6DFD1] bg-white p-6 sm:p-8">
        <header className="border-b border-[#EFEAE0] pb-5">
          <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[#0B5D3B]">
            <FileText className="h-4 w-4" /> Dezzlr Marketplace Policy
          </div>
          <h1 className="mt-2 text-2xl font-extrabold tracking-tight text-[#18221D] sm:text-3xl">
            {title}
          </h1>
          <p className="mt-1 text-sm text-stone-600">{subtitle}</p>
        </header>

        <div className="space-y-6 text-sm leading-relaxed text-[#2D3832]">
          {children}
        </div>

        {publicConfig?.grievanceOfficer && (
          <footer className="rounded-2xl border border-[#E6DFD1] bg-[#FAF7F2] p-4 text-xs text-stone-700">
            <div className="flex items-center gap-1.5 font-extrabold text-[#18221D]">
              <ShieldCheck className="h-4 w-4 text-[#0B5D3B]" />
              Grievance & Support Contact
            </div>
            <p className="mt-1">
              {publicConfig.grievanceOfficer.name} ·{' '}
              {publicConfig.grievanceOfficer.email} ·{' '}
              {publicConfig.grievanceOfficer.phone}
            </p>
          </footer>
        )}
      </article>
    </div>
  );
}

export function PrivacyPolicyPage() {
  return (
    <PolicyShell
      title="Privacy Policy"
      subtitle="How Dezzlr collects, uses, and protects your account and pickup order data."
    >
      <section className="space-y-2">
        <h2 className="text-base font-extrabold text-[#18221D]">
          1. Information We Collect
        </h2>
        <p>
          We collect information you provide directly when creating an account or booking a surplus food pickup, including your name, email address, verified mobile number, dietary preferences, saved pickup location or coordinates, and customer support inquiries.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-extrabold text-[#18221D]">
          2. How Your Data Is Used
        </h2>
        <p>
          Your information is used strictly to show nearby verified stores, verify your pickup QR code and mobile identity, process online payments and refunds, send order updates or store availability alerts (when opted in), and maintain food-safety traceability.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-extrabold text-[#18221D]">
          3. What Stores Can See
        </h2>
        <p>
          Partner stores only receive your first name and order reservation details needed to prepare and hand over your order during collection. Stores do not have access to your payment card details or personal login credentials.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-extrabold text-[#18221D]">
          4. Account Deletion & Financial Record Retention
        </h2>
        <p>
          You may permanently delete and anonymize your personal account from the Account Deletion page once active orders settle. Anonymized financial ledgers, invoices, refund references, and dispute records are retained as required by applicable tax and payment laws.
        </p>
      </section>
    </PolicyShell>
  );
}

export function TermsConditionsPage() {
  return (
    <PolicyShell
      title="Terms and Conditions"
      subtitle="Marketplace usage rules for customer reservations, partner stores, and in-store collection."
    >
      <section className="space-y-2">
        <h2 className="text-base font-extrabold text-[#18221D]">
          1. Marketplace Role
        </h2>
        <p>
          Dezzlr operates an online marketplace connecting customers with FSSAI-verified bakeries, cafes, restaurants, and food stores offering itemized surplus food during scheduled pickup slots.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-extrabold text-[#18221D]">
          2. Pricing & Online Payment
        </h2>
        <p>
          Customers pay the listed food price together with any applicable platform fee and taxes online at checkout. Once confirmed, stores cannot request extra payment at the pickup counter for items covered by your receipt.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-extrabold text-[#18221D]">
          3. Confirmed Pickup Slot & Collection
        </h2>
        <p>
          Each confirmed reservation guarantees the exact product name, itemized food price, and confirmed 1-hour pickup window shown on your ticket. Present your QR ticket or 6-character code within the pickup slot at the store counter.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-extrabold text-[#18221D]">
          4. Food Safety & Allergens
        </h2>
        <p>
          Partners declare Veg, Contains Egg, Non-Veg classification, known allergens, and storage advice on every item. If you have severe allergies, review declared ingredients carefully or check directly with the store counter prior to collection.
        </p>
      </section>
    </PolicyShell>
  );
}

export function RefundPolicyPage() {
  const { publicConfig } = useAuthCart();
  const policies = publicConfig?.policies;

  return (
    <PolicyShell
      title="Cancellation and Refund Policy"
      subtitle="Transparent rules governing customer cancellations, missed pickups, store cancellations, and disputes."
    >
      <section className="space-y-2">
        <h2 className="text-base font-extrabold text-[#18221D]">
          1. Customer Cancellations
        </h2>
        <p>
          {policies?.cancellationPolicyText ??
            'Cancel at least 30 minutes before pickup start for a full refund (food + platform fee). Later cancellations go to the seller-decision flow. Merchant cancellations or food-safety blocks always receive a full refund including the platform fee.'}
        </p>
        {policies && (
          <p className="text-xs text-stone-600">
            Standard early-cancellation cutoff: {policies.cancellationRefundCutoffMinutes} minutes before pickup window start.
          </p>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-extrabold text-[#18221D]">
          2. Missed Pickups (No-Shows)
        </h2>
        <p>
          {policies?.noShowPolicyText ??
            'If you do not collect within the pickup window, the merchant has 12 hours to mark the order resold (food amount refunded; platform fee kept) or unsold (merchant keeps the food amount). If no decision is made in time, the food amount is refunded automatically.'}
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-extrabold text-[#18221D]">
          3. Store Cancellations & Food-Safety Holds
        </h2>
        <p>
          If a store cancels your reservation or halts distribution due to a freshness or food-safety issue, 100% of your payment (food price + platform fee) is refunded automatically.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-extrabold text-[#18221D]">
          4. Order Disputes
        </h2>
        <p>
          If a store was closed during your confirmed slot, you arrived on time and were unable to collect, or received an incorrect order, you may raise a dispute from your Orders page within the dispute window for admin review.
        </p>
      </section>
    </PolicyShell>
  );
}
