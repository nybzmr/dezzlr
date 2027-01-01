import { closedPaymentNote, checkoutNote } from '@dezzlr/shared';
import { TaskPage } from '@dezzlr/shared-ui';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clipboard,
  ClipboardCheck,
  Clock,
  Lock,
  MapPin,
  RefreshCw,
  ShoppingBag,
  Sparkles,
  Star,
} from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  formatInr,
  formatIstDate,
  formatIstDateTime,
  LISTING_TYPE_LABELS,
  ListingType,
  SupportedLocale,
} from '@dezzlr/shared';
import { AsyncButton, CollapsibleSection, ConfirmDialog, useToast } from '@dezzlr/shared-ui';
import { DietaryBadge } from '../components/DietaryBadge';
import { DisputeModal } from '../components/DisputeModal';
import { OrderStatusBadge } from '../components/OrderStatusBadge';
import { PhoneVerificationGate } from '../components/PhoneVerificationGate';
import { PickupSlotBanner } from '../components/PickupSlotBanner';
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
import { t, translateDisputeKind } from '../lib/translations';
import { openRazorpayCheckout } from '../lib/razorpayCheckout';

const ACTIVE_ORDER_STATUSES = new Set([
  'FEE_PENDING',
  'RESERVED',
  'PAYMENT_PENDING',
  'CONFIRMED',
  'REFUND_REQUIRED',
]);

function sanitizePickupInstructions(text?: string | null): string {
  const cleaned = text?.trim() ?? '';
  if (!cleaned || /pay food price via upi\/cash/i.test(cleaned)) {
    return 'Show QR or pickup code at the store counter to collect your prepaid order.';
  }
  return cleaned;
}

function wasOrderPaid(
  order: CustomerOrder,
  money: ReturnType<typeof getOrderMoney>,
): boolean {
  return (
    ['PAID', 'REFUND_PENDING', 'PARTIALLY_REFUNDED', 'REFUNDED'].includes(
      order.reservationFeePaymentStatus,
    ) ||
    ['CONFIRMED', 'COLLECTED', 'NO_SHOW_FORFEITED', 'REFUND_REQUIRED', 'REFUNDED'].includes(
      order.status,
    ) ||
    money.refundedPaise > 0
  );
}

function getOrderMoney(order: CustomerOrder) {
  const foodSubtotalPaise = order.foodSubtotalPaise ?? 0;
  const platformFeePaise = order.platformFeePaise ?? order.reservationFeePaise ?? 0;
  const platformFeeTaxPaise =
    order.platformFeeTaxPaise ?? order.reservationFeeTaxPaise ?? 0;
  const totalPayablePaise =
    order.totalPayablePaise ??
    order.payNowPaise ??
    foodSubtotalPaise + platformFeePaise + platformFeeTaxPaise;
  const amountChargedPaise =
    order.amountChargedPaise ??
    order.amountCollectedByDezzlrPaise ??
    totalPayablePaise;
  const refundedPaise = order.refundedPaise ?? 0;
  return {
    foodSubtotalPaise,
    platformFeePaise,
    platformFeeTaxPaise,
    totalPayablePaise,
    amountChargedPaise,
    refundedPaise,
  };
}

