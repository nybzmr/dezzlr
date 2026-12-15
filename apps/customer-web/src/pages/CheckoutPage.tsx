import { useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Clock,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Trash2,
} from 'lucide-react';
import {
  calculateOrderTotals,
  DEFAULT_RESERVATION_FEE_CONFIG,
  formatInr,
  formatIstDate,
  formatIstTimeRange,
} from '@dezzlr/shared';
import { Link, useNavigate } from 'react-router-dom';
import { PhoneVerificationGate } from '../components/PhoneVerificationGate';
import { PolicyNotice } from '../components/PolicyNotice';
import { PricingBreakdown } from '../components/PricingBreakdown';
import { useAuthCart } from '../context/AuthCartContext';
import { ApiError, apiFetch } from '../lib/api';

export function CheckoutPage() {
  const navigate = useNavigate();
  const {
    session,
    locale,
    cart,
    updateCartQty,
    clearCart,
    publicConfig,
    refreshProfile,
  } = useAuthCart();

  const [reserving, setReserving] = useState(false);
  const [error, setError] = useState('');
  const [phoneGateOpen, setPhoneGateOpen] = useState(false);

  const feeRule = publicConfig?.feeRule ?? DEFAULT_RESERVATION_FEE_CONFIG;
  const foodSubtotalPaise =
    cart?.items.reduce((sum, i) => sum + i.unitDiscountedPaise * i.quantity, 0) ?? 0;
  const totals = calculateOrderTotals(foodSubtotalPaise, feeRule);

  const handleConfirmCheckout = async () => {
    if (!cart || cart.items.length === 0) return;
    if (!session) {
      navigate('/account');
      return;
    }

    setReserving(true);
    setError('');
    try {
      const order = await apiFetch<{ id: string }>('/reservations', {
        method: 'POST',
        body: JSON.stringify({
          locationId: cart.locationId,
          items: cart.items.map((i) => ({
            listingId: i.listingId,
            quantity: i.quantity,
          })),
        }),
      });
      setPhoneGateOpen(false);
      clearCart();
      navigate(`/orders?highlight=${order.id}&autopay=1`);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'PHONE_NOT_VERIFIED') {
        setPhoneGateOpen(true);
        return;
      }
      setError(
        err instanceof ApiError
          ? err.message
          : 'Could not complete your reservation. Item availability may have changed.',
      );
    } finally {
      setReserving(false);
    }
  };

  if (!cart || cart.items.length === 0) {
    return (
      <div className="mx-4 mt-4 rounded-3xl border border-dashed border-[#D8D0C2] bg-white p-10 text-center md:mx-0 md:mt-0">
        <ShoppingBag className="mx-auto h-10 w-10 text-stone-400" />
        <h1 className="mt-3 text-lg font-extrabold text-[#18221D]">
          Your basket is empty
        </h1>
        <p className="mt-1 text-xs text-stone-500">
          Browse nearby bakeries and shops to select items for today’s pickup slots.
        </p>
        <Link
          to="/"
          className="mt-5 inline-flex items-center gap-1.5 rounded-full bg-[#0B5D3B] px-5 py-2.5 text-xs font-bold text-white"
        >
          Discover Stores
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6 px-4 pt-4 md:px-0 md:pt-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          to={`/stores/${cart.locationId}`}
          className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0B5D3B] hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Add more from {cart.businessName}
        </Link>
        <button
          type="button"
          onClick={clearCart}
          className="inline-flex items-center gap-1 text-xs font-semibold text-stone-500 hover:text-red-700"
        >
          <Trash2 className="h-3.5 w-3.5" /> Clear basket
        </button>
      </div>

      <div>
        <h1 className="text-2xl font-extrabold tracking-tight text-[#18221D]">
          Final Checkout
        </h1>
        <p className="text-xs text-stone-600">
          Review your pickup items and complete price breakdown before payment.
        </p>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-2xl border border-red-200 bg-red-50 p-3.5 text-xs font-semibold text-red-900">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Basket Items */}
        <div className="space-y-4 lg:col-span-7">
          <div className="rounded-3xl border border-[#E6DFD1] bg-white p-5">
            <div className="border-b border-[#EFEAE0] pb-3">
              <div className="text-[11px] font-bold uppercase tracking-wide text-[#0B5D3B]">
                Pickup Store
              </div>
              <div className="text-base font-extrabold text-[#18221D]">
                {cart.businessName} · {cart.locationName}
              </div>
            </div>

            <div className="divide-y divide-stone-100">
              {cart.items.map((item) => {
                const maxQty = Math.min(item.maxPerOrder, item.availableQty);
                return (
                  <div
                    key={item.listingId}
                    className="flex flex-wrap items-center justify-between gap-4 py-4"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <img
                        src={item.imageUrl || '/assets/food-bakery.svg'}
                        alt={item.title}
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).src =
                            '/assets/food-bakery.svg';
                        }}
                        className="h-16 w-16 shrink-0 rounded-2xl border border-stone-200 bg-[#FAF7F2] object-cover"
                      />
                      <div className="min-w-0">
                        <Link
                          to={`/listings/${item.listingId}`}
                          className="block truncate text-sm font-extrabold text-[#18221D] hover:text-[#0B5D3B]"
                        >
                          {item.title}
                        </Link>
                        {item.portionLabel && (
                          <div className="text-xs text-stone-500">{item.portionLabel}</div>
                        )}
                        <div className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-[#0B5D3B]">
                          <Clock className="h-3 w-3" />
                          {formatIstDate(item.pickupStart)},{' '}
                          {formatIstTimeRange(item.pickupStart, item.pickupEnd)}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-4">
                      <div className="inline-flex items-center rounded-full border border-[#D8D0C2] bg-[#FAF7F2] p-0.5">
                        <button
                          type="button"
                          aria-label={`Remove one ${item.title}`}
                          onClick={() =>
                            updateCartQty(item.listingId, item.quantity - 1)
                          }
                          className="rounded-full p-1.5 text-[#18221D]"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span className="min-w-7 text-center text-xs font-extrabold">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          aria-label={`Add one ${item.title}`}
                          disabled={item.quantity >= maxQty}
                          onClick={() =>
                            updateCartQty(item.listingId, item.quantity + 1)
                          }
                          className="rounded-full p-1.5 text-[#18221D] disabled:opacity-40"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <div className="w-16 text-right text-sm font-extrabold text-[#18221D]">
                        {formatInr(item.unitDiscountedPaise * item.quantity)}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <PolicyNotice locale={locale} publicConfig={publicConfig} />
        </div>

        {/* Itemized Final Checkout Summary */}
        <div className="space-y-4 lg:col-span-5">
          <div className="space-y-4 rounded-3xl border border-[#E6DFD1] bg-white p-5">
            <h2 className="text-base font-extrabold text-[#18221D]">
              Payment Summary
            </h2>

            <PricingBreakdown
              foodSubtotalPaise={totals.foodSubtotalPaise}
              platformFeePaise={totals.platformFeePaise}
              platformFeeTaxPaise={totals.platformFeeTaxPaise}
              totalPayablePaise={totals.totalPayablePaise}
              locale={locale}
            />

            {!session && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
                Sign in or create an account to confirm this reservation and receive your pickup QR code.
              </div>
            )}

            {phoneGateOpen && (
              <PhoneVerificationGate
                initialPhone={session?.user.phone}
                locale={locale}
                onCancel={() => setPhoneGateOpen(false)}
                onVerified={async () => {
                  await refreshProfile();
                  setPhoneGateOpen(false);
                  await handleConfirmCheckout();
                }}
              />
            )}

            <button
              type="button"
              disabled={reserving}
              onClick={() => void handleConfirmCheckout()}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#0B5D3B] py-3.5 text-sm font-extrabold text-white shadow-sm hover:bg-[#08452B] disabled:opacity-50"
            >
              <ShieldCheck className="h-4 w-4" />
              {!session
                ? 'Sign in to Checkout'
                : reserving
                  ? 'Creating reservation...'
                  : `Confirm & Pay ${formatInr(totals.totalPayablePaise)}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
