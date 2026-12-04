import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  MapPin,
  RefreshCw,
  Star,
} from 'lucide-react';
import { formatInr } from '@dezzlr/shared';
import { Link } from 'react-router-dom';
import { QrCanvas } from '../components/QrCanvas';
import { useAuthCart } from '../context/AuthCartContext';
import { ApiError, apiFetch } from '../lib/api';

interface CustomerOrder {
  id: string;
  orderNumber: string;
  businessName: string;
  locationName: string;
  addressLine1: string;
  neighborhood: string;
  pickupInstructions: string;
  status: string;
  reservationFeePaymentStatus: string;
  merchantPaymentStatus: string;
  merchantConfirmedPaymentMethod: string | null;
  foodSubtotalPaise: number;
  payAtPickupPaise: number;
  reservationFeePaise: number;
  reservationFeeTaxPaise: number;
  amountCollectedByDezzlrPaise: number;
  dezzlrReceiptNumber: string | null;
  cancellationPolicySnapshot: string | null;
  reservationExpiresAt: string;
  confirmedAt: string | null;
  collectedAt: string | null;
  pickupCode: string | null;
  qrToken: string | null;
  hasReview: boolean;
  createdAt: string;
  items: Array<{
    id: string;
    title: string;
    quantity: number;
    lineTotalPaise: number;
    pickupStart: string;
    pickupEnd: string;
  }>;
}

function CountdownBadge({ expiresAt }: { expiresAt: string }) {
  const [remainingSec, setRemainingSec] = useState(() =>
    Math.max(0, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000)),
  );

  useEffect(() => {
    const t = setInterval(() => {
      setRemainingSec(
        Math.max(0, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000)),
      );
    }, 1000);
    return () => clearInterval(t);
  }, [expiresAt]);

  const mins = Math.floor(remainingSec / 60);
  const secs = remainingSec % 60;
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-900">
      <Clock className="h-3.5 w-3.5" />
      Hold: {String(mins).padStart(2, '0')}:{String(secs).padStart(2, '0')}
    </span>
  );
}

