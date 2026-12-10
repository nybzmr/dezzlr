import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Clock,
  LocateFixed,
  MapPin,
  Search,
  ShieldCheck,
  ShoppingBag,
  Star,
  X,
} from 'lucide-react';
import {
  ALLERGENS,
  calculateOrderTotals,
  DEFAULT_LAUNCH_CITY,
  DEFAULT_RESERVATION_FEE_CONFIG,
  DIETARY_TAGS,
  formatInr,
  LAKHIMPUR_LOCALITIES,
  LISTING_CATEGORIES,
  ReservationFeeConfig,
} from '@dezzlr/shared';
import { useNavigate } from 'react-router-dom';
import { PhoneVerificationGate } from '../components/PhoneVerificationGate';
import { PolicyNotice } from '../components/PolicyNotice';
import { PricingBreakdown } from '../components/PricingBreakdown';
import { useAuthCart } from '../context/AuthCartContext';
import { ApiError, apiFetch } from '../lib/api';
import { t } from '../lib/translations';

interface DiscoveryListing {
  id: string;
  merchantId: string;
  locationId: string;
  title: string;
  description: string;
  category: string;
  listingType: string;
  imageUrl: string;
  originalPricePaise: number;
  discountedPricePaise: number;
  discountPercent: number;
  estimatedReservationFeePaise: number;
  estimatedPayAtPickupPaise: number;
  availableQty: number;
  maxPerOrder: number;
  pickupStart: string;
  pickupEnd: string;
  preparedAt: string;
  bestBefore: string;
  allergens: string[];
  dietaryTags: string[];
  storageInstructions: string;
  collectionInstructions: string;
  batchCode: string | null;
  merchant: {
    businessName: string;
    businessType: string;
    fssaiLicenseNo?: string;
    contactPhone?: string | null;
  };
  location: {
    id: string;
    name: string;
    addressLine1: string;
    neighborhood: string;
    city: string;
    pickupInstructions: string;
    avgRating: number;
    reviewCount: number;
    distanceMeters: number;
  };
}

interface ListingDetail extends DiscoveryListing {
  feeRule?: ReservationFeeConfig;
  reviews: Array<{
    id: string;
    rating: number;
    comment: string;
    customerName: string;
    createdAt: string;
  }>;
}

function formatTimeRange(startIso: string, endIso: string): string {
  const fmt = (d: string) =>
    new Date(d).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return `${fmt(startIso)} – ${fmt(endIso)}`;
}

