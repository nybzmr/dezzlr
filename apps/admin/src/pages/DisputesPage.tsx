import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Scale, X } from 'lucide-react';
import {
  DisputeResolution,
  formatDisputeKindLabel,
  formatDisputeResolutionLabel,
  formatDisputeStatusLabel,
  formatInr,
  formatIstDateTime,
  formatIstWindow,
  formatOrderStatusLabel,
  formatPayableStatusLabel,
  formatSellerDecisionLabel,
  formatSettlementOutcomeLabel,
} from '@dezzlr/shared';
import { AsyncButton, CollapsibleSection } from '@dezzlr/shared-ui';
import { ApiError, apiFetch } from '../lib/api';

interface AdminDisputeTimeline {
  orderCreatedAt: string | null;
  confirmedAt: string | null;
  pickupSlotStart: string | null;
  pickupSlotEnd: string | null;
  collectedAt: string | null;
  cancelledAt: string | null;
  noShowAt: string | null;
  sellerDecisionAt: string | null;
  disputeOpenedAt: string;
  disputeResolvedAt: string | null;
}

interface AdminDisputeItem {
  id: string;
  orderId: string;
  orderNumber: string;
  orderStatus: string;
  customerId: string;
  customerName: string;
  customerEmail: string;
  merchantId: string;
  businessName: string;
  kind: string;
  description: string;
  status: 'OPEN' | 'RESOLVED_CUSTOMER' | 'RESOLVED_MERCHANT' | string;
  resolution: DisputeResolution | null;
  adminNote: string | null;
  resolvedByAdminId: string | null;
  amountChargedPaise: number;
  foodSubtotalPaise: number;
  platformFeePaise: number;
  platformFeeTaxPaise: number;
  refundedPaise: number;
  settlementOutcome: string | null;
  sellerDecision: string | null;
  sellerDecisionNote: string | null;
  sellerDecisionAt: string | null;
  payableStatus: string | null;
  payableAmountPaise: number | null;
  timeline: AdminDisputeTimeline;
  createdAt: string;
  resolvedAt: string | null;
}

type DisputeFilter = 'ALL' | 'OPEN' | 'RESOLVED_CUSTOMER' | 'RESOLVED_MERCHANT';

function disputeStatusClass(status: string): string {
  if (status === 'OPEN') return 'bg-red-100 text-red-900';
  if (status === 'RESOLVED_CUSTOMER') return 'bg-amber-100 text-amber-900';
  return 'bg-emerald-100 text-[#0B5D3B]';
}

function buildTimelineEvents(d: AdminDisputeItem): Array<{ label: string; time: string }> {
  const events: Array<{ label: string; time: string | null }> = [
    { label: 'Order Created', time: d.timeline.orderCreatedAt },
    { label: 'Payment Confirmed', time: d.timeline.confirmedAt },
    {
      label: 'Pickup Window',
      time: d.timeline.pickupSlotStart
        ? d.timeline.pickupSlotEnd
          ? formatIstWindow(d.timeline.pickupSlotStart, d.timeline.pickupSlotEnd)
          : formatIstDateTime(d.timeline.pickupSlotStart)
        : null,
    },
    { label: 'Collected at Counter', time: d.timeline.collectedAt },
    { label: 'Customer Cancelled', time: d.timeline.cancelledAt },
    { label: 'Marked No-Show', time: d.timeline.noShowAt },
    {
      label: `Partner decision (${d.sellerDecision ? formatSellerDecisionLabel(d.sellerDecision) : 'None'})`,
      time: d.sellerDecision ? d.timeline.sellerDecisionAt : null,
    },
    { label: 'Dispute Opened', time: d.timeline.disputeOpenedAt },
    { label: 'Dispute Resolved', time: d.timeline.disputeResolvedAt },
  ];

  return events
    .filter((ev): ev is { label: string; time: string } => Boolean(ev.time))
    .map((ev) => ({
      label: ev.label,
      time:
        ev.label === 'Pickup Window'
          ? ev.time
          : formatIstDateTime(ev.time),
    }));
}