export function OrdersPage() {
  const { session } = useAuthCart();
  const [orders, setOrders] = useState<CustomerOrder[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [payingOrder, setPayingOrder] = useState<CustomerOrder | null>(null);
  const [outcome, setOutcome] = useState<
    'success' | 'failure' | 'duplicate_webhook' | 'delayed_after_expiry'
  >('success');
  const [reviewOrder, setReviewOrder] = useState<string | null>(null);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const loadOrders = async () => {
    if (!session) return;
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch<CustomerOrder[]>('/orders/my');
      setOrders(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load reservations');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadOrders();
  }, [session]);

  if (!session) {
    return (
      <div className="rounded-2xl border border-stone-200 bg-white p-6 text-center">
        <p className="text-sm font-semibold text-stone-700">
          Sign in to view reservations, pay reservation fees, and access QR pickup tickets.
        </p>
        <Link
          to="/account"
          className="mt-3 inline-block rounded-xl bg-emerald-800 px-4 py-2 text-xs font-bold text-white"
        >
          Sign In / Register
        </Link>
      </div>
    );
  }

  const handlePay = async (orderId: string) => {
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
        setError('Simulated fee payment failed; held food stock was released.');
      } else if (outcome === 'delayed_after_expiry') {
        setMessage(
          'Simulated delayed capture after expiry: reservation fee moved to REFUND_REQUIRED and auto-refund queued.',
        );
      } else if (outcome === 'duplicate_webhook') {
        setMessage(
          `Confirmed! Duplicate webhook safely deduplicated (${JSON.stringify(res.second)}).`,
        );
      } else {
        setMessage('Reservation fee verified! Show QR ticket and pay food amount directly at pickup.');
      }
      await loadOrders();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Payment processing failed');
    }
  };

  const handleCancel = async (orderId: string) => {
    try {
      const res = await apiFetch<{ refundEligible: boolean }>(`/orders/${orderId}/cancel`, {
        method: 'POST',
      });
      setMessage(
        res.refundEligible
          ? 'Reservation cancelled before cutoff; reservation-fee refund queued.'
          : 'Reservation cancelled and held stock returned to store.',
      );
      await loadOrders();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not cancel reservation');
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
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-extrabold text-stone-900">Reservations & QR Tickets</h1>
        <button
          type="button"
          onClick={() => void loadOrders()}
          className="inline-flex items-center gap-1 rounded-xl border border-stone-200 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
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
          No reservations yet. Browse surplus deals in Lakhimpur!
        </div>
      ) : (
        <div className="space-y-3">
          {orders.map((order) => {
            const isHold = ['FEE_PENDING', 'RESERVED', 'PAYMENT_PENDING'].includes(
              order.status,
            );
            return (
              <div
                key={order.id}
                className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-stone-500">
                      {order.orderNumber}
                      {order.dezzlrReceiptNumber
                        ? ` · Receipt ${order.dezzlrReceiptNumber}`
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
                  <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-900">
                    {order.status}
                  </span>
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
                  <div className="mt-2 space-y-0.5 rounded-xl bg-stone-50 p-2.5 text-xs">
                    <div className="flex justify-between font-bold text-emerald-900">
                      <span>Dezzlr reservation fee ({order.reservationFeePaymentStatus}):</span>
                      <span>{formatInr(order.amountCollectedByDezzlrPaise)}</span>
                    </div>
                    <div className="flex justify-between font-bold text-amber-900">
                      <span>Pay at pickup ({order.merchantPaymentStatus}):</span>
                      <span>{formatInr(order.payAtPickupPaise)}</span>
                    </div>
                  </div>
                </div>

                {isHold && (
                  <div className="mt-3 space-y-2 border-t border-stone-100 pt-3">
                    <div className="flex items-center justify-between">
                      <CountdownBadge expiresAt={order.reservationExpiresAt} />
                      <button
                        type="button"
                        onClick={() => void handleCancel(order.id)}
                        className="text-xs font-semibold text-red-600 hover:underline"
                      >
                        Cancel Hold
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setOutcome('success');
                        setPayingOrder(order);
                      }}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-800 py-2.5 text-sm font-bold text-white hover:bg-emerald-700"
                    >
                      <CreditCard className="h-4 w-4" /> Pay Reservation Fee (
                      {formatInr(order.amountCollectedByDezzlrPaise)})
                    </button>
                  </div>
                )}

                {order.status === 'CONFIRMED' && order.qrToken && (
                  <div className="mt-4 flex flex-col items-center rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 text-center">
                    <div className="text-xs font-bold uppercase tracking-wider text-emerald-900">
                      Single-Use Pickup Ticket
                    </div>
                    <div className="mt-2">
                      <QrCanvas value={order.qrToken} size={180} />
                    </div>
                    <div className="mt-2 rounded-lg bg-white px-3 py-1 font-mono text-lg font-extrabold tracking-widest text-emerald-900 shadow-xs">
                      {order.pickupCode}
                    </div>
                    <p className="mt-1.5 text-xs font-bold text-amber-900">
                      Pay {formatInr(order.payAtPickupPaise)} directly to merchant (UPI / Cash) at pickup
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
                        {copiedId === order.id ? 'QR Token Copied!' : 'Copy QR Token'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCancel(order.id)}
                        className="rounded-lg border border-red-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-red-700"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                {order.status === 'COLLECTED' && (
                  <div className="mt-3 space-y-2 border-t border-stone-100 pt-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-teal-800">
                      <CheckCircle2 className="h-4 w-4" />
                      Collected ({order.merchantConfirmedPaymentMethod ?? 'Offline'})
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
                                rating >= n ? 'bg-amber-400 text-stone-900' : 'bg-stone-200'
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
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {payingOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl">
            <h3 className="text-base font-extrabold text-stone-900">
              Pay Dezzlr Reservation Fee
            </h3>
            <div className="mt-2 space-y-1 rounded-xl bg-emerald-50 p-3 text-xs">
              <div className="flex justify-between">
                <span>Food price payable at merchant:</span>
                <strong>{formatInr(payingOrder.payAtPickupPaise)}</strong>
              </div>
              <div className="flex justify-between">
                <span>Dezzlr reservation fee:</span>
                <strong>{formatInr(payingOrder.reservationFeePaise)}</strong>
              </div>
              <div className="flex justify-between font-extrabold text-emerald-950">
                <span>Pay now:</span>
                <span>{formatInr(payingOrder.amountCollectedByDezzlrPaise)}</span>
              </div>
            </div>
            <div className="mt-3 space-y-1.5 text-xs">
              <label className="block font-semibold text-stone-700">
                Sandbox Test Outcome
              </label>
              <select
                value={outcome}
                onChange={(e) => setOutcome(e.target.value as typeof outcome)}
                className="w-full rounded-xl border border-stone-300 p-2 text-xs"
              >
                <option value="success">Success — Pay Fee & Issue QR</option>
                <option value="failure">Failure — Release Stock</option>
                <option value="duplicate_webhook">Duplicate Webhook Idempotency</option>
                <option value="delayed_after_expiry">Delayed Capture After Expiry — Auto-Refund Fee</option>
              </select>
            </div>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => setPayingOrder(null)}
                className="flex-1 rounded-xl border border-stone-300 py-2 text-xs font-semibold"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => void handlePay(payingOrder.id)}
                className="flex-1 rounded-xl bg-emerald-800 py-2 text-xs font-bold text-white"
              >
                Confirm Fee ({formatInr(payingOrder.amountCollectedByDezzlrPaise)})
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
