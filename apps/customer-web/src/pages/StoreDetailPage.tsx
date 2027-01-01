import { bookingLabel } from '@dezzlr/shared';
import { useBookingWindow } from '../lib/useBookingWindow';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  BellRing,
  Clock,
  ExternalLink,
  MapPin,
  ShieldCheck,
  Star,
  Store,
} from 'lucide-react';
import {
  buildGoogleMapsDirectionsUrl,
  DIETARY_TYPES,
  formatDietaryTypeLabel,
  formatInr,
  includedFees,
  formatIstDate,
  matchesItem,
  formatListingCategoryLabel,
} from '@dezzlr/shared';
import { ButtonSpinner, useToast } from '@dezzlr/shared-ui';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { DietaryBadge } from '../components/DietaryBadge';
import { PickupSlotBanner } from '../components/PickupSlotBanner';
import { useAuthCart } from '../context/AuthCartContext';
import { ApiError, apiFetch, StorefrontDetailResponse } from '../lib/api';

function BookingDeadline({ end, locale }: { end: string; locale: string }) {
  const timestamp = Date.parse(end);
  const open = useBookingWindow(timestamp);
  const text = bookingLabel(timestamp, locale, open);
  return <p className="text-xs font-semibold text-stone-700">{text}</p>;
}