function CountdownBadge({
  expiresAt,
  locale,
}: {
  expiresAt: string;
  locale: SupportedLocale;
}) {
  const [remainingSec, setRemainingSec] = useState(() =>
    Math.max(0, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000)),
  );

  useEffect(() => {
    const tick = () => {
      setRemainingSec(
        Math.max(0, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000)),
      );
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [expiresAt]);

  const mins = Math.floor(remainingSec / 60);
  const secs = remainingSec % 60;
  const expired = remainingSec === 0;

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-extrabold ${
        expired ? 'bg-red-100 text-red-700' : 'bg-[#FEF3D6] text-[#8A5A00]'
      }`}
    >
      <Clock className="h-3 w-3" />
      {t(locale, 'holdLabel')}: {String(mins).padStart(2, '0')}:
      {String(secs).padStart(2, '0')}
    </span>
  );
}

function WindowCountdown({
  pickupEnd,
  locale,
}: {
  pickupEnd: string;
  locale: SupportedLocale;
}) {
  const [remainingSec, setRemainingSec] = useState(() =>
    Math.max(0, Math.floor((new Date(pickupEnd).getTime() - Date.now()) / 1000)),
  );

  useEffect(() => {
    const tick = () => {
      setRemainingSec(
        Math.max(0, Math.floor((new Date(pickupEnd).getTime() - Date.now()) / 1000)),
      );
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [pickupEnd]);

  const hrs = Math.floor(remainingSec / 3600);
  const mins = Math.floor((remainingSec % 3600) / 60);
  const secs = remainingSec % 60;

  if (remainingSec === 0) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[#FCEBE6] px-2.5 py-0.5 text-[11px] font-bold text-[#9E3F1E]">
        {t(locale, 'pickupWindowEnded')}
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-[#E3F2EA] px-2.5 py-0.5 text-[11px] font-extrabold text-[#0B5D3B]">
      <Clock className="h-3 w-3" />
      {t(locale, 'pickupWindowEndsIn')}:{' '}
      {hrs > 0 ? `${hrs}h ${String(mins).padStart(2, '0')}m` : `${mins}m ${String(secs).padStart(2, '0')}s`}
    </span>
  );
}

function paymentResultMessage(locale: SupportedLocale, status: string) {
  switch (status) {
    case 'CONFIRMED': return t(locale, 'paymentConfirmedMessage');
    case 'REFUND_REQUIRED': return t(locale, 'refundProcessingMessage');
    case 'REFUNDED': return t(locale, 'status_REFUNDED');
    case 'CANCELLED': return t(locale, 'cancelledHoldReleased');
    case 'EXPIRED': return t(locale, 'holdExpiredMessage');
    default: return '';
  }
}

export function OrdersPage() {
  const {
    session,
    locale,
    publicConfig,
    isSimulatedCheckoutAllowed,
    refreshProfile,
  } = useAuthCart();

  const [orders, setOrders] = useState<CustomerOrder[]>([]);
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionMessage, setActionMessage] = useState('');
  const [tab, setTab] = useState<'ACTIVE' | 'PAST'>('ACTIVE');
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [simModal, setSimModal] = useState<{
    order: CustomerOrder;
    init: InitiatePaymentResponse;
  } | null>(null);
  const [simOutcome, setSimOutcome] = useState<
    'success' | 'failure' | 'duplicate_webhook' | 'delayed_after_expiry'
  >('success');
  const [simError, setSimError] = useState('');
  const [cancelError, setCancelError] = useState('');
  const [pollingOrderId, setPollingOrderId] = useState<string | null>(null);
  const [copiedOrderId, setCopiedOrderId] = useState<string | null>(null);
  const [disputeOrder, setDisputeOrder] = useState<CustomerOrder | null>(null);
  const [reviewOrderId, setReviewOrderId] = useState<string | null>(null);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);
  const [phoneGateOrder, setPhoneGateOrder] = useState<CustomerOrder | null>(null);
  const [expandedBreakdownIds, setExpandedBreakdownIds] = useState<
    Record<string, boolean>
  >({});
  const [expandedPolicyIds, setExpandedPolicyIds] = useState<
    Record<string, boolean>
  >({});
  const [expandedPastIds, setExpandedPastIds] = useState<
    Record<string, boolean>
  >({});

  const toggleExpanded = (
    setter: React.Dispatch<React.SetStateAction<Record<string, boolean>>>,
    id: string,
  ) => {
    setter((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const [searchParams, setSearchParams] = useSearchParams();
  const pollTimerRef = useRef<number | null>(null);
  const autoPayTriggeredRef = useRef<string | null>(null);

  const loadOrders = useCallback(async () => {
    if (!session) return;
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch<CustomerOrder[]>('/orders/my');
      setOrders(Array.isArray(data) ? data : []);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t(locale, 'loadOrdersFailed'));
    } finally {
      setLoading(false);
    }
  }, [session, locale]);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  // 5-second automatic polling when awaiting Razorpay/gateway webhook confirmation
  useEffect(() => {
    if (!pollingOrderId || !session) return undefined;
    let cancelled = false;
    const pollOnce = async () => {
      try {
        const updated = await apiFetch<CustomerOrder>(`/orders/${pollingOrderId}`);
        if (cancelled) return;
        setOrders((prev) =>
          prev.map((o) => (o.id === updated.id ? updated : o)),
        );
        if (!['RESERVED', 'FEE_PENDING', 'PAYMENT_PENDING'].includes(updated.status)) {
          if (!ACTIVE_ORDER_STATUSES.has(updated.status)) setTab('PAST');
          setActionMessage(closedPaymentNote(updated, locale) || paymentResultMessage(locale, updated.status));
          setError('');
          setPollingOrderId(null);
        }
      } catch {
        // Ignore transient poll glitches
      }
    };

    void pollOnce();
    const deadline = window.setTimeout(() => {
      setPollingOrderId(null);
      setActionMessage(t(locale, 'paymentUnconfirmed'));
    }, 90_000);
    pollTimerRef.current = window.setInterval(() => {
      void pollOnce();
    }, 5000);

    return () => {
      cancelled = true;
      window.clearTimeout(deadline);
      if (pollTimerRef.current) {
        window.clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
  }, [pollingOrderId, session, locale]);

  const activeOrders = useMemo(
    () => orders.filter((o) => ACTIVE_ORDER_STATUSES.has(o.status)),
    [orders],
  );
  const pastOrders = useMemo(
    () => orders.filter((o) => !ACTIVE_ORDER_STATUSES.has(o.status)),
    [orders],
  );
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const deadlines = activeOrders.map(order => order.status === 'CONFIRMED'
      ? Date.parse(order.pickupSlotEnd ?? '') : Date.parse(order.reservationExpiresAt) - 15_000);
    const next = Math.min(...deadlines.filter(t => t > now));
    if (!Number.isFinite(next)) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.max(0, next - Date.now()) + 1);
    return () => clearTimeout(timer);
  }, [activeOrders, now]);
  const visibleOrders = tab === 'ACTIVE' ? activeOrders : pastOrders;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (simModal && busyOrderId !== simModal.order.id) {
        setSimModal(null);
        setSimError('');
      } else if (phoneGateOrder) {
        setPhoneGateOrder(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [simModal, busyOrderId, phoneGateOrder]);

  const startPayment = async (order: CustomerOrder) => {
    if (busyOrderId === order.id) return;
    setBusyOrderId(order.id);
    setError('');
    setActionMessage('');
    try {
      const init = await apiFetch<InitiatePaymentResponse>(
        `/orders/${order.id}/payment/initiate`,
        {
          method: 'POST',
          body: JSON.stringify({}),
        },
      );

      if (init.provider === 'SIMULATED_RAZORPAY' && isSimulatedCheckoutAllowed) {
        setSimOutcome('success');
        setSimError('');
        setSimModal({ order, init });
        return;
      }

      if (init.provider !== 'RAZORPAY') {
        throw new Error(t(locale, 'paymentInitFailed'));
      }
      await openRazorpayCheckout({
        orderId: order.id,
        keyId: init.keyId,
        gatewayOrderId: init.gatewayOrderId,
        amount: init.amountPaise,
        currency: init.currency || 'INR',
        contact: session?.user.phone ?? '',
        orderNumber: order.orderNumber,
        reservationExpiresAt: init.reservationExpiresAt || order.reservationExpiresAt,
        onOrderRefreshed: async (status) => {
          const msg = paymentResultMessage(locale, status);
          setError('');
          setActionMessage(msg);
          if (status === 'CONFIRMED') toast.success(msg);
          setPollingOrderId(null);
          await loadOrders();
        },
        onDismiss: () => {
          setPollingOrderId(order.id);
          setActionMessage(t(locale, 'paymentUnconfirmed'));
        },
        onError: () => {
          setPollingOrderId(order.id);
          setActionMessage(t(locale, 'paymentUnconfirmed'));
        },
      });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'PHONE_VERIFICATION_REQUIRED') {
        setPhoneGateOrder(order);
      } else {
        const msg =
          err instanceof ApiError
            ? err.message
            : err instanceof Error
              ? err.message
              : t(locale, 'paymentInitFailed');
        setError(msg);
        toast.error(msg);
      }
    } finally {
      setBusyOrderId(null);
    }
  };

  useEffect(() => {
    const highlightId = searchParams.get('highlight');
    const shouldAutoPay = searchParams.get('autopay') === '1';
    if (!shouldAutoPay || !highlightId || orders.length === 0) return;
    if (autoPayTriggeredRef.current === highlightId) return;

    const targetOrder = orders.find((o) => o.id === highlightId);
    if (!targetOrder) return;

    const unpaid =
      targetOrder.status === 'RESERVED' ||
      targetOrder.status === 'FEE_PENDING' ||
      targetOrder.status === 'PAYMENT_PENDING';
    autoPayTriggeredRef.current = highlightId;

    const next = new URLSearchParams(searchParams);
    next.delete('autopay');
    setSearchParams(next, { replace: true });

    if (unpaid) {
      void startPayment(targetOrder);
    }
  }, [orders, searchParams, setSearchParams]);

  const handleSimulatedConfirm = async () => {
    if (!simModal || busyOrderId === simModal.order.id) return;
    setBusyOrderId(simModal.order.id);
    setError('');
    setSimError('');
    try {
      const simRes = await apiFetch<{ status?: string; first?: { status?: string }; delayedRes?: { status?: string } }>(
        `/orders/${simModal.order.id}/payment/simulate`,
        {
          method: 'POST',
          body: JSON.stringify({ outcome: simOutcome }),
        },
      );
      setSimModal(null);
      const status = simRes.status ?? simRes.first?.status ?? simRes.delayedRes?.status;
      const msg = simOutcome === 'failure'
        ? t(locale, 'paymentRetryable')
        : paymentResultMessage(locale, status ?? '');
      setActionMessage(msg);
      if (status === 'CONFIRMED') toast.success(msg);
      await loadOrders();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : t(locale, 'paymentVerifyFailed');
      setSimError(msg);
      setError(msg);
      toast.error(msg);
    } finally {
      setBusyOrderId(null);
    }
  };

  const [cancelTarget, setCancelTarget] = useState<CustomerOrder | null>(null);

  const handleCancelOrder = async (order: CustomerOrder) => {
    if (busyOrderId === order.id) return;
    setBusyOrderId(order.id);
    setError('');
    setCancelError('');
    setActionMessage('');
    try {
      await apiFetch(`/orders/${order.id}/cancel`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      const msg = t(locale, 'cancelledHoldReleased');
      setActionMessage(msg);
      toast.success(msg);
      setCancelTarget(null);
      await loadOrders();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : t(locale, 'cancelFailed');
      setCancelError(msg);
      setError(msg);
      toast.error(msg);
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleCopyToken = async (order: CustomerOrder) => {
    if (!order.qrToken) return;
    try {
      await navigator.clipboard.writeText(order.qrToken);
      setCopiedOrderId(order.id);
      window.setTimeout(() => setCopiedOrderId(null), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleSubmitReview = async (orderId: string) => {
    if (submittingReview) return;
    if (reviewComment.trim().length < 3) {
      const msg = 'Please write at least 3 characters for your review.';
      setError(msg);
      toast.error(msg);
      return;
    }
    setSubmittingReview(true);
    setError('');
    try {
      await apiFetch('/reviews', {
        method: 'POST',
        body: JSON.stringify({
          orderId,
          rating: reviewRating,
          comment: reviewComment.trim(),
        }),
      });
      setReviewOrderId(null);
      setReviewComment('');
      setReviewRating(5);
      const msg = 'Thanks for sharing feedback on this pickup!';
      setActionMessage(msg);
      toast.success(msg);
      await loadOrders();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Could not submit review';
      setError(msg);
      toast.error(msg);
    } finally {
      setSubmittingReview(false);
    }
  };

  if (!session) {
    return (
      <div className="p-4 md:p-0">
        <div className="mx-auto max-w-lg rounded-3xl border border-[#E6DFD1] bg-white p-8 text-center shadow-xs">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#E3F2EA] text-[#0B5D3B]">
            <ShoppingBag className="h-6 w-6" />
          </div>
          <h1 className="text-xl font-extrabold text-[#18221D]">
            {t(locale, 'ordersPageTitle')}
          </h1>
          <p className="mt-2 text-sm text-[#5E6B63]">
            {t(locale, 'signInOrdersPrompt')}
          </p>
          <Link
            to="/account"
            className="mt-5 inline-flex items-center justify-center rounded-2xl bg-[#0B5D3B] px-6 py-3 text-sm font-extrabold text-white transition hover:bg-[#094C30]"
          >
            {t(locale, 'signInRegister')}
          </Link>
        </div>
      </div>
    );
  }

  if (disputeOrder) {
    return (
      <DisputeModal
        order={disputeOrder}
        locale={locale}
        onClose={() => setDisputeOrder(null)}
        onSubmitted={async () => {
          setDisputeOrder(null);
          const msg = t(locale, 'disputeSubmitted');
          setActionMessage(msg);
          toast.success(msg);
          await loadOrders();
        }}
      />
    );
  }

  if (phoneGateOrder) {
    return (
      <TaskPage>
        <PhoneVerificationGate
          smsOtpEnabled={publicConfig?.smsOtpEnabled}
          initialPhone={session.user.phone}
          locale={locale}
          submitLabel={locale === 'hi' ? 'सत्यापित करें व भुगतान करें' : 'Verify & Pay'}
          onCancel={() => setPhoneGateOrder(null)}
          onVerified={async () => {
            await refreshProfile();
            const target = phoneGateOrder;
            setPhoneGateOrder(null);
            if (target) {
              await startPayment(target);
            }
          }}
        />
      </TaskPage>
    );
  }

  return (
    <div className="space-y-5">
      {searchParams.get('review') === '1' && activeOrders.some(o => o.id === searchParams.get('highlight')) && (
        <p role="alert" className="mx-4 rounded-xl bg-amber-50 p-4 text-sm font-semibold text-amber-950">
          {locale === 'hi' ? 'कीमत या पिकअप का समय बदल गया है। भुगतान से पहले नया विवरण देखें या आरक्षण छोड़ें।'
            : 'The price or pickup time changed. Review the updated details before paying, or release the unpaid hold.'}
        </p>
      )}

      {/* Header Banner + Active / Past Segmented Tabs */}
      <section className="bg-[#0B5D3B] px-4 pt-5 pb-5 text-white md:rounded-3xl md:px-7 md:py-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight md:text-3xl">
              {t(locale, 'ordersPageTitle')}
            </h1>
            <p className="mt-0.5 text-xs text-emerald-100">
              {t(locale, 'prepaidOnlineSummary')}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadOrders()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3.5 py-1.5 text-xs font-bold text-white transition hover:bg-white/20 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{t(locale, 'refresh')}</span>
          </button>
        </div>

        {/* Active / Past Segmented Selector matching reference screenshot */}
        <div className="mt-4 grid max-w-md grid-cols-2 rounded-2xl bg-[#08452B] p-1">
          <button
            type="button"
            onClick={() => setTab('ACTIVE')}
            className={`rounded-xl px-4 py-2 text-xs font-extrabold transition ${
              tab === 'ACTIVE'
                ? 'bg-[#F6F1E7] text-[#0B5D3B] shadow-xs'
                : 'text-emerald-100 hover:text-white'
            }`}
          >
            {t(locale, 'activeTab')} · {activeOrders.length}
          </button>
          <button
            type="button"
            onClick={() => setTab('PAST')}
            className={`rounded-xl px-4 py-2 text-xs font-extrabold transition ${
              tab === 'PAST'
                ? 'bg-[#F6F1E7] text-[#0B5D3B] shadow-xs'
                : 'text-emerald-100 hover:text-white'
            }`}
          >
            {t(locale, 'pastTab')} · {pastOrders.length}
          </button>
        </div>
      </section>

      {error && (
        <div role="alert" className="mx-4 flex items-start gap-2 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700 md:mx-0">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {actionMessage && (
        <div role="status" className="mx-4 flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-bold text-[#0B5D3B] md:mx-0">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{actionMessage}</span>
        </div>
      )}

      {/* Orders Grid or Clean Empty State + 3-Step Guide */}
      <div className="px-4 md:px-0">
        {loading && orders.length === 0 ? (
          <div className="grid gap-4 lg:grid-cols-2">
            {[1, 2].map((n) => (
              <div
                key={n}
                className="h-64 animate-pulse rounded-3xl border border-[#E6DFD1] bg-white"
              />
            ))}
          </div>
        ) : error && orders.length === 0 ? null : visibleOrders.length === 0 ? (
          <div className="mx-auto max-w-2xl space-y-5">
            <div className="rounded-3xl border border-[#E6DFD1] bg-white p-7 text-center shadow-xs">
              <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-[#E3F2EA] text-[#0B5D3B]">
                <ShoppingBag className="h-6 w-6" />
              </div>
              <h2 className="text-lg font-extrabold text-[#18221D]">
                {orders.length === 0
                  ? 'No orders yet'
                  : tab === 'ACTIVE'
                    ? t(locale, 'noActiveOrders')
                    : t(locale, 'noPastOrders')}
              </h2>
              <p className="mx-auto mt-1.5 max-w-md text-xs text-[#5E6B63]">
                {orders.length === 0
                  ? t(locale, 'noOrdersYet')
                  : tab === 'ACTIVE'
                    ? locale === 'hi'
                      ? 'आपके सभी पिछले ऑर्डर Past टैब में देखे जा सकते हैं।'
                      : 'All your previous orders can be viewed in the Past tab.'
                    : locale === 'hi'
                      ? 'आपके वर्तमान सक्रिय ऑर्डर Active टैब में हैं।'
                      : 'Your current active holds or pickup tickets are waiting in the Active tab.'}
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                {orders.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setTab(tab === 'ACTIVE' ? 'PAST' : 'ACTIVE')}
                    className="inline-flex items-center justify-center rounded-2xl border border-[#CBE2D2] bg-[#EFF7F1] px-5 py-3 text-sm font-extrabold text-[#0B5D3B] transition hover:bg-[#E3F2EA]"
                  >
                    {tab === 'ACTIVE'
                      ? `${t(locale, 'pastTab')} (${pastOrders.length})`
                      : `${t(locale, 'activeTab')} (${activeOrders.length})`}
                  </button>
                )}
                <Link
                  to="/"
                  className="inline-flex w-full max-w-sm items-center justify-center rounded-2xl bg-[#0B5D3B] px-5 py-3 text-sm font-extrabold text-white transition hover:bg-[#094C30]"
                >
                  {t(locale, 'seeTonightsItems')}
                </Link>
              </div>
            </div>

            {/* 3-Step Guide */}
            <div className="rounded-3xl border border-[#E6DFD1] bg-white p-5 shadow-xs">
              <div className="mb-3 flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-[#0B5D3B]">
                <Sparkles className="h-4 w-4" />
                <span>{t(locale, 'howPickupWorks')}</span>
              </div>
              <div className="divide-y divide-[#EFE8DA]">
                <div className="flex items-start gap-3 py-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#E3F2EA] text-[#0B5D3B]">
                    <ShoppingBag className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="text-sm font-extrabold text-[#18221D]">
                      {t(locale, 'step1Title')}
                    </div>
                    <p className="text-xs text-[#5E6B63]">{t(locale, 'step1Body')}</p>
                  </div>
                </div>
                <div className="flex items-start gap-3 py-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#FCEBE6] text-[#C85A32]">
                    <Lock className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="text-sm font-extrabold text-[#18221D]">
                      {t(locale, 'step2Title')}
                    </div>
                    <p className="text-xs text-[#5E6B63]">{t(locale, 'step2Body')}</p>
                  </div>
                </div>
                <div className="flex items-start gap-3 pt-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#E3F2EA] text-[#0B5D3B]">
                    <CheckCircle2 className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="text-sm font-extrabold text-[#18221D]">
                      {t(locale, 'step3Title')}
                    </div>
                    <p className="text-xs text-[#5E6B63]">{t(locale, 'step3Body')}</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : tab === 'PAST' ? (
          <div className="grid items-start gap-3 md:grid-cols-2">
            {visibleOrders.map((order) => {
              const money = getOrderMoney(order);
              const isExpanded = Boolean(expandedPastIds[order.id]);
              const paid = wasOrderPaid(order, money);
              const isRefunded =
                order.status === 'REFUNDED' ||
                (money.refundedPaise > 0 && order.status !== 'NO_SHOW_FORFEITED');
              const slotStart =
                order.pickupSlotStart ?? order.items[0]?.pickupStart ?? null;
              const slotEnd =
                order.pickupSlotEnd ?? order.items[0]?.pickupEnd ?? null;

              return (
                <article
                  key={order.id}
                  className="space-y-3 rounded-3xl border border-[#E6DFD1] bg-white p-4 shadow-xs"
                >
                  {/* Compact Header */}
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-base font-extrabold text-[#18221D]">
                          {order.businessName}
                        </span>
                        <OrderStatusBadge
                          status={order.displayStatus ?? order.status}
                          refundBadge={order.refundBadge}
                          locale={locale}
                        />
                      </div>
                      <div className="mt-0.5 text-xs text-[#5E6B63]">
                        {order.locationName}, {order.neighborhood} ·{' '}
                        {formatIstDate(order.createdAt)}
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-[#6E7A72]">
                        {order.orderNumber}
                      </div>
                    </div>
                  </div>

                  {['EXPIRED', 'CANCELLED'].includes(order.status) && (
                    <div className="rounded-xl border border-stone-200 bg-stone-50 p-2.5 text-xs text-stone-700">
                      {closedPaymentNote(order, locale)}
                    </div>
                  )}

                  {/* Compact Items Summary */}
                  <div className="space-y-1.5 rounded-2xl border border-[#EFE8DA] bg-[#FBF9F4] p-3">
                    {order.items.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-start justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <span className="font-bold text-[#18221D]">
                            {item.quantity}× {item.title}
                          </span>
                          {isExpanded && (
                            <div className="mt-1 flex flex-wrap items-center gap-1.5">
                              {item.dietaryType && (
                                <DietaryBadge
                                  dietaryType={item.dietaryType}
                                  locale={locale}
                                  compact
                                />
                              )}
                              {item.listingType && (
                                <span className="rounded-full bg-[#EFE8DA] px-2 py-0.5 text-[10px] font-bold text-[#4F5B54]">
                                  {LISTING_TYPE_LABELS[item.listingType as ListingType] ??
                                    item.listingType}
                                </span>
                              )}
                              {item.portionLabel && (
                                <span className="text-[11px] text-[#5E6B63]">
                                  {item.portionLabel}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                        <span className="shrink-0 font-bold text-[#18221D] tabular-nums">
                          {formatInr(item.lineTotalPaise)}
                        </span>
                      </div>
                    ))}

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E6DFD1] pt-2 text-xs">
                      {isRefunded ? (
                        <span className="font-bold text-[#0B5D3B]">
                          {t(locale, 'refundedLabel')}:{' '}
                          {formatInr(money.refundedPaise)} {t(locale, 'ofPaidLabel')}{' '}
                          {formatInr(money.amountChargedPaise)}
                          {order.noShow &&
                            order.noShow.platformFeeRetainedPaise > 0 && (
                              <span className="ml-1 font-normal text-emerald-800">
                                ({t(locale, 'platformFeeRetained')}:{' '}
                                {formatInr(order.noShow.platformFeeRetainedPaise)})
                              </span>
                            )}
                        </span>
                      ) : order.status === 'COLLECTED' ? (
                        <span className="font-bold text-[#18221D]">
                          {t(locale, 'totalPaid')}: {formatInr(money.amountChargedPaise)}
                        </span>
                      ) : order.status === 'NO_SHOW_FORFEITED' ? (
                        <span className="font-bold text-[#3D4B43]">
                          {t(locale, 'totalPaid')}: {formatInr(money.amountChargedPaise)}
                        </span>
                      ) : !paid ? (
                        <span className="font-semibold text-stone-600">
                          {t(locale, 'notChargedLabel')}
                        </span>
                      ) : (
                        <span className="font-bold text-[#18221D]">
                          {t(locale, 'amountPaid')}: {formatInr(money.amountChargedPaise)}
                        </span>
                      )}

                      {order.status === 'COLLECTED' && order.collectedAt && (
                        <span className="text-[11px] text-[#5E6B63]">
                          {t(locale, 'collectedLabel')}:{' '}
                          {formatIstDateTime(order.collectedAt)}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Contextual Past Actions + Expand Toggle */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {order.status === 'COLLECTED' &&
                        !order.hasReview &&
                        reviewOrderId !== order.id && (
                          <button
                            type="button"
                            onClick={() => {
                              setReviewOrderId(order.id);
                              setReviewRating(5);
                              setReviewComment('');
                            }}
                            className="inline-flex items-center gap-1 rounded-xl bg-[#0B5D3B] px-3 py-1.5 text-[11px] font-extrabold text-white hover:bg-[#094C30]"
                          >
                            <Star className="h-3 w-3" /> Rate pickup
                          </button>
                        )}
                      {order.status === 'COLLECTED' && order.hasReview && (
                        <span className="text-[11px] font-bold text-[#0B5D3B]">
                          ✓ Reviewed
                        </span>
                      )}
                      {order.canDispute && !order.dispute && (
                        <button
                          type="button"
                          onClick={() => setDisputeOrder(order)}
                          className="rounded-xl border border-[#E6DFD1] px-3 py-1.5 text-[11px] font-bold text-[#C85A32] hover:bg-[#FCEBE6]"
                        >
                          {t(locale, 'reportProblem')}
                        </button>
                      )}
                      {order.dispute && (
                        <span className="rounded-full bg-[#EFE8DA] px-2.5 py-0.5 text-[10px] font-bold text-[#3D4B43]">
                          {t(locale, 'disputeExistingTitle')}:{' '}
                          {t(
                            locale,
                            `disputeStatus_${order.dispute.status}` as Parameters<
                              typeof t
                            >[1],
                          )}
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => toggleExpanded(setExpandedPastIds, order.id)}
                      className="inline-flex items-center gap-1 rounded-xl border border-[#E6DFD1] bg-[#FBF9F4] px-3 py-1.5 text-[11px] font-bold text-[#3D4B43] hover:bg-[#EFE8DA]"
                    >
                      <span>
                        {isExpanded
                          ? t(locale, 'hideDetails')
                          : t(locale, 'viewDetails')}
                      </span>
                      {isExpanded ? (
                        <ChevronUp className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>

                  {/* Expanded Past Details Drawer */}
                  {isExpanded && (
                    <div className="space-y-2.5 border-t border-[#EFE8DA] pt-3">
                      <PickupSlotBanner
                        pickupStart={slotStart}
                        pickupEnd={slotEnd}
                        locale={locale}
                        variant="card"
                      />

                      {paid && (
                        <PricingBreakdown
                          foodSubtotalPaise={money.foodSubtotalPaise}
                          platformFeePaise={money.platformFeePaise}
                          platformFeeTaxPaise={money.platformFeeTaxPaise}
                          totalPayablePaise={money.totalPayablePaise}
                          locale={locale}
                          mode={isRefunded ? 'refunded' : 'paid'}
                        />
                      )}

                      {order.dezzlrReceiptNumber && paid && (
                        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-[#5E6B63]">
                          <span>
                            {t(locale, 'receiptPrefix')}:{' '}
                            <strong className="font-mono text-[#18221D]">
                              {order.dezzlrReceiptNumber}
                            </strong>
                          </span>
                          {!isRefunded && (
                            <span className="font-semibold text-[#0B5D3B]">
                              {t(locale, 'prepaidOnlineSummary')}
                            </span>
                          )}
                        </div>
                      )}

                      {order.status === 'NO_SHOW_FORFEITED' && (
                        <div className="rounded-xl border border-stone-200 bg-stone-50 p-2.5 text-xs text-stone-800">
                          <div className="font-extrabold">
                            {t(locale, 'noShowForfeitedTitle')}
                          </div>
                          <p className="mt-0.5 text-[11px] text-stone-600">
                            {t(locale, 'noShowForfeitedDetail')}
                          </p>
                        </div>
                      )}

                      {order.dispute && (
                        <div className="rounded-xl border border-[#DDD4C4] bg-[#FBF9F4] p-2.5 text-xs">
                          <div className="font-extrabold text-[#18221D]">
                            {translateDisputeKind(
                              locale,
                              order.dispute.kind as CustomerOrder['disputeAllowedKinds'][number],
                            )}
                          </div>
                          <p className="mt-0.5 text-[#5E6B63]">
                            {order.dispute.description}
                          </p>
                          {order.dispute.adminNote && (
                            <p className="mt-1 text-[11px] font-semibold text-[#0B5D3B]">
                              {t(locale, 'disputeResolutionLabel')}:{' '}
                              {order.dispute.adminNote}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Inline Review Form */}
                  {reviewOrderId === order.id && (
                    <div className="space-y-2 rounded-2xl border border-[#CBE2D2] bg-[#FBF9F4] p-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-extrabold text-[#18221D]">
                          Rate your pickup experience
                        </span>
                        <div className="flex gap-1">
                          {[1, 2, 3, 4, 5].map((star) => (
                            <button
                              key={star}
                              type="button"
                              onClick={() => setReviewRating(star)}
                              className={`rounded-lg px-2 py-0.5 text-xs font-extrabold ${
                                reviewRating >= star
                                  ? 'bg-[#F3C64F] text-[#18221D]'
                                  : 'bg-[#EFE8DA] text-[#5E6B63]'
                              }`}
                            >
                              {star}★
                            </button>
                          ))}
                        </div>
                      </div>
                      <textarea
                        rows={2}
                        value={reviewComment}
                        disabled={submittingReview}
                        onChange={(e) => setReviewComment(e.target.value)}
                        placeholder="How was the food quality and pickup counter? (min 3 chars)"
                        className="w-full rounded-xl border border-[#DDD4C4] bg-white p-2 text-base text-[#18221D] sm:text-xs"
                      />
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-[#6E7A72]">
                          {reviewComment.trim().length < 3
                            ? `${Math.max(0, 3 - reviewComment.trim().length)} more character(s) needed`
                            : 'Ready to post'}
                        </span>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            disabled={submittingReview}
                            onClick={() => setReviewOrderId(null)}
                            className="rounded-xl px-3 py-1.5 text-xs font-bold text-[#5E6B63] disabled:opacity-50"
                          >
                            {t(locale, 'cancel')}
                          </button>
                          <AsyncButton
                            type="button"
                            busy={submittingReview}
                            busyLabel={t(locale, 'submitting')}
                            disabled={reviewComment.trim().length < 3}
                            onClick={() => void handleSubmitReview(order.id)}
                            className="rounded-xl bg-[#0B5D3B] px-4 py-1.5 text-xs font-extrabold text-white hover:bg-[#094C30] disabled:opacity-50"
                          >
                            {t(locale, 'submit')}
                          </AsyncButton>
                        </div>
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        ) : (
          <div
            className={
              visibleOrders.length === 1
                ? 'grid grid-cols-1 gap-4'
                : 'grid items-start gap-4 lg:grid-cols-2'
            }
          >
            {visibleOrders.map((order) => {
              const money = getOrderMoney(order);
              const slotStart =
                order.pickupSlotStart ?? order.items[0]?.pickupStart ?? null;
              const slotEnd =
                order.pickupSlotEnd ?? order.items[0]?.pickupEnd ?? null;
              const needsPayment =
                order.status === 'RESERVED' ||
                order.status === 'FEE_PENDING' ||
                order.status === 'PAYMENT_PENDING';
              const windowClosed = Boolean(slotEnd && Date.parse(slotEnd) <= now);
              const checkoutClosed = Date.parse(order.reservationExpiresAt) - now <= 15_000;
              const isConfirmedTicket =
                order.status === 'CONFIRMED' && !windowClosed && Boolean(order.qrToken);
              const isSingleDesktopSplit =
                visibleOrders.length === 1 && (isConfirmedTicket || needsPayment);
              const showBreakdown = Boolean(expandedBreakdownIds[order.id]);
              const showPolicy = Boolean(expandedPolicyIds[order.id]);

              const detailsColumn = (
                <div className="space-y-3">
                  {/* Top Row */}
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-base font-extrabold text-[#18221D]">
                          {order.businessName}
                        </span>
                        <OrderStatusBadge
                          status={order.displayStatus ?? order.status}
                          refundBadge={order.refundBadge}
                          locale={locale}
                        />
                      </div>
                      <div className="mt-0.5 flex items-center gap-1 text-xs text-[#5E6B63]">
                        <MapPin className="h-3 w-3 shrink-0 text-[#0B5D3B]" />
                        <span>
                          {order.locationName}, {order.neighborhood}
                        </span>
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-[#6E7A72]">
                        {order.orderNumber} · {formatIstDate(order.createdAt)}
                      </div>
                    </div>
                    {needsPayment && order.reservationExpiresAt && (
                      <CountdownBadge
                        expiresAt={order.reservationExpiresAt}
                        locale={locale}
                      />
                    )}
                  </div>

                  {/* Prominent Pickup Slot */}
                  <PickupSlotBanner
                    pickupStart={slotStart}
                    pickupEnd={slotEnd}
                    locale={locale}
                    variant="detail"
                  />

                  {/* Itemized Breakdown with Dietary Badges */}
                  <div className="space-y-1.5 rounded-2xl border border-[#EFE8DA] bg-[#FBF9F4] p-3">
                    {order.items.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-start justify-between gap-2 text-xs"
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-extrabold text-[#18221D]">
                            {item.quantity}× {item.title}
                          </span>
                          {item.dietaryType && (
                            <DietaryBadge
                              dietaryType={item.dietaryType}
                              locale={locale}
                              compact
                            />
                          )}
                          {item.listingType && (
                            <span className="rounded-full bg-[#EFE8DA] px-2 py-0.5 text-[10px] font-bold text-[#4F5B54]">
                              {LISTING_TYPE_LABELS[item.listingType as ListingType] ??
                                item.listingType}
                            </span>
                          )}
                          {item.portionLabel && (
                            <span className="text-[11px] text-[#5E6B63]">
                              · {item.portionLabel}
                            </span>
                          )}
                        </div>
                        <span className="shrink-0 font-bold text-[#18221D] tabular-nums">
                          {formatInr(item.lineTotalPaise)}
                        </span>
                      </div>
                    ))}
                  </div>

                  {/* Compact Paid Summary for Confirmed / Settled Active Orders */}
                  {!needsPayment && (
                    <div className="space-y-2 rounded-2xl border border-[#DCEADF] bg-[#F4FAF6] px-3.5 py-2.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-[#0B5D3B]" />
                          <div>
                            <span className="font-extrabold text-[#123828]">
                              {t(locale, 'paidOnlineLabel')} ·{' '}
                              {formatInr(money.amountChargedPaise)}
                            </span>
                            <div className="text-[11px] text-[#2F6E51]">
                              {t(locale, 'prepaidOnlineSummary')}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            toggleExpanded(setExpandedBreakdownIds, order.id)
                          }
                          className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-bold text-[#0B5D3B] shadow-2xs hover:bg-emerald-50"
                        >
                          <span>{t(locale, 'receiptAndBreakdown')}</span>
                          {showBreakdown ? (
                            <ChevronUp className="h-3 w-3" />
                          ) : (
                            <ChevronDown className="h-3 w-3" />
                          )}
                        </button>
                      </div>

                      {showBreakdown && (
                        <div className="space-y-2 border-t border-[#DCEADF] pt-2">
                          <PricingBreakdown
                            foodSubtotalPaise={money.foodSubtotalPaise}
                            platformFeePaise={money.platformFeePaise}
                            platformFeeTaxPaise={money.platformFeeTaxPaise}
                            totalPayablePaise={money.totalPayablePaise}
                            locale={locale}
                            mode={
                              order.status === 'REFUND_REQUIRED'
                                ? 'refunded'
                                : 'paid'
                            }
                          />
                          {order.dezzlrReceiptNumber && (
                            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-[#5E6B63]">
                              <span>
                                {t(locale, 'receiptPrefix')}:{' '}
                                <strong className="font-mono text-[#18221D]">
                                  {order.dezzlrReceiptNumber}
                                </strong>
                              </span>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {order.status === 'REFUND_REQUIRED' && (
                    <div className="rounded-2xl border border-sky-200 bg-sky-50 p-3 text-xs font-semibold text-sky-900">
                      {closedPaymentNote(order, locale)}
                    </div>
                  )}

                  {/* Existing Dispute Card */}
                  {order.dispute && (
                    <div className="rounded-2xl border border-[#DDD4C4] bg-[#FBF9F4] p-3 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-extrabold text-[#18221D]">
                          {t(locale, 'disputeExistingTitle')}:{' '}
                          {translateDisputeKind(
                            locale,
                            order.dispute.kind as CustomerOrder['disputeAllowedKinds'][number],
                          )}
                        </span>
                        <span className="rounded-full bg-[#EFE8DA] px-2 py-0.5 text-[10px] font-bold text-[#3D4B43]">
                          {t(
                            locale,
                            `disputeStatus_${order.dispute.status}` as Parameters<
                              typeof t
                            >[1],
                          )}
                        </span>
                      </div>
                      <p className="mt-1 text-[#5E6B63]">
                        {order.dispute.description}
                      </p>
                      {order.dispute.adminNote && (
                        <p className="mt-1 text-[11px] font-semibold text-[#0B5D3B]">
                          {t(locale, 'disputeResolutionLabel')}:{' '}
                          {order.dispute.adminNote}
                        </p>
                      )}
                    </div>
                  )}

                  {/* Compact Policy Toggle for Confirmed Orders */}
                  {order.status === 'CONFIRMED' && (
                    <div className="space-y-2 border-t border-[#EFE8DA] pt-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-600">
                        <button
                          type="button"
                          onClick={() => toggleExpanded(setExpandedPolicyIds, order.id)}
                          className="inline-flex items-center gap-1 font-semibold text-[#0B5D3B] hover:underline"
                        >
                          <span>{t(locale, 'paymentPolicyLink')}</span>
                          {showPolicy ? (
                            <ChevronUp className="h-3 w-3" />
                          ) : (
                            <ChevronDown className="h-3 w-3" />
                          )}
                        </button>
                        {order.canDispute && !order.dispute && (
                          <button
                            type="button"
                            onClick={() => setDisputeOrder(order)}
                            className="font-bold text-[#C85A32] hover:underline"
                          >
                            {t(locale, 'reportProblem')}
                          </button>
                        )}
                      </div>
                      {showPolicy && (
                        <PolicyNotice
                          publicConfig={publicConfig}
                          locale={locale}
                          fallbackPolicyText={order.cancellationPolicySnapshot}
                        />
                      )}
                    </div>
                  )}

                  {order.status !== 'CONFIRMED' &&
                    order.canDispute &&
                    !order.dispute && (
                      <div className="flex justify-end border-t border-[#EFE8DA] pt-2">
                        <button
                          type="button"
                          onClick={() => setDisputeOrder(order)}
                          className="rounded-xl border border-[#E6DFD1] px-3 py-1.5 text-xs font-bold text-[#C85A32] transition hover:bg-[#FCEBE6]"
                        >
                          {t(locale, 'reportProblem')}
                        </button>
                      </div>
                    )}
                </div>
              );

              const ticketOrPayColumn = (
                <div className="space-y-3">
                  {order.status === 'CONFIRMED' && windowClosed && (
                    <p className="text-sm font-bold text-amber-950">{t(locale, 'pickupWindowEnded')} · <Link to="/help">{t(locale, 'navHelp')}</Link></p>
                  )}
                  {/* Confirmed QR Ticket */}
                  {isConfirmedTicket && order.qrToken && (
                    <div className="rounded-2xl border border-[#CBE2D2] bg-[#EFF7F1] p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-extrabold uppercase tracking-wider text-[#0B5D3B]">
                          {t(locale, 'pickupTicketTitle')}
                        </span>
                        {slotEnd && (
                          <WindowCountdown pickupEnd={slotEnd} locale={locale} />
                        )}
                      </div>

                      <div className="mt-1.5 text-[11px] font-semibold text-[#2F6E51]">
                        {order.orderNumber} · {t(locale, 'validForThisOrderOnly')}
                      </div>

                      <div className="mt-3 flex flex-col items-center gap-3 sm:flex-row">
                        <QrCanvas
                          value={order.qrToken}
                          size={isSingleDesktopSplit ? 172 : 152}
                        />
                        <div className="flex-1 space-y-2 text-center sm:text-left">
                          {order.pickupCode && (
                            <div>
                              <div className="text-[11px] font-bold uppercase tracking-wider text-[#2F6E51]">
                                Pickup Code
                              </div>
                              <div className="inline-block rounded-xl border border-[#CBE2D2] bg-white px-4 py-1.5 font-mono text-2xl font-extrabold tracking-widest text-[#0B5D3B]">
                                {order.pickupCode}
                              </div>
                            </div>
                          )}
                          <p className="text-xs text-[#2F4538]">
                            {order.addressLine1} ·{' '}
                            {sanitizePickupInstructions(order.pickupInstructions)}
                          </p>
                          <div className="flex flex-wrap justify-center gap-2 sm:justify-start">
                            <button
                              type="button"
                              onClick={() => void handleCopyToken(order)}
                              className="inline-flex items-center gap-1 rounded-xl border border-[#CBE2D2] bg-white px-3 py-1.5 text-xs font-bold text-[#0B5D3B] hover:bg-[#E3F2EA]"
                            >
                              {copiedOrderId === order.id ? (
                                <>
                                  <ClipboardCheck className="h-3.5 w-3.5" />
                                  {t(locale, 'qrTokenCopied')}
                                </>
                              ) : (
                                <>
                                  <Clipboard className="h-3.5 w-3.5" />
                                  {t(locale, 'copyQrToken')}
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Unpaid Hold -> Breakdown + Payment Actions + Policy */}
                  {needsPayment && (
                    <div className="space-y-3">
                      <PricingBreakdown
                        foodSubtotalPaise={money.foodSubtotalPaise}
                        platformFeePaise={money.platformFeePaise}
                        platformFeeTaxPaise={money.platformFeeTaxPaise}
                        totalPayablePaise={money.totalPayablePaise}
                        locale={locale}
                        mode="due"
                      />

                      <p className="text-sm font-semibold text-amber-950">
                        {checkoutClosed ? t(locale, 'paymentUnconfirmed') : checkoutNote(order.reservationExpiresAt, locale)}
                      </p>
                      {pollingOrderId === order.id && (
                        <div className="rounded-xl bg-[#FEF3D6] px-3 py-2 text-xs font-semibold text-[#8A5A00]">
                          {t(locale, 'checkingPaymentStatus')}
                        </div>
                      )}
                      <p className="text-sm font-bold text-stone-900">{t(locale, 'policyLine1')}</p>
                      <div className="flex flex-wrap gap-2">
                        <AsyncButton
                          type="button"
                          disabled={checkoutClosed}
                          onClick={() => void startPayment(order)}
                          busy={busyOrderId === order.id || pollingOrderId === order.id}
                          busyLabel={t(locale, pollingOrderId === order.id ? 'checkingPaymentStatus' : 'initiatingPayment')}
                          className="flex-1 rounded-2xl bg-[#0B5D3B] px-4 py-2.5 text-xs font-extrabold text-white transition hover:bg-[#094C30] disabled:opacity-50"
                        >
                          {order.status === 'PAYMENT_PENDING'
                            ? `${t(locale, 'retryPaymentButton')} · ${formatInr(
                                money.totalPayablePaise,
                              )}`
                            : `${t(locale, 'payNowButton')} · ${formatInr(
                                money.totalPayablePaise,
                              )}`}
                        </AsyncButton>
                        <button
                          type="button"
                          onClick={() => {
                            setCancelError('');
                            setCancelTarget(order);
                          }}
                          disabled={busyOrderId === order.id || pollingOrderId === order.id || simModal?.order.id === order.id}
                          className="rounded-2xl border border-[#E6DFD1] bg-[#FBF9F4] px-4 py-2.5 text-xs font-bold text-[#4F5B54] hover:bg-[#EFE8DA] disabled:opacity-50"
                        >
                          {t(locale, 'cancelHold')}
                        </button>
                      </div>

                      <CollapsibleSection
                        title={locale === 'hi' ? 'रद्दीकरण और रिफंड नीति' : 'Cancellation & refund policy'}
                        defaultOpen={false}
                      >
                        <PolicyNotice
                          publicConfig={publicConfig}
                          locale={locale}
                          fallbackPolicyText={order.cancellationPolicySnapshot}
                        />
                      </CollapsibleSection>
                    </div>
                  )}
                </div>
              );

              return (
                <article
                  key={order.id}
                  className={
                    isSingleDesktopSplit
                      ? 'rounded-3xl border border-[#E6DFD1] bg-white p-5 shadow-xs lg:grid lg:grid-cols-12 lg:items-start lg:gap-6'
                      : 'flex flex-col justify-between space-y-3 rounded-3xl border border-[#E6DFD1] bg-white p-5 shadow-xs'
                  }
                >
                  {isSingleDesktopSplit ? (
                    <>
                      <div className="lg:col-span-7">{detailsColumn}</div>
                      <div className="mt-4 lg:col-span-5 lg:mt-0">
                        {ticketOrPayColumn}
                      </div>
                    </>
                  ) : (
                    <>
                      {detailsColumn}
                      {(isConfirmedTicket || needsPayment || windowClosed) && ticketOrPayColumn}
                    </>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Simulated Payment Modal (DEV + simulated_razorpay only) */}
      {simModal && isSimulatedCheckoutAllowed && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-xl">
            <h3 className="text-base font-extrabold text-[#18221D]">
              {t(locale, 'sandboxCheckoutTitle')}
            </h3>
            <p className="mt-1 text-xs text-[#5E6B63]">
              {simModal.order.orderNumber} · {formatInr(simModal.init.payNowPaise)}
            </p>
            {simError && (
              <div
                role="alert"
                className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700"
              >
                {simError}
              </div>
            )}
            <label className="mt-4 block text-xs font-bold text-[#3D4B43]">
              {t(locale, 'sandboxOutcomeLabel')}
            </label>
            <select
              value={simOutcome}
              disabled={busyOrderId === simModal.order.id}
              onChange={(e) =>
                setSimOutcome(
                  e.target.value as
                    | 'success'
                    | 'failure'
                    | 'duplicate_webhook'
                    | 'delayed_after_expiry',
                )
              }
              className="mt-1.5 w-full rounded-xl border border-[#DDD4C4] bg-[#FBF9F4] p-2.5 text-base font-semibold text-[#18221D] sm:text-xs"
            >
              <option value="success">{t(locale, 'simOutcomeSuccess')}</option>
              <option value="failure">{t(locale, 'simOutcomeFailure')}</option>
              <option value="duplicate_webhook">
                {t(locale, 'simOutcomeDuplicate')}
              </option>
              <option value="delayed_after_expiry">
                {t(locale, 'simOutcomeDelayed')}
              </option>
            </select>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={busyOrderId === simModal.order.id}
                onClick={() => {
                  setSimModal(null);
                  setSimError('');
                }}
                className="rounded-xl px-4 py-2 text-xs font-bold text-[#5E6B63] disabled:opacity-50"
              >
                {t(locale, 'cancel')}
              </button>
              <AsyncButton
                type="button"
                onClick={() => void handleSimulatedConfirm()}
                busy={busyOrderId === simModal.order.id}
                busyLabel={t(locale, 'initiatingPayment')}
                className="rounded-xl bg-[#0B5D3B] px-5 py-2 text-xs font-extrabold text-white hover:bg-[#094C30]"
              >
                {t(locale, 'confirmSimulatedPayment')}
              </AsyncButton>
            </div>
          </div>
        </div>
      )}





      <ConfirmDialog
        open={Boolean(cancelTarget && ['RESERVED', 'PAYMENT_PENDING', 'FEE_PENDING'].includes(cancelTarget.status))}
        title={t(locale, 'cancelHold')}
        message={`${t(locale, 'cancelHold')} · ${cancelTarget?.orderNumber ?? ''}?`}
        error={cancelError}
        confirmLabel={t(locale, 'cancelHold')}
        cancelLabel={t(locale, 'cancel')}
        tone="danger"
        busy={Boolean(cancelTarget && busyOrderId === cancelTarget.id)}
        onConfirm={() => {
          if (cancelTarget) void handleCancelOrder(cancelTarget);
        }}
        onCancel={() => {
          setCancelError('');
          setCancelTarget(null);
        }}
      />
    </div>
  );
}
