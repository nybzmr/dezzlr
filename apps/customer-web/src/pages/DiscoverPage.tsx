import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  BellRing,
  ChevronRight,
  ExternalLink,
  List,
  Map as MapIcon,
  MapPin,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Star,
  Store,
  X,
} from 'lucide-react';
import {
  ALLERGENS,
  buildGoogleMapsDirectionsUrl,
  DIETARY_TYPES,
  formatAllergenLabel,
  formatDietaryTypeLabel,
  formatInr,
  includedFees,
  formatListingCategoryLabel,
  LISTING_CATEGORIES,
} from '@dezzlr/shared';
import { ButtonSpinner, useToast } from '@dezzlr/shared-ui';
import { Link, useNavigate } from 'react-router-dom';
import { useAuthCart } from '../context/AuthCartContext';
import { ApiError, apiFetch, DiscoveryStoreSummary } from '../lib/api';
import { t } from '../lib/translations';

const DISTANCE_OPTIONS = [2, 5, 8, 15, 25];
const PRICE_OPTIONS_PAISE = [
  { label: 'Any price', labelHi: 'कोई भी मूल्य', value: undefined },
  { label: 'Under ₹150', labelHi: '₹150 से कम', value: 15000 },
  { label: 'Under ₹200', labelHi: '₹200 से कम', value: 20000 },
  { label: 'Under ₹300', labelHi: '₹300 से कम', value: 30000 },
  { label: 'Under ₹500', labelHi: '₹500 से कम', value: 50000 },
];
const PICKUP_TIMING_OPTIONS = [
  { label: 'Any pickup time', labelHi: 'कोई भी समय', value: undefined },
  { label: 'Next 2 hours', labelHi: 'अगले 2 घंटे', value: 2 },
  { label: 'Next 4 hours', labelHi: 'अगले 4 घंटे', value: 4 },
  { label: 'Next 8 hours', labelHi: 'अगले 8 घंटे', value: 8 },
];

