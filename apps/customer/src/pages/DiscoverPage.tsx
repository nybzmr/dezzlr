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
  DIETARY_TAGS,
  formatInr,
  LISTING_CATEGORIES,
} from '@dezzlr/shared';
import { useNavigate } from 'react-router-dom';
import { useAuthCart } from '../context/AuthCartContext';
import { ApiError, apiFetch } from '../lib/api';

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
  merchant: { businessName: string; businessType: string; fssaiLicenseNo?: string };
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
  reviews: Array<{
    id: string;
    rating: number;
    comment: string;
    customerName: string;
    createdAt: string;
  }>;
}

const NEIGHBORHOOD_PRESETS = [
  { label: 'Indiranagar', lat: 12.9784, lng: 77.6408 },
  { label: 'MG Road', lat: 12.9756, lng: 77.6045 },
  { label: 'Koramangala', lat: 12.9352, lng: 77.6245 },
  { label: 'Ulsoor', lat: 12.9817, lng: 77.6203 },
];

function formatTimeRange(startIso: string, endIso: string): string {
  const fmt = (d: string) =>
    new Date(d).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return `${fmt(startIso)} – ${fmt(endIso)}`;
}

export function DiscoverPage() {
  const navigate = useNavigate();
  const { session, cart, addToCart, replaceCart, updateCartQty, clearCart } =
    useAuthCart();

  const [coords, setCoords] = useState(NEIGHBORHOOD_PRESETS[0]!);
  const [radiusKm, setRadiusKm] = useState(10);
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
          label: 'Current GPS',
          lat: Number(pos.coords.latitude.toFixed(5)),
          lng: Number(pos.coords.longitude.toFixed(5)),
        });
      },
      () => setError('Location permission denied. Pick a neighborhood preset above.'),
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
      clearCart();
      setCartOpen(false);
      navigate(`/orders?highlight=${order.id}`);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Could not complete reservation. Stock may have changed.',
      );
      void loadListings();
    } finally {
      setReserving(false);
    }
  };

  const cartTotalPaise =
    cart?.items.reduce((sum, i) => sum + i.unitDiscountedPaise * i.quantity, 0) ?? 0;

  return (
    <div className="space-y-4 pb-24">
      {/* Location & Radius Bar */}
      <div className="rounded-2xl bg-emerald-950 p-4 text-white shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-medium text-emerald-200">
            <MapPin className="h-4 w-4 text-amber-400" />
            <span>Pickup near {coords.label}</span>
          </div>
          <button
            type="button"
            onClick={handleLocateMe}
            className="inline-flex items-center gap-1 rounded-full bg-emerald-800 px-2.5 py-1 text-xs font-medium text-emerald-100 hover:bg-emerald-700"
          >
            <LocateFixed className="h-3.5 w-3.5" /> GPS
          </button>
        </div>

        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {NEIGHBORHOOD_PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => setCoords(p)}
              className={`rounded-full px-2.5 py-1 text-xs font-medium transition ${
                coords.label === p.label
                  ? 'bg-amber-400 text-emerald-950'
                  : 'bg-emerald-900 text-emerald-100 hover:bg-emerald-800'
              }`}
            >
              {p.label}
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
              placeholder="Search sourdough, croissants, meals..."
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

        {/* Category Chips */}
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

        {/* Dietary & Allergen Exclusions */}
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
            No active surplus listings match your filters within {radiusKm} km.
          </p>
          <p className="mt-1 text-xs text-stone-500">
            Try increasing radius or clearing allergen/category filters.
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
                <div className="absolute bottom-2 left-2 rounded-lg bg-black/70 px-2 py-0.5 text-[11px] font-medium text-white">
                  {item.listingType === 'SURPRISE_BAG' ? 'Surprise Bag' : 'Exact Item'}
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
                    <div className="text-base font-extrabold text-emerald-800">
                      {formatInr(item.discountedPricePaise)}
                    </div>
                    <div className="text-xs text-stone-400 line-through">
                      {formatInr(item.originalPricePaise)}
                    </div>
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

                <div className="mt-2 flex flex-wrap gap-1">
                  {item.dietaryTags.map((t) => (
                    <span
                      key={t}
                      className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800"
                    >
                      {t}
                    </span>
                  ))}
                  {item.allergens.filter((a) => a !== 'NONE').length > 0 && (
                    <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
                      Contains: {item.allergens.join(', ')}
                    </span>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Floating Cart Banner */}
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
                  {cart.items.reduce((s, i) => s + i.quantity, 0)} item(s) in basket
                </div>
              </div>
            </div>
            <div className="text-sm font-extrabold">
              {formatInr(cartTotalPaise)} · Checkout →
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

            <div className="mt-3 flex items-start justify-between gap-2">
              <h2 className="text-lg font-extrabold text-stone-900">{detail.title}</h2>
              <div className="text-right">
                <div className="text-lg font-extrabold text-emerald-800">
                  {formatInr(detail.discountedPricePaise)}
                </div>
                <div className="text-xs text-stone-400 line-through">
                  {formatInr(detail.originalPricePaise)}
                </div>
              </div>
            </div>

            <p className="mt-2 text-sm text-stone-600">{detail.description}</p>

            {/* Food Safety & Allergen Box */}
            <div className="mt-3 space-y-1.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-stone-800">
              <div className="flex items-center gap-1.5 font-bold text-amber-900">
                <AlertTriangle className="h-4 w-4 text-amber-600" />
                Food Safety & Allergen Info
              </div>
              <div>
                <strong>Allergens:</strong> {detail.allergens.join(', ')}
              </div>
              <div>
                <strong>Prepared:</strong>{' '}
                {new Date(detail.preparedAt).toLocaleString()} ·{' '}
                <strong>Best before:</strong>{' '}
                {new Date(detail.bestBefore).toLocaleString()}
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

            <div className="mt-3 rounded-xl bg-stone-50 p-3 text-xs text-stone-700">
              <div className="font-semibold text-stone-900">
                Pickup Address (Pickup-Only Marketplace)
              </div>
              <div>
                {detail.location.addressLine1}, {detail.location.neighborhood},{' '}
                {detail.location.city}
              </div>
              <div className="mt-1 text-emerald-800">
                Window: {formatTimeRange(detail.pickupStart, detail.pickupEnd)}
              </div>
            </div>

            {detail.reviews.length > 0 && (
              <div className="mt-3 space-y-1.5">
                <div className="text-xs font-bold text-stone-700">Recent Reviews</div>
                {detail.reviews.slice(0, 3).map((rv) => (
                  <div
                    key={rv.id}
                    className="rounded-lg border border-stone-200 p-2 text-xs"
                  >
                    <div className="flex items-center justify-between font-semibold">
                      <span>{rv.customerName}</span>
                      <span className="text-amber-700">★ {rv.rating}/5</span>
                    </div>
                    <p className="mt-0.5 text-stone-600">{rv.comment}</p>
                  </div>
                ))}
              </div>
            )}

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
                Add · {formatInr(detail.discountedPricePaise * detailQty)}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Single-Location Conflict Confirmation */}
      {conflictPrompt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl">
            <h3 className="text-base font-bold text-stone-900">
              Start a new store basket?
            </h3>
            <p className="mt-1.5 text-xs text-stone-600">
              Orders can only include pickup items from one merchant location at a
              time. Your basket currently holds items from{' '}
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

      {/* Cart Drawer */}
      {cartOpen && cart && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/50 sm:items-center">
          <div className="w-full max-w-md rounded-t-3xl bg-white p-5 shadow-xl sm:rounded-3xl">
            <div className="flex items-center justify-between border-b border-stone-200 pb-3">
              <div>
                <h3 className="text-base font-extrabold text-stone-900">
                  Pickup Basket
                </h3>
                <p className="text-xs text-stone-500">
                  {cart.businessName} · {cart.locationName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCartOpen(false)}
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
                    <div className="text-xs text-emerald-800">
                      {formatInr(item.unitDiscountedPaise)} each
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

            <div className="mt-4 rounded-xl bg-emerald-50 p-3 text-xs text-emerald-900">
              Reserving holds inventory exclusively for <strong>5 minutes</strong>{' '}
              while you complete payment.
            </div>

            <button
              type="button"
              disabled={reserving}
              onClick={handleReserve}
              className="mt-4 w-full rounded-xl bg-emerald-800 py-3 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {session
                ? reserving
                  ? 'Locking Inventory...'
                  : `Reserve & Proceed to Pay · ${formatInr(cartTotalPaise)}`
                : 'Sign In to Reserve'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
