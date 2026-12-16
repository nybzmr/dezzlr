import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  RefreshCw,
  Wallet,
} from 'lucide-react';
import {
  formatInr,
  formatPayableStatusLabel,
  formatSignedInr,
} from '@dezzlr/shared';
import { AsyncButton } from '@dezzlr/shared-ui';
import { ApiError, apiFetch } from '../lib/api';

interface FinanceSummaryResponse {
  from: string | null;
  to: string | null;
  orderCount: number;
  grossChargedPaise: number;
  refundedPaise: number;
  platformFeeRetainedPaise: number;
  merchantSharePaise: number;
  merchantPayableByStatus: Record<string, number>;
  paidOutPaise: number;
  checkPaise: number;
  duplicateCharges: { refundedPaise: number; outstandingPaise: number };
  unsettledCaptured: {
    orderCount: number;
    amountPaise: number;
  };
}

type RangePreset = 'ALL' | 'TODAY' | '7D' | '30D' | 'CUSTOM';

function isoDateLocal(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function FinancePage({
  onError,
}: {
  onError: (err: string) => void;
}) {
  const [preset, setPreset] = useState<RangePreset>('ALL');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [summary, setSummary] = useState<FinanceSummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState('');

  const loadSummary = useCallback(
    async (fromVal: string, toVal: string) => {
      if (fromVal && toVal && fromVal > toVal) {
        const msgText = 'From Date cannot be later than To Date.';
        setLoadErr(msgText);
        onError(msgText);
        return;
      }
      setLoading(true);
      setLoadErr('');
      onError('');
      try {
        const qs = new URLSearchParams();
        if (fromVal.trim()) qs.set('from', fromVal.trim());
        if (toVal.trim()) qs.set('to', toVal.trim());
        const suffix = qs.toString() ? `?${qs.toString()}` : '';
        const res = await apiFetch<FinanceSummaryResponse>(
          `/admin/finance/summary${suffix}`,
        );
        setSummary(res);
      } catch (e) {
        const text = e instanceof ApiError ? e.message : 'Failed to load finance summary';
        setLoadErr(text);
        onError(text);
      } finally {
        setLoading(false);
      }
    },
    [onError],
  );

  useEffect(() => {
    void loadSummary('', '');
  }, [loadSummary]);

  const applyPreset = (nextPreset: RangePreset, daysBack: number | null) => {
    setPreset(nextPreset);
    if (nextPreset === 'CUSTOM') return;
    if (daysBack === null) {
      setFromDate('');
      setToDate('');
      void loadSummary('', '');
      return;
    }
    const end = new Date();
    const start = new Date();
    start.setDate(start.getDate() - daysBack);
    const f = isoDateLocal(start);
    const t = isoDateLocal(end);
    setFromDate(f);
    setToDate(t);
    void loadSummary(f, t);
  };

  const checkNonZero = summary !== null && summary.checkPaise !== 0;

  return (
    <div className="space-y-5 text-xs">
      <div className="rounded-2xl border border-[#E4DDD0] bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 text-base font-extrabold text-[#18221D]">
              <Wallet className="h-4 w-4 text-[#0B5D3B]" />
              Platform Finance & Conservation Ledger
            </h1>
            <p className="text-stone-500">
              Audit order cash conservation: Gross Charged = Customer Refunded + Merchant Share + Platform Fee Retained.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['ALL', 'All Time', null],
                ['TODAY', 'Today', 0],
                ['7D', 'Last 7d', 7],
                ['30D', 'Last 30d', 30],
                ['CUSTOM', 'Custom Range', null],
              ] as Array<[RangePreset, string, number | null]>
            ).map(([key, label, days]) => (
              <button
                key={key}
                type="button"
                disabled={loading}
                onClick={() => applyPreset(key, days)}
                className={`rounded-xl px-3 py-1.5 font-bold transition disabled:opacity-50 ${
                  preset === key
                    ? 'bg-[#0B5D3B] text-white'
                    : 'border border-[#D8D0C2] bg-[#FAF7F2] text-stone-700 hover:bg-stone-100'
                }`}
              >
                {label}
              </button>
            ))}
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadSummary(fromDate, toDate)}
              className="inline-flex items-center gap-1 rounded-xl border border-[#D8D0C2] bg-white px-3 py-1.5 font-bold text-[#18221D] hover:bg-stone-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>

        {preset === 'CUSTOM' && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void loadSummary(fromDate, toDate);
            }}
            className="mt-4 flex flex-wrap items-end gap-3 border-t border-[#E4DDD0] pt-4"
          >
            <label className="block font-bold text-[#18221D]">
              From Date
              <input
                type="date"
                value={fromDate}
                max={toDate || undefined}
                onChange={(e) => setFromDate(e.target.value)}
                className="mt-1 block rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-1.5 text-xs"
              />
            </label>
            <label className="block font-bold text-[#18221D]">
              To Date
              <input
                type="date"
                value={toDate}
                min={fromDate || undefined}
                onChange={(e) => setToDate(e.target.value)}
                className="mt-1 block rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-1.5 text-xs"
              />
            </label>
            <AsyncButton
              type="submit"
              busy={loading}
              busyLabel="Loading..."
              icon={<Calendar className="h-3.5 w-3.5" />}
              className="rounded-xl bg-[#0B5D3B] px-4 py-2 font-bold text-white hover:bg-[#08452B]"
            >
              Apply Range
            </AsyncButton>
          </form>
        )}
      </div>

      {loading && !summary ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-24 animate-pulse rounded-2xl border border-[#E4DDD0] bg-white" />
          ))}
        </div>
      ) : loadErr && !summary ? (
        <div className="rounded-2xl border border-red-200 bg-white p-6 text-center">
          <p className="font-bold text-red-800">{loadErr}</p>
          <button
            type="button"
            onClick={() => void loadSummary(fromDate, toDate)}
            className="mt-3 rounded-xl bg-[#0B5D3B] px-4 py-2 font-bold text-white"
          >
            Retry
          </button>
        </div>
      ) : summary ? (
        <>
          <div
            className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4 ${
              checkNonZero
                ? 'border-red-500 bg-red-50 text-red-900'
                : 'border-emerald-300 bg-emerald-50 text-emerald-950'
            }`}
          >
            <div className="flex items-center gap-2.5">
              {checkNonZero ? (
                <AlertTriangle className="h-5 w-5 shrink-0 text-red-700" />
              ) : (
                <CheckCircle2 className="h-5 w-5 shrink-0 text-[#0B5D3B]" />
              )}
              <div>
                <div className="text-sm font-extrabold">
                  Ledger balance check: {formatSignedInr(summary.checkPaise)}
                </div>
                <div className="text-[11px]">
                  {checkNonZero
                    ? 'ALERT: Non-zero discrepancy detected in Gross Charged - Refunded - Platform Fee - Merchant Share! Investigate ledger entries immediately.'
                    : 'Ledger is balanced: Gross Charged - Refunded - Platform Fee Retained - Merchant Share = ₹0.'}
                </div>
              </div>
            </div>
            <div className="font-mono text-[11px]">
              Settled Orders: <strong>{summary.orderCount}</strong>
            </div>
          </div>

          <section className="rounded-2xl border border-stone-200 bg-white p-4">
            <h3 className="font-bold">Duplicate charges</h3>
            <p className="text-sm">Refunded · {formatInr(summary.duplicateCharges.refundedPaise)}</p>
            <p className={summary.duplicateCharges.outstandingPaise ? 'font-bold text-amber-800' : 'text-sm'}>
              Awaiting refund · {formatInr(summary.duplicateCharges.outstandingPaise)}
            </p>
            <p className="text-xs text-stone-600">Extra charges are tracked separately from order revenue. Check refund jobs for delays.</p>
          </section>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
            <div className="rounded-2xl border border-[#E4DDD0] bg-white p-4">
              <div className="font-semibold text-stone-500">Gross Charged</div>
              <div className="mt-1 text-xl font-extrabold text-[#18221D]">
                {formatInr(summary.grossChargedPaise)}
              </div>
              <div className="mt-0.5 text-[11px] text-stone-500">
                {summary.orderCount} settled order(s)
              </div>
            </div>

            <div className="rounded-2xl border border-[#E4DDD0] bg-white p-4">
              <div className="font-semibold text-stone-500">Refunded to Customers</div>
              <div className="mt-1 text-xl font-extrabold text-amber-800">
                {formatInr(summary.refundedPaise)}
              </div>
            </div>

            <div className="rounded-2xl border border-[#E4DDD0] bg-white p-4">
              <div className="font-semibold text-stone-500">Platform Fees Retained</div>
              <div className="mt-1 text-xl font-extrabold text-[#0B5D3B]">
                {formatInr(summary.platformFeeRetainedPaise)}
              </div>
            </div>

            <div className="rounded-2xl border border-[#E4DDD0] bg-white p-4">
              <div className="font-semibold text-stone-500">Total Merchant Share</div>
              <div className="mt-1 text-xl font-extrabold text-[#18221D]">
                {formatInr(summary.merchantSharePaise)}
              </div>
              <div className="mt-0.5 text-[11px] text-stone-500">
                Paid out: {formatInr(summary.paidOutPaise)}
              </div>
            </div>

            <div className="rounded-2xl border border-[#E4DDD0] bg-white p-4">
              <div className="font-semibold text-stone-500">Unsettled Captured</div>
              <div className="mt-1 text-xl font-extrabold text-[#18221D]">
                {formatInr(summary.unsettledCaptured.amountPaise)}
              </div>
              <div className="mt-0.5 text-[11px] text-stone-500">
                {summary.unsettledCaptured.orderCount} in-progress order(s)
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-[#E4DDD0] bg-white p-5">
            <h3 className="text-sm font-extrabold text-[#18221D]">
              Merchant Payables by Status
            </h3>
            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              {Object.entries(summary.merchantPayableByStatus).map(
                ([status, amount]) => (
                  <div
                    key={status}
                    className="rounded-xl border border-[#E4DDD0] bg-[#FAF7F2] p-3"
                  >
                    <div className="text-[11px] font-bold text-stone-600">
                      {formatPayableStatusLabel(status)}
                    </div>
                    <div className="mt-1 text-sm font-extrabold text-[#18221D]">
                      {formatInr(amount)}
                    </div>
                  </div>
                ),
              )}
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