function StorePinsMap({
  stores,
  suffixFor,
  centerLat,
  centerLng,
  locale,
  onClearFilters,
}: {
  stores: DiscoveryStoreSummary[];
  suffixFor: (store: DiscoveryStoreSummary) => string;
  centerLat: number;
  centerLng: number;
  locale: 'en' | 'hi';
  onClearFilters?: () => void;
}) {
  const [activeLocId, setActiveLocId] = useState<string | null>(
    stores[0]?.locationId ?? null,
  );
  useEffect(() => {
    if (stores.length > 0 && !stores.some((s) => s.locationId === activeLocId)) {
      setActiveLocId(stores[0]!.locationId);
    }
  }, [stores, activeLocId]);

  const bounds = useMemo(() => {
    const lats = [centerLat, ...stores.map((s) => s.lat)];
    const lngs = [centerLng, ...stores.map((s) => s.lng)];
    const minLat = Math.min(...lats) - 0.008;
    const maxLat = Math.max(...lats) + 0.008;
    const minLng = Math.min(...lngs) - 0.008;
    const maxLng = Math.max(...lngs) + 0.008;
    return {
      minLat,
      maxLat,
      minLng,
      maxLng,
      latSpan: Math.max(0.012, maxLat - minLat),
      lngSpan: Math.max(0.012, maxLng - minLng),
    };
  }, [stores, centerLat, centerLng]);

  const project = (lat: number, lng: number) => ({
    x: Math.min(92, Math.max(8, ((lng - bounds.minLng) / bounds.lngSpan) * 100)),
    y: Math.min(90, Math.max(10, (1 - (lat - bounds.minLat) / bounds.latSpan) * 100)),
  });

  if (stores.length === 0) {
    return (
      <div className="rounded-3xl border border-dashed border-[#D8D0C2] bg-white p-10 text-center">
        <Store className="mx-auto h-9 w-9 text-stone-400" />
        <h2 className="mt-2.5 text-base font-extrabold text-[#18221D]">
          No stores on map for these filters
        </h2>
        <p className="mt-1 text-xs text-stone-500">
          Expand your search distance or clear filters to see active stores nearby.
        </p>
        {onClearFilters && (
          <button
            type="button"
            onClick={onClearFilters}
            className="mt-4 rounded-full bg-[#0B5D3B] px-5 py-2.5 text-xs font-bold text-white"
          >
            Reset Filters
          </button>
        )}
      </div>
    );
  }

  const activeStore = stores.find((s) => s.locationId === activeLocId) ?? stores[0] ?? null;
  const centerPt = project(centerLat, centerLng);

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      <div className="relative h-72 overflow-hidden rounded-3xl border border-[#DCEADF] bg-[#EAF2EC] shadow-xs lg:col-span-7 lg:h-[460px]">
        <div
          className="absolute inset-0 opacity-40"
          style={{
            backgroundImage:
              'radial-gradient(#0B5D3B 0.75px, transparent 0.75px), linear-gradient(to right, #D4E4D8 1px, transparent 1px), linear-gradient(to bottom, #D4E4D8 1px, transparent 1px)',
            backgroundSize: '28px 28px',
          }}
        />
        <div className="absolute top-3 left-3 rounded-full bg-white/95 px-3 py-1 text-[11px] font-bold text-[#0B5D3B] shadow-xs">
          {stores.length} {locale === 'hi' ? 'सक्रिय स्टोर' : 'stores nearby'}
        </div>

        <div
          style={{ left: `${centerPt.x}%`, top: `${centerPt.y}%` }}
          className="absolute -translate-x-1/2 -translate-y-1/2"
          title="Your selected location"
        >
          <span className="flex h-4 w-4 items-center justify-center rounded-full border-2 border-white bg-sky-600 shadow" />
        </div>

        {stores.map((s) => {
          const pt = project(s.lat, s.lng);
          const selected = activeStore?.locationId === s.locationId;
          return (
            <button
              key={s.locationId}
              type="button"
              onClick={() => setActiveLocId(s.locationId)}
              style={{ left: `${pt.x}%`, top: `${pt.y}%` }}
              className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full border px-2.5 py-1.5 text-[11px] font-extrabold shadow-md transition ${
                selected
                  ? 'z-10 scale-110 border-[#F3C64F] bg-[#0B5D3B] text-white'
                  : 'border-[#0B5D3B]/30 bg-white text-[#18221D] hover:bg-[#E3F2EA]'
              }`}
            >
              {s.businessName.split(' ')[0]} · {formatInr(s.startingFromTotalPaise)}
            </button>
          );
        })}
      </div>

      <div className="lg:col-span-5">
        {activeStore ? (
          <div className="space-y-4 rounded-3xl border border-[#E6DFD1] bg-white p-5 shadow-xs">
            <div className="overflow-hidden rounded-2xl bg-[#EAE4D7]">
              <img
                src={activeStore.coverImageUrl || '/assets/food-bakery.svg'}
                alt={activeStore.businessName}
                onError={(e) => {
                  (e.currentTarget as HTMLImageElement).src = '/assets/food-bakery.svg';
                }}
                className="h-40 w-full object-cover"
              />
            </div>

            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wide text-[#0B5D3B]">
                  {formatListingCategoryLabel(activeStore.businessType)}
                </div>
                <h3 className="mt-0.5 text-lg font-extrabold text-[#18221D]">
                  {activeStore.businessName}
                </h3>
                <p className="text-xs text-[#5E6B63]">
                  {activeStore.locationName} · {activeStore.neighborhood} ·{' '}
                  {(activeStore.distanceMeters / 1000).toFixed(1)} km
                </p>
              </div>

              <a
                href={
                  buildGoogleMapsDirectionsUrl({
                    lat: activeStore.lat,
                    lng: activeStore.lng,
                    addressQuery: [
                      activeStore.businessName,
                      activeStore.locationName,
                      activeStore.neighborhood,
                    ]
                      .filter(Boolean)
                      .join(', '),
                  }) ?? '#'
                }
                target="_blank"
                rel="noreferrer"
                className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#0B5D3B]/30 bg-[#E3F2EA] px-3 py-2 text-[11px] font-bold text-[#0B5D3B]"
              >
                Directions <ExternalLink className="h-3 w-3" />
              </a>
            </div>

            <div className="flex items-center justify-between border-t border-[#EFEAE0] pt-3 text-xs">
              <div>
                <span className="font-bold text-[#18221D]">
                  {activeStore.activeListingCount} offer
                  {activeStore.activeListingCount === 1 ? '' : 's'}
                </span>
                <span className="text-[#5E6B63]">
                  {' '}
                  · {activeStore.totalAvailableUnits} available · From{' '}
                </span>
                <span className="font-extrabold text-[#0B5D3B]">
                  {formatInr(activeStore.startingFromTotalPaise)}
                <span className="block text-xs font-medium text-stone-600">
                  {includedFees(locale, activeStore.startingPlatformFeePaise, activeStore.startingPlatformFeeTaxPaise)}
                </span>
                </span>
              </div>
              {activeStore.reviewCount > 0 && (
                <span className="inline-flex items-center gap-1 font-bold text-[#18221D]">
                  <Star className="h-3.5 w-3.5 fill-[#F3C64F] text-[#F3C64F]" />
                  {activeStore.avgRating.toFixed(1)}
                </span>
              )}
            </div>

            <Link
              to={`/stores/${activeStore.locationId}${suffixFor(activeStore)}`}
              className="flex w-full items-center justify-center gap-1.5 rounded-2xl bg-[#0B5D3B] py-3 text-xs font-extrabold text-white hover:bg-[#08452B]"
            >
              View Storefront <ChevronRight className="h-4 w-4" />
            </Link>
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function DiscoverPage() {
  const {
    session,
    locale,
    coords,
    radiusKm,
    setRadiusKm,
    favorites,
    isFavorited,
    toggleFavorite,
  } = useAuthCart();
  const navigate = useNavigate();
  const toast = useToast();

  const [stores, setStores] = useState<DiscoveryStoreSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [viewMode, setViewMode] = useState<'list' | 'map'>('list');

  const [filtersOpen, setFiltersOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [sort, setSort] = useState('distance');
  const [category, setCategory] = useState('');
  const [dietaryType, setDietaryType] = useState('');
  const [excludedAllergens, setExcludedAllergens] = useState<string[]>([]);
  const [maxPricePaise, setMaxPricePaise] = useState<number | undefined>(undefined);
  const [pickupWithinHours, setPickupWithinHours] = useState<number | undefined>(undefined);

  const [draftCategory, setDraftCategory] = useState('');
  const [draftDietaryType, setDraftDietaryType] = useState('');
  const [draftExcludedAllergens, setDraftExcludedAllergens] = useState<string[]>([]);
  const [draftMaxPricePaise, setDraftMaxPricePaise] = useState<number | undefined>(undefined);
  const [draftPickupHours, setDraftPickupHours] = useState<number | undefined>(undefined);
  const [draftRadiusKm, setDraftRadiusKm] = useState<number>(radiusKm);

  const [togglingFavIds, setTogglingFavIds] = useState<Set<string>>(() => new Set());
  const activeReqIdRef = useRef(0);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search);
    }, 280);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    if (!filtersOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFiltersOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [filtersOpen]);

  const openFilterSheet = () => {
    setDraftCategory(category);
    setDraftDietaryType(dietaryType);
    setDraftExcludedAllergens(excludedAllergens);
    setDraftMaxPricePaise(maxPricePaise);
    setDraftPickupHours(pickupWithinHours);
    setDraftRadiusKm(radiusKm);
    setFiltersOpen(true);
  };

  const applyFilterSheet = () => {
    setCategory(draftCategory);
    setDietaryType(draftDietaryType);
    setExcludedAllergens(draftExcludedAllergens);
    setMaxPricePaise(draftMaxPricePaise);
    setPickupWithinHours(draftPickupHours);
    if (draftRadiusKm !== radiusKm) {
      setRadiusKm(draftRadiusKm);
    }
    setFiltersOpen(false);
  };

  const clearDraftFilters = () => {
    setDraftCategory('');
    setDraftDietaryType('');
    setDraftExcludedAllergens([]);
    setDraftMaxPricePaise(undefined);
    setDraftPickupHours(undefined);
    setDraftRadiusKm(8);
  };

  const clearAllFilters = () => {
    setCategory('');
    setDietaryType('');
    setExcludedAllergens([]);
    setMaxPricePaise(undefined);
    setPickupWithinHours(undefined);
    clearDraftFilters();
    setRadiusKm(8);
  };

  const activeFilterCount =
    (category ? 1 : 0) +
    (dietaryType ? 1 : 0) +
    excludedAllergens.length +
    (maxPricePaise !== undefined ? 1 : 0) +
    (pickupWithinHours !== undefined ? 1 : 0) +
    (radiusKm !== 8 ? 1 : 0);

  const loadStores = useCallback(
    async (signal?: AbortSignal) => {
      const reqId = ++activeReqIdRef.current;
      setLoading(true);
      setError('');
      try {
        const qs = new URLSearchParams({
          lat: String(coords.lat),
          lng: String(coords.lng),
          radiusKm: String(radiusKm),
          sort,
          limit: '40',
        });
        if (debouncedSearch.trim()) qs.set('q', debouncedSearch.trim());
        if (category) qs.set('category', category);
        if (dietaryType) qs.set('dietaryType', dietaryType);
        if (excludedAllergens.length > 0) {
          qs.set('excludeAllergen', excludedAllergens.join(','));
        }
        if (maxPricePaise !== undefined) qs.set('maxTotalPaise', String(maxPricePaise - 1));
        if (pickupWithinHours !== undefined) {
          qs.set('pickupWithinHours', String(pickupWithinHours));
        }

        const res = await apiFetch<{ items: DiscoveryStoreSummary[] }>(
          `/discovery/stores?${qs.toString()}`,
          { auth: false, signal },
        );
        if (reqId === activeReqIdRef.current) {
          setStores(res.items);
        }
      } catch (e) {
        if ((e as Error)?.name === 'AbortError') return;
        if (reqId === activeReqIdRef.current) {
          setError(
            e instanceof ApiError ? e.message : 'Unable to load nearby stores right now.',
          );
        }
      } finally {
        if (reqId === activeReqIdRef.current) {
          setLoading(false);
        }
      }
    },
    [
      coords.lat,
      coords.lng,
      radiusKm,
      sort,
      debouncedSearch,
      category,
      dietaryType,
      excludedAllergens,
      maxPricePaise,
      pickupWithinHours,
    ],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadStores(controller.signal);
    return () => controller.abort();
  }, [loadStores]);

  const handleToggleFavorite = async (
    e: React.MouseEvent,
    locationId: string,
    storeName: string,
  ) => {
    e.preventDefault();
    e.stopPropagation();
    if (!session) {
      navigate('/account?redirect=/');
      return;
    }
    if (togglingFavIds.has(locationId)) return;
    const wasFollowing = isFavorited(locationId);
    setTogglingFavIds((prev) => new Set(prev).add(locationId));
    try {
      await toggleFavorite(locationId);
      toast.success(
        wasFollowing
          ? `Turned off drop alerts for ${storeName}.`
          : `Following ${storeName} for new drops.`,
      );
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : 'Could not update store alerts.',
      );
    } finally {
      setTogglingFavIds((prev) => {
        const next = new Set(prev);
        next.delete(locationId);
        return next;
      });
    }
  };

  const toggleDraftAllergen = (a: string) => {
    setDraftExcludedAllergens((prev) =>
      prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a],
    );
  };

  const favoriteStores = useMemo(() => {
    if (!favorites.length) return [];
    const favIds = new Set(favorites.map((f) => f.locationId));
    return stores.filter((s) => favIds.has(s.locationId));
  }, [favorites, stores]);

  const shopFilters = new URLSearchParams();
  if (dietaryType) shopFilters.set('dietaryType', dietaryType);
  if (excludedAllergens.length) shopFilters.set('excludeAllergen', excludedAllergens.join(','));
  if (maxPricePaise) shopFilters.set('maxTotalPaise', String(maxPricePaise - 1));
  if (category) shopFilters.set('category', category);
  if (pickupWithinHours) shopFilters.set('pickupWithinHours', String(pickupWithinHours));
  function suffixFor(store: DiscoveryStoreSummary) {
    const params = new URLSearchParams(shopFilters);
    if (store.matchingItems?.length) params.set('q', debouncedSearch.trim());
    return params.size ? '?' + params.toString() : '';
  }

  const renderStoreCard = (store: DiscoveryStoreSummary) => {
    const fav = isFavorited(store.locationId);
    const toggling = togglingFavIds.has(store.locationId);
    return (
      <article
        key={store.locationId}
        className="group relative flex flex-col overflow-hidden rounded-3xl border border-[#E6DFD1] bg-white shadow-xs transition hover:-translate-y-0.5 hover:border-[#0B5D3B]/40 hover:shadow-md"
      >
        <div className="relative h-44 w-full bg-[#EAE4D7]">
          <img
            src={store.coverImageUrl || '/assets/food-bakery.svg'}
            alt={store.businessName}
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).src = '/assets/food-bakery.svg';
            }}
            className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.02]"
          />

          <div className="absolute top-3 left-3 flex items-center gap-1.5">
            <span className="rounded-full bg-[#0B5D3B] px-3 py-1 text-[11px] font-extrabold text-white shadow-xs">
              {store.activeListingCount}{' '}
              {locale === 'hi' ? 'उपलब्ध आइटम' : store.activeListingCount === 1 ? 'listing available' : 'listings available'}
            </span>
          </div>

          <button
            type="button"
            disabled={toggling}
            aria-label={
              locale === 'hi'
                ? `${store.businessName} के अलर्ट ${fav ? 'बंद' : 'चालू'} करें`
                : fav ? `Stop notifications from ${store.businessName}` : `Notify me about ${store.businessName}`
            }
            onClick={(e) => void handleToggleFavorite(e, store.locationId, store.businessName)}
            className={`absolute top-2.5 right-2.5 z-10 flex h-10 w-10 items-center justify-center rounded-full shadow-sm transition disabled:opacity-75 ${
              fav
                ? 'bg-[#F3C64F] text-[#18221D]'
                : 'bg-white/95 text-[#18221D] hover:bg-white'
            }`}
          >
            {toggling ? (
              <ButtonSpinner className="h-4 w-4 text-[#0B5D3B]" />
            ) : fav ? (
              <BellRing className="h-4 w-4" />
            ) : (
              <Bell className="h-4 w-4" />
            )}
          </button>

          {store.logoUrl ? (
            <img
              src={store.logoUrl}
              alt={store.businessName}
              className="absolute -bottom-4 left-4 h-11 w-11 rounded-2xl border-2 border-white bg-white object-cover shadow-sm"
            />
          ) : (
            <div className="absolute -bottom-4 left-4 flex h-11 w-11 items-center justify-center rounded-2xl border-2 border-white bg-[#F6F1E7] text-sm font-extrabold text-[#0B5D3B] shadow-sm">
              {store.businessName.slice(0, 1)}
            </div>
          )}
        </div>

        <div className="flex flex-1 flex-col justify-between gap-3 px-4 pt-6 pb-4">
          <div>
            <div className="flex items-center justify-between gap-2 text-[11px] font-bold">
              <span className="uppercase tracking-wide text-[#0B5D3B]">
                {formatListingCategoryLabel(store.businessType)}
              </span>
              {store.reviewCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#FAF7F0] px-2 py-0.5 text-[#18221D]">
                  <Star className="h-3 w-3 fill-[#F3C64F] text-[#F3C64F]" />
                  {store.avgRating.toFixed(1)} ({store.reviewCount})
                </span>
              )}
            </div>

            <h3 className="mt-1 line-clamp-1 text-base font-extrabold text-[#18221D]">
              <Link to={`/stores/${store.locationId}${suffixFor(store)}`}
                className="after:absolute after:inset-0 after:rounded-3xl focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-[#0B5D3B]">
                {store.businessName}
              </Link>
            </h3>
            {store.matchingItems?.map(match => (
              <Link key={match.id} to={`/listings/${match.id}`}
                className="relative z-10 my-1 block rounded-xl bg-emerald-50 p-3 text-sm font-bold text-emerald-900 hover:underline">
                {match.title} · {formatInr(match.totalPaise)} ›
              </Link>
            ))}

            <p className="mt-0.5 flex items-center gap-1 text-xs font-medium text-[#5E6B63]">
              <MapPin className="h-3.5 w-3.5 shrink-0 text-[#0B5D3B]" />
              <span className="truncate">
                {store.neighborhood}, {store.city}
              </span>
              <span>· {(store.distanceMeters / 1000).toFixed(1)} km</span>
            </p>
          </div>

          <div className="flex items-center justify-between border-t border-[#EFEAE0] pt-3">
            <div>
              <div className="text-[11px] font-medium text-[#5E6B63]">
                {locale === 'hi' ? 'शुरुआती मूल्य' : 'Offers starting from'}
              </div>
              <div className="text-base font-extrabold text-[#0B5D3B]">
                {formatInr(store.startingFromTotalPaise)}
                <span className="block text-xs font-medium text-stone-600">
                  {includedFees(locale, store.startingPlatformFeePaise, store.startingPlatformFeeTaxPaise)}
                </span>
              </div>
            </div>

            <span className="inline-flex items-center gap-1 rounded-full bg-[#FAF7F0] px-3 py-2 text-xs font-bold text-[#18221D] transition group-hover:bg-[#0B5D3B] group-hover:text-white">
              {locale === 'hi' ? 'स्टोर खोलें' : 'Browse store'}
              <ChevronRight className="h-3.5 w-3.5" />
            </span>
          </div>
        </div>
      </article>
    );
  };

  return (
    <div className="space-y-4 px-4 pt-3 md:space-y-5 md:px-0 md:pt-0">
      {/* Compact Store Discovery Hero (mobile header already shows locality) */}
      <section className="rounded-3xl bg-[#0B5D3B] p-4 text-white shadow-sm md:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <Link
              to="/account/location"
              className="hidden items-center gap-1.5 rounded-full bg-[#094C30] px-3 py-1.5 text-xs font-bold text-[#F3C64F] hover:bg-black/25 md:inline-flex"
            >
              <MapPin className="h-3.5 w-3.5" />
              <span>
                {coords.labelEn}, {coords.city} · {radiusKm} km
              </span>
              <span className="text-[11px] font-semibold text-emerald-100 underline">
                {locale === 'hi' ? 'बदलें' : 'Change'}
              </span>
            </Link>
            <h1 className="text-xl font-extrabold tracking-tight md:text-2xl">
              {locale === 'hi' ? 'आपके पास के बेकरी और स्टोर' : 'Nearby Bakeries & Stores'}
            </h1>
            <p className="max-w-xl text-xs text-emerald-100/90 md:text-sm">
              {locale === 'hi'
                ? 'अपने पास के सत्यापित स्टोर चुनें, उपलब्ध आइटम देखें और पिकअप स्लॉट बुक करें।'
                : 'Explore verified neighborhood bakeries, cafes, and kitchens offering fresh surplus pickup today.'}
            </p>
          </div>

          <button
            type="button"
            onClick={() => setViewMode(viewMode === 'list' ? 'map' : 'list')}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-white/15 px-4 py-2 text-xs font-bold text-white transition hover:bg-white/25"
          >
            {viewMode === 'list' ? (
              <>
                <MapIcon className="h-4 w-4 text-[#F3C64F]" />
                {t(locale, 'mapViewLabel')}
              </>
            ) : (
              <>
                <List className="h-4 w-4 text-[#F3C64F]" />
                {t(locale, 'listViewLabel')}
              </>
            )}
          </button>
        </div>
      </section>

      {/* Search, Sort & Filter Trigger */}
      <section className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2 text-[#647069]" />
          <input
            maxLength={100}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              locale === 'hi'
                ? 'बेकरी, कैफे, इलाका या आइटम खोजें...'
                : 'Search bakeries, stores, localities, or items...'
            }
            className="w-full rounded-2xl border border-[#DFD7C8] bg-white py-3 pr-9 pl-11 text-base text-[#18221D] shadow-xs placeholder:text-[#7C8780] focus:border-[#0B5D3B] focus:outline-none sm:text-sm"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Clear search"
              className="absolute top-1/2 right-3 -translate-y-1/2 rounded-full p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={openFilterSheet}
            className={`inline-flex min-h-11 items-center gap-2 rounded-2xl border px-4 py-2.5 text-xs font-extrabold shadow-xs transition ${
              activeFilterCount > 0
                ? 'border-[#0B5D3B] bg-[#0B5D3B] text-white'
                : 'border-[#DFD7C8] bg-white text-[#18221D] hover:bg-[#FAF7F2]'
            }`}
          >
            <SlidersHorizontal className="h-4 w-4" />
            <span>{locale === 'hi' ? 'फ़िल्टर' : 'Filters'}</span>
            {activeFilterCount > 0 && (
              <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[#F3C64F] px-1.5 text-[11px] font-extrabold text-[#18221D]">
                {activeFilterCount}
              </span>
            )}
          </button>

          <select
            aria-label="Sort stores"
            value={sort}
            onChange={(e) => setSort(e.target.value)}
            className="min-h-11 rounded-2xl border border-[#DFD7C8] bg-white px-3.5 py-2.5 text-xs font-bold text-[#18221D] shadow-xs"
          >
            <option value="distance">{locale === 'hi' ? 'सबसे नज़दीकी' : 'Nearest'}</option>
            <option value="rating">{locale === 'hi' ? 'उच्च रेटिंग' : 'Top rated'}</option>
            <option value="price_asc">{locale === 'hi' ? 'कम शुरुआती मूल्य' : 'Lowest price'}</option>
            <option value="pickup_soonest">{locale === 'hi' ? 'जल्द पिकअप' : 'Soonest pickup'}</option>
          </select>

          {activeFilterCount > 0 && (
            <button
              type="button"
              onClick={clearAllFilters}
              className="min-h-11 rounded-2xl border border-[#DFD7C8] bg-white px-3.5 py-2.5 text-xs font-bold text-[#0B5D3B] hover:bg-emerald-50"
            >
              {locale === 'hi' ? 'हटाएं' : 'Clear'}
            </button>
          )}
        </div>
      </section>

      {error && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-red-200 bg-red-50 p-4 text-xs font-semibold text-red-900">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void loadStores()}
            className="inline-flex items-center gap-1 rounded-xl bg-white px-3 py-1.5 font-bold text-red-800 hover:bg-red-100"
          >
            <RefreshCw className="h-3 w-3" /> Retry
          </button>
        </div>
      )}

      {/* Compact Favorite Stores Quick-Access Strip (avoids duplicating full store cards above feed) */}
      {!loading && !error && favoriteStores.length > 0 && viewMode === 'list' && (
        <section className="space-y-2">
          <h2 className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-[#0B5D3B]">
            <BellRing className="h-3.5 w-3.5" />
            {t(locale, 'favouritesHeading')}
          </h2>
          <div className="flex gap-2.5 overflow-x-auto pb-1">
            {favoriteStores.map((fs) => (
              <Link
                key={fs.locationId}
                to={`/stores/${fs.locationId}${suffixFor(fs)}`}
                className="flex shrink-0 items-center gap-2.5 rounded-2xl border border-[#E6DFD1] bg-white px-3 py-2 shadow-xs transition hover:border-[#0B5D3B]"
              >
                <img
                  src={fs.logoUrl || fs.coverImageUrl || '/assets/food-bakery.svg'}
                  alt={fs.businessName}
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).src = '/assets/food-bakery.svg';
                  }}
                  className="h-8 w-8 rounded-xl border border-[#E6DFD1] object-cover"
                />
                <div className="min-w-0">
                  <div className="max-w-[140px] truncate text-xs font-extrabold text-[#18221D]">
                    {fs.businessName}
                  </div>
                  <div className="text-[11px] font-semibold text-[#0B5D3B]">
                    {fs.activeListingCount} offer{fs.activeListingCount === 1 ? '' : 's'}
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Main Discovery Feed */}
      {error ? null : loading ? (
        <div role="status" aria-label={locale === 'hi' ? 'दुकानें लोड हो रही हैं' : 'Loading shops'} className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-72 animate-pulse rounded-3xl border border-[#E6DFD1] bg-white"
            />
          ))}
        </div>
      ) : viewMode === 'map' ? (
        <StorePinsMap
          stores={stores}
          suffixFor={suffixFor}
          centerLat={coords.lat}
          centerLng={coords.lng}
          locale={locale}
          onClearFilters={activeFilterCount > 0 ? clearAllFilters : undefined}
        />
      ) : stores.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-[#D8D0C2] bg-white p-10 text-center">
          <Store className="mx-auto h-9 w-9 text-stone-400" />
          <h2 className="mt-2.5 text-base font-extrabold text-[#18221D]">
            {locale === 'hi'
              ? 'इस क्षेत्र में अभी कोई स्टोर उपलब्ध नहीं है'
              : 'No stores matching your filters right now'}
          </h2>
          <p className="mt-1 text-xs text-stone-500">
            {locale === 'hi'
              ? 'दूरी बढ़ाएं, फ़िल्टर साफ़ करें या अपना क्षेत्र बदलें।'
              : 'Try expanding your search distance, clearing active filters, or switching your area.'}
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="rounded-full bg-[#0B5D3B] px-5 py-2.5 text-xs font-bold text-white"
              >
                Clear Filters
              </button>
            )}
            <Link
              to="/account/location"
              className="rounded-full border border-[#D8D0C2] bg-[#FAF7F2] px-5 py-2.5 text-xs font-bold text-[#18221D]"
            >
              Change Location
            </Link>
          </div>
        </div>
      ) : (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-extrabold text-[#18221D]">
              {locale === 'hi'
                ? `${stores.length} सक्रिय स्टोर`
                : `${stores.length} store${stores.length === 1 ? '' : 's'} with active offers`}
            </h2>
          </div>
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {stores.map(renderStoreCard)}
          </div>
        </section>
      )}

      {/* Responsive Filter Modal: Mobile Bottom Sheet / Desktop Right Drawer */}
      {filtersOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 md:items-stretch md:justify-end"
          role="dialog"
          aria-modal="true"
          aria-labelledby="discover-filters-title"
        >
          <div
            className="fixed inset-0"
            onClick={() => setFiltersOpen(false)}
          />
          <div className="relative z-10 flex max-h-[88vh] w-full flex-col rounded-t-3xl bg-[#F6F1E7] shadow-2xl md:h-full md:max-h-none md:max-w-md md:rounded-t-none md:rounded-l-3xl">
            <div className="flex items-center justify-between border-b border-[#E4DDD0] bg-white px-5 py-4 md:rounded-tl-3xl">
              <div>
                <h3 id="discover-filters-title" className="text-base font-extrabold text-[#18221D]">
                  {locale === 'hi' ? 'स्टोर और आइटम फ़िल्टर' : 'Filter Stores & Food'}
                </h3>
                <p className="text-xs text-stone-500">
                  Combine preferences to narrow down nearby bakeries and shops.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFiltersOpen(false)}
                className="rounded-full bg-[#FAF7F2] p-2 text-stone-600 hover:bg-stone-200"
                aria-label="Close filters"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto p-5 text-xs">
              <div>
                <div className="font-extrabold text-[#18221D]">Category</div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setDraftCategory('')}
                    className={`rounded-full px-3 py-2 font-bold ${
                      draftCategory === ''
                        ? 'bg-[#0B5D3B] text-white'
                        : 'border border-[#D8D0C2] bg-white text-stone-700'
                    }`}
                  >
                    All categories
                  </button>
                  {LISTING_CATEGORIES.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setDraftCategory(c)}
                      className={`rounded-full px-3 py-2 font-bold ${
                        draftCategory === c
                          ? 'bg-[#0B5D3B] text-white'
                          : 'border border-[#D8D0C2] bg-white text-stone-700'
                      }`}
                    >
                      {formatListingCategoryLabel(c)}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="font-extrabold text-[#18221D]">Veg / Egg / Non-Veg</div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setDraftDietaryType('')}
                    className={`rounded-full px-3 py-2 font-bold ${
                      draftDietaryType === ''
                        ? 'bg-[#0B5D3B] text-white'
                        : 'border border-[#D8D0C2] bg-white text-stone-700'
                    }`}
                  >
                    Any diet
                  </button>
                  {DIETARY_TYPES.map((dt) => (
                    <button
                      key={dt}
                      type="button"
                      onClick={() => setDraftDietaryType(dt)}
                      className={`rounded-full px-3 py-2 font-bold ${
                        draftDietaryType === dt
                          ? 'bg-[#0B5D3B] text-white'
                          : 'border border-[#D8D0C2] bg-white text-stone-700'
                      }`}
                    >
                      {formatDietaryTypeLabel(dt)}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="font-extrabold text-[#18221D]">Exclude Allergens</div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {ALLERGENS.filter((a) => a !== 'NONE').map((a) => {
                    const active = draftExcludedAllergens.includes(a);
                    return (
                      <button
                        key={a}
                        type="button"
                        onClick={() => toggleDraftAllergen(a)}
                        className={`rounded-full px-3 py-2 font-bold ${
                          active
                            ? 'bg-amber-600 text-white'
                            : 'border border-[#D8D0C2] bg-white text-stone-700'
                        }`}
                      >
                        No {formatAllergenLabel(a)}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="font-extrabold text-[#18221D]">Price Range</div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {PRICE_OPTIONS_PAISE.map((opt) => (
                    <button
                      key={String(opt.value)}
                      type="button"
                      onClick={() => setDraftMaxPricePaise(opt.value)}
                      className={`rounded-full px-3 py-2 font-bold ${
                        draftMaxPricePaise === opt.value
                          ? 'bg-[#0B5D3B] text-white'
                          : 'border border-[#D8D0C2] bg-white text-stone-700'
                      }`}
                    >
                      {locale === 'hi' ? opt.labelHi : opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="font-extrabold text-[#18221D]">Pickup Timing</div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {PICKUP_TIMING_OPTIONS.map((opt) => (
                    <button
                      key={String(opt.value)}
                      type="button"
                      onClick={() => setDraftPickupHours(opt.value)}
                      className={`rounded-full px-3 py-2 font-bold ${
                        draftPickupHours === opt.value
                          ? 'bg-[#0B5D3B] text-white'
                          : 'border border-[#D8D0C2] bg-white text-stone-700'
                      }`}
                    >
                      {locale === 'hi' ? opt.labelHi : opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="font-extrabold text-[#18221D]">Maximum Distance</div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {DISTANCE_OPTIONS.map((km) => (
                    <button
                      key={km}
                      type="button"
                      onClick={() => setDraftRadiusKm(km)}
                      className={`rounded-full px-3 py-2 font-bold ${
                        draftRadiusKm === km
                          ? 'bg-[#0B5D3B] text-white'
                          : 'border border-[#D8D0C2] bg-white text-stone-700'
                      }`}
                    >
                      Within {km} km
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-3 border-t border-[#E4DDD0] bg-white px-5 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
              <button
                type="button"
                onClick={clearDraftFilters}
                className="rounded-xl border border-[#D8D0C2] px-4 py-3 text-xs font-bold text-[#18221D]"
              >
                Reset
              </button>
              <button
                type="button"
                onClick={applyFilterSheet}
                className="flex-1 rounded-xl bg-[#0B5D3B] py-3 text-xs font-extrabold text-white hover:bg-[#08452B]"
              >
                Show Matching Stores
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
