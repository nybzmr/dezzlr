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
  formatIstDate,
  formatIstDateTime,
  formatPayableKindLabel,
  formatPayableStatusLabel,
  formatPayoutBatchStatusLabel,
  formatPayoutMethodLabel,
  formatSettlementOutcomeLabel,
  formatSignedInr,
} from '@dezzlr/shared';
import { ActionDialog, AsyncButton, ConfirmDialog } from '@dezzlr/shared-ui';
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

type PayoutSubTab = 'ELIGIBLE' | 'BATCHES' | 'LINES';
type PayableLineFilter =
  | 'ALL'
  | 'PENDING_HOLD'
  | 'ELIGIBLE'
  | 'HELD_DISPUTE'
  | 'BATCHED'
  | 'PAID'
  | 'VOID';

function payableStatusBadgeClass(status: string): string {
  if (status === 'ELIGIBLE' || status === 'PAID') return 'bg-emerald-100 text-[#0B5D3B]';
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
  if (status === 'PAID') return 'bg-emerald-100 text-[#0B5D3B]';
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
  const [subTab, setSubTab] = useState<PayoutSubTab>('ELIGIBLE');
  const [preview, setPreview] = useState<EligiblePreviewResponse | null>(null);
  const [batches, setBatches] = useState<PayoutBatchSummary[]>([]);
  const [linesData, setLinesData] = useState<AdminPayableLinesResponse | null>(null);
  const [lineFilter, setLineFilter] = useState<PayableLineFilter>('ALL');
  const [selectedBatchId, setSelectedBatchId] = useState<string | null>(null);
  const [batchDetail, setBatchDetail] = useState<PayoutBatchDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const [batchNotes, setBatchNotes] = useState('');
  const [loading, setLoading] = useState(true);
  const [linesLoading, setLinesLoading] = useState(false);
  const [linesError, setLinesError] = useState('');

  const [confirmBatchOpen, setConfirmBatchOpen] = useState(false);
  const [batchErr, setBatchErr] = useState('');
  const [creating, setCreating] = useState(false);

  const [downloadingIds, setDownloadingIds] = useState<Set<string>>(() => new Set());
  const [utrTarget, setUtrTarget] = useState<{
    batchId: string;
    item: PayoutBatchItem;
  } | null>(null);
  const [utrErr, setUtrErr] = useState('');
  const [markingPaid, setMarkingPaid] = useState(false);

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
      setLoadingDetail(true);
      try {
        const detail = await apiFetch<PayoutBatchDetail>(
          `/admin/payouts/batches/${batchId}`,
        );
        setBatchDetail(detail);
      } catch (e) {
        onError(e instanceof ApiError ? e.message : 'Failed to load batch detail');
      } finally {
        setLoadingDetail(false);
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
    // Initial mount load
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSelectBatch = async (batchId: string) => {
    setSelectedBatchId(batchId);
    onError('');
    await loadDetail(batchId);
  };

  const handleCreateBatch = async () => {
    if (!preview || preview.merchantCount === 0 || creating) return;
    setCreating(true);
    setBatchErr('');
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
      setConfirmBatchOpen(false);
      setSubTab('BATCHES');
      onMessage(
        `Created payout batch ${created.id.slice(0, 8)} for ${created.merchantCount} merchant(s) totaling ${formatInr(created.totalPaise)}.`,
      );
      await loadOverview(created.id);
    } catch (e) {
      const text = e instanceof ApiError ? e.message : 'Failed to create payout batch';
      setBatchErr(text);
      onError(text);
    } finally {
      setCreating(false);
    }
  };

  const handleDownloadCsv = async (batchId: string) => {
    if (downloadingIds.has(batchId)) return;
    setDownloadingIds((prev) => new Set(prev).add(batchId));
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
      setDownloadingIds((prev) => {
        const next = new Set(prev);
        next.delete(batchId);
        return next;
      });
    }
  };

  const handleMarkItemPaid = async (utrValue: string) => {
    if (!utrTarget || markingPaid) return;
    const utr = utrValue.trim();
    if (utr.length < 3 || utr.length > 60) {
      setUtrErr('Please enter a valid UTR / bank reference (3 to 60 characters).');
      return;
    }
    setMarkingPaid(true);
    setUtrErr('');
    onError('');
    onMessage('');
    try {
      const { batchId, item } = utrTarget;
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
      setUtrTarget(null);
      onMessage(
        `Marked ${item.merchantName} paid (${utr}). Batch status: ${formatPayoutBatchStatusLabel(res.status)} (${res.paidItemCount}/${res.totalItemCount} paid).`,
      );
      await loadOverview(batchId);
    } catch (e) {
      const text = e instanceof ApiError ? e.message : 'Failed to mark payout item paid';
      setUtrErr(text);
      onError(text);
    } finally {
      setMarkingPaid(false);
    }
  };

  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-[#18221D]">
            Finance → Payouts
          </h1>
          <p className="text-xs text-stone-600">
            Track order payables from hold release to batch export and manual bank/UPI transfer with UTR confirmation.
          </p>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => void loadOverview()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[#D8D0C2] bg-white px-3.5 py-2 font-bold text-[#18221D] hover:bg-stone-50 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          {loading ? 'Refreshing...' : 'Refresh'}
        </button>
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
          <div className="text-[11px] font-semibold text-stone-500">Excluded / Needs Review</div>
          <div className="mt-1 text-xl font-extrabold text-[#18221D]">
            {preview?.skipped.length ?? 0} merchant(s)
          </div>
          <div className="mt-1 text-[11px] text-stone-500">
            Verify destination accounts under Merchants & KYC
          </div>
        </div>
      </div>

      {/* Focused Sub-tabs to prevent bloated multi-workflow stacking */}
      <div className="flex flex-wrap gap-1.5 border-b border-[#E4DDD0] pb-2">
        {(
          [
            ['ELIGIBLE', `1. Eligible & Create Batch (${preview?.merchantCount ?? 0})`],
            ['BATCHES', `2. Payout Batches & UTR (${batches.length})`],
            ['LINES', `3. All Payout Lines (${linesData?.totals.totalCount ?? 0})`],
          ] as Array<[PayoutSubTab, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setSubTab(key)}
            className={`rounded-xl px-4 py-2 font-bold transition ${
              subTab === key
                ? 'bg-[#0B5D3B] text-white'
                : 'bg-white text-stone-700 hover:bg-stone-100'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {subTab === 'ELIGIBLE' && (
        <div className="rounded-2xl border border-[#E4DDD0] bg-white p-5">
          <div>
            <h2 className="flex items-center gap-2 text-base font-extrabold text-[#18221D]">
              <IndianRupee className="h-4 w-4 text-[#0B5D3B]" />
              Eligible Payables Preview
            </h2>
            <p className="mt-0.5 text-stone-500">
              Net eligible balances per merchant (verified payout accounts, hold elapsed, no open disputes).
            </p>
          </div>

          {loading && !preview ? (
            <div className="mt-4 h-36 animate-pulse rounded-xl bg-[#FAF7F2]" />
          ) : preview ? (
            <div className="mt-4 space-y-4">
              {preview.merchants.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#D8D0C2] bg-[#FAF7F2] p-6 text-center text-stone-600">
                  No ready eligible payables with a positive balance and verified payout account right now.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#E4DDD0] text-stone-500">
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
                          <td className="py-2 pr-3 font-bold text-[#18221D]">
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
                          <td className="py-2 text-right font-extrabold text-[#0B5D3B]">
                            {formatInr(m.amountPaise)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="border-t border-[#D8D0C2] font-extrabold text-[#18221D]">
                      <tr>
                        <td colSpan={3} className="py-2 pr-3">
                          Ready to Batch ({preview.merchantCount} merchant
                          {preview.merchantCount === 1 ? '' : 's'}, {preview.payableCount}{' '}
                          item{preview.payableCount === 1 ? '' : 's'})
                        </td>
                        <td className="py-2 pr-3" />
                        <td className="py-2 text-right text-sm text-[#0B5D3B]">
                          {formatInr(preview.totalPaise)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E4DDD0] bg-[#FAF7F2] p-3">
                <input
                  type="text"
                  disabled={creating}
                  value={batchNotes}
                  onChange={(e) => setBatchNotes(e.target.value)}
                  maxLength={500}
                  placeholder="Optional batch notes (e.g., Weekly NEFT/UPI payout run)"
                  className="min-w-0 flex-1 rounded-xl border border-[#D8D0C2] bg-white px-3 py-2 text-xs sm:min-w-[240px]"
                />
                <AsyncButton
                  type="button"
                  busy={creating}
                  busyLabel="Creating Batch..."
                  disabled={preview.merchantCount === 0}
                  onClick={() => {
                    setBatchErr('');
                    setConfirmBatchOpen(true);
                  }}
                  className="rounded-xl bg-[#0B5D3B] px-4 py-2 text-xs font-bold text-white hover:bg-[#084A2E]"
                >
                  Create Batch ({formatInr(preview.totalPaise)})
                </AsyncButton>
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
          ) : null}
        </div>
      )}

      {subTab === 'BATCHES' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="rounded-2xl border border-[#E4DDD0] bg-white p-4 lg:col-span-5">
            <h2 className="text-sm font-extrabold text-[#18221D]">
              Payout Batches ({batches.length})
            </h2>
            {batches.length === 0 ? (
              <p className="mt-3 text-stone-500">No payout batches created yet.</p>
            ) : (
              <div className="mt-3 space-y-2">
                {batches.map((b) => {
                  const isSelected = b.id === selectedBatchId;
                  const exporting = downloadingIds.has(b.id);
                  return (
                    <div
                      key={b.id}
                      className={`rounded-xl border p-3 transition ${
                        isSelected
                          ? 'border-[#0B5D3B] bg-emerald-50/50'
                          : 'border-[#E4DDD0] bg-white hover:bg-[#FAF7F2]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => void handleSelectBatch(b.id)}
                          className="text-left"
                        >
                          <div className="font-mono font-bold text-[#18221D]">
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
                          <span className="font-extrabold text-[#18221D]">
                            {formatInr(b.totalPaise)}
                          </span>{' '}
                          <span className="text-stone-500">
                            · {b.merchantCount} merchant(s) · {b.paidItemCount}/{b.itemCount} paid
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleSelectBatch(b.id)}
                            className="rounded-lg border border-[#D8D0C2] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#18221D]"
                          >
                            Open
                          </button>
                          <AsyncButton
                            type="button"
                            busy={exporting}
                            busyLabel="..."
                            icon={<Download className="h-3 w-3" />}
                            onClick={() => void handleDownloadCsv(b.id)}
                            className="rounded-lg bg-[#0B5D3B] px-2.5 py-1 text-[11px] font-bold text-white"
                          >
                            CSV
                          </AsyncButton>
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

          <div className="rounded-2xl border border-[#E4DDD0] bg-white p-5 lg:col-span-7">
            {loadingDetail ? (
              <div className="h-48 animate-pulse rounded-xl bg-[#FAF7F2]" />
            ) : !batchDetail ? (
              <div className="py-10 text-center text-stone-500">
                Select a payout batch on the left to export CSV or mark items paid with UTR references.
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E4DDD0] pb-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-mono text-sm font-extrabold text-[#18221D]">
                        Batch {batchDetail.id.slice(0, 12)}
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

                  <AsyncButton
                    type="button"
                    busy={downloadingIds.has(batchDetail.id)}
                    busyLabel="Downloading..."
                    icon={<Download className="h-3.5 w-3.5" />}
                    onClick={() => void handleDownloadCsv(batchDetail.id)}
                    className="rounded-xl bg-[#0B5D3B] px-3.5 py-2 font-bold text-white hover:bg-[#08452B]"
                  >
                    Download CSV
                  </AsyncButton>
                </div>

                <div className="space-y-2.5">
                  <h4 className="font-extrabold text-[#18221D]">
                    Merchant Disbursement Items ({batchDetail.items.length})
                  </h4>
                  {batchDetail.items.map((item) => {
                    const isPaid = Boolean(item.paidAt);
                    return (
                      <div
                        key={item.id}
                        className="rounded-xl border border-[#E4DDD0] bg-[#FAF7F2] p-3.5"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <div className="font-bold text-[#18221D]">
                              {item.merchantName}
                            </div>
                            <div className="text-[11px] text-stone-600">
                              Payee: {item.payeeName} · {formatPayoutMethodLabel(item.payoutMethod)} ·{' '}
                              <span className="font-mono">{item.destinationSnapshot}</span> ·{' '}
                              {item.payableCount} payable(s)
                            </div>
                          </div>
                          <div className="text-right">
                            <div className="text-sm font-extrabold text-[#18221D]">
                              {formatInr(item.amountPaise)}
                            </div>
                            {isPaid ? (
                              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0B5D3B]">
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
                          <div className="mt-2 rounded-lg bg-emerald-50 px-2.5 py-1.5 font-mono text-[11px] text-emerald-950">
                            UTR: <strong>{item.utr}</strong> · Paid{' '}
                            {item.paidAt ? formatIstDateTime(item.paidAt) : ''}
                          </div>
                        ) : (
                          <div className="mt-2 flex justify-end">
                            <button
                              type="button"
                              onClick={() => {
                                setUtrErr('');
                                setUtrTarget({ batchId: batchDetail.id, item });
                              }}
                              className="rounded-xl bg-[#0B5D3B] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#08452B]"
                            >
                              Enter UTR & Mark Paid
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="space-y-2 border-t border-[#E4DDD0] pt-3">
                  <h4 className="font-extrabold text-[#18221D]">
                    Included Order Payables ({batchDetail.payables.length})
                  </h4>
                  <div className="max-h-56 overflow-auto rounded-xl border border-[#E4DDD0]">
                    <table className="w-full text-left text-[11px]">
                      <thead className="border-b border-[#E4DDD0] bg-[#FAF7F2] text-stone-500">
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
      )}

      {subTab === 'LINES' && (
        <div className="rounded-2xl border border-[#E4DDD0] bg-white p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-extrabold text-[#18221D]">
                All Payout Lines ({linesData?.totals.totalCount ?? 0})
              </h2>
              <p className="mt-0.5 text-stone-500">
                Every order-level merchant payable and adjustment with IST release schedule.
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
                    disabled={linesLoading}
                    onClick={() => {
                      setLineFilter(statusKey);
                      void loadLines(statusKey);
                    }}
                    className={`rounded-xl px-2.5 py-1 text-[11px] font-semibold transition disabled:opacity-60 ${
                      lineFilter === statusKey
                        ? 'bg-[#0B5D3B] text-white'
                        : 'border border-[#D8D0C2] bg-[#FAF7F2] text-stone-700 hover:bg-stone-100'
                    }`}
                  >
                    {statusKey === 'ALL' ? 'All' : formatPayableStatusLabel(statusKey)} ({count})
                  </button>
                );
              })}
            </div>
          </div>

          {linesError ? (
            <div className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-red-800">
              {linesError}
            </div>
          ) : linesLoading && !linesData ? (
            <div className="mt-4 h-40 animate-pulse rounded-xl bg-[#FAF7F2]" />
          ) : !linesData || linesData.lines.length === 0 ? (
            <div className="mt-3 rounded-xl border border-dashed border-[#D8D0C2] bg-[#FAF7F2] p-6 text-center text-stone-600">
              No payout lines match this filter yet.
            </div>
          ) : (
            <>
              <div className="mt-3 space-y-2.5 md:hidden">
                {linesData.lines.map((line) => (
                  <div
                    key={line.payableId}
                    className="rounded-xl border border-[#E4DDD0] bg-[#FAF7F2] p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-mono font-bold text-[#18221D]">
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
                      <span className="text-sm font-extrabold text-[#18221D]">
                        {formatSignedInr(line.amountPaise)}
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] text-stone-500">
                      Hold: {line.holdHours ?? 24}h · Release: {formatIstDateTime(line.eligibleAt)}
                    </div>
                    <div className="mt-0.5 text-[11px] text-stone-600">
                      Destination: <span className="font-mono">{line.destinationMasked ?? 'Not configured'}</span>
                      {line.utr && (
                        <>
                          {' '}· UTR: <strong className="font-mono">{line.utr}</strong>
                          {line.paidAt ? ` (${formatIstDate(line.paidAt)})` : ''}
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <div className="mt-3 hidden max-h-[520px] overflow-auto rounded-xl border border-[#E4DDD0] md:block">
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
      )}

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
        error={batchErr || undefined}
        onConfirm={() => void handleCreateBatch()}
        onCancel={() => {
          setBatchErr('');
          setConfirmBatchOpen(false);
        }}
      />

      <ActionDialog
        open={Boolean(utrTarget)}
        title={`Mark ${utrTarget?.item.merchantName ?? ''} paid?`}
        message={
          utrTarget
            ? `Amount: ${formatInr(utrTarget.item.amountPaise)} · Destination: ${utrTarget.item.destinationSnapshot}`
            : ''
        }
        inputLabel="Bank / UPI UTR Reference"
        inputPlaceholder="e.g. UTR-HDFC-20261215-01"
        minLength={3}
        maxLength={60}
        required
        confirmLabel="Confirm Payment UTR"
        tone="primary"
        busy={markingPaid}
        error={utrErr || undefined}
        onConfirm={(val) => void handleMarkItemPaid(val)}
        onCancel={() => {
          setUtrErr('');
          setUtrTarget(null);
        }}
      />
    </div>
  );
}