export function StoreDetailPage() {
  const { locationId } = useParams<{ locationId: string }>();
  const navigate = useNavigate();
  const [filters] = useSearchParams();
  const toast = useToast();
  const { session, locale, coords, isFavorited, toggleFavorite } = useAuthCart();

  const [storefront, setStorefront] = useState<StorefrontDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState(filters.get('q') ?? '');
  useEffect(() => {
    setSearch(filters.get('q') ?? '');
    setCategoryFilter('');
    setDietFilter('');
  }, [filters, locationId]);
  const [categoryFilter, setCategoryFilter] = useState('');
  const [dietFilter, setDietFilter] = useState('');
  const [togglingFollow, setTogglingFollow] = useState(false);
  const [showAllReviews, setShowAllReviews] = useState(false);

  const loadStorefront = useCallback(async () => {
    if (!locationId) return;
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams({
        lat: String(coords.lat),
        lng: String(coords.lng),
      });
      for (const key of ['dietaryType', 'category', 'excludeAllergen', 'maxTotalPaise', 'pickupWithinHours']) {
        const value = filters.get(key);
        if (value) qs.set(key, value);
      }
      const res = await apiFetch<StorefrontDetailResponse>(
        `/discovery/stores/${locationId}?${qs.toString()}`,
        { auth: false },
      );
      setStorefront(res);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Unable to load store profile.');
    } finally {
      setLoading(false);
    }
  }, [locationId, coords.lat, coords.lng, filters]);

  useEffect(() => {
    void loadStorefront();
  }, [loadStorefront]);

  const categoriesAvailable = useMemo(() => {
    if (!storefront) return [];
    return [...new Set(storefront.listings.map((l) => l.category))];
  }, [storefront]);

  const visibleListings = useMemo(() => {
    if (!storefront) return [];
    return storefront.listings.filter((l) => {
      if (!matchesItem(l, search)) return false;
      if (categoryFilter && l.category !== categoryFilter) return false;
      if (dietFilter && l.dietaryType !== dietFilter) return false;
      return true;
    });
  }, [storefront, categoryFilter, dietFilter, search]);

  const handleToggleFollow = async () => {
    if (!locationId || togglingFollow) return;
    if (!session) {
      navigate(`/account?redirect=/stores/${locationId}`);
      return;
    }
    const wasFav = isFavorited(locationId);
    setTogglingFollow(true);
    try {
      await toggleFavorite(locationId);
      toast.success(
        wasFav
          ? `Turned off drop alerts for ${storefront?.store.businessName ?? 'this store'}.`
          : `Following ${storefront?.store.businessName ?? 'store'} for new drops.`,
      );
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Unable to update store alerts.');
    } finally {
      setTogglingFollow(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4 px-4 pt-4 md:px-0 md:pt-0">
        <div className="h-56 animate-pulse rounded-3xl bg-white" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-60 animate-pulse rounded-3xl bg-white" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !storefront) {
    return (
      <div className="mx-4 mt-4 rounded-3xl border border-[#E6DFD1] bg-white p-8 text-center md:mx-0 md:mt-0">
        <Store className="mx-auto h-9 w-9 text-stone-400" />
        <h1 className="mt-2 text-base font-extrabold text-[#18221D]">
          {error || 'Storefront unavailable'}
        </h1>
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          <button
            type="button"
            onClick={() => void loadStorefront()}
            className="rounded-full border border-[#D8D0C2] bg-[#FAF7F2] px-5 py-2.5 text-xs font-bold text-[#18221D]"
          >
            Retry
          </button>
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 rounded-full bg-[#0B5D3B] px-5 py-2.5 text-xs font-bold text-white"
          >
            <ArrowLeft className="h-4 w-4" /> Back to Stores
          </Link>
        </div>
      </div>
    );
  }

  const { store, location, otherLocations, reviews } = storefront;
  const fav = isFavorited(location.id);
  const directionsHref =
    buildGoogleMapsDirectionsUrl({
      lat: location.lat,
      lng: location.lng,
      addressQuery: [
        store.businessName,
        location.addressLine1,
        location.neighborhood,
        location.city,
      ]
        .filter(Boolean)
        .join(', '),
    }) ?? '#';

  return (
    <div className="space-y-6 px-4 pt-4 md:px-0 md:pt-0">
      <div>
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0B5D3B] hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> All Nearby Stores
        </Link>
      </div>

      {/* Storefront Hero */}
      <section className="overflow-hidden rounded-3xl border border-[#E6DFD1] bg-white shadow-xs">
        <div className="relative h-48 bg-[#EAE4D7] sm:h-60">
          <img
            src={store.coverImageUrl || '/assets/food-bakery.svg'}
            alt={store.businessName}
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).src = '/assets/food-bakery.svg';
            }}
            className="h-full w-full object-cover"
          />
          <button
            type="button"
            disabled={togglingFollow}
            onClick={() => void handleToggleFollow()}
            className={`absolute top-4 right-4 inline-flex min-h-10 items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-bold shadow-md transition disabled:opacity-75 ${
              fav
                ? 'bg-[#F3C64F] text-[#18221D]'
                : 'bg-white/95 text-[#18221D] hover:bg-white'
            }`}
          >
            {togglingFollow ? (
              <ButtonSpinner className="h-3.5 w-3.5" />
            ) : fav ? (
              <BellRing className="h-3.5 w-3.5" />
            ) : (
              <Bell className="h-3.5 w-3.5" />
            )}
            {togglingFollow ? 'Updating...' : fav ? 'Following store' : 'Follow updates'}
          </button>

          {store.logoUrl ? (
            <img
              src={store.logoUrl}
              alt={store.businessName}
              className="absolute -bottom-6 left-5 h-16 w-16 rounded-2xl border-4 border-white bg-white object-cover shadow-md"
            />
          ) : (
            <div className="absolute -bottom-6 left-5 flex h-16 w-16 items-center justify-center rounded-2xl border-4 border-white bg-[#0B5D3B] text-xl font-extrabold text-[#F3C64F] shadow-md">
              {store.businessName.slice(0, 1)}
            </div>
          )}
        </div>

        <div className="space-y-4 px-5 pt-9 pb-5 sm:px-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
                <span className="uppercase tracking-wide text-[#0B5D3B]">
                  {formatListingCategoryLabel(store.businessType)}
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-[#0B5D3B]">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Verified Partner · FSSAI {store.fssaiLicenseNo}
                </span>
              </div>

              <h1 className="text-2xl font-extrabold tracking-tight text-[#18221D]">
                {store.businessName}
              </h1>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#5E6B63]">
                <span className="inline-flex items-center gap-1 font-medium">
                  <MapPin className="h-3.5 w-3.5 text-[#0B5D3B]" />
                  {location.name} — {location.addressLine1}, {location.neighborhood},{' '}
                  {location.city} ({(location.distanceMeters / 1000).toFixed(1)} km)
                </span>
                {store.openingHoursText && (
                  <span className="inline-flex items-center gap-1 font-medium">
                    <Clock className="h-3.5 w-3.5 text-[#0B5D3B]" />
                    {store.openingHoursText}
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {location.reviewCount > 0 && (
                <div className="inline-flex items-center gap-1.5 rounded-2xl border border-[#E6DFD1] bg-[#FAF7F0] px-3.5 py-2 text-xs font-extrabold">
                  <Star className="h-4 w-4 fill-[#F3C64F] text-[#F3C64F]" />
                  <span>{location.avgRating.toFixed(1)}</span>
                  <span className="font-medium text-[#5E6B63]">
                    ({location.reviewCount} reviews)
                  </span>
                </div>
              )}

              <a
                href={directionsHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-2xl border border-[#0B5D3B]/30 bg-[#E3F2EA] px-3.5 py-2 text-xs font-bold text-[#0B5D3B] hover:bg-[#D1EADF]"
              >
                <MapPin className="h-3.5 w-3.5" />
                Directions
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          </div>

          {store.publicDescription && (
            <p className="max-w-3xl text-sm leading-relaxed text-[#38443E]">
              {store.publicDescription}
            </p>
          )}

          {otherLocations.length > 1 && (
            <div className="flex flex-wrap items-center gap-2 border-t border-[#EFEAE0] pt-3 text-xs">
              <span className="font-bold text-[#18221D]">Store locations:</span>
              {otherLocations.map((ol) => (
                <Link
                  key={ol.id}
                  to={`/stores/${ol.id}`}
                  className={`rounded-full px-3 py-1 font-bold transition ${
                    ol.id === location.id
                      ? 'bg-[#0B5D3B] text-white'
                      : 'border border-[#D8D0C2] bg-[#FAF7F0] text-[#18221D] hover:border-[#0B5D3B]'
                  }`}
                >
                  {ol.name} ({ol.neighborhood})
                </Link>
              ))}
            </div>
          )}
        </div>
      </section>

      {filters.size > 0 && (
        <Link className="block rounded-xl bg-emerald-50 p-3 text-sm font-bold text-emerald-900 underline" to={`/stores/${locationId}`}>
          {locale === 'hi' ? 'फ़िल्टर लगे हैं। सभी आइटम देखें' : 'Discovery filters applied. Show all items'}
        </Link>
      )}
      {/* Store Product Catalogue */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-extrabold text-[#18221D]">
            Available Items ({visibleListings.length})
          </h2>

          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {categoriesAvailable.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() => setCategoryFilter('')}
                  className={`shrink-0 rounded-full px-3.5 py-2 text-xs font-bold ${
                    categoryFilter === ''
                      ? 'bg-[#0B5D3B] text-white'
                      : 'border border-[#D8D0C2] bg-white text-stone-700'
                  }`}
                >
                  All
                </button>
                {categoriesAvailable.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setCategoryFilter(c)}
                    className={`shrink-0 rounded-full px-3.5 py-2 text-xs font-bold ${
                      categoryFilter === c
                        ? 'bg-[#0B5D3B] text-white'
                        : 'border border-[#D8D0C2] bg-white text-stone-700'
                    }`}
                  >
                    {formatListingCategoryLabel(c)}
                  </button>
                ))}
              </>
            )}

            {DIETARY_TYPES.map((dt) => (
              <button
                key={dt}
                type="button"
                onClick={() => setDietFilter((curr) => (curr === dt ? '' : dt))}
                className={`shrink-0 rounded-full px-3.5 py-2 text-xs font-bold ${
                  dietFilter === dt
                    ? 'bg-[#18221D] text-white'
                    : 'border border-[#D8D0C2] bg-white text-stone-700'
                }`}
              >
                {formatDietaryTypeLabel(dt)}
              </button>
            ))}
          </div>
        </div>

        <input type="search" value={search} maxLength={100} onChange={e => setSearch(e.target.value)}
          placeholder={locale === 'hi' ? 'इस दुकान में खोजें' : 'Search this shop'}
          aria-label={locale === 'hi' ? 'इस दुकान में खोजें' : 'Search this shop'}
          className="w-full rounded-xl border border-stone-300 bg-white p-3 text-stone-900" />
        {visibleListings.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-[#D8D0C2] bg-white p-8 text-center text-xs text-stone-600">
            <p>No available items match this filter at {location.name} right now.</p>
            {(search || categoryFilter || dietFilter) && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setCategoryFilter('');
                  setDietFilter('');
                }}
                className="mt-3 rounded-full bg-[#0B5D3B] px-4 py-2 text-xs font-bold text-white"
              >
                Show All Items
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {visibleListings.map((item) => (
              <Link
                key={item.id}
                to={`/listings/${item.id}`}
                className="group flex flex-col overflow-hidden rounded-3xl border border-[#E6DFD1] bg-white shadow-xs transition hover:-translate-y-0.5 hover:border-[#0B5D3B]/40 hover:shadow-md"
              >
                <div className="relative h-44 bg-[#EAE4D7]">
                  <img
                    src={item.imageUrl || '/assets/food-bakery.svg'}
                    alt={item.title}
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).src = '/assets/food-bakery.svg';
                    }}
                    className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.02]"
                  />
                  <div className="absolute top-3 left-3 flex items-center gap-1.5">
                    <span className="rounded-full bg-[#E3F2EA] px-3 py-1 text-[11px] font-extrabold text-[#0B5D3B] shadow-xs">
                      {item.availableQty} left
                    </span>
                    <span className="rounded-full bg-[#0B5D3B] px-2.5 py-1 text-[11px] font-extrabold text-white shadow-xs">
                      -{item.discountPercent}%
                    </span>
                  </div>
                </div>

                <div className="flex flex-1 flex-col justify-between gap-3 p-4">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <DietaryBadge
                        dietaryType={item.dietaryType}
                        allergens={item.allergens}
                        dietaryTags={item.dietaryTags}
                        locale={locale}
                        compact
                      />
                      <span className="text-[11px] font-bold text-[#0B5D3B]">
                        {formatListingCategoryLabel(item.category)}
                      </span>
                    </div>

                    <div>
                      <h3 className="line-clamp-1 text-base font-extrabold text-[#18221D]">
                        {item.title}
                      </h3>
                      {item.portionLabel && (
                        <p className="text-xs text-[#5E6B63]">{item.portionLabel}</p>
                      )}
                    </div>

                    <BookingDeadline end={item.pickupEnd} locale={locale} />
                    <PickupSlotBanner
                      pickupStart={item.pickupStart}
                      pickupEnd={item.pickupEnd}
                      locale={locale}
                    />
                  </div>

                  <div className="flex items-center justify-between border-t border-[#EFEAE0] pt-3">
                    <div>
                      <span className="text-lg font-extrabold text-[#0B5D3B]">
                        {formatInr(item.estimatedTotalPayablePaise)}
                      </span>
                      <span className="ml-2 text-xs text-stone-400 line-through">
                        {formatInr(item.originalPricePaise)}
                      </span>
                      <p className="text-xs text-stone-600">
                        {includedFees(locale, item.estimatedPlatformFeePaise, item.estimatedPlatformFeeTaxPaise)}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-full bg-[#FAF7F0] px-3 py-1.5 text-xs font-bold text-[#18221D] group-hover:bg-[#0B5D3B] group-hover:text-white">
                      {locale === 'hi' ? 'विवरण देखें' : 'View Details'}
                    </span>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>

      {/* Customer Reviews */}
      {reviews.length > 0 && (
        <section className="rounded-3xl border border-[#E6DFD1] bg-white p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-extrabold text-[#18221D]">
              Customer Reviews ({reviews.length})
            </h2>
            {reviews.length > 4 && (
              <button
                type="button"
                onClick={() => setShowAllReviews((v) => !v)}
                className="text-xs font-bold text-[#0B5D3B] hover:underline"
              >
                {showAllReviews ? 'Show fewer' : `Show all ${reviews.length} reviews`}
              </button>
            )}
          </div>
          <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
            {(showAllReviews ? reviews : reviews.slice(0, 4)).map((rv) => (
              <div
                key={rv.id}
                className="rounded-2xl border border-[#EFEAE0] bg-[#FAF7F0] p-3.5 text-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-[#18221D]">{rv.customerName}</span>
                  <span className="inline-flex items-center gap-1 font-bold text-[#0B5D3B]">
                    <Star className="h-3.5 w-3.5 fill-[#F3C64F] text-[#F3C64F]" />
                    {rv.rating.toFixed(1)}
                  </span>
                </div>
                <p className="mt-1.5 leading-relaxed text-[#38443E]">{rv.comment}</p>
                <div className="mt-1.5 text-[11px] text-stone-500">
                  {formatIstDate(rv.createdAt)}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
