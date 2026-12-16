import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Clock,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import {
  calculateOrderTotals,
  DEFAULT_RESERVATION_FEE_CONFIG,
  formatInr,
  formatIstDate,
  formatIstTimeRange,
} from '@dezzlr/shared';
import {
  AsyncButton,
  CollapsibleSection,
  ConfirmDialog,
  useToast,
} from '@dezzlr/shared-ui';
import { Link, useNavigate } from 'react-router-dom';
import { PhoneVerificationGate } from '../components/PhoneVerificationGate';
import { t } from '../lib/translations';
import { PolicyNotice } from '../components/PolicyNotice';
import { PricingBreakdown } from '../components/PricingBreakdown';
import { useAuthCart } from '../context/AuthCartContext';
import { ApiError, apiFetch } from '../lib/api';

export function CheckoutPage() {
  const navigate = useNavigate();
  const toast = useToast();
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
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  useEffect(() => {
    if (!phoneGateOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !reserving) setPhoneGateOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [phoneGateOpen, reserving]);

  const feeRule = publicConfig?.feeRule ?? DEFAULT_RESERVATION_FEE_CONFIG;
  const foodSubtotalPaise =
    cart?.items.reduce((sum, i) => sum + i.unitDiscountedPaise * i.quantity, 0) ?? 0;
  const totals = calculateOrderTotals(foodSubtotalPaise, feeRule);

  const handleConfirmCheckout = async () => {
    if (!cart || cart.items.length === 0 || reserving) return;
    if (!session) {
      navigate('/account?redirect=/checkout');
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
      toast.success('Order reserved — opening payment step.');
      navigate(`/orders?highlight=${order.id}&autopay=1`);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'PHONE_NOT_VERIFIED') {
        setPhoneGateOpen(true);
        return;
      }
      const text =
        err instanceof ApiError
          ? err.message
          : 'Could not complete your reservation. Item availability may have changed.';
      setError(text);
      toast.error(text);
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
    <div className="space-y-5 px-4 pt-4 md:px-0 md:pt-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          to={`/stores/${cart.locationId}`}
          className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0B5D3B] hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5 shrink-0" /> Add more from {cart.businessName}
        </Link>
        <button
          type="button"
          disabled={reserving}
          onClick={() => setConfirmClearOpen(true)}
          className="inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-xs font-semibold text-stone-500 hover:bg-stone-100 hover:text-red-700 disabled:opacity-50"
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

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Basket Items */}
        <div className="space-y-4 lg:col-span-7">
          <div className="rounded-3xl border border-[#E6DFD1] bg-white p-4 sm:p-5">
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
                    className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <Link
                        to={`/listings/${item.listingId}`}
                        className="block break-words text-sm font-extrabold leading-snug text-[#18221D] hover:text-[#0B5D3B]"
                      >
                        {item.title}
                      </Link>
                      {item.portionLabel && (
                        <div className="text-xs text-stone-500">
                          {item.portionLabel}
                        </div>
                      )}
                      <div className="flex items-center gap-1.5 pt-0.5 text-[11px] font-semibold text-[#0B5D3B]">
                        <Clock className="h-3 w-3 shrink-0" />
                        <span>
                          {formatIstDate(item.pickupStart)},{' '}
                          {formatIstTimeRange(item.pickupStart, item.pickupEnd)}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-4 sm:shrink-0 sm:justify-end">
                      <div className="inline-flex items-center rounded-full border border-[#D8D0C2] bg-[#FAF7F2] p-0.5">
                        <button
                          type="button"
                          disabled={reserving}
                          aria-label={`Remove one ${item.title}`}
                          onClick={() =>
                            updateCartQty(item.listingId, item.quantity - 1)
                          }
                          className="rounded-full p-2 text-[#18221D] disabled:opacity-40"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span className="min-w-7 text-center text-xs font-extrabold">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          disabled={reserving || item.quantity >= maxQty}
                          aria-label={`Add one ${item.title}`}
                          onClick={() =>
                            updateCartQty(item.listingId, item.quantity + 1)
                          }
                          className="rounded-full p-2 text-[#18221D] disabled:opacity-40"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <div className="min-w-16 text-right text-sm font-extrabold text-[#18221D] tabular-nums">
                        {formatInr(item.unitDiscountedPaise * item.quantity)}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <CollapsibleSection
            title="Cancellation, No-Show & Fee Policy"
            defaultOpen={false}
          >
            <PolicyNotice locale={locale} publicConfig={publicConfig} />
          </CollapsibleSection>
        </div>

        {/* Itemized Final Checkout Summary */}
        <div className="space-y-4 lg:col-span-5">
          <div className="space-y-4 rounded-3xl border border-[#E6DFD1] bg-white p-4 sm:p-5">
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
            <p className="text-sm font-bold text-stone-900">{t(locale, 'policyLine1')}</p>
            <AsyncButton
              type="button"
              busy={reserving}
              busyLabel="Creating reservation..."
              icon={<ShieldCheck className="h-4 w-4" />}
              onClick={() => void handleConfirmCheckout()}
              className="w-full rounded-2xl bg-[#0B5D3B] py-3.5 text-sm font-extrabold text-white shadow-sm hover:bg-[#08452B]"
            >
              {!session
                ? 'Sign in to Checkout'
                : `Confirm & Pay ${formatInr(totals.totalPayablePaise)}`}
            </AsyncButton>
          </div>
        </div>
      </div>

      {/* Modal Phone Verification Gate */}
      {phoneGateOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => {
            if (!reserving) setPhoneGateOpen(false);
          }}
        >
          <div
            className="w-full max-w-md rounded-t-3xl bg-white p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl sm:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-extrabold text-[#18221D]">
                Verify Mobile to Complete Order
              </h2>
              <button
                type="button"
                disabled={reserving}
                onClick={() => setPhoneGateOpen(false)}
                aria-label="Close modal"
                className="rounded-full p-1 text-stone-400 hover:bg-stone-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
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
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmClearOpen}
        title="Clear your basket?"
        message={`Remove all items from ${cart.businessName} before checking out?`}
        confirmLabel="Clear Basket"
        cancelLabel="Keep Items"
        tone="danger"
        onConfirm={() => {
          setConfirmClearOpen(false);
          clearCart();
        }}
        onCancel={() => setConfirmClearOpen(false)}
      />
    </div>
  );
}
