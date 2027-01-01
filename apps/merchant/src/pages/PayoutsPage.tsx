import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Banknote,
  Calendar,
  CheckCircle2,
  Clock,
  HelpCircle,
  Info,
  Landmark,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import {
  formatIstDate,
  formatIstDateTime,
  formatMaskedPayoutDestination,
  formatOrderStatusLabel,
  formatPayableKindLabel,
  formatPayableStatusLabel,
  formatSettlementOutcomeLabel,
  formatSignedInr,
  PAYABLE_FILTER_OPTIONS,
} from '@dezzlr/shared';
import { AsyncButton, useToast } from '@dezzlr/shared-ui';
import { ApiError, apiFetch } from '../lib/api';
import { useMerchantI18n } from '../lib/i18n';

interface PayoutAccountResponse {
  configured: boolean;
  verified: boolean;
  verifiedAt: string | null;
  account: {
    id: string;
    accountHolderName: string;
    method: 'UPI' | 'BANK';
    upiVpa: string | null;
    bankIfsc: string | null;
    bankAccountLast4: string | null;
  } | null;
}

interface MerchantPayoutsResponse {
  merchantId: string;
  accountConfigured: boolean;
  accountVerified: boolean;
  accountVerifiedAt?: string | null;
  accountHolderName?: string | null;
  payoutMethod?: 'UPI' | 'BANK' | null;
  accountMaskedDestination?: string | null;
  holdHours?: number;
  payoutScheduleMode?: string;
  totals: {
    pendingHoldPaise: number;
    eligiblePaise: number;
    heldDisputePaise: number;
    inFlightPaise: number;
    paidPaise: number;
  };
  lines: Array<{
    payableId: string;
    orderId: string;
    kind: string;
    orderNumber: string;
    orderStatus: string;
    settlementOutcome: string | null;
    amountPaise: number;
    status: string;
    eligibleAt: string;
    batchId: string | null;
    utr: string | null;
    paidAt: string | null;
    createdAt: string;
  }>;
}

