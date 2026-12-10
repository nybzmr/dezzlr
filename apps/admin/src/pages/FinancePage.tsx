import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  Wallet,
} from 'lucide-react';
import { formatInr } from '@dezzlr/shared';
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
  unsettledCaptured: {
    orderCount: number;
    amountPaise: number;
  };
}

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
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [summary, setSummary] = useState<FinanceSummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const loadSummary = useCallback(
    async (fromVal: string, toVal: string) => {
      setLoading(true);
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
        onError(e instanceof ApiError ? e.message : 'Failed to load finance summary');
      } finally {
        setLoading(false);
      }
    },
    [onError],
  );

  useEffect(() => {
    void loadSummary('', '');
  }, [loadSummary]);

  const applyPreset = (daysBack: number | null) => {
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
      <div className="rounded-2xl border border-stone-200 bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-extrabold text-stone-900">
              <Wallet className="h-4 w-4 text-emerald-700" />
              Platform Finance & Conservation Ledger
            </h2>
            <p className="text-stone-500">
              Audit order cash conservation: Gross Charged = Customer Refunded + Merchant Share + Platform Fee Retained.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => applyPreset(null)}
              className="rounded-xl border border-stone-200 px-3 py-1.5 font-semibold text-stone-700 hover:bg-stone-50"
            >
              All Time
            </button>
            <button
              type="button"
              onClick={() => applyPreset(0)}
              className="rounded-xl border border-stone-200 px-3 py-1.5 font-semibold text-stone-700 hover:bg-stone-50"
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => applyPreset(7)}
              className="rounded-xl border border-stone-200 px-3 py-1.5 font-semibold text-stone-700 hover:bg-stone-50"
            >
              Last 7d
            </button>
            <button
              type="button"
              onClick={() => applyPreset(30)}
              className="rounded-xl border border-stone-200 px-3 py-1.5 font-semibold text-stone-700 hover:bg-stone-50"
            >
              Last 30d
            </button>
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void loadSummary(fromDate, toDate);
          }}
          className="mt-4 flex flex-wrap items-end gap-3"
        >
          <div>
            <label className="block font-bold text-stone-700">From Date</label>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="mt-1 rounded-xl border border-stone-300 px-3 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="block font-bold text-stone-700">To Date</label>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="mt-1 rounded-xl border border-stone-300 px-3 py-1.5 text-xs"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl bg-stone-900 px-4 py-2 font-bold text-white disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Apply Range
          </button>
        </form>
      </div>

      {summary && (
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
                <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-700" />
              )}
              <div>
                <div className="text-sm font-extrabold">
                  Conservation Check: {formatInr(summary.checkPaise)}{' '}
                  <span className="font-mono text-xs">
                    ({summary.checkPaise} paise)
                  </span>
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

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <div className="rounded-2xl border border-stone-200 bg-white p-4">
              <div className="font-semibold text-stone-500">Gross Charged</div>
              <div className="mt-1 text-xl font-extrabold text-stone-900">
                {formatInr(summary.grossChargedPaise)}
              </div>
              <div className="mt-0.5 text-[11px] text-stone-500">
                {summary.orderCount} settled order(s)
              </div>
            </div>

            <div className="rounded-2xl border border-stone-200 bg-white p-4">
              <div className="font-semibold text-stone-500">Refunded to Customers</div>
              <div className="mt-1 text-xl font-extrabold text-amber-800">
                {formatInr(summary.refundedPaise)}
              </div>
            </div>

            <div className="rounded-2xl border border-stone-200 bg-white p-4">
              <div className="font-semibold text-stone-500">Platform Fees Retained</div>
              <div className="mt-1 text-xl font-extrabold text-emerald-900">
                {formatInr(summary.platformFeeRetainedPaise)}
              </div>
            </div>

            <div className="rounded-2xl border border-stone-200 bg-white p-4">
              <div className="font-semibold text-stone-500">Total Merchant Share</div>
              <div className="mt-1 text-xl font-extrabold text-stone-900">
                {formatInr(summary.merchantSharePaise)}
              </div>
              <div className="mt-0.5 text-[11px] text-stone-500">
                Paid out: {formatInr(summary.paidOutPaise)}
              </div>
            </div>

            <div className="rounded-2xl border border-stone-200 bg-white p-4">
              <div className="font-semibold text-stone-500">Unsettled Captured</div>
              <div className="mt-1 text-xl font-extrabold text-stone-900">
                {formatInr(summary.unsettledCaptured.amountPaise)}
              </div>
              <div className="mt-0.5 text-[11px] text-stone-500">
                {summary.unsettledCaptured.orderCount} in-progress order(s)
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-stone-200 bg-white p-5">
            <h3 className="text-sm font-extrabold text-stone-900">
              Merchant Payables by Status
            </h3>
            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              {Object.entries(summary.merchantPayableByStatus).map(
                ([status, amount]) => (
                  <div
                    key={status}
                    className="rounded-xl border border-stone-200 bg-stone-50 p-3"
                  >
                    <div className="font-mono text-[10px] font-bold text-stone-500">
                      {status}
                    </div>
                    <div className="mt-1 text-sm font-extrabold text-stone-900">
                      {formatInr(amount)}
                    </div>
                  </div>
                ),
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
