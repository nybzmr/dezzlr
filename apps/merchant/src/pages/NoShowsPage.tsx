import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Clock, RefreshCw, X, XCircle } from 'lucide-react';
import {
  formatInr,
  formatIstDateTime,
  formatSellerDecisionLabel,
  formatSettlementOutcomeLabel,
} from '@dezzlr/shared';
import { AsyncButton, useToast } from '@dezzlr/shared-ui';
import { ApiError, apiFetch } from '../lib/api';
import { useMerchantI18n } from '../lib/i18n';

interface NoShowOrder {
  orderId: string;
  orderNumber: string;
  status: string;
  locationId: string;
  locationName: string;
  customerFirstName: string;
  noShowAt: string | null;
  sellerDecision: string;
  sellerDecisionAt: string | null;
  deadlineAt: string | null;
  sellerDecisionNote: string | null;
  settlementOutcome: string | null;
  amounts: {
    chargedPaise: number;
    foodSubtotalPaise: number;
    platformFeePaise: number;
    refundedPaise: number;
  };
  items: Array<{
    listingId: string;
    title: string;
    quantity: number;
    unitPricePaise: number;
    lineTotalPaise: number;
  }>;
}

function formatRemaining(msLeft: number): string {
  const totalSec = Math.max(0, Math.floor(msLeft / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function DeadlineCountdown({ deadlineAt }: { deadlineAt: string }) {
  const { t } = useMerchantI18n();
  const [msLeft, setMsLeft] = useState(() =>
    new Date(deadlineAt).getTime() - Date.now(),
  );

  useEffect(() => {
    const tick = () => setMsLeft(new Date(deadlineAt).getTime() - Date.now());
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [deadlineAt]);

  if (msLeft <= 0) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-bold text-red-800">
        <Clock className="h-3.5 w-3.5" />
        {t('deadlinePassed')}
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-950">
      <Clock className="h-3.5 w-3.5" />
      {t('deadlineLabel')}: {formatRemaining(msLeft)}
    </span>
  );
}

export function NoShowsPage({
  onPendingCountChange,
}: {
  onPendingCountChange?: (count: number) => void;
}) {
  const { t } = useMerchantI18n();
  const toast = useToast();

  const [tab, setTab] = useState<'pending' | 'decided'>('pending');
  const [pendingOrders, setPendingOrders] = useState<NoShowOrder[]>([]);
  const [decidedOrders, setDecidedOrders] = useState<NoShowOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const [confirmState, setConfirmState] = useState<{
    order: NoShowOrder;
    outcome: 'RESOLD' | 'UNSOLD';
  } | null>(null);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [p, d] = await Promise.all([
        apiFetch<{ orders: NoShowOrder[] }>('/merchant/no-shows?state=pending'),
        apiFetch<{ orders: NoShowOrder[] }>('/merchant/no-shows?state=decided'),
      ]);
      setPendingOrders(p.orders);
      setDecidedOrders(d.orders);
      onPendingCountChange?.(p.orders.length);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load no-show orders');
    } finally {
      setLoading(false);
    }
  }, [onPendingCountChange]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!confirmState) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        setConfirmState(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmState, submitting]);

  const submitDecision = async () => {
    if (!confirmState || submitting) return;
    setSubmitting(true);
    setModalError('');
    setError('');
    setMessage('');
    try {
      await apiFetch(`/merchant/no-shows/${confirmState.order.orderId}/decision`, {
        method: 'POST',
        body: JSON.stringify({
          outcome: confirmState.outcome,
          ...(note.trim() ? { note: note.trim() } : {}),
        }),
      });
      setConfirmState(null);
      setNote('');
      setMessage(t('decisionSavedMsg'));
      toast.success(t('decisionSavedMsg'));
      await loadAll();
    } catch (err) {
      const text = err instanceof ApiError ? err.message : 'Failed to submit decision';
      setModalError(text);
      toast.error(text);
    } finally {
      setSubmitting(false);
    }
  };

  const formatSummaryLine = (order: NoShowOrder, outcome: 'RESOLD' | 'UNSOLD') => {
    const template =
      outcome === 'RESOLD' ? t('resoldMoneySummary') : t('unsoldMoneySummary');
    return template
      .replace('{food}', formatInr(order.amounts.foodSubtotalPaise))
      .replace('{fee}', formatInr(order.amounts.platformFeePaise));
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-[#18221D]">
            {t('noShowsTitle')}
          </h1>
          <p className="text-xs text-stone-600">{t('noShowsSubtitle')}</p>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => void loadAll()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[#D8D0C2] bg-white px-3 py-2 text-xs font-bold text-[#18221D] hover:bg-stone-50 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          {loading ? 'Refreshing...' : t('refresh')}
        </button>
      </div>

      {message && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-950">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-[#0B5D3B]" />
          <span>{message}</span>
        </div>
      )}
      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-800">
          <XCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="inline-flex rounded-xl border border-[#E4DDD0] bg-[#FAF7F2] p-1 text-xs font-bold">
        <button
          type="button"
          onClick={() => setTab('pending')}
          className={`rounded-lg px-4 py-2 transition ${
            tab === 'pending'
              ? 'bg-[#0B5D3B] text-white shadow-xs'
              : 'text-stone-700 hover:bg-white'
          }`}
        >
          {t('pendingTab')} ({pendingOrders.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('decided')}
          className={`rounded-lg px-4 py-2 transition ${
            tab === 'decided'
              ? 'bg-[#0B5D3B] text-white shadow-xs'
              : 'text-stone-700 hover:bg-white'
          }`}
        >
          {t('decidedTab')} ({decidedOrders.length})
        </button>
      </div>

      {loading && pendingOrders.length === 0 && decidedOrders.length === 0 ? (
        <div className="h-40 animate-pulse rounded-2xl border border-[#E4DDD0] bg-white" />
      ) : tab === 'pending' ? (
        pendingOrders.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#D8D0C2] bg-white p-8 text-center text-xs text-stone-500">
            {t('noPendingNoShows')}
          </div>
        ) : (
          <div className="space-y-4">
            {pendingOrders.map((o) => (
              <div
                key={o.orderId}
                className="rounded-2xl border border-amber-200 bg-white p-5 shadow-xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-stone-500">
                      {o.orderNumber} · {o.locationName} ·{' '}
                      {t('customerFirstNameLabel')}: {o.customerFirstName}
                    </div>
                    <div className="mt-1 text-sm font-extrabold text-[#18221D]">
                      {o.items.map((i) => `${i.quantity}× ${i.title}`).join(', ')}
                    </div>
                  </div>
                  {o.deadlineAt && <DeadlineCountdown deadlineAt={o.deadlineAt} />}
                </div>

                <div className="mt-3 grid grid-cols-1 gap-2 rounded-xl bg-[#FAF7F2] p-3 text-xs sm:grid-cols-3">
                  <div>
                    <span className="text-stone-500">{t('amountChargedLabel')}: </span>
                    <strong className="text-[#18221D]">
                      {formatInr(o.amounts.chargedPaise)}
                    </strong>
                  </div>
                  <div>
                    <span className="text-stone-500">{t('foodPortionLabel')}: </span>
                    <strong className="text-[#0B5D3B]">
                      {formatInr(o.amounts.foodSubtotalPaise)}
                    </strong>
                  </div>
                  <div>
                    <span className="text-stone-500">{t('platformFeeLabel')}: </span>
                    <strong className="text-stone-700">
                      {formatInr(o.amounts.platformFeePaise)}
                    </strong>
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => {
                      setNote('');
                      setModalError('');
                      setConfirmState({ order: o, outcome: 'RESOLD' });
                    }}
                    className="rounded-xl border border-[#0B5D3B] bg-[#EFF7F1] px-4 py-2.5 text-xs font-extrabold text-[#0B5D3B] hover:bg-[#E3F2EA]"
                  >
                    {t('resoldBtn')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setNote('');
                      setModalError('');
                      setConfirmState({ order: o, outcome: 'UNSOLD' });
                    }}
                    className="rounded-xl bg-[#0B5D3B] px-4 py-2.5 text-xs font-extrabold text-white hover:bg-[#08452B]"
                  >
                    {t('unsoldBtn')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )
      ) : decidedOrders.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#D8D0C2] bg-white p-8 text-center text-xs text-stone-500">
          {t('noDecidedNoShows')}
        </div>
      ) : (
        <div className="space-y-3">
          {decidedOrders.map((o) => (
            <div
              key={o.orderId}
              className="rounded-2xl border border-[#E4DDD0] bg-white p-4 text-xs"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="font-bold text-stone-500">
                    {o.orderNumber} · {o.locationName} · {o.customerFirstName}
                  </div>
                  <div className="mt-0.5 text-sm font-extrabold text-[#18221D]">
                    {o.items.map((i) => `${i.quantity}× ${i.title}`).join(', ')}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-[#FAF7F2] px-2.5 py-0.5 font-bold text-[#18221D]">
                    {formatSellerDecisionLabel(o.sellerDecision)}
                  </span>
                  {o.settlementOutcome && (
                    <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 font-bold text-[#0B5D3B]">
                      {formatSettlementOutcomeLabel(o.settlementOutcome)}
                    </span>
                  )}
                </div>
              </div>

              <div className="mt-2 flex flex-wrap gap-4 text-stone-700">
                <span>
                  {t('amountChargedLabel')}:{' '}
                  <strong>{formatInr(o.amounts.chargedPaise)}</strong>
                </span>
                <span>
                  {t('foodPortionLabel')}:{' '}
                  <strong>{formatInr(o.amounts.foodSubtotalPaise)}</strong>
                </span>
                <span>
                  {t('platformFeeLabel')}:{' '}
                  <strong>{formatInr(o.amounts.platformFeePaise)}</strong>
                </span>
                {o.amounts.refundedPaise > 0 && (
                  <span>
                    {t('refundedAmountLabel')}:{' '}
                    <strong>{formatInr(o.amounts.refundedPaise)}</strong>
                  </span>
                )}
              </div>

              {o.sellerDecisionAt && (
                <div className="mt-1 text-[11px] text-stone-500">
                  {t('decidedAtLabel')}:{' '}
                  {formatIstDateTime(o.sellerDecisionAt)}
                  {o.sellerDecisionNote ? ` · ${o.sellerDecisionNote}` : ''}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {confirmState && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="no-show-decision-title"
          onClick={() => {
            if (!submitting) setConfirmState(null);
          }}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-[#E4DDD0] bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 id="no-show-decision-title" className="text-base font-extrabold text-[#18221D]">
                  {t('confirmDecisionTitle')}
                </h3>
                <div className="mt-1 text-xs font-semibold text-stone-500">
                  {confirmState.order.orderNumber} ·{' '}
                  {confirmState.order.items
                    .map((i) => `${i.quantity}× ${i.title}`)
                    .join(', ')}
                </div>
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={() => setConfirmState(null)}
                aria-label="Close modal"
                className="rounded-lg p-1 text-stone-400 hover:bg-stone-100 disabled:opacity-40"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-bold text-amber-950">
              {formatSummaryLine(confirmState.order, confirmState.outcome)}
            </div>

            {modalError && (
              <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">
                {modalError}
              </div>
            )}

            <input
              disabled={submitting}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={300}
              placeholder={t('optionalNotePlaceholder')}
              className="mt-3 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 text-xs disabled:opacity-60"
            />

            <div className="mt-4 flex gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setConfirmState(null)}
                className="flex-1 rounded-xl border border-[#D8D0C2] bg-white py-2.5 text-xs font-bold text-stone-700 hover:bg-stone-50 disabled:opacity-50"
              >
                {t('cancel')}
              </button>
              <AsyncButton
                type="button"
                busy={submitting}
                busyLabel={t('submitting')}
                onClick={() => void submitDecision()}
                className="flex-1 rounded-xl bg-[#0B5D3B] py-2.5 text-xs font-extrabold text-white hover:bg-[#08452B]"
              >
                {t('confirmDecisionBtn')}
              </AsyncButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
