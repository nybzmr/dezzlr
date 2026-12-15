import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Scale } from 'lucide-react';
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
  return 'bg-emerald-100 text-emerald-900';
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

  const openConfirmModal = (
    dispute: AdminDisputeItem,
    resolution: DisputeResolution,
  ) => {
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
    if (!pendingAction) return;
    const cleanNote = adminNote.trim();
    if (!cleanNote) {
      onError('Please enter an admin resolution note.');
      return;
    }
    setSubmitting(true);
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
      onMessage(
        `Dispute for ${res.orderNumber} resolved (${formatDisputeResolutionLabel(res.resolution)}).${adjSuffix}`,
      );
      setPendingAction(null);
      await loadDisputes(filter);
    } catch (e) {
      onError(e instanceof ApiError ? e.message : 'Failed to resolve dispute');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-4">
        <div>
          <h2 className="flex items-center gap-2 text-base font-extrabold text-stone-900">
            <Scale className="h-4 w-4 text-stone-800" />
            Customer Disputes Queue
          </h2>
          <p className="text-stone-500">
            Review customer reason, order timeline, and seller decision before refunding or releasing merchant payout holds.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(['ALL', 'OPEN', 'RESOLVED_CUSTOMER', 'RESOLVED_MERCHANT'] as DisputeFilter[]).map(
            (key) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`rounded-xl px-3 py-1.5 font-bold ${
                  filter === key
                    ? 'bg-stone-900 text-white'
                    : 'border border-stone-200 bg-white text-stone-600 hover:bg-stone-50'
                }`}
              >
                {key === 'ALL' ? 'All' : formatDisputeStatusLabel(key)}
              </button>
            ),
          )}
          <button
            type="button"
            onClick={() => void loadDisputes(filter)}
            className="inline-flex items-center gap-1 rounded-xl border border-stone-200 px-3 py-1.5 font-semibold text-stone-700"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {disputes.length === 0 ? (
        <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-stone-500">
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
                className="space-y-3 rounded-2xl border border-stone-200 bg-white p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-extrabold text-stone-900">
                        {d.orderNumber}
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${disputeStatusClass(d.status)}`}
                      >
                        {formatDisputeStatusLabel(d.status)}
                      </span>
                      <span className="rounded bg-stone-100 px-2 py-0.5 text-[10px] font-bold text-stone-800">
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

                  <div className="flex flex-wrap gap-3 rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-[11px]">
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
                  <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-3">
                    <div className="font-bold text-stone-800">Customer Reason</div>
                    <p className="mt-1 text-stone-700">{d.description}</p>
                    <div className="mt-1 text-[11px] text-stone-500">
                      Opened: {formatIstDateTime(d.createdAt)}
                    </div>
                  </div>

                  <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-3">
                    <div className="font-bold text-stone-800">
                      Merchant Decision & Note
                    </div>
                    <div className="mt-1 text-stone-700">
                      Decision:{' '}
                      <strong>
                        {d.sellerDecision
                          ? formatSellerDecisionLabel(d.sellerDecision)
                          : 'None recorded (collected / other)'}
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

                <div className="rounded-xl border border-stone-200 p-3">
                  <div className="mb-2 font-bold text-stone-800">Order Timeline</div>
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-4">
                    {timelineEvents.map((ev) => (
                      <div
                        key={ev.label}
                        className="rounded-lg bg-stone-50 px-2.5 py-1.5 text-[11px]"
                      >
                        <div className="font-semibold text-stone-800">{ev.label}</div>
                        <div className="text-stone-500">{ev.time}</div>
                      </div>
                    ))}
                  </div>
                </div>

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
                      className="rounded-xl bg-emerald-800 px-3.5 py-2 font-bold text-white hover:bg-emerald-900"
                    >
                      Uphold Merchant
                    </button>
                  </div>
                ) : (
                  <div className="rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-stone-700">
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
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="w-full max-w-lg space-y-4 rounded-2xl border border-stone-200 bg-white p-6 shadow-xl">
              <div>
                <h3 className="text-base font-extrabold text-stone-900">
                  Confirm: {movements.title}
                </h3>
                <p className="mt-0.5 text-stone-600">
                  Order <strong>{pendingAction.dispute.orderNumber}</strong> ·{' '}
                  {pendingAction.dispute.businessName}
                </p>
              </div>

              <div className="space-y-2 rounded-xl border border-stone-200 bg-stone-50 p-4">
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
                  <strong className="text-emerald-800">
                    {formatInr(movements.merchantSharePaise)}
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span>Platform retained fee:</span>
                  <strong>{formatInr(movements.platformRetainedPaise)}</strong>
                </div>
                <div className="border-t border-stone-200 pt-2 text-[11px] text-stone-600">
                  {movements.payableNote}
                </div>
              </div>

              <div>
                <label className="block font-bold text-stone-700">
                  Admin Resolution Note (sent to customer & merchant)
                </label>
                <textarea
                  rows={3}
                  maxLength={600}
                  value={adminNote}
                  onChange={(e) => setAdminNote(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-stone-300 p-2.5 text-xs"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setPendingAction(null)}
                  className="rounded-xl border border-stone-300 px-4 py-2 font-semibold text-stone-700"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void confirmResolve()}
                  className="rounded-xl bg-stone-900 px-4 py-2 font-bold text-white disabled:opacity-50"
                >
                  {submitting ? 'Resolving...' : 'Confirm Resolution'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
