import { useCallback, useEffect, useState } from 'react';
import {
  Banknote,
  CheckCircle2,
  Clock,
  Landmark,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  formatIstDate,
  formatIstDateTime,
  formatOrderStatusLabel,
  formatPayableKindLabel,
  formatPayableStatusLabel,
  formatSettlementOutcomeLabel,
  formatSignedInr,
} from '@dezzlr/shared';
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
  const [accountInfo, setAccountInfo] = useState<PayoutAccountResponse | null>(
    null,
  );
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

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [payoutRes, acctRes] = await Promise.all([
        apiFetch<MerchantPayoutsResponse>('/merchant/payouts'),
        isOwner
          ? apiFetch<PayoutAccountResponse>('/merchant/payout-account')
          : Promise.resolve(null),
      ]);
      setPayouts(payoutRes);
      if (acctRes) {
        setAccountInfo(acctRes);
        if (acctRes.account) {
          setMethod(acctRes.account.method);
          setHolderName(acctRes.account.accountHolderName);
          if (acctRes.account.upiVpa) setUpiVpa(acctRes.account.upiVpa);
          if (acctRes.account.bankIfsc) setBankIfsc(acctRes.account.bankIfsc);
        }
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load payouts');
    } finally {
      setLoading(false);
    }
  }, [isOwner]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const payload =
        method === 'UPI'
          ? { accountHolderName: holderName.trim(), upiVpa: upiVpa.trim() }
          : {
              accountHolderName: holderName.trim(),
              bankAccountNumber: bankAccountNumber.trim(),
              bankIfsc: bankIfsc.trim().toUpperCase(),
            };
      const updated = await apiFetch<PayoutAccountResponse>(
        '/merchant/payout-account',
        {
          method: 'PUT',
          body: JSON.stringify(payload),
        },
      );
      setAccountInfo(updated);
      setBankAccountNumber('');
      setMessage(t('payoutAccountSavedMsg'));
      await loadData();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Could not save payout account',
      );
    } finally {
      setSaving(false);
    }
  };

  const verified = accountInfo?.verified ?? payouts?.accountVerified ?? false;
  const configured =
    accountInfo?.configured ?? payouts?.accountConfigured ?? false;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-extrabold text-stone-900">
            {t('payoutsTitle')}
          </h1>
          <p className="text-xs text-stone-500">{t('payoutsSubtitle')}</p>
        </div>
        <button
          type="button"
          onClick={() => void loadData()}
          className="inline-flex items-center gap-1 rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs font-semibold text-stone-700"
        >
          <RefreshCw className="h-3.5 w-3.5" /> {t('refresh')}
        </button>
      </div>

      {message && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-900">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{message}</span>
        </div>
      )}
      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-700">
          <XCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Totals Cards */}
      {payouts && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border border-stone-200 bg-white p-4">
            <div className="flex items-center justify-between text-xs font-semibold text-stone-500">
              <span>{t('totalOnHold')}</span>
              <Clock className="h-4 w-4 text-amber-600" />
            </div>
            <div className="mt-2 text-2xl font-extrabold text-stone-900">
              {formatSignedInr(payouts.totals.pendingHoldPaise)}
            </div>
            {payouts.totals.heldDisputePaise !== 0 && (
              <div className="mt-1 text-[11px] font-semibold text-red-700">
                {t('heldInDisputeNote')}:{' '}
                {formatSignedInr(payouts.totals.heldDisputePaise)}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
            <div className="flex items-center justify-between text-xs font-semibold text-emerald-800">
              <span>{t('totalEligible')}</span>
              <Banknote className="h-4 w-4 text-emerald-700" />
            </div>
            <div className="mt-2 text-2xl font-extrabold text-emerald-950">
              {formatSignedInr(payouts.totals.eligiblePaise)}
            </div>
          </div>

          <div className="rounded-2xl border border-stone-200 bg-white p-4">
            <div className="flex items-center justify-between text-xs font-semibold text-stone-500">
              <span>{t('totalInTransit')}</span>
              <Landmark className="h-4 w-4 text-sky-700" />
            </div>
            <div className="mt-2 text-2xl font-extrabold text-stone-900">
              {formatSignedInr(payouts.totals.inFlightPaise)}
            </div>
          </div>

          <div className="rounded-2xl border border-stone-200 bg-white p-4">
            <div className="flex items-center justify-between text-xs font-semibold text-stone-500">
              <span>{t('totalPaid')}</span>
              <ShieldCheck className="h-4 w-4 text-teal-700" />
            </div>
            <div className="mt-2 text-2xl font-extrabold text-teal-900">
              {formatSignedInr(payouts.totals.paidPaise)}
            </div>
          </div>
        </div>
      )}

      {/* Payout Account Section */}
      <div className="rounded-2xl border border-stone-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-extrabold text-stone-900">
            {t('payoutAccountHeading')}
          </h2>
          <span
            className={`rounded-full px-3 py-1 text-xs font-extrabold ${
              verified
                ? 'bg-emerald-100 text-emerald-900'
                : configured
                  ? 'bg-amber-100 text-amber-900'
                  : 'bg-stone-200 text-stone-700'
            }`}
          >
            {verified
              ? t('statusVerified')
              : configured
                ? t('statusPendingVerify')
                : t('statusNotConfigured')}
          </span>
        </div>

        {accountInfo?.verifiedAt && (
          <p className="mt-1 text-xs text-emerald-800">
            {t('verifiedAtPrefix')}:{' '}
            {formatIstDateTime(accountInfo.verifiedAt)}
          </p>
        )}

        {accountInfo?.account && (
          <div className="mt-3 rounded-xl bg-stone-50 p-3 text-xs text-stone-700">
            <strong>{t('currentAccountLabel')}:</strong>{' '}
            {accountInfo.account.accountHolderName} ·{' '}
            {accountInfo.account.method === 'UPI'
              ? accountInfo.account.upiVpa
              : `${accountInfo.account.bankIfsc} / ****${accountInfo.account.bankAccountLast4}`}
          </div>
        )}

        {!isOwner ? (
          <p className="mt-3 rounded-xl bg-stone-50 p-3 text-xs text-stone-600">
            {t('managerReadOnlyNotice')}
          </p>
        ) : (
          <form onSubmit={handleSaveAccount} className="mt-4 space-y-3 text-xs">
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setMethod('UPI')}
                className={`rounded-xl px-4 py-2 font-bold ${
                  method === 'UPI'
                    ? 'bg-emerald-800 text-white'
                    : 'bg-stone-100 text-stone-700'
                }`}
              >
                {t('methodUpi')}
              </button>
              <button
                type="button"
                onClick={() => setMethod('BANK')}
                className={`rounded-xl px-4 py-2 font-bold ${
                  method === 'BANK'
                    ? 'bg-emerald-800 text-white'
                    : 'bg-stone-100 text-stone-700'
                }`}
              >
                {t('methodBank')}
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="font-bold text-stone-700">
                  {t('holderNameLabel')}
                </label>
                <input
                  required
                  minLength={2}
                  value={holderName}
                  onChange={(e) => setHolderName(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2"
                />
              </div>

              {method === 'UPI' ? (
                <div className="sm:col-span-2">
                  <label className="font-bold text-stone-700">
                    {t('methodUpi')}
                  </label>
                  <input
                    required
                    value={upiVpa}
                    onChange={(e) => setUpiVpa(e.target.value)}
                    placeholder={t('upiPlaceholder')}
                    className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2"
                  />
                </div>
              ) : (
                <>
                  <div>
                    <label className="font-bold text-stone-700">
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
                      className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-stone-700">
                      {t('bankIfscLabel')}
                    </label>
                    <input
                      required
                      maxLength={11}
                      value={bankIfsc}
                      onChange={(e) => setBankIfsc(e.target.value.toUpperCase())}
                      placeholder="HDFC0001234"
                      className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 uppercase"
                    />
                  </div>
                </>
              )}
            </div>

            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-emerald-800 px-5 py-2.5 font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {saving ? t('saving') : t('savePayoutAccountBtn')}
            </button>
          </form>
        )}
      </div>

      {/* Per-Order Payout Lines */}
      <div className="rounded-2xl border border-stone-200 bg-white p-5">
        <h2 className="text-base font-extrabold text-stone-900">
          {t('payoutLinesHeading')}
        </h2>

        {loading && !payouts ? (
          <div className="mt-3 h-32 animate-pulse rounded-xl bg-stone-100" />
        ) : !payouts || payouts.lines.length === 0 ? (
          <div className="mt-3 rounded-xl border border-dashed border-stone-300 p-6 text-center text-xs text-stone-500">
            {t('noPayoutLines')}
          </div>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-stone-200 text-stone-500">
                <tr>
                  <th className="py-2 pr-3">{t('colOrder')}</th>
                  <th className="py-2 pr-3">{t('colKind')}</th>
                  <th className="py-2 pr-3">{t('colOutcome')}</th>
                  <th className="py-2 pr-3">{t('colAmount')}</th>
                  <th className="py-2 pr-3">{t('colStatus')}</th>
                  <th className="py-2 pr-3">{t('colEligibleAt')}</th>
                  <th className="py-2">{t('colUtrPaid')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {payouts.lines.map((line) => (
                  <tr key={line.payableId}>
                    <td className="py-2.5 pr-3 font-mono font-semibold">
                      {line.orderNumber}
                    </td>
                    <td className="py-2.5 pr-3">
                      {formatPayableKindLabel(line.kind)}
                    </td>
                    <td className="py-2.5 pr-3">
                      {line.settlementOutcome
                        ? formatSettlementOutcomeLabel(line.settlementOutcome)
                        : formatOrderStatusLabel(line.orderStatus)}
                    </td>
                    <td
                      className={`py-2.5 pr-3 font-extrabold ${
                        line.amountPaise < 0
                          ? 'text-red-700'
                          : 'text-emerald-900'
                      }`}
                    >
                      {formatSignedInr(line.amountPaise)}
                    </td>
                    <td className="py-2.5 pr-3">
                      <span className="rounded-full bg-stone-100 px-2 py-0.5 font-bold">
                        {formatPayableStatusLabel(line.status)}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 text-stone-600">
                      {formatIstDateTime(line.eligibleAt)}
                    </td>
                    <td className="py-2.5 text-stone-600">
                      {line.utr
                        ? `${line.utr}${
                            line.paidAt
                              ? ` (${formatIstDate(line.paidAt)})`
                              : ''
                          }`
                        : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