function computeRupeeMovements(
  d: AdminDisputeItem,
  resolution: DisputeResolution,
): {
  title: string;
  refundAdditionalPaise: number;
  refundTotalPaise: number;
  merchantSharePaise: number;
  platformRetainedPaise: number;
  payableNote: string;
} {
  const charged = d.amountChargedPaise;
  const food = d.foodSubtotalPaise;
  const priorRefunded = d.refundedPaise;
  const payableAmt = d.payableAmountPaise ?? food;
  const alreadyDisbursed = d.payableStatus === 'PAID' || d.payableStatus === 'BATCHED';

  if (resolution === 'REFUND_FULL') {
    const refundAdditionalPaise = Math.max(0, charged - priorRefunded);
    const refundTotalPaise = priorRefunded + refundAdditionalPaise;
    return {
      title: 'Refund Full (Food + Platform Fee)',
      refundAdditionalPaise,
      refundTotalPaise,
      merchantSharePaise: 0,
      platformRetainedPaise: Math.max(0, charged - refundTotalPaise),
      payableNote: alreadyDisbursed
        ? `Partner payable is already ${formatPayableStatusLabel(d.payableStatus)}; a negative recovery adjustment of -${formatInr(payableAmt)} will be deducted from the next payout batch.`
        : d.payableStatus && d.payableStatus !== 'VOID'
          ? `Held partner payable (${formatInr(payableAmt)}, currently ${formatPayableStatusLabel(d.payableStatus)}) will be voided.`
          : 'No active partner payable to reverse.',
    };
  }

  if (resolution === 'REFUND_FOOD_ONLY') {
    const refundAdditionalPaise = food;
    const refundTotalPaise = priorRefunded + refundAdditionalPaise;
    return {
      title: 'Refund Food Only (Retain Platform Fee)',
      refundAdditionalPaise,
      refundTotalPaise,
      merchantSharePaise: 0,
      platformRetainedPaise: Math.max(0, charged - refundTotalPaise),
      payableNote: alreadyDisbursed
        ? `Partner payable is already ${formatPayableStatusLabel(d.payableStatus)}; a negative recovery adjustment of -${formatInr(payableAmt)} will be deducted from the next payout batch.`
        : d.payableStatus && d.payableStatus !== 'VOID'
          ? `Held partner payable (${formatInr(payableAmt)}, currently ${formatPayableStatusLabel(d.payableStatus)}) will be voided.`
          : 'No active partner payable to reverse.',
    };
  }

  const merchantSharePaise = payableAmt;
  return {
    title: 'Uphold Merchant Decision',
    refundAdditionalPaise: 0,
    refundTotalPaise: priorRefunded,
    merchantSharePaise,
    platformRetainedPaise: Math.max(0, charged - priorRefunded - merchantSharePaise),
    payableNote:
      d.payableStatus === 'HELD_DISPUTE'
        ? `Freeze lifted: partner payable (${formatInr(merchantSharePaise)}) returns to ready for payout once hold hours pass.`
        : `Partner retains ${formatInr(merchantSharePaise)} (${d.payableStatus ? formatPayableStatusLabel(d.payableStatus) : 'no pending hold'}).`,
  };
}

