import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  IndianRupee,
  RefreshCw,
} from 'lucide-react';
import {
  formatInr,
  formatIstDateTime,
  formatPayableKindLabel,
  formatPayableStatusLabel,
  formatPayoutBatchStatusLabel,
  formatPayoutMethodLabel,
  formatSettlementOutcomeLabel,
  formatSignedInr,
} from '@dezzlr/shared';
import { ConfirmDialog } from '@dezzlr/shared-ui';
import { ApiError, apiFetch, downloadProtectedFile } from '../lib/api';

interface EligibleMerchantPreview {
  merchantId: string;
  businessName: string;
  accountHolderName: string;
  payoutMethod: 'UPI' | 'BANK';
  destinationSnapshot: string;
  amountPaise: number;
  payableCount: number;
  adjustmentCount: number;
}

interface SkippedMerchantPreview {
  merchantId: string;
  businessName: string;
  reason:
    | 'PAYOUT_ACCOUNT_MISSING'
    | 'PAYOUT_ACCOUNT_UNVERIFIED'
    | 'NON_POSITIVE_NET_BALANCE'
    | 'EXCLUDED_BY_ORDER_STATE';
  amountPaise: number;
  payableCount: number;
}

interface EligiblePreviewResponse {
  totalPaise: number;
  merchantCount: number;
  payableCount: number;
  merchants: EligibleMerchantPreview[];
  skipped: SkippedMerchantPreview[];
}

interface PayoutBatchSummary {
  id: string;
  status: 'DRAFT' | 'EXPORTED' | 'PAID' | string;
  totalPaise: number;
  merchantCount: number;
  itemCount: number;
  paidItemCount: number;
  notes: string | null;
  createdByEmail: string;
  createdAt: string;
  paidAt: string | null;
}

interface PayoutBatchItem {
  id: string;
  merchantId: string;
  merchantName: string;
  payeeName: string;
  amountPaise: number;
  payableCount: number;
  payoutMethod: 'UPI' | 'BANK' | string;
  destinationSnapshot: string;
  utr: string | null;
  paidAt: string | null;
}

interface PayoutBatchPayable {
  id: string;
  orderId: string;
  orderNumber: string;
  kind?: string;
  merchantId: string;
  amountPaise: number;
  status: string;
  eligibleAt: string;
}

interface AdminPayableLine {
  payableId: string;
  orderId: string;
  orderNumber: string;
  merchantId: string;
  merchantName: string;
  kind: string;
  amountPaise: number;
  status: string;
  holdHours?: number;
  eligibleAt: string;
  orderStatus: string;
  settlementOutcome: string | null;
  disputeStatus: string;
  accountConfigured?: boolean;
  accountVerified: boolean;
  payoutMethod?: 'UPI' | 'BANK' | null;
  destinationMasked?: string;
  batchId: string | null;
  utr: string | null;
  paidAt: string | null;
  createdAt: string;
}

interface AdminPayableLinesResponse {
  totals: {
    pendingHoldPaise: number;
    eligiblePaise: number;
    heldDisputePaise: number;
    batchedPaise: number;
    paidPaise: number;
    voidPaise: number;
    totalCount: number;
    countsByStatus: Record<string, number>;
  };
  lines: AdminPayableLine[];
}

type PayableLineFilter =
  | 'ALL'
  | 'PENDING_HOLD'
  | 'ELIGIBLE'
  | 'HELD_DISPUTE'
  | 'BATCHED'
  | 'PAID'
  | 'VOID';

function payableStatusBadgeClass(status: string): string {
  if (status === 'ELIGIBLE' || status === 'PAID') return 'bg-emerald-100 text-emerald-900';
  if (status === 'PENDING_HOLD') return 'bg-amber-100 text-amber-900';
  if (status === 'HELD_DISPUTE') return 'bg-red-100 text-red-900';
  if (status === 'BATCHED') return 'bg-sky-100 text-sky-900';
  return 'bg-stone-100 text-stone-700';
}