export function PayoutsPage({ isOwner }: { isOwner: boolean }) {
  const { t } = useMerchantI18n();
  const toast = useToast();
  const [accountInfo, setAccountInfo] = useState<PayoutAccountResponse | null>(null);
  const [payouts, setPayouts] = useState<MerchantPayoutsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const [method, setMethod] = useState<'UPI' | 'BANK'>('UPI');
  const [holderName, setHolderName] = useState('');
  const [upiVpa, setUpiVpa] = useState('');
  const [bankAccountNumber, setBankAccountNumber] = useState('');
  const [bankIfsc, setBankIfsc] = useState('');
  const [saving, setSaving] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [showLifecycleGuide, setShowLifecycleGuide] = useState(false);
  const [showStatusGuide, setShowStatusGuide] = useState(false);
  const [showAccountForm, setShowAccountForm] = useState(false);
  const accountSectionRef = useRef<HTMLDivElement | null>(null);
  const accountInitializedRef = useRef(false);

  const requestNumber = useRef(0);
  const loadData = useCallback(async () => {
    const request = ++requestNumber.current;
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.set('status', statusFilter);
      if (searchQuery.trim()) params.set('q', searchQuery.trim());
      if (fromDate) params.set('fromDate', fromDate);
      if (toDate) params.set('toDate', toDate);
      const qs = params.toString() ? `?${params.toString()}` : '';

      const [payoutRes, acctRes] = await Promise.all([
        apiFetch<MerchantPayoutsResponse>(`/merchant/payouts${qs}`),
        isOwner
          ? apiFetch<PayoutAccountResponse>('/merchant/payout-account')
          : Promise.resolve(null),
      ]);
      if (request !== requestNumber.current) return;
      setPayouts(payoutRes);
      if (acctRes) {
        setAccountInfo(acctRes);
        if (!accountInitializedRef.current) {
          accountInitializedRef.current = true;
          if (!acctRes.configured || !acctRes.verified) {
            setShowAccountForm(true);
          }
          if (acctRes.account) {
            setMethod(acctRes.account.method);
            setHolderName(acctRes.account.accountHolderName);
            if (acctRes.account.upiVpa) setUpiVpa(acctRes.account.upiVpa);
            if (acctRes.account.bankIfsc) setBankIfsc(acctRes.account.bankIfsc);
          }
        }
      }
    } catch (err) {
      if (request !== requestNumber.current) return;
      setPayouts(null);
      setError(err instanceof ApiError ? err.message : 'Unable to load payout details.');
    } finally {
      if (request === requestNumber.current) setLoading(false);
    }
  }, [isOwner, statusFilter, searchQuery, fromDate, toDate]);

  useEffect(() => {
    const timer = window.setTimeout(
      () => {
        void loadData();
      },
      searchQuery.trim() ? 250 : 0,
    );
    return () => window.clearTimeout(timer);
  }, [loadData, searchQuery]);

  const jumpToDestinationEditor = () => {
    setShowAccountForm(true);
    window.setTimeout(() => {
      accountSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  };

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setError('');
    setMessage('');

    const cleanHolder = holderName.trim();
    const cleanUpi = upiVpa.trim();
    const cleanAcct = bankAccountNumber.trim();
    const cleanIfsc = bankIfsc.trim().toUpperCase();

    if (cleanHolder.length < 2) {
      const text = 'Account holder name must be at least 2 characters.';
      setError(text);
      toast.error(text);
      return;
    }
    if (method === 'UPI') {
      if (!/^[^@\s]+@[a-zA-Z0-9.\-_]{2,}$/.test(cleanUpi)) {
        const text = 'Enter a valid UPI ID (e.g. bakery@hdfcbank).';
        setError(text);
        toast.error(text);
        return;
      }
    } else {
      if (!/^\d{6,24}$/.test(cleanAcct)) {
        const text = 'Bank account number must be 6 to 24 digits.';
        setError(text);
        toast.error(text);
        return;
      }
      if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(cleanIfsc)) {
        const text = 'Enter a valid 11-character IFSC code (e.g. HDFC0001234).';
        setError(text);
        toast.error(text);
        return;
      }
    }

    setSaving(true);
    try {
      const payload =
        method === 'UPI'
          ? { accountHolderName: cleanHolder, upiVpa: cleanUpi }
          : {
              accountHolderName: cleanHolder,
              bankAccountNumber: cleanAcct,
              bankIfsc: cleanIfsc,
            };
      const updated = await apiFetch<PayoutAccountResponse>('/merchant/payout-account', {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      setAccountInfo(updated);
      setBankAccountNumber('');
      setShowAccountForm(false);
      setMessage(t('payoutAccountSavedMsg'));
      toast.success('Payout destination saved.');
      await loadData();
    } catch (err) {
      const text = err instanceof ApiError ? err.message : 'Could not save payout account.';
      setError(text);
      toast.error(text);
    } finally {
      setSaving(false);
    }
  };

  const verified = accountInfo?.verified ?? payouts?.accountVerified ?? false;
  const configured = accountInfo?.configured ?? payouts?.accountConfigured ?? false;
  const holdHours = payouts?.holdHours ?? 24;

  const destinationSummary = accountInfo?.account
    ? `${accountInfo.account.accountHolderName} · ${formatMaskedPayoutDestination(accountInfo.account)}`
    : payouts?.accountMaskedDestination
      ? `${payouts.accountHolderName ?? 'Store account'} · ${payouts.accountMaskedDestination}`
      : null;

  const shortDestinationTag = accountInfo?.account
    ? formatMaskedPayoutDestination(accountInfo.account)
    : payouts?.accountMaskedDestination ?? null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-[#18221D]">
            {t('payoutsTitle')}
          </h1>
          <p className="text-xs text-stone-600">{t('payoutsSubtitle')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {configured && (
            <button
              type="button"
              onClick={isOwner ? jumpToDestinationEditor : undefined}
              disabled={!isOwner}
              title={destinationSummary ?? 'Payout destination'}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                verified
                  ? 'border-[#CBE2D2] bg-[#EFF7F1] text-[#0B5D3B] hover:bg-[#E3F2EA]'
                  : 'border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100'
              } disabled:cursor-default`}
            >
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              <span>
                {verified ? 'Verified' : t('statusPendingVerify')}
                {shortDestinationTag ? ` · ${shortDestinationTag}` : ''}
              </span>
              {isOwner && (
                <span className="text-[11px] font-semibold underline decoration-current/50 underline-offset-2">
                  Manage
                </span>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowLifecycleGuide((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-1.5 text-xs font-bold text-[#0B5D3B] hover:bg-[#E3F2EA]"
          >
            <Info className="h-3.5 w-3.5" />
            {showLifecycleGuide ? 'Hide payout guide' : 'How payouts work'}
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadData()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#D8D0C2] bg-white px-3 py-1.5 text-xs font-bold text-[#18221D] hover:bg-stone-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            {loading ? 'Refreshing...' : t('refresh')}
          </button>
        </div>
      </div>

      {showLifecycleGuide && (
        <div className="rounded-2xl border border-[#E4DDD0] bg-white p-5">
          <div className="flex items-start gap-2.5">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#0B5D3B]" />
            <div className="min-w-0 flex-1 space-y-3">
              <div>
                <h2 className="text-sm font-extrabold text-[#18221D]">
                  How Your Order Payouts Work
                </h2>
                <p className="mt-0.5 text-xs text-stone-600">
                  Verifying your UPI ID or bank account confirms where funds will be sent — it does not send money automatically. Every collected or forfeited order moves through the five steps below:
                </p>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-5">
                {[
                  ['1. Collected Order', 'Customer pays online. Food portion enters your payout ledger.'],
                  ['2. Hold Period', `Held for ${holdHours} hours to allow customer issue reports or disputes.`],
                  ['3. Eligible for Payout', 'Automatically released after hold expires with no open disputes.'],
                  ['4. Processing Batch', 'Finance reviews eligible balances and queues a bank or UPI transfer.'],
                  ['5. Paid (UTR Recorded)', 'Funds transferred to your verified account and UTR appears below.'],
                ].map(([stepTitle, stepDesc]) => (
                  <div
                    key={stepTitle}
                    className="rounded-xl border border-[#E4DDD0] bg-[#FAF7F2] p-3"
                  >
                    <div className="text-xs font-extrabold text-[#0B5D3B]">{stepTitle}</div>
                    <p className="mt-1 text-[11px] leading-relaxed text-stone-600">
                      {stepDesc}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {message && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-900">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-[#0B5D3B]" />
          <span>{message}</span>
        </div>
      )}
      {error && (
        <div role="alert" className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-800">
          <XCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Totals Summary */}
      {payouts && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border border-[#E4DDD0] bg-white p-3.5">
            <div className="flex items-center justify-between text-xs font-semibold text-stone-500">
              <span>{t('totalOnHold')}</span>
              <Clock className="h-4 w-4 text-amber-600" />
            </div>
            <div className="mt-1 text-xl font-extrabold text-[#18221D]">
              {formatSignedInr(payouts.totals.pendingHoldPaise)}
            </div>
            <div className="mt-0.5 text-[11px] text-stone-500">
              Releases after {holdHours}h hold window
            </div>
            {payouts.totals.heldDisputePaise !== 0 && (
              <div className="mt-0.5 text-[11px] font-semibold text-red-700">
                {t('heldInDisputeNote')}:{' '}
                {formatSignedInr(payouts.totals.heldDisputePaise)}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3.5">
            <div className="flex items-center justify-between text-xs font-semibold text-[#0B5D3B]">
              <span>{t('totalEligible')}</span>
              <Banknote className="h-4 w-4 text-[#0B5D3B]" />
            </div>
            <div className="mt-1 text-xl font-extrabold text-[#0B5D3B]">
              {formatSignedInr(payouts.totals.eligiblePaise)}
            </div>
            <div className="mt-0.5 text-[11px] text-emerald-900">
              {verified
                ? 'Ready for next admin payout batch'
                : 'Awaiting verified payout account'}
            </div>
          </div>

          <div className="rounded-2xl border border-[#E4DDD0] bg-white p-3.5">
            <div className="flex items-center justify-between text-xs font-semibold text-stone-500">
              <span>{t('totalInTransit')}</span>
              <Landmark className="h-4 w-4 text-sky-700" />
            </div>
            <div className="mt-1 text-xl font-extrabold text-[#18221D]">
              {formatSignedInr(payouts.totals.inFlightPaise)}
            </div>
            <div className="mt-0.5 text-[11px] text-stone-500">
              In payout batch awaiting bank transfer
            </div>
          </div>

          <div className="rounded-2xl border border-[#E4DDD0] bg-white p-3.5">
            <div className="flex items-center justify-between text-xs font-semibold text-stone-500">
              <span>{t('totalPaid')}</span>
              <ShieldCheck className="h-4 w-4 text-[#0B5D3B]" />
            </div>
            <div className="mt-1 text-xl font-extrabold text-[#18221D]">
              {formatSignedInr(payouts.totals.paidPaise)}
            </div>
            <div className="mt-0.5 text-[11px] text-stone-500">
              Transferred & confirmed with UTR
            </div>
          </div>
        </div>
      )}

      {/* Urgent CTA only when destination account has not been configured yet */}
      {!configured && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-950">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-amber-700" />
            <span className="font-semibold">
              Add a UPI ID or bank account below so finance can batch eligible payouts.
            </span>
          </div>
          {isOwner && (
            <button
              type="button"
              onClick={jumpToDestinationEditor}
              className="rounded-xl border border-amber-300 bg-white px-3 py-1 text-[11px] font-bold text-amber-950 hover:bg-amber-100"
            >
              Configure destination
            </button>
          )}
        </div>
      )}

      {/* Per-Order Payout Lines (Primary Operational Section) */}
      <div className="rounded-2xl border border-[#E4DDD0] bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div>
              <h2 className="text-base font-extrabold text-[#18221D]">
                {t('payoutLinesHeading')}
              </h2>
              <p className="text-xs text-stone-500">
                Individual order amounts, release schedule, current stage, and bank UTR references.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowStatusGuide((prev) => !prev)}
              className="inline-flex items-center gap-1 rounded-full border border-[#D8D0C2] bg-[#FAF7F2] px-2.5 py-1 text-[11px] font-bold text-[#0B5D3B] hover:bg-[#E3F2EA]"
            >
              <HelpCircle className="h-3 w-3" />
              Status guide
            </button>
            {(statusFilter || searchQuery || fromDate || toDate) && (
              <button
                type="button"
                onClick={() => {
                  setStatusFilter('');
                  setSearchQuery('');
                  setFromDate('');
                  setToDate('');
                }}
                className="inline-flex items-center gap-1 rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-2.5 py-1 text-xs font-semibold text-stone-700 hover:bg-stone-100"
              >
                <X className="h-3.5 w-3.5" /> Clear
              </button>
            )}
          </div>
        </div>

        {showStatusGuide && (
          <div className="mt-3 grid gap-2 rounded-2xl border border-[#E4DDD0] bg-[#FAF7F2] p-3 text-[11px] sm:grid-cols-2">
            {PAYABLE_FILTER_OPTIONS.map((opt) => (
              <div key={opt.value}>
                <span className="font-extrabold text-[#18221D]">{opt.label}: </span>
                <span className="text-stone-600">{opt.description}</span>
              </div>
            ))}
          </div>
        )}

        {/* Search, Status, and IST Date Range Filters */}
        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-12">
          <div className="relative sm:col-span-5">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search order ID or UTR reference..."
              aria-label="Search order ID or UTR reference"
              className="w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] py-1.5 pr-3 pl-8 text-xs text-[#18221D] placeholder:text-stone-400 focus:border-[#0B5D3B] focus:bg-white focus:outline-none"
            />
          </div>
          <div className="sm:col-span-3">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter payout lines by status"
              className="w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-1.5 text-xs font-semibold text-[#18221D]"
            >
              <option value="">{t('allStatuses')}</option>
              {PAYABLE_FILTER_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-1.5 sm:col-span-4">
            <Calendar className="h-3.5 w-3.5 shrink-0 text-stone-400" />
            <input
              type="date"
              value={fromDate}
              max={toDate || undefined}
              onChange={(e) => setFromDate(e.target.value)}
              aria-label="From payout line date (IST)"
              title="From payout line date (IST)"
              className="min-w-0 flex-1 rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-2 py-1.5 text-[11px] font-medium text-[#18221D]"
            />
            <span className="text-[11px] text-stone-400">–</span>
            <input
              type="date"
              value={toDate}
              min={fromDate || undefined}
              onChange={(e) => setToDate(e.target.value)}
              aria-label="To payout line date (IST)"
              title="To payout line date (IST)"
              className="min-w-0 flex-1 rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-2 py-1.5 text-[11px] font-medium text-[#18221D]"
            />
          </div>
        </div>

        {loading && !payouts ? (
          <div className="mt-4 h-36 animate-pulse rounded-xl bg-[#FAF7F2]" />
        ) : error && !payouts ? (
          <button type="button" className="rounded-xl p-3 font-bold text-emerald-900" onClick={() => void loadData()}>
            Retry loading payouts
          </button>
        ) : !payouts || payouts.lines.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-[#D8D0C2] bg-[#FAF7F2] p-8 text-center text-xs text-stone-600">
            {statusFilter || searchQuery || fromDate || toDate
              ? 'No payout lines matched your search or filters.'
              : t('noPayoutLines')}
          </div>
        ) : (
          <>
            {/* Mobile Cards */}
            <div className="mt-4 space-y-3 md:hidden">
              {payouts.lines.map((line) => (
                <div
                  key={line.payableId}
                  className="space-y-2 rounded-xl border border-[#E4DDD0] bg-[#FAF7F2] p-3.5 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="font-mono font-bold text-[#18221D]">
                        {line.orderNumber}
                      </span>
                      <div className="text-[10px] text-stone-500">
                        {formatIstDateTime(line.createdAt)}
                      </div>
                    </div>
                    <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-bold text-[#0B5D3B]">
                      {formatPayableStatusLabel(line.status)}
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between">
                    <span className="text-stone-600">
                      {formatPayableKindLabel(line.kind)} ·{' '}
                      {line.settlementOutcome
                        ? formatSettlementOutcomeLabel(line.settlementOutcome)
                        : formatOrderStatusLabel(line.orderStatus)}
                    </span>
                    <span
                      className={`text-sm font-extrabold ${
                        line.amountPaise < 0 ? 'text-red-700' : 'text-[#0B5D3B]'
                      }`}
                    >
                      {formatSignedInr(line.amountPaise)}
                    </span>
                  </div>
                  <div className="text-[11px] text-stone-600">
                    <div>Expected release: {formatIstDateTime(line.eligibleAt)}</div>
                    <div>
                      UTR:{' '}
                      {line.utr
                        ? `${line.utr}${line.paidAt ? ` (${formatIstDate(line.paidAt)})` : ''}`
                        : line.status === 'PENDING_HOLD'
                          ? 'In hold window'
                          : line.status === 'ELIGIBLE'
                            ? 'Ready for next batch'
                            : line.status === 'BATCHED'
                              ? 'Batch transfer in progress'
                              : 'Pending'}
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Table */}
            <div className="mt-3 hidden overflow-x-auto md:block">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E4DDD0] text-stone-500">
                  <tr>
                    <th className="py-2 pr-3">{t('colOrder')}</th>
                    <th className="py-2 pr-3">{t('colKind')}</th>
                    <th className="py-2 pr-3">{t('colOutcome')}</th>
                    <th className="py-2 pr-3">{t('colAmount')}</th>
                    <th className="py-2 pr-3">{t('colStatus')}</th>
                    <th className="py-2 pr-3">Release Date</th>
                    <th className="py-2">{t('colUtrPaid')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {payouts.lines.map((line) => (
                    <tr key={line.payableId}>
                      <td className="py-2 pr-3">
                        <div className="font-mono font-semibold text-[#18221D]">
                          {line.orderNumber}
                        </div>
                        <div className="text-[10px] text-stone-500">
                          {formatIstDateTime(line.createdAt)}
                        </div>
                      </td>
                      <td className="py-2 pr-3 text-stone-700">
                        {formatPayableKindLabel(line.kind)}
                      </td>
                      <td className="py-2 pr-3 text-stone-700">
                        {line.settlementOutcome
                          ? formatSettlementOutcomeLabel(line.settlementOutcome)
                          : formatOrderStatusLabel(line.orderStatus)}
                      </td>
                      <td
                        className={`py-2 pr-3 font-extrabold ${
                          line.amountPaise < 0 ? 'text-red-700' : 'text-[#0B5D3B]'
                        }`}
                      >
                        {formatSignedInr(line.amountPaise)}
                      </td>
                      <td className="py-2 pr-3">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                            line.status === 'PAID'
                              ? 'bg-emerald-100 text-[#0B5D3B]'
                              : line.status === 'ELIGIBLE'
                                ? 'bg-emerald-50 text-[#0B5D3B]'
                                : line.status === 'HELD_DISPUTE'
                                  ? 'bg-red-100 text-red-800'
                                  : 'bg-stone-100 text-stone-700'
                          }`}
                        >
                          {formatPayableStatusLabel(line.status)}
                        </span>
                      </td>
                      <td className="py-2 pr-3 text-stone-600">
                        {formatIstDateTime(line.eligibleAt)}
                      </td>
                      <td className="py-2 text-stone-600">
                        {line.utr ? (
                          <span className="font-mono font-semibold text-[#18221D]">
                            {line.utr}
                            {line.paidAt ? ` (${formatIstDate(line.paidAt)})` : ''}
                          </span>
                        ) : line.status === 'BATCHED' ? (
                          'Transfer queued'
                        ) : line.status === 'ELIGIBLE' ? (
                          'Awaiting admin batch'
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Payout Destination Account Section (Secondary, Below Ledger) */}
      <div
        ref={accountSectionRef}
        className="rounded-2xl border border-[#E4DDD0] bg-white p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-extrabold text-[#18221D]">
              {t('payoutAccountHeading')}
            </h2>
            <p className="text-xs text-stone-500">
              Used for manual NEFT/IMPS or UPI settlements once order balances are eligible and batched.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`rounded-full px-3 py-1 text-xs font-extrabold ${
                verified
                  ? 'bg-emerald-100 text-[#0B5D3B]'
                  : configured
                    ? 'bg-amber-100 text-amber-900'
                    : 'bg-stone-200 text-stone-700'
              }`}
            >
              {verified
                ? 'Destination Verified'
                : configured
                  ? t('statusPendingVerify')
                  : t('statusNotConfigured')}
            </span>
            {isOwner && (
              <button
                type="button"
                onClick={() => setShowAccountForm((prev) => !prev)}
                className="rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-1 text-xs font-bold text-[#18221D] hover:bg-stone-100"
              >
                {showAccountForm ? 'Hide form' : configured ? 'Update account' : 'Set up account'}
              </button>
            )}
          </div>
        </div>

        {(accountInfo?.verifiedAt || payouts?.accountVerifiedAt) && (
          <p className="mt-2 text-xs text-[#0B5D3B]">
            {t('verifiedAtPrefix')}:{' '}
            {formatIstDateTime(accountInfo?.verifiedAt ?? payouts?.accountVerifiedAt ?? '')}
          </p>
        )}

        {destinationSummary && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E4DDD0] bg-[#FAF7F2] p-3 text-xs text-[#18221D]">
            <div>
              <strong>{t('currentAccountLabel')}:</strong> {destinationSummary}
            </div>
            {verified && (
              <span className="text-[11px] font-semibold text-stone-600">
                Ready to receive scheduled payouts
              </span>
            )}
          </div>
        )}

        {!configured && (
          <div className="mt-3 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>
              Add a UPI ID or bank account below so the finance team can include eligible balances in a payout batch.
            </span>
          </div>
        )}

        {!isOwner ? (
          <p className="mt-3 rounded-xl bg-[#FAF7F2] p-3 text-xs text-stone-600">
            {t('managerReadOnlyNotice')}
          </p>
        ) : showAccountForm ? (
          <form noValidate onSubmit={handleSaveAccount} className="mt-4 space-y-3 text-xs">
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setMethod('UPI')}
                className={`rounded-xl px-4 py-2 font-bold ${
                  method === 'UPI'
                    ? 'bg-[#0B5D3B] text-white'
                    : 'bg-[#FAF7F2] text-stone-700 hover:bg-stone-200'
                }`}
              >
                {t('methodUpi')}
              </button>
              <button
                type="button"
                onClick={() => setMethod('BANK')}
                className={`rounded-xl px-4 py-2 font-bold ${
                  method === 'BANK'
                    ? 'bg-[#0B5D3B] text-white'
                    : 'bg-[#FAF7F2] text-stone-700 hover:bg-stone-200'
                }`}
              >
                {t('methodBank')}
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="font-bold text-[#18221D]">
                  {t('holderNameLabel')}
                </label>
                <input
                  required
                  minLength={2}
                  value={holderName}
                  onChange={(e) => setHolderName(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2"
                />
              </div>

              {method === 'UPI' ? (
                <div className="sm:col-span-2">
                  <label className="font-bold text-[#18221D]">
                    {t('methodUpi')}
                  </label>
                  <input
                    required
                    value={upiVpa}
                    onChange={(e) => setUpiVpa(e.target.value)}
                    placeholder={t('upiPlaceholder')}
                    className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2"
                  />
                </div>
              ) : (
                <>
                  <div>
                    <label className="font-bold text-[#18221D]">
                      {t('bankNumberLabel')}
                    </label>
                    <input
                      required
                      minLength={6}
                      maxLength={24}
                      value={bankAccountNumber}
                      onChange={(e) =>
                        setBankAccountNumber(e.target.value.replace(/\D/g, ''))
                      }
                      placeholder="6-24 digits"
                      className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-[#18221D]">
                      {t('bankIfscLabel')}
                    </label>
                    <input
                      required
                      maxLength={11}
                      value={bankIfsc}
                      onChange={(e) => setBankIfsc(e.target.value.toUpperCase())}
                      placeholder="HDFC0001234"
                      className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 uppercase"
                    />
                  </div>
                </>
              )}
            </div>

            <AsyncButton
              type="submit"
              busy={saving}
              busyLabel={t('saving')}
              className="rounded-xl bg-[#0B5D3B] px-5 py-2.5 font-bold text-white hover:bg-[#08452B]"
            >
              {t('savePayoutAccountBtn')}
            </AsyncButton>
          </form>
        ) : null}
      </div>
    </div>
  );
}
