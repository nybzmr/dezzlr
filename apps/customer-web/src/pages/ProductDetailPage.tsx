import { bookingNote } from '@dezzlr/shared';
import { useBookingWindow } from '../lib/useBookingWindow';
import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  MapPin,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Star,
  Store,
  X,
} from 'lucide-react';
import {
  calculateOrderTotals,
  DEFAULT_RESERVATION_FEE_CONFIG,
  includedFees,
  formatAllergenLabel,
  formatDietaryTagLabel,
  formatInr,
  formatIstDate,
  formatIstDateTime,
  formatListingCategoryLabel,
  LISTING_TYPE_LABELS,
  ListingType,
  ProductDetailPayload,
} from '@dezzlr/shared';
import { CollapsibleSection, ConfirmDialog, useToast } from '@dezzlr/shared-ui';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { DietaryBadge } from '../components/DietaryBadge';
import { PickupSlotBanner } from '../components/PickupSlotBanner';
import { useAuthCart } from '../context/AuthCartContext';
import { ApiError, apiFetch } from '../lib/api';

export function ProductDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const toast = useToast();
  const { coords, locale, publicConfig, addToCart, replaceCart } = useAuthCart();

  const hi = locale === 'hi';
  const [detail, setDetail] = useState<ProductDetailPayload | null>(null);
  const end = Date.parse(detail?.pickupEnd ?? '');
  const bookingOpen = useBookingWindow(end);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [qty, setQty] = useState(1);
  const [conflictState, setConflictState] = useState<{
    storeName: string;
    goToCheckout: boolean;
  } | null>(null);
  const [addedCount, setAddedCount] = useState<number | null>(null);
  const [showAllReviews, setShowAllReviews] = useState(false);

  const loadProduct = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<ProductDetailPayload>(
        `/discovery/listings/${id}?lat=${coords.lat}&lng=${coords.lng}`,
        { auth: false },
      );
      setDetail(res);
      setQty(1);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Unable to load product details.');
    } finally {
      setLoading(false);
    }
  }, [id, coords.lat, coords.lng]);

  useEffect(() => {
    void loadProduct();
  }, [loadProduct]);

  if (loading) {
    return (
      <div className="space-y-4 px-4 pt-4 md:px-0 md:pt-0">
        <div role="status" className="h-96 animate-pulse rounded-3xl bg-white">
          <span className="sr-only">{hi ? 'जानकारी लोड हो रही है…' : 'Loading item…'}</span>
        </div>
      </div>
    );
  }

  if (error || !detail) {
    return (
      <div className="mx-4 mt-4 rounded-3xl border border-[#E6DFD1] bg-white p-8 text-center md:mx-0 md:mt-0">
        <Store className="mx-auto h-9 w-9 text-stone-400" />
        <h1 className="mt-2 text-base font-extrabold text-[#18221D]">
          {hi ? 'आइटम की जानकारी नहीं मिली' : error || 'Item unavailable'}
        </h1>
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          <button
            type="button"
            onClick={() => void loadProduct()}
            className="rounded-full border border-[#D8D0C2] bg-[#FAF7F2] px-5 py-2.5 text-xs font-bold text-[#18221D]"
          >
            {hi ? 'फिर कोशिश करें' : 'Retry'}
          </button>
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 rounded-full bg-[#0B5D3B] px-5 py-2.5 text-xs font-bold text-white"
          >
            <ArrowLeft className="h-4 w-4" /> {hi ? 'आसपास की दुकानें देखें' : 'Browse Nearby Stores'}
          </Link>
        </div>
      </div>
    );
  }

  const feeRule =
    detail.feeRule ?? publicConfig?.feeRule ?? DEFAULT_RESERVATION_FEE_CONFIG;
  const maxSelectable = Math.max(1, Math.min(detail.maxPerOrder, detail.availableQty));
  const unitAllInclusivePaise =
    detail.estimatedTotalPayablePaise ??
    calculateOrderTotals(detail.discountedPricePaise, feeRule).totalPayablePaise;
  const lineTotals = calculateOrderTotals(
    detail.discountedPricePaise * qty,
    feeRule,
  );

  const isOrderable =
    detail.status === 'ACTIVE' &&
    detail.availableQty > 0 &&
    bookingOpen &&
    new Date(detail.bestBefore).getTime() > Date.now();

  const availability = isOrderable
    ? (hi ? `${detail.availableQty} उपलब्ध` : `${detail.availableQty} available`)
    : detail.availableQty <= 0
      ? (hi ? 'बिक गया' : 'Sold out')
      : (hi ? 'अभी उपलब्ध नहीं है' : 'Currently unavailable');

  const buildCartArgs = () => ({
    store: {
      locationId: detail.locationId,
      locationName: detail.location.name,
      businessName: detail.merchant.businessName,
    },
    item: {
      listingId: detail.id,
      feeRule,
      title: detail.title,
      imageUrl: detail.imageUrl,
      dietaryType: detail.dietaryType,
      listingType: detail.listingType,
      portionLabel: detail.portionLabel,
      pickupStart: detail.pickupStart,
      pickupEnd: detail.pickupEnd,
      unitDiscountedPaise: detail.discountedPricePaise,
      unitOriginalPaise: detail.originalPricePaise,
      maxPerOrder: detail.maxPerOrder,
      availableQty: detail.availableQty,
    },
  });

  const handleAddToBasket = (goToCheckout: boolean) => {
    if (!isOrderable) return;
    const { store, item } = buildCartArgs();
    const res = addToCart(store, item, qty);
    if (res.conflictStore) {
      setConflictState({ storeName: res.conflictStore, goToCheckout });
      return;
    }
    if (goToCheckout) {
      navigate('/checkout');
    } else {
      setAddedCount(qty);
      toast.success(`Added ${qty} × ${detail.title} to your basket.`);
    }
  };

  const confirmReplaceBasket = () => {
    const { store, item } = buildCartArgs();
    replaceCart(store, item, qty);
    const shouldGoCheckout = Boolean(conflictState?.goToCheckout);
    setConflictState(null);
    if (shouldGoCheckout) {
      navigate('/checkout');
    } else {
      setAddedCount(qty);
      toast.success(`Basket updated with ${qty} × ${detail.title}.`);
    }
  };

  const typeLabel =
    LISTING_TYPE_LABELS[detail.listingType as ListingType] ??
    formatListingCategoryLabel(detail.category);

  return (
    <div className="space-y-6 px-4 pt-4 md:px-0 md:pt-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          to={`/stores/${detail.locationId}`}
          className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0B5D3B] hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> {hi ? `${detail.merchant.businessName} पर वापस जाएँ` : `Back to ${detail.merchant.businessName}`}
        </Link>
        <Link
          to="/"
          className="text-xs font-semibold text-stone-600 hover:text-[#0B5D3B] hover:underline"
        >
          {hi ? 'सभी दुकानें' : 'All stores'}
        </Link>
      </div>

      {addedCount !== null && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-xs font-bold text-emerald-950">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-[#0B5D3B]" />
            {hi ? `${addedCount} × ${detail.title} टोकरी में डाला गया।` : `Added ${addedCount} × ${detail.title} to your basket.`}
          </span>
          <div className="flex items-center gap-2">
            <Link
              to={`/stores/${detail.locationId}`}
              className="rounded-full border border-[#0B5D3B]/30 bg-white px-3 py-1.5 text-[#0B5D3B]"
            >
              {hi ? 'और जोड़ें' : 'Add More'}
            </Link>
            <Link
              to="/checkout"
              className="rounded-full bg-[#0B5D3B] px-3.5 py-1.5 text-white"
            >
              {hi ? 'चेकआउट' : 'Checkout'}
            </Link>
            <button
              type="button"
              onClick={() => setAddedCount(null)}
              aria-label={hi ? 'सूचना हटाएँ' : 'Dismiss notification'}
              className="rounded-full p-1 text-emerald-800 hover:bg-emerald-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Image & Store Reference */}
        <div className="space-y-4 lg:col-span-5">
          <div className="relative overflow-hidden rounded-3xl border border-[#E6DFD1] bg-[#EAE4D7]">
            <img
              src={detail.imageUrl || '/assets/food-bakery.svg'}
              alt={detail.title}
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).src = '/assets/food-bakery.svg';
              }}
              className="h-72 w-full object-cover sm:h-80"
            />
            <div className="absolute top-3 left-3 flex items-center gap-2">
              <span className="rounded-full bg-[#E3F2EA] px-3 py-1 text-xs font-extrabold text-[#0B5D3B]">
                {availability}
              </span>
              {detail.discountPercent > 0 && (
                <span className="rounded-full bg-[#0B5D3B] px-2.5 py-1 text-xs font-extrabold text-white">
                  -{detail.discountPercent}%
                </span>
              )}
            </div>
          </div>

          {/* Store Summary Card */}
          <Link
            to={`/stores/${detail.locationId}`}
            className="block rounded-3xl border border-[#E6DFD1] bg-white p-4 transition hover:border-[#0B5D3B]"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wide text-[#0B5D3B]">
                  Sold by verified store
                </div>
                <div className="mt-0.5 text-sm font-extrabold text-[#18221D]">
                  {detail.merchant.businessName} · {detail.location.name}
                </div>
                <p className="mt-1 flex items-center gap-1 text-xs text-stone-600">
                  <MapPin className="h-3.5 w-3.5 text-[#0B5D3B]" />
                  {detail.location.addressLine1}, {detail.location.neighborhood} ·{' '}
                  {(detail.location.distanceMeters / 1000).toFixed(1)} km
                </p>
              </div>
              {detail.location.reviewCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#FAF7F0] px-2.5 py-1 text-xs font-bold">
                  <Star className="h-3.5 w-3.5 fill-[#F3C64F] text-[#F3C64F]" />
                  {detail.location.avgRating.toFixed(1)}
                </span>
              )}
            </div>
            <div className="mt-2 inline-flex items-center gap-1 text-[11px] font-bold text-[#0B5D3B]">
              <ShieldCheck className="h-3.5 w-3.5" />
              FSSAI Licence {detail.merchant.fssaiLicenseNo}
            </div>
          </Link>
        </div>

        {/* Right: Product Specifications, Food Safety & Action */}
        <div className="space-y-5 lg:col-span-7">
          <div className="space-y-4 rounded-3xl border border-[#E6DFD1] bg-white p-5 sm:p-6">
            <div className="flex flex-wrap items-center gap-2">
              <DietaryBadge
                dietaryType={detail.dietaryType}
                allergens={detail.allergens}
                dietaryTags={detail.dietaryTags}
                locale={locale}
              />
              <span className="rounded-full bg-[#FAF7F0] px-2.5 py-1 text-xs font-bold text-[#0B5D3B]">
                {formatListingCategoryLabel(detail.category)} · {typeLabel}
              </span>
            </div>

            <div>
              <h1 className="text-2xl font-extrabold tracking-tight text-[#18221D]">
                {detail.title}
              </h1>
              {detail.portionLabel && (
                <p className="mt-0.5 text-sm font-semibold text-[#5E6B63]">
                  {detail.portionLabel}
                </p>
              )}
            </div>

            {/* Single Clean All-Inclusive Price */}
            <div className="flex items-baseline gap-3">
              <span className="text-3xl font-extrabold text-[#0B5D3B]">
                {formatInr(unitAllInclusivePaise)}
              </span>
              {detail.originalPricePaise > detail.discountedPricePaise && (
                <span className="text-sm text-stone-400 line-through">
                  {formatInr(detail.originalPricePaise)}
                </span>
              )}
            </div>

            <PickupSlotBanner
              pickupStart={detail.pickupStart}
              pickupEnd={detail.pickupEnd}
              locale={locale}
              variant="detail"
            />

            <p className="text-sm font-semibold text-stone-700">{bookingNote(end, locale)}</p>
            <p className="text-sm leading-relaxed text-[#38443E]">
              {detail.description}
            </p>

            {/* Collapsible Food Safety, Allergens & Instructions */}
            <CollapsibleSection
              title="Allergens, Safety & Collection Instructions"
              subtitle={`Allergens: ${detail.allergens.map((a) => formatAllergenLabel(a)).join(', ')}`}
              defaultOpen={false}
            >
              <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                <div>
                  <div className="font-bold text-[#18221D]">Allergens</div>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {detail.allergens.map((a) => (
                      <span
                        key={a}
                        className="rounded-lg border border-amber-200 bg-amber-50 px-2 py-0.5 font-semibold text-amber-950"
                      >
                        {formatAllergenLabel(a)}
                      </span>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="font-bold text-[#18221D]">Dietary Tags</div>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {detail.dietaryTags.map((tag) => (
                      <span
                        key={tag}
                        className="rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-semibold text-[#0B5D3B]"
                      >
                        {formatDietaryTagLabel(tag)}
                      </span>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="font-bold text-[#18221D]">Prepared</div>
                  <div className="mt-0.5 text-stone-600">
                    {formatIstDateTime(detail.preparedAt)}
                  </div>
                </div>

                <div>
                  <div className="font-bold text-[#18221D]">Best Before</div>
                  <div className="mt-0.5 text-stone-600">
                    {formatIstDateTime(detail.bestBefore)}
                  </div>
                </div>

                <div>
                  <div className="font-bold text-[#18221D]">Storage Advice</div>
                  <div className="mt-0.5 text-stone-600">{detail.storageInstructions}</div>
                </div>

                <div>
                  <div className="font-bold text-[#18221D]">Collection Instructions</div>
                  <div className="mt-0.5 text-stone-600">
                    {detail.collectionInstructions || detail.location.pickupInstructions}
                  </div>
                </div>
              </div>
            </CollapsibleSection>

            {/* Order Quantity & Basket Action */}
            {!isOrderable ? (
              <div className="flex items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-xs font-bold text-amber-950">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>
                  {hi ? 'इस समय यह आइटम बुक नहीं कर सकते।' : 'This item cannot be reserved right now.'}{' '}
                  <Link to={`/stores/${detail.locationId}`} className="underline">
                    {hi ? 'दूसरे आइटम देखें' : 'Browse other items'}
                  </Link>
                </span>
              </div>
            ) : (
              <div className="space-y-3 border-t border-[#EFEAE0] pt-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-[#18221D]">{hi ? 'मात्रा' : 'Quantity'}</span>
                    <div className="inline-flex items-center rounded-full border border-[#D8D0C2] bg-[#FAF7F0] p-1">
                      <button
                        type="button"
                        aria-label={hi ? 'मात्रा घटाएँ' : 'Decrease quantity'}
                        disabled={qty <= 1}
                        onClick={() => setQty((q) => Math.max(1, q - 1))}
                        className="rounded-full p-1.5 text-[#18221D] disabled:opacity-40"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <span className="min-w-8 text-center text-xs font-extrabold">
                        {qty}
                      </span>
                      <button
                        type="button"
                        aria-label={hi ? 'मात्रा बढ़ाएँ' : 'Increase quantity'}
                        disabled={qty >= maxSelectable}
                        onClick={() => setQty((q) => Math.min(maxSelectable, q + 1))}
                        className="rounded-full p-1.5 text-[#18221D] disabled:opacity-40"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <span className="text-[11px] text-stone-500">
                      (Max {maxSelectable} per order)
                    </span>
                  </div>

                  <div className="text-right">
                    <div className="text-[11px] text-stone-500">{locale === 'hi' ? 'इस आइटम का कुल' : 'Total if ordered alone'}</div>
                    <div className="text-base font-extrabold text-[#0B5D3B]">
                      {formatInr(lineTotals.totalPayablePaise)}
                    </div>
                  </div>
                </div>

                <p aria-live="polite" className="text-xs font-semibold text-[#0B5D3B]">
                  {includedFees(locale, lineTotals.platformFeePaise, lineTotals.platformFeeTaxPaise)}
                  {' · '}{locale === 'hi' ? 'पूरी टोकरी पर एक बार' : 'Charged once per basket'}
                </p>
                <div className="flex flex-col gap-2.5 sm:flex-row">
                  <button
                    type="button"
                    onClick={() => handleAddToBasket(false)}
                    className="inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-2xl border border-[#0B5D3B] bg-white py-3 text-xs font-extrabold text-[#0B5D3B] hover:bg-emerald-50"
                  >
                    <ShoppingBag className="h-4 w-4" /> {locale === 'hi' ? 'टोकरी में डालें' : 'Add to Basket'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAddToBasket(true)}
                    className="inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-2xl bg-[#0B5D3B] py-3 text-xs font-extrabold text-white hover:bg-[#08452B]"
                  >
                    {locale === 'hi' ? 'टोकरी देखें' : 'Review basket'}
                  </button>
                </div>
              </div>
            )}
          </div>

          {detail.reviews.length > 0 && (
            <div className="rounded-3xl border border-[#E6DFD1] bg-white p-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-extrabold text-[#18221D]">
                  Store Reviews ({detail.reviews.length})
                </h2>
                {detail.reviews.length > 4 && (
                  <button
                    type="button"
                    onClick={() => setShowAllReviews((v) => !v)}
                    className="text-xs font-bold text-[#0B5D3B] hover:underline"
                  >
                    {showAllReviews ? 'Show fewer' : `Show all ${detail.reviews.length} reviews`}
                  </button>
                )}
              </div>
              <div className="mt-3 space-y-2.5">
                {(showAllReviews ? detail.reviews : detail.reviews.slice(0, 4)).map((rv) => (
                  <div
                    key={rv.id}
                    className="rounded-2xl border border-[#EFEAE0] bg-[#FAF7F0] p-3 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-[#18221D]">{rv.customerName}</span>
                      <span className="font-bold text-[#0B5D3B]">
                        ★ {rv.rating.toFixed(1)}
                      </span>
                    </div>
                    <p className="mt-1 text-stone-700">{rv.comment}</p>
                    <div className="mt-1 text-[10px] text-stone-500">
                      {formatIstDate(rv.createdAt)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(conflictState)}
        title={hi ? 'नई टोकरी शुरू करें?' : 'Start a fresh basket?'}
        message={
          conflictState
            ? hi
              ? `एक ऑर्डर में एक ही दुकान से पिकअप कर सकते हैं। ${conflictState.storeName} का सामान हटाकर यह आइटम जोड़ें?`
              : `Your basket currently holds items from ${conflictState.storeName}. Orders can only be collected from one store counter at a time. Replace your basket with this item?`
            : ''
        }
        confirmLabel={hi ? 'टोकरी बदलें' : 'Replace Basket'}
        cancelLabel={hi ? 'पुरानी टोकरी रखें' : 'Keep Existing Basket'}
        tone="primary"
        onConfirm={confirmReplaceBasket}
        onCancel={() => setConflictState(null)}
      />
    </div>
  );
}