interface PayoutBatchDetail {
  id: string;
  status: 'DRAFT' | 'EXPORTED' | 'PAID' | string;
  totalPaise: number;
  merchantCount: number;
  notes: string | null;
  createdByEmail: string;
  createdAt: string;
  paidAt: string | null;
  items: PayoutBatchItem[];
  payables: PayoutBatchPayable[];
}

function skipReasonLabel(reason: SkippedMerchantPreview['reason']): string {
  switch (reason) {
    case 'PAYOUT_ACCOUNT_MISSING':
      return 'Payout account not configured';
    case 'PAYOUT_ACCOUNT_UNVERIFIED':
      return 'Payout account pending admin verification';
    case 'NON_POSITIVE_NET_BALANCE':
      return 'Net balance <= ₹0 after post-payout adjustments';
    case 'EXCLUDED_BY_ORDER_STATE':
      return 'Order dispute open or already refunded';
  }
}

function batchStatusBadgeClass(status: string): string {
  if (status === 'PAID') return 'bg-emerald-100 text-emerald-900';
  if (status === 'EXPORTED') return 'bg-amber-100 text-amber-900';
  return 'bg-stone-100 text-stone-800';
}

export function PayoutsPage({
  onMessage,
  onError,
}: {
  onMessage: (msg: string) => void;
  onError: (err: string) => void;
}) {
  const [preview, setPreview] = useState<EligiblePreviewResponse | null>(null);
  const [batches, setBatches] = useState<PayoutBatchSummary[]>([]);
  const [linesData, setLinesData] = useState<AdminPayableLinesResponse | null>(null);
  const [lineFilter, setLineFilter] = useState<PayableLineFilter>('ALL');
  const [selectedBatchId, setSelectedBatchId] = useState<string | null>(null);
  const [batchDetail, setBatchDetail] = useState<PayoutBatchDetail | null>(null);
  const [batchNotes, setBatchNotes] = useState('');
  const [utrInputs, setUtrInputs] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [linesLoading, setLinesLoading] = useState(false);
  const [linesError, setLinesError] = useState('');
  const [confirmBatchOpen, setConfirmBatchOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [markingItemId, setMarkingItemId] = useState<string | null>(null);

  const loadLines = useCallback(async (filter: PayableLineFilter) => {
    setLinesLoading(true);
    setLinesError('');
    try {
      const qs = filter === 'ALL' ? '' : `?status=${encodeURIComponent(filter)}`;
      const res = await apiFetch<AdminPayableLinesResponse>(`/admin/payouts/lines${qs}`);
      setLinesData(res);
    } catch (e) {
      setLinesError(e instanceof ApiError ? e.message : 'Failed to load payout lines');
    } finally {
      setLinesLoading(false);
    }
  }, []);

  const loadDetail = useCallback(
    async (batchId: string) => {
      try {
        const detail = await apiFetch<PayoutBatchDetail>(
          `/admin/payouts/batches/${batchId}`,
        );
        setBatchDetail(detail);
      } catch (e) {
        onError(e instanceof ApiError ? e.message : 'Failed to load batch detail');
      }
    },
    [onError],
  );

  const loadOverview = useCallback(
    async (preferredBatchId?: string | null) => {
      setLoading(true);
      onError('');
      try {
        const lineQs = lineFilter === 'ALL' ? '' : `?status=${encodeURIComponent(lineFilter)}`;
        const [prevRes, batchesRes, linesRes] = await Promise.all([
          apiFetch<EligiblePreviewResponse>('/admin/payouts/eligible-preview'),
          apiFetch<{ batches: PayoutBatchSummary[] }>('/admin/payouts/batches'),
          apiFetch<AdminPayableLinesResponse>(`/admin/payouts/lines${lineQs}`),
        ]);
        setPreview(prevRes);
        setBatches(batchesRes.batches);
        setLinesData(linesRes);
        setLinesError('');

        const nextSelected =
          preferredBatchId !== undefined
            ? preferredBatchId
            : selectedBatchId && batchesRes.batches.some((b) => b.id === selectedBatchId)
              ? selectedBatchId
              : (batchesRes.batches[0]?.id ?? null);

        setSelectedBatchId(nextSelected);
        if (nextSelected) {
          await loadDetail(nextSelected);
        } else {
          setBatchDetail(null);
        }
      } catch (e) {
        onError(e instanceof ApiError ? e.message : 'Failed to load payouts data');
      } finally {
        setLoading(false);
      }
    },
    [lineFilter, loadDetail, onError, selectedBatchId],
  );

  useEffect(() => {
    void loadOverview();
    // Initial mount load; subsequent refreshes call loadOverview / loadDetail explicitly
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSelectBatch = async (batchId: string) => {
    setSelectedBatchId(batchId);
    onError('');
    await loadDetail(batchId);
  };

  const handleCreateBatch = async () => {
    if (!preview || preview.merchantCount === 0) return;
    setCreating(true);
    onError('');
    onMessage('');
    try {
      const created = await apiFetch<{ id: string; totalPaise: number; merchantCount: number }>(
        '/admin/payouts/batches',
        {
          method: 'POST',
          body: JSON.stringify({
            notes: batchNotes.trim() ? batchNotes.trim() : undefined,
          }),
        },
      );
      setBatchNotes('');
      onMessage(
        `Created payout batch ${created.id.slice(0, 8)} for ${created.merchantCount} merchant(s) totaling ${formatInr(created.totalPaise)}.`,
      );
      await loadOverview(created.id);
    } catch (e) {
      onError(e instanceof ApiError ? e.message : 'Failed to create payout batch');
    } finally {
      setCreating(false);
      setConfirmBatchOpen(false);
    }
  };

  const handleDownloadCsv = async (batchId: string) => {
    setDownloadingId(batchId);
    onError('');
    try {
      await downloadProtectedFile(
        `/admin/payouts/batches/${batchId}/export.csv`,
        `payout-batch-${batchId.slice(0, 8)}.csv`,
      );
      onMessage('Downloaded payout batch CSV.');
      await loadOverview(batchId);
    } catch (e) {
      onError(e instanceof ApiError ? e.message : 'CSV export failed');
    } finally {
      setDownloadingId(null);
    }
  };

  const handleMarkItemPaid = async (batchId: string, item: PayoutBatchItem) => {
    const utr = (utrInputs[item.id] ?? '').trim();
    if (utr.length < 3 || utr.length > 60) {
      onError('Please enter a valid UTR / bank reference (3 to 60 characters).');
      return;
    }
    setMarkingItemId(item.id);
    onError('');
    onMessage('');
    try {
      const res = await apiFetch<{
        id: string;
        status: string;
        paidItemCount: number;
        totalItemCount: number;
      }>(`/admin/payouts/batches/${batchId}/mark-paid`, {
        method: 'POST',
        body: JSON.stringify({
          items: [{ itemId: item.id, utr }],
        }),
      });
      onMessage(
        `Marked ${item.merchantName} paid (${utr}). Batch status: ${formatPayoutBatchStatusLabel(res.status)} (${res.paidItemCount}/${res.totalItemCount} paid).`,
      );
      await loadOverview(batchId);
    } catch (e) {
      onError(e instanceof ApiError ? e.message : 'Failed to mark payout item paid');
    } finally {
      setMarkingItemId(null);
    }
  };

  return (
    <div className="space-y-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-[#18221D]">
            Finance → Payouts
          </h1>
          <p className="text-xs text-stone-600">
            Track order payables from hold release to batch export and manual bank/UPI transfer with UTR confirmation.
          </p>
        </div>
      </div>

      {/* Operations Action Summary */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-[#E4DDD0] bg-white p-4">
          <div className="text-[11px] font-semibold text-stone-500">On Hold (Pending Release)</div>
          <div className="mt-1 text-xl font-extrabold text-[#18221D]">
            {formatInr(linesData?.totals.pendingHoldPaise ?? 0)}
          </div>
          <div className="mt-1 text-[11px] text-stone-500">
            {linesData?.totals.countsByStatus?.PENDING_HOLD ?? 0} order line(s) awaiting hold expiry
          </div>
        </div>
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4">
          <div className="text-[11px] font-semibold text-[#0B5D3B]">Ready to Batch (Verified Accounts)</div>
          <div className="mt-1 text-xl font-extrabold text-[#0B5D3B]">
            {formatInr(preview?.totalPaise ?? 0)}
          </div>
          <div className="mt-1 text-[11px] text-emerald-900">
            {preview?.merchantCount ?? 0} merchant(s) · {preview?.payableCount ?? 0} payable(s)
          </div>
        </div>
        <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4">
          <div className="text-[11px] font-semibold text-amber-900">Awaiting Transfer / UTR</div>
          <div className="mt-1 text-xl font-extrabold text-[#18221D]">
            {batches.filter((b) => b.status !== 'PAID').length} open batch(es)
          </div>
          <div className="mt-1 text-[11px] text-amber-900">
            {formatInr(linesData?.totals.batchedPaise ?? 0)} batched awaiting manual UTR
          </div>
        </div>
        <div className="rounded-2xl border border-[#E4DDD0] bg-white p-4">
          <div className="text-[11px] font-semibold text-stone-500">Excluded / Needs Account Review</div>
          <div className="mt-1 text-xl font-extrabold text-[#18221D]">
            {preview?.skipped.length ?? 0} merchant(s)
          </div>
          <div className="mt-1 text-[11px] text-stone-500">
            Verify destination accounts under Marketplace → Merchants
          </div>
        </div>
      </div>

      {/* Eligible Payables Preview & Batch Creation */}
      <div className="rounded-2xl border border-[#E4DDD0] bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-extrabold text-stone-900">
              <IndianRupee className="h-4 w-4 text-emerald-700" />
              Eligible Payables Preview
            </h2>
            <p className="mt-0.5 text-stone-500">
              Preview net eligible balances per merchant (verified payout accounts, hold elapsed, no open disputes) before creating a payout batch.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadOverview()}
            className="inline-flex items-center gap-1 rounded-xl border border-stone-200 px-3 py-1.5 font-semibold text-stone-700 hover:bg-stone-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {preview && (
          <div className="mt-4 space-y-4">
            {preview.merchants.length === 0 ? (
              <div className="rounded-xl border border-stone-200 bg-stone-50 p-4 text-stone-600">
                No ready eligible payables with a positive balance and verified merchant payout account right now.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-stone-200 text-stone-500">
                    <tr>
                      <th className="py-2 pr-3">Merchant</th>
                      <th className="py-2 pr-3">Payee Name</th>
                      <th className="py-2 pr-3">Method & Destination</th>
                      <th className="py-2 pr-3">Payables</th>
                      <th className="py-2 text-right">Preview Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {preview.merchants.map((m) => (
                      <tr key={m.merchantId}>
                        <td className="py-2 pr-3 font-bold text-stone-900">
                          {m.businessName}
                        </td>
                        <td className="py-2 pr-3 text-stone-700">{m.accountHolderName}</td>
                        <td className="py-2 pr-3 font-mono text-[11px] text-stone-700">
                          {formatPayoutMethodLabel(m.payoutMethod)} · {m.destinationSnapshot}
                        </td>
                        <td className="py-2 pr-3">
                          {m.payableCount}
                          {m.adjustmentCount > 0 && (
                            <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                              incl. {m.adjustmentCount} adj.
                            </span>
                          )}
                        </td>
                        <td className="py-2 text-right font-extrabold text-emerald-900">
                          {formatInr(m.amountPaise)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="border-t border-stone-300 font-extrabold text-stone-900">
                    <tr>
                      <td colSpan={3} className="py-2 pr-3">
                        Ready to Batch ({preview.merchantCount} merchant
                        {preview.merchantCount === 1 ? '' : 's'}, {preview.payableCount}{' '}
                        item{preview.payableCount === 1 ? '' : 's'})
                      </td>
                      <td className="py-2 pr-3" />
                      <td className="py-2 text-right text-sm text-emerald-900">
                        {formatInr(preview.totalPaise)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-stone-200 bg-stone-50 p-3">
              <input
                type="text"
                value={batchNotes}
                onChange={(e) => setBatchNotes(e.target.value)}
                maxLength={500}
                placeholder="Optional batch notes (e.g., Weekly NEFT/UPI payout run)"
                className="min-w-[240px] flex-1 rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs"
              />
              <button
                type="button"
                disabled={creating || preview.merchantCount === 0}
                onClick={() => setConfirmBatchOpen(true)}
                className="rounded-xl bg-[#0B5D3B] px-4 py-2 text-xs font-bold text-white hover:bg-[#084A2E] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {creating
                  ? 'Creating batch...'
                  : `Create batch from eligible payables (${formatInr(preview.totalPaise)})`}
              </button>
            </div>

            {preview.skipped.length > 0 && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-950">
                <div className="flex items-center gap-1.5 font-bold">
                  <AlertCircle className="h-4 w-4 text-amber-700" />
                  Eligible payables excluded from this batch ({preview.skipped.length})
                </div>
                <ul className="mt-1.5 list-disc space-y-1 pl-5 text-[11px]">
                  {preview.skipped.map((s) => (
                    <li key={`${s.merchantId}:${s.reason}`}>
                      <strong>{s.businessName}</strong> ({s.payableCount} row
                      {s.payableCount === 1 ? '' : 's'}, {formatInr(s.amountPaise)}):{' '}
                      {skipReasonLabel(s.reason)}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>

      {/* All Individual Payout Lines (including On Hold with Release Date) */}
      <div className="rounded-2xl border border-stone-200 bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-extrabold text-stone-900">
              All payout lines ({linesData?.totals.totalCount ?? 0})
            </h2>
            <p className="mt-0.5 text-stone-500">
              Every order-level merchant payable and adjustment, including lines currently on hold and their scheduled release date in IST.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                'ALL',
                'PENDING_HOLD',
                'ELIGIBLE',
                'HELD_DISPUTE',
                'BATCHED',
                'PAID',
                'VOID',
              ] as PayableLineFilter[]
            ).map((statusKey) => {
              const count =
                statusKey === 'ALL'
                  ? (linesData?.totals.totalCount ?? 0)
                  : (linesData?.totals.countsByStatus?.[statusKey] ?? 0);
              return (
                <button
                  key={statusKey}
                  type="button"
                  onClick={() => {
                    setLineFilter(statusKey);
                    void loadLines(statusKey);
                  }}
                  className={`rounded-xl px-2.5 py-1 text-[11px] font-semibold transition ${
                    lineFilter === statusKey
                      ? 'bg-[#0B5D3B] text-white'
                      : 'border border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100'
                  }`}
                >
                  {statusKey === 'ALL' ? 'All' : formatPayableStatusLabel(statusKey)} ({count})
                </button>
              );
            })}
          </div>
        </div>

        {linesData && (
          <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
            {(
              [
                ['PENDING_HOLD', linesData.totals.pendingHoldPaise],
                ['ELIGIBLE', linesData.totals.eligiblePaise],
                ['HELD_DISPUTE', linesData.totals.heldDisputePaise],
                ['BATCHED', linesData.totals.batchedPaise],
                ['PAID', linesData.totals.paidPaise],
                ['VOID', linesData.totals.voidPaise],
              ] as Array<[string, number]>
            ).map(([statusKey, amount]) => (
              <div key={statusKey} className="rounded-xl border border-stone-200 bg-[#FCF9F3] p-2.5">
                <div className="text-[11px] font-semibold text-stone-600">
                  {formatPayableStatusLabel(statusKey)}
                </div>
                <div className="mt-0.5 text-sm font-extrabold text-stone-900">
                  {formatInr(amount)}
                </div>
              </div>
            ))}
          </div>
        )}

        {linesError ? (
          <div className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-red-800">
            {linesError}
          </div>
        ) : linesLoading && !linesData ? (
          <p className="mt-4 text-stone-500">Loading payout lines...</p>
        ) : !linesData || linesData.lines.length === 0 ? (
          <div className="mt-3 rounded-xl border border-stone-200 bg-stone-50 p-4 text-stone-600">
            No payout lines match this filter yet.
          </div>
        ) : (
          <>
            <div className="mt-3 space-y-2.5 md:hidden">
              {linesData.lines.map((line) => (
                <div
                  key={line.payableId}
                  className="rounded-xl border border-stone-200 bg-[#FCF9F3] p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-mono font-bold text-stone-900">
                        {line.orderNumber}
                      </div>
                      <div className="text-stone-700">{line.merchantName}</div>
                    </div>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${payableStatusBadgeClass(line.status)}`}
                    >
                      {formatPayableStatusLabel(line.status)}
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-600">
                    <span>{formatPayableKindLabel(line.kind)}</span>
                    <span className="text-sm font-extrabold text-stone-900">
                      {formatSignedInr(line.amountPaise)}
                    </span>
                  </div>
                  <div className="mt-1 text-[11px] text-stone-500">
                    Hold: {line.holdHours ?? 24}h · Release date: {formatIstDateTime(line.eligibleAt)}
                  </div>
                  <div className="mt-0.5 text-[11px] text-stone-600">
                    Destination:{' '}
                    <span className="font-mono">
                      {line.destinationMasked ?? 'Not configured'}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-3 hidden max-h-96 overflow-auto rounded-xl border border-[#E4DDD0] md:block">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 border-b border-[#E4DDD0] bg-[#FAF7F2] text-stone-500">
                  <tr>
                    <th className="px-3 py-2.5">Order</th>
                    <th className="px-3 py-2.5">Merchant</th>
                    <th className="px-3 py-2.5">Destination</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5">Hold</th>
                    <th className="px-3 py-2.5">Eligible Date</th>
                    <th className="px-3 py-2.5">Batch / UTR</th>
                    <th className="px-3 py-2.5 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {linesData.lines.map((line) => (
                    <tr key={line.payableId} className="hover:bg-[#FAF7F2]/60">
                      <td className="px-3 py-2.5">
                        <div className="font-mono font-bold text-[#18221D]">
                          {line.orderNumber}
                        </div>
                        <div className="text-[10px] text-stone-500">
                          {formatPayableKindLabel(line.kind)} ·{' '}
                          {formatSettlementOutcomeLabel(line.settlementOutcome, '') ||
                            formatIstDateTime(line.createdAt)}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-[#18221D]">
                          {line.merchantName}
                        </div>
                        {!line.accountVerified && (
                          <div className="text-[10px] font-semibold text-amber-800">
                            {line.accountConfigured ? 'Destination unverified' : 'Destination missing'}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[11px] text-stone-700">
                        {line.destinationMasked ?? 'Not configured'}
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${payableStatusBadgeClass(line.status)}`}
                        >
                          {formatPayableStatusLabel(line.status)}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-stone-600">
                        {line.holdHours ?? 24}h
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-stone-700">
                        {formatIstDateTime(line.eligibleAt)}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[11px] text-stone-600">
                        {line.utr
                          ? `UTR: ${line.utr}`
                          : line.batchId
                            ? `Batch ${line.batchId.slice(0, 8)}`
                            : '—'}
                      </td>
                      <td className="px-3 py-2.5 text-right font-extrabold text-[#18221D]">
                        {formatSignedInr(line.amountPaise)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Batches Table + Selected Batch Detail */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="rounded-2xl border border-stone-200 bg-white p-4 lg:col-span-5">
          <h3 className="text-sm font-extrabold text-stone-900">
            Payout Batches ({batches.length})
          </h3>
          {batches.length === 0 ? (
            <p className="mt-3 text-stone-500">No payout batches created yet.</p>
          ) : (
            <div className="mt-3 space-y-2">
              {batches.map((b) => {
                const isSelected = b.id === selectedBatchId;
                return (
                  <div
                    key={b.id}
                    className={`rounded-xl border p-3 transition ${
                      isSelected
                        ? 'border-stone-900 bg-stone-50'
                        : 'border-stone-200 bg-white hover:bg-stone-50/70'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => void handleSelectBatch(b.id)}
                        className="text-left"
                      >
                        <div className="font-mono font-bold text-stone-900">
                          Batch {b.id.slice(0, 8)}
                        </div>
                        <div className="text-[11px] text-stone-500">
                          {formatIstDateTime(b.createdAt)} · {b.createdByEmail}
                        </div>
                      </button>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${batchStatusBadgeClass(b.status)}`}
                      >
                        {formatPayoutBatchStatusLabel(b.status)}
                      </span>
                    </div>

                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-extrabold text-stone-900">
                          {formatInr(b.totalPaise)}
                        </span>{' '}
                        <span className="text-stone-500">
                          · {b.merchantCount} merchant(s) · {b.paidItemCount}/
                          {b.itemCount} paid
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleSelectBatch(b.id)}
                          className="rounded-lg border border-stone-300 px-2 py-1 text-[11px] font-semibold text-stone-700"
                        >
                          Open
                        </button>
                        <button
                          type="button"
                          disabled={downloadingId === b.id}
                          onClick={() => void handleDownloadCsv(b.id)}
                          className="inline-flex items-center gap-1 rounded-lg bg-stone-900 px-2 py-1 text-[11px] font-bold text-white disabled:opacity-50"
                        >
                          <Download className="h-3 w-3" />
                          {downloadingId === b.id ? '...' : 'CSV'}
                        </button>
                      </div>
                    </div>

                    {b.notes && (
                      <div className="mt-1.5 text-[11px] text-stone-600">{b.notes}</div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white p-5 lg:col-span-7">
          {!batchDetail ? (
            <div className="py-10 text-center text-stone-500">
              Select a payout batch on the left to export CSV or enter UTRs and mark items paid.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-stone-200 pb-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-mono text-sm font-extrabold text-stone-900">
                      Batch {batchDetail.id}
                    </h3>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${batchStatusBadgeClass(batchDetail.status)}`}
                    >
                      {formatPayoutBatchStatusLabel(batchDetail.status)}
                    </span>
                  </div>
                  <div className="mt-1 text-stone-600">
                    Total: <strong>{formatInr(batchDetail.totalPaise)}</strong> ·{' '}
                    {batchDetail.merchantCount} merchant(s) · Created{' '}
                    {formatIstDateTime(batchDetail.createdAt)}
                    {batchDetail.paidAt &&
                      ` · Paid ${formatIstDateTime(batchDetail.paidAt)}`}
                  </div>
                  {batchDetail.notes && (
                    <div className="mt-1 text-stone-500">Notes: {batchDetail.notes}</div>
                  )}
                </div>

                <button
                  type="button"
                  disabled={downloadingId === batchDetail.id}
                  onClick={() => void handleDownloadCsv(batchDetail.id)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-stone-900 px-3 py-2 font-bold text-white disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  {downloadingId === batchDetail.id
                    ? 'Downloading...'
                    : 'Download CSV'}
                </button>
              </div>

              <div className="space-y-2.5">
                <h4 className="font-extrabold text-stone-800">
                  Merchant Disbursement Items ({batchDetail.items.length})
                </h4>
                {batchDetail.items.map((item) => {
                  const isPaid = Boolean(item.paidAt);
                  return (
                    <div
                      key={item.id}
                      className="rounded-xl border border-stone-200 bg-stone-50/60 p-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="font-bold text-stone-900">
                            {item.merchantName}
                          </div>
                          <div className="text-[11px] text-stone-600">
                            Payee: {item.payeeName} · {formatPayoutMethodLabel(item.payoutMethod)} ·{' '}
                            <span className="font-mono">{item.destinationSnapshot}</span> ·{' '}
                            {item.payableCount} payable(s)
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-sm font-extrabold text-stone-900">
                            {formatInr(item.amountPaise)}
                          </div>
                          {isPaid ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-800">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Paid
                            </span>
                          ) : (
                            <span className="text-[11px] font-semibold text-amber-800">
                              Awaiting UTR
                            </span>
                          )}
                        </div>
                      </div>

                      {isPaid ? (
                        <div className="mt-2 rounded-lg bg-emerald-50 px-2.5 py-1.5 font-mono text-[11px] text-emerald-900">
                          UTR: <strong>{item.utr}</strong> · Paid{' '}
                          {item.paidAt ? formatIstDateTime(item.paidAt) : ''}
                        </div>
                      ) : (
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            value={utrInputs[item.id] ?? ''}
                            onChange={(e) =>
                              setUtrInputs((prev) => ({
                                ...prev,
                                [item.id]: e.target.value,
                              }))
                            }
                            placeholder="Enter bank / UPI UTR (e.g. UTR-HDFC-123456)"
                            className="min-w-[200px] flex-1 rounded-xl border border-stone-300 bg-white px-3 py-1.5 font-mono text-xs"
                          />
                          <button
                            type="button"
                            disabled={markingItemId === item.id}
                            onClick={() => void handleMarkItemPaid(batchDetail.id, item)}
                            className="rounded-xl bg-emerald-800 px-3 py-1.5 font-bold text-white hover:bg-emerald-900 disabled:opacity-50"
                          >
                            {markingItemId === item.id ? 'Saving...' : 'Mark paid'}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="space-y-2 border-t border-stone-200 pt-3">
                <h4 className="font-extrabold text-stone-800">
                  Included Order Payables ({batchDetail.payables.length})
                </h4>
                <div className="max-h-56 overflow-y-auto rounded-xl border border-stone-200">
                  <table className="w-full text-left text-[11px]">
                    <thead className="border-b border-stone-200 bg-stone-50 text-stone-500">
                      <tr>
                        <th className="px-3 py-2">Order</th>
                        <th className="px-3 py-2">Type</th>
                        <th className="px-3 py-2">Status</th>
                        <th className="px-3 py-2">Release date</th>
                        <th className="px-3 py-2 text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {batchDetail.payables.map((p) => (
                        <tr key={p.id}>
                          <td className="px-3 py-1.5 font-mono font-bold">
                            {p.orderNumber}
                          </td>
                          <td className="px-3 py-1.5 text-stone-700">
                            {formatPayableKindLabel(p.kind ?? 'PAYABLE')}
                          </td>
                          <td className="px-3 py-1.5 font-semibold">
                            {formatPayableStatusLabel(p.status)}
                          </td>
                          <td className="px-3 py-1.5 text-stone-500">
                            {formatIstDateTime(p.eligibleAt)}
                          </td>
                          <td className="px-3 py-1.5 text-right font-bold">
                            {formatSignedInr(p.amountPaise)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={confirmBatchOpen}
        title="Create payout batch?"
        message={
          preview
            ? `Lock ${preview.payableCount} ready payable(s) across ${preview.merchantCount} verified partner(s) totaling ${formatInr(preview.totalPaise)} into a new payout batch?`
            : 'Lock ready payables into a new payout batch?'
        }
        confirmLabel="Create batch"
        cancelLabel="Cancel"
        busy={creating}
        onConfirm={() => void handleCreateBatch()}
        onCancel={() => setConfirmBatchOpen(false)}
      />
    </div>
  );
}