export function DiscoverPage() {
  const navigate = useNavigate();
  const {
    session,
    setSession,
    locale,
    setLocale,
    publicConfig,
    cart,
    addToCart,
    replaceCart,
    updateCartQty,
    clearCart,
  } = useAuthCart();

  const [coords, setCoords] = useState<{
    labelEn: string;
    labelHi: string;
    lat: number;
    lng: number;
  }>(
    LAKHIMPUR_LOCALITIES[0] ?? {
      labelEn: DEFAULT_LAUNCH_CITY.city,
      labelHi: 'लखीमपुर',
      lat: DEFAULT_LAUNCH_CITY.lat,
      lng: DEFAULT_LAUNCH_CITY.lng,
    },
  );
  const feeRule: ReservationFeeConfig =
    publicConfig?.feeRule ?? DEFAULT_RESERVATION_FEE_CONFIG;
  const [radiusKm, setRadiusKm] = useState<number>(DEFAULT_LAUNCH_CITY.radiusKm);
  const [searchQ, setSearchQ] = useState('');
  const [category, setCategory] = useState('');
  const [dietary, setDietary] = useState('');
  const [excludedAllergens, setExcludedAllergens] = useState<string[]>([]);
  const [sort, setSort] = useState('distance');

  const [listings, setListings] = useState<DiscoveryListing[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ListingDetail | null>(null);
  const [detailQty, setDetailQty] = useState(1);
  const [cartOpen, setCartOpen] = useState(false);
  const [reserving, setReserving] = useState(false);
  const [reserveError, setReserveError] = useState('');
  const [phoneGateOpen, setPhoneGateOpen] = useState(false);
  const [conflictPrompt, setConflictPrompt] = useState<{
    conflictStore: string;
    pending: { listing: DiscoveryListing; qty: number };
  } | null>(null);

  const loadListings = async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams({
        lat: String(coords.lat),
        lng: String(coords.lng),
        radiusKm: String(radiusKm),
        sort,
      });
      if (searchQ.trim()) qs.set('q', searchQ.trim());
      if (category) qs.set('category', category);
      if (dietary) qs.set('dietary', dietary);
      if (excludedAllergens.length > 0) {
        qs.set('excludeAllergen', excludedAllergens.join(','));
      }

      const res = await apiFetch<{ items: DiscoveryListing[] }>(
        `/discovery/listings?${qs.toString()}`,
        { auth: false },
      );
      setListings(res.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load deals');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadListings();
  }, [coords, radiusKm, category, dietary, excludedAllergens, sort]);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    setDetailQty(1);
    apiFetch<ListingDetail>(
      `/discovery/listings/${selectedId}?lat=${coords.lat}&lng=${coords.lng}`,
      { auth: false },
    )
      .then(setDetail)
      .catch(() => setDetail(null));
  }, [selectedId]);

  const handleLocateMe = () => {
    if (!navigator.geolocation) {
      setError('Geolocation is not supported in this browser.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({
          labelEn: 'Current GPS',
          labelHi: 'वर्तमान स्थान',
          lat: Number(pos.coords.latitude.toFixed(5)),
          lng: Number(pos.coords.longitude.toFixed(5)),
        });
      },
      () => setError('Location permission denied. Pick a Lakhimpur locality above.'),
    );
  };

  const toggleAllergen = (a: string) => {
    setExcludedAllergens((prev) =>
      prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a],
    );
  };

  const handleAddItem = (item: DiscoveryListing, qty: number) => {
    const res = addToCart(
      {
        locationId: item.locationId,
        locationName: item.location.name,
        businessName: item.merchant.businessName,
      },
      {
        listingId: item.id,
        title: item.title,
        imageUrl: item.imageUrl,
        unitDiscountedPaise: item.discountedPricePaise,
        unitOriginalPaise: item.originalPricePaise,
        maxPerOrder: item.maxPerOrder,
        availableQty: item.availableQty,
      },
      qty,
    );
    if (res.conflictStore) {
      setConflictPrompt({ conflictStore: res.conflictStore, pending: { listing: item, qty } });
      return;
    }
    setSelectedId(null);
    setCartOpen(true);
  };

  const handleReserve = async () => {
    if (!cart) return;
    if (!session) {
      navigate('/account');
      return;
    }
    setReserving(true);
    setError('');
    setReserveError('');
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
      setCartOpen(false);
      navigate(`/orders?highlight=${order.id}`);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'PHONE_NOT_VERIFIED') {
        setPhoneGateOpen(true);
        return;
      }
      const msg =
        err instanceof ApiError
          ? err.message
          : t(locale, 'reserveFailedFallback');
      setReserveError(msg);
      setError(msg);
      void loadListings();
    } finally {
      setReserving(false);
    }
  };

  const cartFoodSubtotalPaise =
    cart?.items.reduce((sum, i) => sum + i.unitDiscountedPaise * i.quantity, 0) ?? 0;
  const cartTotals = calculateOrderTotals(cartFoodSubtotalPaise, feeRule);

  return (
    <div className="space-y-4 pb-24">
      {/* Location & Radius Bar (Lakhimpur, UP Default) */}
      <div className="rounded-2xl bg-emerald-950 p-4 text-white shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-medium text-emerald-200">
            <MapPin className="h-4 w-4 text-amber-400" />
            <span>
              {locale === 'hi'
                ? `पिकअप क्षेत्र: ${coords.labelHi}, लखीमपुर`
                : `Pickup near ${coords.labelEn}, Lakhimpur`}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setLocale(locale === 'en' ? 'hi' : 'en')}
              className="rounded-full bg-emerald-800 px-2.5 py-1 text-xs font-bold text-amber-300"
            >
              {locale === 'en' ? 'हिन्दी' : 'English'}
            </button>
            <button
              type="button"
              onClick={handleLocateMe}
              className="inline-flex items-center gap-1 rounded-full bg-emerald-800 px-2.5 py-1 text-xs font-medium text-emerald-100 hover:bg-emerald-700"
            >
              <LocateFixed className="h-3.5 w-3.5" /> GPS
            </button>
          </div>
        </div>

        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {LAKHIMPUR_LOCALITIES.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setCoords(p)}
              className={`rounded-full px-2.5 py-1 text-xs font-medium transition ${
                coords.labelEn === p.labelEn
                  ? 'bg-amber-400 text-emerald-950'
                  : 'bg-emerald-900 text-emerald-100 hover:bg-emerald-800'
              }`}
            >
              {locale === 'hi' ? p.labelHi : p.labelEn}
            </button>
          ))}
        </div>

        <div className="mt-3 flex items-center gap-3 text-xs text-emerald-200">
          <span>Radius: {radiusKm} km</span>
          <input
            type="range"
            min={1}
            max={15}
            value={radiusKm}
            onChange={(e) => setRadiusKm(Number(e.target.value))}
            className="h-1.5 flex-1 accent-amber-400"
          />
        </div>
      </div>

      {/* Search & Filters */}
      <div className="space-y-2.5 rounded-2xl border border-stone-200 bg-white p-3 shadow-xs">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void loadListings();
          }}
          className="flex items-center gap-2"
        >
          <div className="relative flex-1">
            <Search className="absolute top-2.5 left-3 h-4 w-4 text-stone-400" />
            <input
              type="text"
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              placeholder={
                locale === 'hi'
                  ? 'रोटी, भोजन, मिठाई खोजें...'
                  : 'Search bread, meals, snacks...'
              }
              className="w-full rounded-xl border border-stone-200 bg-stone-50 py-2 pr-3 pl-9 text-sm focus:border-emerald-600 focus:bg-white focus:outline-none"
            />
          </div>
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value)}
            className="rounded-xl border border-stone-200 bg-stone-50 px-2.5 py-2 text-xs font-medium text-stone-700"
          >
            <option value="distance">Nearest</option>
            <option value="discount">Biggest % Off</option>
            <option value="price_asc">Lowest Price</option>
            <option value="pickup_soonest">Ending Soon</option>
            <option value="rating">Top Rated</option>
          </select>
        </form>

        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setCategory('')}
            className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${
              category === ''
                ? 'bg-emerald-700 text-white'
                : 'bg-stone-100 text-stone-700'
            }`}
          >
            All Categories
          </button>
          {LISTING_CATEGORIES.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCategory(category === c ? '' : c)}
              className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${
                category === c
                  ? 'bg-emerald-700 text-white'
                  : 'bg-stone-100 text-stone-700'
              }`}
            >
              {c}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[11px]">
          <span className="font-semibold text-stone-500">Diet:</span>
          {DIETARY_TAGS.slice(0, 4).map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setDietary(dietary === d ? '' : d)}
              className={`rounded-md border px-2 py-0.5 font-medium ${
                dietary === d
                  ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                  : 'border-stone-200 bg-white text-stone-600'
              }`}
            >
              {d}
            </button>
          ))}
          <span className="ml-1 font-semibold text-amber-700">Exclude allergen:</span>
          {ALLERGENS.filter((a) =>
            ['PEANUTS', 'DAIRY', 'GLUTEN', 'EGGS', 'TREE_NUTS'].includes(a),
          ).map((a) => (
            <button
              key={a}
              type="button"
              onClick={() => toggleAllergen(a)}
              className={`rounded-md border px-2 py-0.5 font-medium ${
                excludedAllergens.includes(a)
                  ? 'border-amber-600 bg-amber-100 text-amber-900'
                  : 'border-stone-200 bg-white text-stone-600'
              }`}
            >
              No {a}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {error}
        </div>
      )}

      {/* Feed */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-44 animate-pulse rounded-2xl border border-stone-200 bg-white"
            />
          ))}
        </div>
      ) : listings.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-stone-300 bg-white p-8 text-center">
          <p className="text-sm font-semibold text-stone-700">
            No active surplus offers match your filters within {radiusKm} km.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {listings.map((item) => (
            <div
              key={item.id}
              onClick={() => setSelectedId(item.id)}
              className="cursor-pointer overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-xs transition hover:border-emerald-400"
            >
              <div className="relative h-36 w-full bg-stone-200">
                <img
                  src={item.imageUrl}
                  alt={item.title}
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).src = '/assets/food-bakery.svg';
                  }}
                  className="h-full w-full object-cover"
                />
                <div className="absolute top-2.5 left-2.5 rounded-full bg-emerald-700 px-2.5 py-0.5 text-xs font-bold text-white shadow">
                  -{item.discountPercent}%
                </div>
                <div className="absolute top-2.5 right-2.5 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900 shadow">
                  {item.availableQty} left
                </div>
              </div>

              <div className="p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-emerald-800">
                      {item.merchant.businessName} · {item.location.neighborhood}
                    </p>
                    <h3 className="text-base font-bold text-stone-900">{item.title}</h3>
                  </div>
                  <div className="text-right">
                    {(() => {
                      const itemTotals = calculateOrderTotals(
                        item.discountedPricePaise,
                        feeRule,
                      );
                      const feeAndTaxPaise =
                        itemTotals.platformFeePaise + itemTotals.platformFeeTaxPaise;
                      return (
                        <>
                          <div className="text-sm font-extrabold text-stone-900">
                            {formatInr(itemTotals.totalPayablePaise)}{' '}
                            <span className="text-[11px] font-medium text-emerald-700">
                              {t(locale, 'prepaidFeedTag')}
                            </span>
                          </div>
                          <div className="text-[11px] font-medium text-stone-600">
                            {t(locale, 'foodShort')} {formatInr(itemTotals.foodSubtotalPaise)} +{' '}
                            {t(locale, 'feeShort')} {formatInr(feeAndTaxPaise)}
                          </div>
                        </>
                      );
                    })()}
                  </div>
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-stone-600">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5 text-emerald-700" />
                    Pickup {formatTimeRange(item.pickupStart, item.pickupEnd)}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3.5 w-3.5 text-stone-400" />
                    {(item.location.distanceMeters / 1000).toFixed(1)} km
                  </span>
                  {item.location.reviewCount > 0 && (
                    <span className="inline-flex items-center gap-1 font-medium text-amber-700">
                      <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                      {item.location.avgRating.toFixed(1)} ({item.location.reviewCount})
                    </span>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {cart && cart.items.length > 0 && (
        <div className="fixed right-0 bottom-16 left-0 z-30 mx-auto max-w-md px-4">
          <button
            type="button"
            onClick={() => setCartOpen(true)}
            className="flex w-full items-center justify-between rounded-2xl bg-emerald-800 px-4 py-3 text-white shadow-lg hover:bg-emerald-700"
          >
            <div className="flex items-center gap-2.5 text-left">
              <ShoppingBag className="h-5 w-5 text-amber-300" />
              <div>
                <div className="text-xs text-emerald-200">{cart.businessName}</div>
                <div className="text-sm font-bold">
                  {cart.items.reduce((s, i) => s + i.quantity, 0)} item(s) ·{' '}
                  {t(locale, 'foodShort')} {formatInr(cartTotals.foodSubtotalPaise)} +{' '}
                  {t(locale, 'feeShort')}{' '}
                  {formatInr(cartTotals.platformFeePaise + cartTotals.platformFeeTaxPaise)}
                </div>
              </div>
            </div>
            <div className="text-sm font-extrabold">
              {t(locale, 'payLabel')} {formatInr(cartTotals.totalPayablePaise)} →
            </div>
          </button>
        </div>
      )}

      {/* Listing Detail Modal */}
      {detail && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/50 sm:items-center">
          <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-4 shadow-xl sm:rounded-3xl">
            <div className="flex items-center justify-between pb-2">
              <span className="text-xs font-bold uppercase tracking-wide text-emerald-800">
                {detail.merchant.businessName} · {detail.location.name}
              </span>
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                className="rounded-full bg-stone-100 p-1.5 text-stone-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <img
              src={detail.imageUrl}
              alt={detail.title}
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).src = '/assets/food-bakery.svg';
              }}
              className="h-44 w-full rounded-2xl object-cover"
            />

            <h2 className="mt-3 text-lg font-extrabold text-stone-900">{detail.title}</h2>
            <p className="mt-1 text-sm text-stone-600">{detail.description}</p>

            {/* Transparent Prepay Breakdown */}
            {(() => {
              const bd = calculateOrderTotals(
                detail.discountedPricePaise * detailQty,
                detail.feeRule ?? feeRule,
              );
              return (
                <div className="mt-3 space-y-1.5">
                  <PricingBreakdown
                    foodSubtotalPaise={bd.foodSubtotalPaise}
                    platformFeePaise={bd.platformFeePaise}
                    platformFeeTaxPaise={bd.platformFeeTaxPaise}
                    totalPayablePaise={bd.totalPayablePaise}
                    locale={locale}
                  />
                  <p className="px-1 text-[11px] font-medium text-emerald-800">
                    {t(locale, 'prepaidOnlineSummary')}
                  </p>
                </div>
              );
            })()}

            <div className="mt-3 space-y-1.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-stone-800">
              <div className="flex items-center gap-1.5 font-bold text-amber-900">
                <AlertTriangle className="h-4 w-4 text-amber-600" />
                Food Safety & Allergen Info
              </div>
              <div>
                <strong>Allergens:</strong> {detail.allergens.join(', ')}
              </div>
              <div>
                <strong>Prepared:</strong> {new Date(detail.preparedAt).toLocaleString()} ·{' '}
                <strong>Best before:</strong> {new Date(detail.bestBefore).toLocaleString()}
              </div>
              <div>
                <strong>Storage:</strong> {detail.storageInstructions}
              </div>
              <div>
                <strong>Collection:</strong> {detail.collectionInstructions}
              </div>
              {detail.merchant.fssaiLicenseNo && (
                <div className="flex items-center gap-1 text-emerald-800">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  FSSAI Reg: {detail.merchant.fssaiLicenseNo}
                </div>
              )}
            </div>

            <div className="mt-4 flex items-center gap-3 border-t border-stone-200 pt-3">
              <div className="flex items-center rounded-xl border border-stone-300">
                <button
                  type="button"
                  onClick={() => setDetailQty((q) => Math.max(1, q - 1))}
                  className="px-3 py-2 text-sm font-bold"
                >
                  −
                </button>
                <span className="px-2 text-sm font-bold">{detailQty}</span>
                <button
                  type="button"
                  onClick={() =>
                    setDetailQty((q) =>
                      Math.min(detail.availableQty, detail.maxPerOrder, q + 1),
                    )
                  }
                  className="px-3 py-2 text-sm font-bold"
                >
                  +
                </button>
              </div>
              <button
                type="button"
                onClick={() => handleAddItem(detail, detailQty)}
                className="flex-1 rounded-xl bg-emerald-800 py-2.5 text-sm font-bold text-white hover:bg-emerald-700"
              >
                {t(locale, 'addToReservation')}
              </button>
            </div>
          </div>
        </div>
      )}

      {conflictPrompt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl">
            <h3 className="text-base font-bold text-stone-900">
              Start a new store reservation?
            </h3>
            <p className="mt-1.5 text-xs text-stone-600">
              Reservations apply to one merchant location at a time. Your basket holds{' '}
              <strong>{conflictPrompt.conflictStore}</strong>.
            </p>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => setConflictPrompt(null)}
                className="flex-1 rounded-xl border border-stone-300 py-2 text-xs font-semibold"
              >
                Keep Current
              </button>
              <button
                type="button"
                onClick={() => {
                  const { listing, qty } = conflictPrompt.pending;
                  replaceCart(
                    {
                      locationId: listing.locationId,
                      locationName: listing.location.name,
                      businessName: listing.merchant.businessName,
                    },
                    {
                      listingId: listing.id,
                      title: listing.title,
                      imageUrl: listing.imageUrl,
                      unitDiscountedPaise: listing.discountedPricePaise,
                      unitOriginalPaise: listing.originalPricePaise,
                      maxPerOrder: listing.maxPerOrder,
                      availableQty: listing.availableQty,
                    },
                    qty,
                  );
                  setConflictPrompt(null);
                  setSelectedId(null);
                  setCartOpen(true);
                }}
                className="flex-1 rounded-xl bg-emerald-800 py-2 text-xs font-bold text-white"
              >
                Replace Basket
              </button>
            </div>
          </div>
        </div>
      )}

      {cartOpen && cart && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/50 sm:items-center">
          <div className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-5 shadow-xl sm:rounded-3xl">
            <div className="flex items-center justify-between border-b border-stone-200 pb-3">
              <div>
                <h3 className="text-base font-extrabold text-stone-900">
                  {t(locale, 'reservationSummary')}
                </h3>
                <p className="text-xs text-stone-500">
                  {cart.businessName} · {cart.locationName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setCartOpen(false);
                  setPhoneGateOpen(false);
                  setReserveError('');
                }}
                className="rounded-full bg-stone-100 p-1.5"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-3 space-y-2.5">
              {cart.items.map((item) => (
                <div
                  key={item.listingId}
                  className="flex items-center justify-between gap-2 rounded-xl border border-stone-200 p-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold">{item.title}</div>
                    <div className="text-xs text-stone-600">
                      {formatInr(item.unitDiscountedPaise)} {t(locale, 'eachLabel')}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => updateCartQty(item.listingId, item.quantity - 1)}
                      className="rounded-lg bg-stone-100 px-2.5 py-1 text-xs font-bold"
                    >
                      −
                    </button>
                    <span className="text-xs font-bold">{item.quantity}</span>
                    <button
                      type="button"
                      onClick={() => updateCartQty(item.listingId, item.quantity + 1)}
                      className="rounded-lg bg-stone-100 px-2.5 py-1 text-xs font-bold"
                    >
                      +
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <PricingBreakdown
              className="mt-3"
              foodSubtotalPaise={cartTotals.foodSubtotalPaise}
              platformFeePaise={cartTotals.platformFeePaise}
              platformFeeTaxPaise={cartTotals.platformFeeTaxPaise}
              totalPayablePaise={cartTotals.totalPayablePaise}
              locale={locale}
            />

            <div className="mt-3">
              <PolicyNotice locale={locale} publicConfig={publicConfig} />
            </div>

            {reserveError && (
              <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {reserveError}
              </div>
            )}

            {phoneGateOpen && session ? (
              <PhoneVerificationGate
                initialPhone={session.user.phone}
                locale={locale}
                onCancel={() => setPhoneGateOpen(false)}
                onVerified={async (verifiedPhone) => {
                  setSession({
                    ...session,
                    user: {
                      ...session.user,
                      phone: verifiedPhone,
                      phoneVerified: true,
                    },
                  });
                  setPhoneGateOpen(false);
                  await handleReserve();
                }}
              />
            ) : (
              <button
                type="button"
                disabled={reserving}
                onClick={handleReserve}
                className="mt-4 w-full rounded-xl bg-emerald-800 py-3 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {session
                  ? reserving
                    ? t(locale, 'lockingInventory')
                    : `${t(locale, 'reserveAndPayNow')} (${formatInr(cartTotals.totalPayablePaise)})`
                  : t(locale, 'signInToReserve')}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
