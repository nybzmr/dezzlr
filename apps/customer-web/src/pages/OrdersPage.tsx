import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  MapPin,
  RefreshCw,
  RotateCcw,
  Star,
} from 'lucide-react';
import { DisputeKind, formatInr, SupportedLocale } from '@dezzlr/shared';
import { Link, useSearchParams } from 'react-router-dom';
import { DisputeModal } from '../components/DisputeModal';
import { OrderStatusBadge } from '../components/OrderStatusBadge';
import { PolicyNotice } from '../components/PolicyNotice';
import { PricingBreakdown } from '../components/PricingBreakdown';
import { QrCanvas } from '../components/QrCanvas';
import { useAuthCart } from '../context/AuthCartContext';
import {
  ApiError,
  apiFetch,
  CustomerOrder,
  InitiatePaymentResponse,
} from '../lib/api';
import { openRazorpayCheckout } from '../lib/razorpayCheckout';
import { t, translateDisputeKind, TranslationKey } from '../lib/translations';

function formatTimeOnly(iso: string): string {
  return new Date(iso).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString([], {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

function formatCountdownSeconds(remainingSec: number): string {
  const hours = Math.floor(remainingSec / 3600);
  const mins = Math.floor((remainingSec % 3600) / 60);
  const secs = remainingSec % 60;
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function CountdownBadge({
  expiresAt,
  label,
}: {
  expiresAt: string;
  label: string;
}) {
  const [remainingSec, setRemainingSec] = useState(() =>
    Math.max(0, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000)),
  );

  useEffect(() => {
    const update = () =>
      setRemainingSec(
        Math.max(0, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000)),
      );
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [expiresAt]);

  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-900">
      <Clock className="h-3.5 w-3.5" />
      {label}: {formatCountdownSeconds(remainingSec)}
    </span>
  );
}

function WindowCountdown({
  endsAt,
  locale,
}: {
  endsAt: string;
  locale: SupportedLocale;
}) {
  const [remainingSec, setRemainingSec] = useState(() =>
    Math.max(0, Math.floor((new Date(endsAt).getTime() - Date.now()) / 1000)),
  );

  useEffect(() => {
    const update = () =>
      setRemainingSec(
        Math.max(0, Math.floor((new Date(endsAt).getTime() - Date.now()) / 1000)),
      );
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [endsAt]);

  return (
    <div className="mt-1.5 inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-xs font-bold text-emerald-900 shadow-xs">
      <Clock className="h-3.5 w-3.5 text-emerald-700" />
      {remainingSec > 0
        ? `${t(locale, 'pickupWindowEndsIn')} ${formatCountdownSeconds(remainingSec)} (${formatTimeOnly(endsAt)})`
        : t(locale, 'pickupWindowEnded')}
    </div>
  );
}

function getOrderMoney(order: CustomerOrder) {
  const foodSubtotalPaise = order.foodSubtotalPaise ?? 0;
  const platformFeePaise =
    order.platformFeePaise ?? order.reservationFeePaise ?? 0;
  const platformFeeTaxPaise =
    order.platformFeeTaxPaise ?? order.reservationFeeTaxPaise ?? 0;
  const totalPayablePaise =
    order.totalPayablePaise ??
    order.amountCollectedByDezzlrPaise ??
    foodSubtotalPaise + platformFeePaise + platformFeeTaxPaise;
  const amountChargedPaise = order.amountChargedPaise ?? totalPayablePaise;
  const refundedPaise = order.refundedPaise ?? order.noShow?.refundedPaise ?? 0;
  const retainedFeePaise =
    order.noShow?.platformFeeRetainedPaise ??
    (refundedPaise > 0 && refundedPaise < amountChargedPaise
      ? amountChargedPaise - refundedPaise
      : 0);

  return {
    foodSubtotalPaise,
    platformFeePaise,
    platformFeeTaxPaise,
    totalPayablePaise,
    amountChargedPaise,
    refundedPaise,
    retainedFeePaise,
  };
}

export function OrdersPage() {
  const [searchParams] = useSearchParams();
  const highlightedId = searchParams.get('highlight');
  const {
    session,
    locale,
    setLocale,
    publicConfig,
    isSimulatedCheckoutAllowed,
  } = useAuthCart();

  const [orders, setOrders] = useState<CustomerOrder[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const [initiatingOrderId, setInitiatingOrderId] = useState<string | null>(null);
  const [dismissedUntilMap, setDismissedUntilMap] = useState<Record<string, string>>(
    {},
  );
  const [pollingOrderIds, setPollingOrderIds] = useState<string[]>([]);

  const [payingOrder, setPayingOrder] = useState<CustomerOrder | null>(null);
  const [outcome, setOutcome] = useState<
    'success' | 'failure' | 'duplicate_webhook' | 'delayed_after_expiry'
  >('success');

  const [reviewOrder, setReviewOrder] = useState<string | null>(null);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [disputeOrder, setDisputeOrder] = useState<CustomerOrder | null>(null);

  const loadOrders = useCallback(async () => {
    if (!session) return;
    setLoading(true);
    try {
      const data = await apiFetch<CustomerOrder[]>('/orders/my');
      setOrders(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : t(locale, 'loadOrdersFailed'));
    } finally {
      setLoading(false);
    }
  }, [session]);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  useEffect(() => {
    if (!session || pollingOrderIds.length === 0) return;

    const pollOnce = async () => {
      try {
        const snapshots = await Promise.all(
          pollingOrderIds.map((id) =>
            apiFetch<CustomerOrder>(`/orders/${id}`).catch(() => null),
          ),
        );

        const finishedIds = new Set<string>();
        let confirmedAny = false;
        let expiredAny = false;

        setOrders((prev) =>
          prev.map((existing) => {
            const updated = snapshots.find((s) => s && s.id === existing.id);
            return updated ?? existing;
          }),
        );

        for (const updated of snapshots) {
          if (!updated) continue;
          if (updated.status === 'CONFIRMED') {
            finishedIds.add(updated.id);
            confirmedAny = true;
          } else if (
            updated.status === 'EXPIRED' ||
            !['FEE_PENDING', 'RESERVED', 'PAYMENT_PENDING'].includes(updated.status)
          ) {
            finishedIds.add(updated.id);
            if (updated.status === 'EXPIRED') expiredAny = true;
          }
        }

        if (finishedIds.size > 0) {
          setPollingOrderIds((prev) => prev.filter((id) => !finishedIds.has(id)));
          setDismissedUntilMap((prev) => {
            const next = { ...prev };
            for (const id of finishedIds) {
              delete next[id];
            }
            return next;
          });
          if (confirmedAny) {
            setError('');
            setMessage(t(locale, 'paymentConfirmedMessage'));
          } else if (expiredAny) {
            setError(t(locale, 'holdExpiredMessage'));
          }
          void loadOrders();
        }
      } catch {
        // Keep polling every 5s until CONFIRMED or EXPIRED
      }
    };

    const timer = setInterval(() => {
      void pollOnce();
    }, 5000);

    return () => clearInterval(timer);
  }, [session, pollingOrderIds, locale, loadOrders]);

  if (!session) {
    return (
      <div className="rounded-2xl border border-stone-200 bg-white p-6 text-center">
        <div className="mb-3 flex justify-end">
          <button
            type="button"
            onClick={() => setLocale(locale === 'en' ? 'hi' : 'en')}
            className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-900"
          >
            {t(locale, 'langToggleLabel')}
          </button>
        </div>
        <p className="text-sm font-semibold text-stone-700">
          {t(locale, 'signInOrdersPrompt')}
        </p>
        <Link
          to="/account"
          className="mt-3 inline-block rounded-xl bg-emerald-800 px-4 py-2 text-xs font-bold text-white"
        >
          {t(locale, 'signInRegister')}
        </Link>
      </div>
    );
  }

  const handleStartCheckout = async (order: CustomerOrder) => {
    setError('');
    setMessage('');

    if (isSimulatedCheckoutAllowed) {
      setOutcome('success');
      setPayingOrder(order);
      return;
    }

    setInitiatingOrderId(order.id);
    try {
      const init = await apiFetch<InitiatePaymentResponse>(
        `/orders/${order.id}/payment/initiate`,
        {
          method: 'POST',
          body: JSON.stringify({}),
        },
      );

      await openRazorpayCheckout({
        orderId: order.id,
        keyId: init.keyId,
        gatewayOrderId: init.gatewayOrderId,
        amount: init.amountPaise,
        currency: init.currency,
        contact: session.user.phone,
        onOrderRefreshed: async () => {
          setPollingOrderIds((prev) => prev.filter((id) => id !== order.id));
          setDismissedUntilMap((prev) => {
            const next = { ...prev };
            delete next[order.id];
            return next;
          });
          setError('');
          setMessage(t(locale, 'paymentConfirmedMessage'));
          await loadOrders();
        },
        onDismiss: () => {
          const retryUntil = init.reservationExpiresAt || order.reservationExpiresAt;
          setDismissedUntilMap((prev) => ({
            ...prev,
            [order.id]: retryUntil,
          }));
          setPollingOrderIds((prev) =>
            prev.includes(order.id) ? prev : [...prev, order.id],
          );
          setError(
            `${t(locale, 'paymentModalClosed')} ${formatTimeOnly(retryUntil)}`,
          );
        },
        onError: (err) => {
          setError(
            err instanceof Error ? err.message : t(locale, 'paymentVerifyFailed'),
          );
          void loadOrders();
        },
      });
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : t(locale, 'paymentInitFailed'),
      );
      void loadOrders();
    } finally {
      setInitiatingOrderId(null);
    }
  };

  const handleSimulatedPay = async (orderId: string) => {
    setError('');
    setMessage('');
    try {
      const res = await apiFetch<Record<string, unknown>>(
        `/orders/${orderId}/payment/simulate`,
        {
          method: 'POST',
          body: JSON.stringify({ outcome }),
        },
      );
      setPayingOrder(null);
      if (outcome === 'failure') {
        setError('Simulated payment failed; held food stock was released.');
      } else if (outcome === 'delayed_after_expiry') {
        setMessage(
          'Simulated delayed capture after expiry: order moved to REFUND_REQUIRED and auto-refund queued.',
        );
      } else if (outcome === 'duplicate_webhook') {
        setMessage(
          `Confirmed! Duplicate webhook safely deduplicated (${JSON.stringify(res.second)}).`,
        );
      } else {
        setMessage(t(locale, 'paymentConfirmedMessage'));
      }
      await loadOrders();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Payment processing failed');
    }
  };

  const handleCancel = async (orderId: string, wasConfirmed: boolean) => {
    setError('');
    setMessage('');
    try {
      const res = await apiFetch<{ refundEligible: boolean; status: string }>(
        `/orders/${orderId}/cancel`,
        {
          method: 'POST',
        },
      );
      setPollingOrderIds((prev) => prev.filter((id) => id !== orderId));
      setDismissedUntilMap((prev) => {
        const next = { ...prev };
        delete next[orderId];
        return next;
      });
      if (res.refundEligible) {
        setMessage(t(locale, 'cancelledBeforeCutoff'));
      } else if (wasConfirmed) {
        setMessage(t(locale, 'cancelledLateDecisionPending'));
      } else {
        setMessage(t(locale, 'cancelledHoldReleased'));
      }
      await loadOrders();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : t(locale, 'cancelFailed'),
      );
    }
  };

  const handleReviewSubmit = async (orderId: string) => {
    try {
      await apiFetch('/reviews', {
        method: 'POST',
        body: JSON.stringify({ orderId, rating, comment }),
      });
      setReviewOrder(null);
      setComment('');
      setMessage('Thank you! Your verified review was posted.');
      await loadOrders();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Review submission failed');
    }
  };

  return (
    <div className="space-y-4 pb-20">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-lg font-extrabold text-stone-900">
          {t(locale, 'ordersPageTitle')}
        </h1>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setLocale(locale === 'en' ? 'hi' : 'en')}
            className="rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-bold text-emerald-900"
          >
            {t(locale, 'langToggleLabel')}
          </button>
          <button
            type="button"
            onClick={() => void loadOrders()}
            className="inline-flex items-center gap-1 rounded-xl border border-stone-200 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700"
          >
            <RefreshCw className="h-3.5 w-3.5" /> {t(locale, 'refresh')}
          </button>
        </div>
      </div>

      {message && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
          {message}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {error}
        </div>
      )}

      {loading && orders.length === 0 ? (
        <div className="h-32 animate-pulse rounded-2xl bg-white" />
      ) : orders.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-stone-300 bg-white p-8 text-center text-sm text-stone-500">
          {t(locale, 'noOrdersYet')}
        </div>
      ) : (
        <div className="space-y-3">
          {orders.map((order) => {
            const money = getOrderMoney(order);
            const isHold = ['FEE_PENDING', 'RESERVED', 'PAYMENT_PENDING'].includes(
              order.status,
            );
            const dismissedUntil = dismissedUntilMap[order.id];
            const isPolling = pollingOrderIds.includes(order.id);
            const windowEndsAt =
              order.pickupSlotEnd ?? order.items[0]?.pickupEnd ?? null;
            const isLateCancelPending =
              order.status === 'CANCELLED' && order.noShow?.decision === 'PENDING';
            const showRefundBox =
              order.status === 'REFUNDED' ||
              (money.refundedPaise > 0 &&
                ['CANCELLED', 'MERCHANT_CANCELLED', 'FOOD_SAFETY_BLOCKED'].includes(
                  order.status,
                ));

            return (
              <div
                key={order.id}
                className={`rounded-2xl border bg-white p-4 shadow-xs ${
                  highlightedId === order.id
                    ? 'border-emerald-500 ring-2 ring-emerald-500/30'
                    : 'border-stone-200'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-stone-500">
                      {order.orderNumber}
                      {order.dezzlrReceiptNumber
                        ? ` · ${t(locale, 'receiptPrefix')} ${order.dezzlrReceiptNumber}`
                        : ''}
                    </div>
                    <div className="text-base font-extrabold text-stone-900">
                      {order.businessName}
                    </div>
                    <div className="flex items-center gap-1 text-xs text-stone-500">
                      <MapPin className="h-3.5 w-3.5" /> {order.locationName} ·{' '}
                      {order.neighborhood}
                    </div>
                  </div>
                  <OrderStatusBadge status={order.status} locale={locale} />
                </div>

                <div className="mt-3 space-y-1 border-t border-stone-100 pt-2 text-xs text-stone-700">
                  {order.items.map((item) => (
                    <div key={item.id} className="flex justify-between">
                      <span>
                        {item.quantity} × {item.title}
                      </span>
                      <span className="font-semibold">
                        {formatInr(item.lineTotalPaise)}
                      </span>
                    </div>
                  ))}
                  <PricingBreakdown
                    className="mt-2"
                    foodSubtotalPaise={money.foodSubtotalPaise}
                    platformFeePaise={money.platformFeePaise}
                    platformFeeTaxPaise={money.platformFeeTaxPaise}
                    totalPayablePaise={money.totalPayablePaise}
                    locale={locale}
                  />
                </div>

                {isHold && (
                  <div className="mt-3 space-y-2.5 border-t border-stone-100 pt-3">
                    <div className="flex items-center justify-between">
                      <CountdownBadge
                        expiresAt={order.reservationExpiresAt}
                        label={t(locale, 'holdLabel')}
                      />
                      <button
                        type="button"
                        onClick={() => void handleCancel(order.id, false)}
                        className="text-xs font-semibold text-red-600 hover:underline"
                      >
                        {t(locale, 'cancelHold')}
                      </button>
                    </div>

                    <PolicyNotice
                      locale={locale}
                      publicConfig={publicConfig}
                      fallbackPolicyText={order.cancellationPolicySnapshot}
                    />

                    {dismissedUntil && (
                      <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">
                        <div className="font-semibold">
                          {t(locale, 'paymentModalClosed')}{' '}
                          {formatTimeOnly(dismissedUntil)}
                        </div>
                        {isPolling && (
                          <div className="mt-0.5 flex items-center gap-1 text-[11px] text-amber-800">
                            <RotateCcw className="h-3 w-3 animate-spin" />
                            {t(locale, 'checkingPaymentStatus')}
                          </div>
                        )}
                      </div>
                    )}

                    <button
                      type="button"
                      disabled={initiatingOrderId === order.id}
                      onClick={() => void handleStartCheckout(order)}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-800 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <CreditCard className="h-4 w-4" />
                      {initiatingOrderId === order.id
                        ? t(locale, 'initiatingPayment')
                        : `${
                            dismissedUntil
                              ? t(locale, 'retryPaymentButton')
                              : t(locale, 'payNowButton')
                          } (${formatInr(money.totalPayablePaise)})`}
                    </button>
                  </div>
                )}

                {order.status === 'CONFIRMED' && order.qrToken && (
                  <div className="mt-4 flex flex-col items-center rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 text-center">
                    <div className="text-xs font-bold uppercase tracking-wider text-emerald-900">
                      {t(locale, 'pickupTicketTitle')}
                    </div>
                    {windowEndsAt && (
                      <WindowCountdown endsAt={windowEndsAt} locale={locale} />
                    )}
                    <div className="mt-2.5">
                      <QrCanvas value={order.qrToken} size={180} />
                    </div>
                    <div className="mt-2 rounded-lg bg-white px-3 py-1 font-mono text-lg font-extrabold tracking-widest text-emerald-900 shadow-xs">
                      {order.pickupCode}
                    </div>
                    <p className="mt-1.5 text-xs font-bold text-emerald-900">
                      {t(locale, 'prepaidOnlineSummary')}
                    </p>
                    <p className="mt-1 text-xs text-stone-600">
                      {order.pickupInstructions}
                    </p>
                    <div className="mt-2 flex gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard.writeText(order.qrToken!);
                          setCopiedId(order.id);
                          setTimeout(() => setCopiedId(null), 2000);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-emerald-800"
                      >
                        <Copy className="h-3 w-3" />
                        {copiedId === order.id
                          ? t(locale, 'qrTokenCopied')
                          : t(locale, 'copyQrToken')}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCancel(order.id, true)}
                        className="rounded-lg border border-red-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-red-700"
                      >
                        {t(locale, 'cancelOrder')}
                      </button>
                    </div>
                  </div>
                )}

                {(order.status === 'NO_SHOW' || isLateCancelPending) && (
                  <div className="mt-3 space-y-1 rounded-xl border border-orange-200 bg-orange-50 p-3 text-xs text-orange-950">
                    <div className="font-bold">
                      {order.status === 'NO_SHOW'
                        ? t(locale, 'noShowPendingTitle')
                        : t(locale, 'lateCancelPendingTitle')}
                    </div>
                    {order.noShow?.deadlineAt && (
                      <div>
                        {t(locale, 'noShowDeadlineLabel')}:{' '}
                        <strong>{formatDateTime(order.noShow.deadlineAt)}</strong>
                      </div>
                    )}
                    <p className="text-[11px] text-orange-900">
                      {t(locale, 'noShowPendingNote')}
                    </p>
                  </div>
                )}

                {order.status === 'NO_SHOW_FORFEITED' && (
                  <div className="mt-3 space-y-1 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-950">
                    <div className="font-bold">{t(locale, 'noShowForfeitedTitle')}</div>
                    <p className="text-[11px] text-rose-900">
                      {t(locale, 'noShowForfeitedDetail')}
                    </p>
                    {money.retainedFeePaise > 0 && (
                      <div className="font-semibold">
                        {t(locale, 'platformFeeRetained')} (
                        {formatInr(money.retainedFeePaise)})
                      </div>
                    )}
                  </div>
                )}

                {order.status === 'REFUND_REQUIRED' && (
                  <div className="mt-3 space-y-1 rounded-xl border border-sky-200 bg-sky-50 p-3 text-xs text-sky-950">
                    <div className="font-semibold">
                      {t(locale, 'refundProcessingMessage')}
                    </div>
                    {money.retainedFeePaise > 0 && (
                      <div className="text-[11px] font-semibold text-sky-900">
                        {t(locale, 'platformFeeRetained')} (
                        {formatInr(money.retainedFeePaise)})
                      </div>
                    )}
                  </div>
                )}

                {showRefundBox && (
                  <div className="mt-3 space-y-1 rounded-xl border border-sky-200 bg-sky-50 p-3 text-xs text-sky-950">
                    <div className="font-bold">
                      {t(locale, 'refundedLabel')}: {formatInr(money.refundedPaise)}{' '}
                      <span className="font-normal text-sky-800">
                        ({t(locale, 'ofPaidLabel')}{' '}
                        {formatInr(money.amountChargedPaise)})
                      </span>
                    </div>
                    {money.retainedFeePaise > 0 && (
                      <div className="font-semibold text-sky-900">
                        {t(locale, 'platformFeeRetained')} (
                        {formatInr(money.retainedFeePaise)})
                      </div>
                    )}
                  </div>
                )}

                {order.status === 'COLLECTED' && (
                  <div className="mt-3 space-y-2 border-t border-stone-100 pt-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-teal-800">
                      <CheckCircle2 className="h-4 w-4" />
                      {t(locale, 'collectedLabel')} · {t(locale, 'prepaidOnlineSummary')}
                    </div>
                    {!order.hasReview && reviewOrder !== order.id && (
                      <button
                        type="button"
                        onClick={() => setReviewOrder(order.id)}
                        className="inline-flex items-center gap-1 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-900"
                      >
                        <Star className="h-3.5 w-3.5" /> Rate Your Pickup
                      </button>
                    )}
                    {reviewOrder === order.id && (
                      <div className="space-y-2 rounded-xl bg-stone-50 p-3">
                        <div className="flex items-center gap-2 text-xs font-semibold">
                          <span>Rating:</span>
                          {[1, 2, 3, 4, 5].map((n) => (
                            <button
                              key={n}
                              type="button"
                              onClick={() => setRating(n)}
                              className={`rounded px-2 py-0.5 ${
                                rating >= n
                                  ? 'bg-amber-400 text-stone-900'
                                  : 'bg-stone-200'
                              }`}
                            >
                              {n}★
                            </button>
                          ))}
                        </div>
                        <textarea
                          value={comment}
                          onChange={(e) => setComment(e.target.value)}
                          placeholder="How was the food quality and pickup experience?"
                          rows={2}
                          className="w-full rounded-lg border border-stone-300 p-2 text-xs"
                        />
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => void handleReviewSubmit(order.id)}
                            className="rounded-lg bg-emerald-800 px-3 py-1.5 text-xs font-bold text-white"
                          >
                            Submit Review
                          </button>
                          <button
                            type="button"
                            onClick={() => setReviewOrder(null)}
                            className="rounded-lg bg-stone-200 px-3 py-1.5 text-xs font-semibold"
                          >
                            {t(locale, 'cancel')}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {order.dispute && (
                  <div className="mt-3 space-y-1 rounded-xl border border-stone-200 bg-stone-50 p-3 text-xs text-stone-800">
                    <div className="flex items-center justify-between font-bold">
                      <span>{t(locale, 'disputeExistingTitle')}</span>
                      <span className="rounded-full bg-white px-2 py-0.5 text-[11px] text-emerald-900">
                        {t(
                          locale,
                          `disputeStatus_${order.dispute.status}` as TranslationKey,
                        )}
                      </span>
                    </div>
                    <div className="text-[11px] font-semibold text-stone-600">
                      {translateDisputeKind(
                        locale,
                        order.dispute.kind as DisputeKind,
                      )}
                    </div>
                    <p className="text-stone-700">{order.dispute.description}</p>
                    {order.dispute.resolution && (
                      <div className="pt-0.5 text-[11px] font-semibold text-emerald-900">
                        {t(locale, 'disputeResolutionLabel')}: {order.dispute.resolution}
                        {order.dispute.adminNote ? ` · ${order.dispute.adminNote}` : ''}
                      </div>
                    )}
                  </div>
                )}

                {order.canDispute && (
                  <div className="mt-3 border-t border-stone-100 pt-2.5">
                    <button
                      type="button"
                      onClick={() => setDisputeOrder(order)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100"
                    >
                      <AlertTriangle className="h-3.5 w-3.5" />
                      {t(locale, 'reportProblem')}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {isSimulatedCheckoutAllowed && payingOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl">
            <h3 className="text-base font-extrabold text-stone-900">
              {t(locale, 'sandboxCheckoutTitle')}
            </h3>
            {(() => {
              const money = getOrderMoney(payingOrder);
              return (
                <PricingBreakdown
                  className="mt-2"
                  foodSubtotalPaise={money.foodSubtotalPaise}
                  platformFeePaise={money.platformFeePaise}
                  platformFeeTaxPaise={money.platformFeeTaxPaise}
                  totalPayablePaise={money.totalPayablePaise}
                  locale={locale}
                />
              );
            })()}
            <div className="mt-2.5">
              <PolicyNotice
                locale={locale}
                publicConfig={publicConfig}
                fallbackPolicyText={payingOrder.cancellationPolicySnapshot}
              />
            </div>
            <div className="mt-3 space-y-1.5 text-xs">
              <label className="block font-semibold text-stone-700">
                {t(locale, 'sandboxOutcomeLabel')}
              </label>
              <select
                value={outcome}
                onChange={(e) => setOutcome(e.target.value as typeof outcome)}
                className="w-full rounded-xl border border-stone-300 p-2 text-xs"
              >
                <option value="success">{t(locale, 'simOutcomeSuccess')}</option>
                <option value="failure">{t(locale, 'simOutcomeFailure')}</option>
                <option value="duplicate_webhook">{t(locale, 'simOutcomeDuplicate')}</option>
                <option value="delayed_after_expiry">
                  {t(locale, 'simOutcomeDelayed')}
                </option>
              </select>
            </div>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => setPayingOrder(null)}
                className="flex-1 rounded-xl border border-stone-300 py-2 text-xs font-semibold"
              >
                {t(locale, 'close')}
              </button>
              <button
                type="button"
                onClick={() => void handleSimulatedPay(payingOrder.id)}
                className="flex-1 rounded-xl bg-emerald-800 py-2 text-xs font-bold text-white"
              >
                {t(locale, 'confirmSimulatedPayment')} (
                {formatInr(getOrderMoney(payingOrder).totalPayablePaise)})
              </button>
            </div>
          </div>
        </div>
      )}

      {disputeOrder && (
        <DisputeModal
          order={disputeOrder}
          locale={locale}
          onClose={() => setDisputeOrder(null)}
          onSubmitted={async () => {
            setDisputeOrder(null);
            setMessage(t(locale, 'disputeSubmitted'));
            await loadOrders();
          }}
        />
      )}
    </div>
  );
}