export function DisputesPage({
  onMessage,
  onError,
  onOpenCountChange,
}: {
  onMessage: (msg: string) => void;
  onError: (err: string) => void;
  onOpenCountChange?: (count: number) => void;
}) {
  const [disputes, setDisputes] = useState<AdminDisputeItem[]>([]);
  const [filter, setFilter] = useState<DisputeFilter>('ALL');
  const [loading, setLoading] = useState(true);
  const [pendingAction, setPendingAction] = useState<{
    dispute: AdminDisputeItem;
    resolution: DisputeResolution;
  } | null>(null);
  const [adminNote, setAdminNote] = useState('');
  const [modalError, setModalError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadDisputes = useCallback(
    async (activeFilter = filter) => {
      setLoading(true);
      onError('');
      try {
        const qs = activeFilter === 'ALL' ? '' : `?status=${activeFilter}`;
        const res = await apiFetch<{ disputes: AdminDisputeItem[] }>(
          `/admin/disputes${qs}`,
        );
        setDisputes(res.disputes);
        if (activeFilter === 'ALL' || activeFilter === 'OPEN') {
          onOpenCountChange?.(
            res.disputes.filter((d) => d.status === 'OPEN').length,
          );
        }
      } catch (e) {
        onError(e instanceof ApiError ? e.message : 'Failed to load disputes');
      } finally {
        setLoading(false);
      }
    },
    [filter, onError, onOpenCountChange],
  );

  useEffect(() => {
    void loadDisputes(filter);
  }, [filter, loadDisputes]);

  useEffect(() => {
    if (!pendingAction) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) setPendingAction(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pendingAction, submitting]);

  const openConfirmModal = (
    dispute: AdminDisputeItem,
    resolution: DisputeResolution,
  ) => {
    setModalError('');
    setPendingAction({ dispute, resolution });
    if (resolution === 'REFUND_FULL') {
      setAdminNote('Full refund approved after dispute review');
    } else if (resolution === 'REFUND_FOOD_ONLY') {
      setAdminNote('Food subtotal refunded; platform fee retained');
    } else {
      setAdminNote('Verified merchant evidence; order decision upheld');
    }
  };

  const confirmResolve = async () => {
    if (!pendingAction || submitting) return;
    const cleanNote = adminNote.trim();
    if (cleanNote.length < 3) {
      setModalError('Please enter at least 3 characters in the admin resolution note.');
      return;
    }
    setSubmitting(true);
    setModalError('');
    onError('');
    onMessage('');
    try {
      const res = await apiFetch<{
        orderNumber: string;
        status: string;
        resolution: string;
        negativeAdjustmentPaise: number;
      }>(`/admin/disputes/${pendingAction.dispute.id}/resolve`, {
        method: 'POST',
        body: JSON.stringify({
          resolution: pendingAction.resolution,
          note: cleanNote,
        }),
      });
      const adjSuffix =
        res.negativeAdjustmentPaise < 0
          ? ` Post-payout adjustment recorded: ${formatInr(res.negativeAdjustmentPaise)}.`
          : '';
      setPendingAction(null);
      onMessage(
        `Dispute for ${res.orderNumber} resolved (${formatDisputeResolutionLabel(res.resolution)}).${adjSuffix}`,
      );
      await loadDisputes(filter);
    } catch (e) {
      const text = e instanceof ApiError ? e.message : 'Failed to resolve dispute';
      setModalError(text);
      onError(text);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E4DDD0] bg-white p-4">
        <div>
          <h1 className="flex items-center gap-2 text-base font-extrabold text-[#18221D]">
            <Scale className="h-4 w-4 text-[#0B5D3B]" />
            Customer Disputes Queue
          </h1>
          <p className="text-stone-500">
            Review customer reason, timeline, and merchant decision before refunding or releasing payout holds.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(['ALL', 'OPEN', 'RESOLVED_CUSTOMER', 'RESOLVED_MERCHANT'] as DisputeFilter[]).map(
            (key) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`rounded-xl px-3 py-1.5 font-bold transition ${
                  filter === key
                    ? 'bg-[#0B5D3B] text-white'
                    : 'border border-[#D8D0C2] bg-[#FAF7F2] text-stone-700 hover:bg-stone-100'
                }`}
              >
                {key === 'ALL' ? 'All' : formatDisputeStatusLabel(key)}
              </button>
            ),
          )}
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadDisputes(filter)}
            className="inline-flex items-center gap-1 rounded-xl border border-[#D8D0C2] bg-white px-3 py-1.5 font-bold text-[#18221D] hover:bg-stone-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            {loading ? 'Refreshing...' : 'Refresh'}
          </button>
        </div>
      </div>

      {loading && disputes.length === 0 ? (
        <div className="space-y-3">
          {[1, 2].map((i) => (
            <div key={i} className="h-40 animate-pulse rounded-2xl border border-[#E4DDD0] bg-white" />
          ))}
        </div>
      ) : disputes.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#D8D0C2] bg-white p-8 text-center text-stone-500">
          No disputes match the current filter.
        </div>
      ) : (
        <div className="space-y-4">
          {disputes.map((d) => {
            const timelineEvents = buildTimelineEvents(d);
            const totalFeePaise = d.platformFeePaise + d.platformFeeTaxPaise;
            const foodAlreadyRefunded = d.refundedPaise >= d.foodSubtotalPaise;

            return (
              <div
                key={d.id}
                className="space-y-3 rounded-2xl border border-[#E4DDD0] bg-white p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-extrabold text-[#18221D]">
                        {d.orderNumber}
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${disputeStatusClass(d.status)}`}
                      >
                        {formatDisputeStatusLabel(d.status)}
                      </span>
                      <span className="rounded bg-[#FAF7F2] px-2 py-0.5 text-[10px] font-bold text-stone-800">
                        {formatDisputeKindLabel(d.kind)}
                      </span>
                      {d.payableStatus && (
                        <span className="rounded bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                          Payable: {formatPayableStatusLabel(d.payableStatus)}
                        </span>
                      )}
                    </div>
                    <div className="mt-1 text-stone-600">
                      Customer: <strong>{d.customerName}</strong> ({d.customerEmail}) · Store:{' '}
                      <strong>{d.businessName}</strong> · Order Status:{' '}
                      <strong>{formatOrderStatusLabel(d.orderStatus)}</strong>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-3 rounded-xl border border-[#E4DDD0] bg-[#FAF7F2] px-3 py-2 text-[11px]">
                    <div>
                      Charged: <strong>{formatInr(d.amountChargedPaise)}</strong>
                    </div>
                    <div>
                      Food: <strong>{formatInr(d.foodSubtotalPaise)}</strong>
                    </div>
                    <div>
                      Platform Fee: <strong>{formatInr(totalFeePaise)}</strong>
                    </div>
                    <div>
                      Refunded: <strong>{formatInr(d.refundedPaise)}</strong>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <div className="rounded-xl border border-[#E4DDD0] bg-[#FAF7F2] p-3">
                    <div className="font-bold text-[#18221D]">Customer Reason</div>
                    <p className="mt-1 text-stone-700">{d.description}</p>
                    <div className="mt-1 text-[11px] text-stone-500">
                      Opened: {formatIstDateTime(d.createdAt)}
                    </div>
                  </div>

                  <div className="rounded-xl border border-[#E4DDD0] bg-[#FAF7F2] p-3">
                    <div className="font-bold text-[#18221D]">
                      Merchant Decision & Note
                    </div>
                    <div className="mt-1 text-stone-700">
                      Decision:{' '}
                      <strong>
                        {d.sellerDecision
                          ? formatSellerDecisionLabel(d.sellerDecision)
                          : 'None recorded'}
                      </strong>
                      {d.settlementOutcome && (
                        <span className="ml-2 text-[11px] text-stone-500">
                          ({formatSettlementOutcomeLabel(d.settlementOutcome)})
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-stone-600">
                      Note: {d.sellerDecisionNote ?? 'No merchant note provided'}
                    </p>
                    {d.sellerDecisionAt && (
                      <div className="mt-1 text-[11px] text-stone-500">
                        Decided: {formatIstDateTime(d.sellerDecisionAt)}
                      </div>
                    )}
                  </div>
                </div>

                <CollapsibleSection
                  title="Order & Dispute Timeline"
                  badge={`${timelineEvents.length} events`}
                  defaultOpen={false}
                >
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-4">
                    {timelineEvents.map((ev) => (
                      <div
                        key={ev.label}
                        className="rounded-lg bg-[#FAF7F2] px-2.5 py-1.5 text-[11px]"
                      >
                        <div className="font-semibold text-[#18221D]">{ev.label}</div>
                        <div className="text-stone-500">{ev.time}</div>
                      </div>
                    ))}
                  </div>
                </CollapsibleSection>

                {d.status === 'OPEN' ? (
                  <div className="flex flex-wrap items-center justify-end gap-2 border-t border-stone-100 pt-3">
                    <button
                      type="button"
                      onClick={() => openConfirmModal(d, 'REFUND_FULL')}
                      className="rounded-xl bg-red-700 px-3.5 py-2 font-bold text-white hover:bg-red-800"
                    >
                      Refund Full
                    </button>
                    <button
                      type="button"
                      disabled={foodAlreadyRefunded}
                      title={
                        foodAlreadyRefunded
                          ? 'Food subtotal has already been refunded'
                          : undefined
                      }
                      onClick={() => openConfirmModal(d, 'REFUND_FOOD_ONLY')}
                      className="rounded-xl bg-amber-600 px-3.5 py-2 font-bold text-white hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      Refund Food Only
                    </button>
                    <button
                      type="button"
                      onClick={() => openConfirmModal(d, 'UPHELD')}
                      className="rounded-xl bg-[#0B5D3B] px-3.5 py-2 font-bold text-white hover:bg-[#08452B]"
                    >
                      Uphold Merchant
                    </button>
                  </div>
                ) : (
                  <div className="rounded-xl border border-[#E4DDD0] bg-[#FAF7F2] px-3 py-2 text-stone-700">
                    Resolved as{' '}
                    <strong>
                      {d.resolution
                        ? formatDisputeResolutionLabel(d.resolution)
                        : formatDisputeStatusLabel(d.status)}
                    </strong>
                    {d.resolvedAt ? ` on ${formatIstDateTime(d.resolvedAt)}` : ''}
                    {d.adminNote ? ` · Admin note: ${d.adminNote}` : ''}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Confirmation Dialog with Exact Rupee Movements */}
      {pendingAction && (() => {
        const movements = computeRupeeMovements(
          pendingAction.dispute,
          pendingAction.resolution,
        );
        const charged = pendingAction.dispute.amountChargedPaise;
        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
            role="dialog"
            aria-modal="true"
            onClick={() => {
              if (!submitting) setPendingAction(null);
            }}
          >
            <div
              className="max-h-[90vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-2xl border border-[#E4DDD0] bg-white p-6 shadow-xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-base font-extrabold text-[#18221D]">
                    Confirm: {movements.title}
                  </h3>
                  <p className="mt-0.5 text-stone-600">
                    Order <strong>{pendingAction.dispute.orderNumber}</strong> ·{' '}
                    {pendingAction.dispute.businessName}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setPendingAction(null)}
                  aria-label="Close modal"
                  className="rounded-lg p-1 text-stone-400 hover:bg-stone-100 disabled:opacity-40"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {modalError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">
                  {modalError}
                </div>
              )}

              <div className="space-y-2 rounded-xl border border-[#E4DDD0] bg-[#FAF7F2] p-4">
                <div className="text-[11px] font-bold uppercase tracking-wide text-stone-500">
                  Exact Rupee Movements (Charged: {formatInr(charged)})
                </div>
                <div className="flex justify-between">
                  <span>Additional refund to customer now:</span>
                  <strong className="text-red-700">
                    {formatInr(movements.refundAdditionalPaise)}
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span>Total refunded to customer:</span>
                  <strong>{formatInr(movements.refundTotalPaise)}</strong>
                </div>
                <div className="flex justify-between">
                  <span>Merchant net share:</span>
                  <strong className="text-[#0B5D3B]">
                    {formatInr(movements.merchantSharePaise)}
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span>Platform retained fee:</span>
                  <strong>{formatInr(movements.platformRetainedPaise)}</strong>
                </div>
                <div className="border-t border-[#E4DDD0] pt-2 text-[11px] text-stone-600">
                  {movements.payableNote}
                </div>
              </div>

              <label className="block font-bold text-[#18221D]">
                Admin Resolution Note (sent to customer & merchant)
                <textarea
                  rows={3}
                  maxLength={600}
                  disabled={submitting}
                  value={adminNote}
                  onChange={(e) => setAdminNote(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] p-2.5 text-xs font-normal disabled:opacity-60"
                />
              </label>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setPendingAction(null)}
                  className="rounded-xl border border-[#D8D0C2] px-4 py-2 font-semibold text-stone-700 disabled:opacity-50"
                >
                  Cancel
                </button>
                <AsyncButton
                  type="button"
                  busy={submitting}
                  busyLabel="Resolving..."
                  onClick={() => void confirmResolve()}
                  className="rounded-xl bg-[#0B5D3B] px-4 py-2 font-bold text-white hover:bg-[#08452B]"
                >
                  Confirm Resolution
                </AsyncButton>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
