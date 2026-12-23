import { CANCELLATION_POLICY, MISSED_PICKUP_POLICY, PAYMENT_EXCEPTIONS } from '@dezzlr/shared';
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

        <p className="text-sm font-bold">Pilot draft · Lawyer review pending</p>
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
          Your information is used strictly to show nearby verified stores, verify your pickup QR code and mobile identity, process online payments and refunds, provide order and security messages in your inbox, deliver optional push and store alerts when enabled, and maintain food-safety traceability.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-extrabold text-[#18221D]">
          3. What Stores Can See
        </h2>
        <p>
          The collection screen shows your first name and order details. Reviews, reports and disputes can also include information you submit. Stores do not have access to your payment card details or personal login credentials.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-extrabold text-[#18221D]">
          4. Account Deletion & Financial Record Retention
        </h2>
        <p>
          Account deletion is available once active orders and disputes close. It removes profile contacts, devices, preferences and inbox messages and ends access. Internal IDs, consent history, transaction and case records remain linkable. Backups, service providers and unresolved reports can retain personal data. Contact support to request review.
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
          Dezzlr operates an online marketplace connecting customers with participating bakeries, cafes, restaurants, and food stores offering itemized surplus food during scheduled pickup slots.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-extrabold text-[#18221D]">
          2. Pricing & Online Payment
        </h2>
        <p>
          Customers pay the listed food price together with any applicable platform fee and taxes online at checkout. Once confirmed, stores cannot request extra payment at the pickup counter for items covered by your receipt.
        </p>
        <p>{CANCELLATION_POLICY}</p>
        <p>{MISSED_PICKUP_POLICY}</p>
        <p>{PAYMENT_EXCEPTIONS}</p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-extrabold text-[#18221D]">
          3. Confirmed Pickup Slot & Collection
        </h2>
        <p>
          The ticket records the item, price and confirmed pickup window. Present your QR ticket or pickup code within the pickup slot at the store counter.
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
          {CANCELLATION_POLICY}
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-extrabold text-[#18221D]">
          2. Missed Pickups (No-Shows)
        </h2>
        <p>
          {MISSED_PICKUP_POLICY}
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-extrabold text-[#18221D]">
          3. Store Cancellations & Food-Safety Holds
        </h2>
        <p>
          If a store cancels your reservation or halts distribution due to a freshness or food-safety issue, the system requests a full refund including fees and applicable tax. Check Orders and contact support if it remains pending or fails.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-extrabold text-[#18221D]">
          4. Order Disputes
        </h2>
        <p>
          Report a closed store or an unsuccessful pickup within 24 hours of the missed pickup. Report wrong or unsafe food within 24 hours of collection. Open the order and select the dispute option. If the dispute is decided in your favour, we refund the full payment including the platform fee.
        </p>
        <p>{PAYMENT_EXCEPTIONS}</p>
      </section>
    </PolicyShell>
  );
}
