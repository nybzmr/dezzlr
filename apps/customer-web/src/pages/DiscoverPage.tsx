import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellRing,
  ChevronDown,
  ExternalLink,
  List,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  Search,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import {
  ALLERGENS,
  calculateOrderTotals,
  DEFAULT_RESERVATION_FEE_CONFIG,
  DietaryType,
  formatInr,
  LAKHIMPUR_LOCALITIES,
  LISTING_CATEGORIES,
  LISTING_TYPE_LABELS,
  ListingType,
  ReservationFeeConfig,
} from '@dezzlr/shared';
import { Link, useNavigate } from 'react-router-dom';
import { DietaryBadge } from '../components/DietaryBadge';
import { PhoneVerificationGate } from '../components/PhoneVerificationGate';
import { PickupSlotBanner } from '../components/PickupSlotBanner';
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
  dietaryType?: DietaryType;
  portionLabel?: string | null;
  imageUrl: string;
  originalPricePaise: number;
  discountedPricePaise: number;
  discountPercent: number;
  estimatedReservationFeePaise: number;
  estimatedPayAtPickupPaise: number;
  availableQty: number;
  soldTonightCount?: number;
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
    lat: number;
    lng: number;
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

function StorePinsMap({
  listings,
  centerLat,
  centerLng,
  onSelectListing,
  locale,
}: {
  listings: DiscoveryListing[];
  centerLat: number;
  centerLng: number;
  onSelectListing: (id: string) => void;
  locale: 'en' | 'hi';
}) {
  const stores = useMemo(() => {
    const map = new Map<
      string,
      {
        locationId: string;
        businessName: string;
        locationName: string;
        neighborhood: string;
        lat: number;
        lng: number;
        distanceMeters: number;
        listings: DiscoveryListing[];
      }
    >();
    for (const item of listings) {
      const existing = map.get(item.locationId);
      if (existing) {
        existing.listings.push(item);
      } else {
        map.set(item.locationId, {
          locationId: item.locationId,
          businessName: item.merchant.businessName,
          locationName: item.location.name,
          neighborhood: item.location.neighborhood,
          lat: item.location.lat,
          lng: item.location.lng,
          distanceMeters: item.location.distanceMeters,
          listings: [item],
        });
      }
    }
    return [...map.values()];
  }, [listings]);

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

  const activeStore = stores.find((s) => s.locationId === activeLocId) ?? stores[0] ?? null;
  const centerPt = project(centerLat, centerLng);

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      <div className="relative h-80 overflow-hidden rounded-3xl border border-[#DCEADF] bg-[#EAF2EC] shadow-xs lg:col-span-7 lg:h-[460px]">
        <div
          className="absolute inset-0 opacity-40"
          style={{
            backgroundImage:
              'radial-gradient(#0B5D3B 0.75px, transparent 0.75px), linear-gradient(to right, #D4E4D8 1px, transparent 1px), linear-gradient(to bottom, #D4E4D8 1px, transparent 1px)',
            backgroundSize: '28px 28px',
          }}
        />
        <div className="absolute top-3 left-3 rounded-full bg-white/95 px-3 py-1 text-[11px] font-bold text-[#0B5D3B] shadow-xs">
          {stores.length} {locale === 'hi' ? 'सक्रिय काउंटर' : 'counters nearby'}
        </div>

        {/* User Center Marker */}
        <div
          style={{ left: `${centerPt.x}%`, top: `${centerPt.y}%` }}
          className="absolute -translate-x-1/2 -translate-y-1/2"
          title="Your selected pickup area"
        >
          <span className="flex h-4 w-4 items-center justify-center rounded-full border-2 border-white bg-sky-600 shadow" />
        </div>

        {/* Store Pins */}
        {stores.map((s) => {
          const pt = project(s.lat, s.lng);
          const selected = activeStore?.locationId === s.locationId;
          return (
            <button
              key={s.locationId}
              type="button"
              onClick={() => setActiveLocId(s.locationId)}
              style={{ left: `${pt.x}%`, top: `${pt.y}%` }}
              className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full border px-2.5 py-1 text-[11px] font-extrabold shadow-md transition ${
                selected
                  ? 'z-10 scale-110 border-[#F3C64F] bg-[#0B5D3B] text-white'
                  : 'border-[#0B5D3B]/30 bg-white text-[#18221D] hover:bg-[#E3F2EA]'
              }`}
            >
              {s.listings.length} · ₹
              {Math.round(
                Math.min(...s.listings.map((l) => l.discountedPricePaise)) / 100,
              )}
            </button>
          );
        })}
      </div>

      <div className="space-y-3 lg:col-span-5">
        {activeStore ? (
          <div className="rounded-3xl border border-[#E6DFD1] bg-white p-4 shadow-xs">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-extrabold text-[#18221D]">
                  {activeStore.businessName}
                </h3>
                <p className="text-xs text-[#5E6B63]">
                  {activeStore.locationName} · {activeStore.neighborhood} ·{' '}
                  {(activeStore.distanceMeters / 1000).toFixed(1)} km
                </p>
              </div>
              <a
                href={`https://www.google.com/maps/search/?api=1&query=${activeStore.lat},${activeStore.lng}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-full border border-[#0B5D3B]/30 bg-[#E3F2EA] px-3 py-1 text-[11px] font-bold text-[#0B5D3B]"
              >
                Directions <ExternalLink className="h-3 w-3" />
              </a>
            </div>
            <div className="mt-3 space-y-2.5">
              {activeStore.listings.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectListing(item.id)}
                  className="flex w-full items-center justify-between gap-3 rounded-2xl border border-[#EFEAE0] bg-[#FAF7F0] p-3 text-left transition hover:border-[#0B5D3B]"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-1.5">
                      <DietaryBadge
                        dietaryType={item.dietaryType}
                        allergens={item.allergens}
                        dietaryTags={item.dietaryTags}
                        locale={locale}
                        compact
                      />
                      <span className="truncate text-sm font-bold text-[#18221D]">
                        {item.title}
                      </span>
                    </div>
                    <PickupSlotBanner
                      pickupStart={item.pickupStart}
                      pickupEnd={item.pickupEnd}
                      locale={locale}
                    />
                  </div>
                  <div className="text-right">
                    <div className="text-sm font-extrabold text-[#0B5D3B]">
                      {formatInr(item.discountedPricePaise)}
                    </div>
                    <div className="text-[11px] text-[#5E6B63]">
                      {item.availableQty} {t(locale, 'leftLabel')}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="rounded-2xl border border-[#E6DFD1] bg-white p-6 text-center text-xs text-[#5E6B63]">
            No stores found in this area.
          </div>
        )}
      </div>
    </div>
  );
}

export function DiscoverPage() {
  const navigate = useNavigate();
  const {
    session,
    setSession,
    locale,
    coords,
    setCoords,
    radiusKm,
    setRadiusKm,
    favorites,
    isFavorited,
    toggleFavorite,
    publicConfig,
    cart,
    addToCart,
    replaceCart,
    updateCartQty,
    clearCart,
  } = useAuthCart();

  const feeRule: ReservationFeeConfig =
    publicConfig?.feeRule ?? DEFAULT_RESERVATION_FEE_CONFIG;

  const [viewMode, setViewMode] = useState<'list' | 'map'>('list');
  const [areaSheetOpen, setAreaSheetOpen] = useState(false);
  const [searchQ, setSearchQ] = useState('');
  const [category, setCategory] = useState('');
  const [dietaryTypeFilter, setDietaryTypeFilter] = useState<'' | DietaryType>('');
  const [respectProfileDiet, setRespectProfileDiet] = useState(true);
  const [before9Pm, setBefore9Pm] = useState(false);
  const [under200, setUnder200] = useState(false);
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

  const profileDiet = session?.user.dietPreference;
  const activeProfileDiet =
    respectProfileDiet && !dietaryTypeFilter && (profileDiet === 'VEG' || profileDiet === 'EGG')
      ? profileDiet
      : undefined;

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
      if (dietaryTypeFilter) {
        qs.set('dietaryType', dietaryTypeFilter);
      } else if (activeProfileDiet) {
        qs.set('dietPreference', activeProfileDiet);
      }
      if (under200) qs.set('maxPricePaise', '20000');
      if (excludedAllergens.length > 0) {
        qs.set('excludeAllergen', excludedAllergens.join(','));
      }

      const res = await apiFetch<{ items: DiscoveryListing[] }>(
        `/discovery/listings?${qs.toString()}`,
        { auth: false },
      );

      const items = before9Pm
        ? res.items.filter((item) => new Date(item.pickupStart).getHours() < 21)
        : res.items;
      setListings(items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load items');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadListings();
  }, [
    coords,
    radiusKm,
    category,
    dietaryTypeFilter,
    activeProfileDiet,
    before9Pm,
    under200,
    excludedAllergens,
    sort,
  ]);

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
  }, [selectedId, coords.lat, coords.lng]);

  const handleLocateMe = () => {
    if (!navigator.geolocation) {
      setError('Geolocation is not supported in this browser.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({
          id: 'gps',
          labelEn: 'Current GPS',
          labelHi: 'वर्तमान स्थान',
          city: coords.city || 'Lakhimpur',
          lat: Number(pos.coords.latitude.toFixed(5)),
          lng: Number(pos.coords.longitude.toFixed(5)),
        });
        setAreaSheetOpen(false);
      },
      () => setError('Location permission denied. Pick a locality below.'),
    );
  };

  const toggleAllergen = (a: string) => {
    setExcludedAllergens((prev) =>
      prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a],
    );
  };

  const handleToggleFavorite = async (
    e: React.MouseEvent,
    locationId: string,
  ) => {
    e.stopPropagation();
    if (!session) {
      navigate('/account');
      return;
    }
    await toggleFavorite(locationId);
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
        dietaryType: item.dietaryType,
        listingType: item.listingType,
        portionLabel: item.portionLabel,
        pickupStart: item.pickupStart,
        pickupEnd: item.pickupEnd,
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
  const totalUnitsLeft = listings.reduce((sum, item) => sum + item.availableQty, 0);
  const userInitial = session?.user.fullName
    ? session.user.fullName.trim().slice(0, 1).toUpperCase()
    : 'N';

  const favoriteListings = useMemo(() => {
    if (!favorites.length) return [];
    const favIds = new Set(favorites.map((f) => f.locationId));
    return listings.filter((l) => favIds.has(l.locationId));
  }, [favorites, listings]);

  const renderFeedCard = (item: DiscoveryListing) => {
    const itemTotals = calculateOrderTotals(item.discountedPricePaise, feeRule);
    const feeAndTaxPaise =
      itemTotals.platformFeePaise + itemTotals.platformFeeTaxPaise;
    const fav = isFavorited(item.locationId);
    const typeLabel =
      LISTING_TYPE_LABELS[item.listingType as ListingType] ?? item.category;
    const isLastOne = item.availableQty === 1;

    return (
      <div
        key={item.id}
        onClick={() => setSelectedId(item.id)}
        className="group flex cursor-pointer flex-col overflow-hidden rounded-3xl border border-[#E6DFD1] bg-white shadow-xs transition hover:-translate-y-0.5 hover:border-[#0B5D3B]/40 hover:shadow-md"
      >
        <div className="relative h-44 w-full bg-[#EAE4D7]">
          <img
            src={item.imageUrl}
            alt={item.title}
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).src = '/assets/food-bakery.svg';
            }}
            className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.02]"
          />

          <div className="absolute top-3 left-3 flex items-center gap-1.5">
            <span
              className={`rounded-full px-3 py-1 text-xs font-extrabold shadow-xs ${
                isLastOne
                  ? 'bg-[#C85A32] text-white'
                  : 'bg-[#E3F2EA] text-[#0B5D3B]'
              }`}
            >
              {isLastOne
                ? t(locale, 'lastOneLabel')
                : `${item.availableQty} ${t(locale, 'leftLabel')}`}
            </span>
            <span className="rounded-full bg-[#0B5D3B] px-2.5 py-1 text-[11px] font-extrabold text-white shadow-xs">
              -{item.discountPercent}%
            </span>
          </div>

          <button
            type="button"
            aria-label={
              fav ? 'Remove counter from usuals' : 'Notify me when this counter lists'
            }
            onClick={(e) => void handleToggleFavorite(e, item.locationId)}
            className={`absolute top-3 right-3 flex h-9 w-9 items-center justify-center rounded-full shadow-sm transition ${
              fav
                ? 'bg-[#F3C64F] text-[#18221D]'
                : 'bg-white/95 text-[#18221D] hover:bg-white'
            }`}
          >
            {fav ? (
              <BellRing className="h-4 w-4" />
            ) : (
              <Bell className="h-4 w-4" />
            )}
          </button>

          {/* Overlapping Store Initials Badge like screenshot */}
          <div className="absolute -bottom-4 left-4 flex h-10 w-10 items-center justify-center rounded-xl border border-[#E6DFD1] bg-white text-sm font-extrabold text-[#0B5D3B] shadow-sm">
            {item.merchant.businessName.replace('[DEMO] ', '').slice(0, 1).toUpperCase()}
          </div>
        </div>

        <div className="flex flex-1 flex-col justify-between p-4 pt-6">
          <div>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="truncate text-xs font-extrabold text-[#0B5D3B]">
                    {item.merchant.businessName}
                  </span>
                  <DietaryBadge
                    dietaryType={item.dietaryType}
                    allergens={item.allergens}
                    dietaryTags={item.dietaryTags}
                    locale={locale}
                    compact
                  />
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[#5E6B63]">
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3 w-3 text-[#0B5D3B]" />
                    {item.location.neighborhood} ·{' '}
                    {(item.location.distanceMeters / 1000).toFixed(1)} km
                  </span>
                  {item.location.reviewCount > 0 && (
                    <span className="inline-flex items-center gap-0.5 font-bold text-[#18221D]">
                      <Star className="h-3 w-3 fill-[#F59E0B] text-[#F59E0B]" />
                      {item.location.avgRating.toFixed(1)} · {item.location.reviewCount}
                    </span>
                  )}
                </div>
              </div>

              <span className="shrink-0 rounded-full bg-[#F6F1E7] px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-[#5E6B63]">
                {typeLabel}
              </span>
            </div>

            <h3 className="mt-2.5 text-base font-extrabold leading-snug text-[#18221D]">
              {item.title}
            </h3>
            {item.portionLabel && (
              <div className="mt-0.5 text-xs font-bold text-[#48574F]">
                {item.portionLabel}
              </div>
            )}

            {/* High-visibility Pickup Slot */}
            <div className="mt-2.5">
              <PickupSlotBanner
                pickupStart={item.pickupStart}
                pickupEnd={item.pickupEnd}
                locale={locale}
              />
            </div>

            <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-[#5E6B63]">
              {item.description}
            </p>
          </div>

          <div className="mt-3 flex items-end justify-between border-t border-[#F1ECE0] pt-3">
            <div>
              <div className="flex items-baseline gap-2">
                <span className="text-xl font-extrabold text-[#0B5D3B] tabular-nums">
                  {formatInr(item.discountedPricePaise)}
                </span>
                <span className="text-xs text-[#85918A] line-through tabular-nums">
                  {formatInr(item.originalPricePaise)} {t(locale, 'worthLabel')}
                </span>
              </div>
              <div className="text-[11px] font-semibold text-[#5E6B63]">
                {t(locale, 'totalToPayNow')}:{' '}
                <strong className="text-[#18221D]">
                  {formatInr(itemTotals.totalPayablePaise)}
                </strong>{' '}
                ({t(locale, 'foodShort')} {formatInr(itemTotals.foodSubtotalPaise)} +{' '}
                {t(locale, 'feeShort')} {formatInr(feeAndTaxPaise)})
              </div>
            </div>
            {(item.soldTonightCount ?? 0) > 0 && (
              <span className="rounded-full bg-[#FEF3D6] px-2.5 py-0.5 text-[10px] font-extrabold text-[#8A5A00]">
                {item.soldTonightCount} {t(locale, 'goneTonightLabel')}
              </span>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Forest-Green Hero Header (Curved bottom on mobile like screenshot, sleek card on desktop) */}
      <div className="rounded-b-3xl bg-[#0B5D3B] px-4 pt-4 pb-5 text-white shadow-sm md:rounded-3xl md:px-6 md:py-5">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setAreaSheetOpen((o) => !o)}
            className="flex items-center gap-2 text-left transition hover:opacity-90"
          >
            <MapPin className="h-5 w-5 shrink-0 text-[#F3C64F]" />
            <div>
              <div className="flex items-center gap-1 text-base font-extrabold leading-tight">
                <span>{coords.city || 'Lakhimpur'}</span>
                <ChevronDown className="h-4 w-4 text-emerald-200" />
              </div>
              <div className="text-xs font-medium text-emerald-100">
                {locale === 'hi' ? coords.labelHi : coords.labelEn} · {radiusKm} km
              </div>
            </div>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setViewMode((v) => (v === 'list' ? 'map' : 'list'))}
              className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-2 text-xs font-bold text-white transition hover:bg-white/25"
            >
              {viewMode === 'list' ? (
                <>
                  <MapIcon className="h-4 w-4" />
                  <span>{t(locale, 'mapViewLabel')}</span>
                </>
              ) : (
                <>
                  <List className="h-4 w-4" />
                  <span>{t(locale, 'listViewLabel')}</span>
                </>
              )}
            </button>
            <Link
              to="/account"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-[#F3C64F] text-sm font-extrabold text-[#18221D] shadow-xs md:hidden"
              title="Profile"
            >
              {userInitial}
            </Link>
          </div>
        </div>

        {/* Title & Count Row */}
        <div className="mt-4 flex items-baseline justify-between">
          <h1 className="text-2xl font-extrabold tracking-tight">
            {t(locale, 'navTonight')}
          </h1>
          <span className="text-xs font-bold text-emerald-100">
            <strong className="text-base text-white tabular-nums">
              {totalUnitsLeft}
            </strong>{' '}
            {t(locale, 'itemsAvailableSuffix')}
          </span>
        </div>

        {/* Quick Filter Chips inside Emerald Header */}
        <div className="no-scrollbar mt-3 flex gap-2 overflow-x-auto pb-0.5">
          <button
            type="button"
            onClick={() => {
              setDietaryTypeFilter('');
              setRespectProfileDiet(false);
            }}
            className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-extrabold transition ${
              !dietaryTypeFilter && !activeProfileDiet
                ? 'bg-[#F6F1E7] text-[#0B5D3B]'
                : 'bg-white/15 text-white hover:bg-white/25'
            }`}
          >
            {t(locale, 'dietAll')}
          </button>

          {(['VEG', 'EGG', 'NON_VEG'] as const).map((dt) => {
            const active =
              dietaryTypeFilter === dt ||
              (!dietaryTypeFilter && activeProfileDiet === dt);
            return (
              <button
                key={dt}
                type="button"
                onClick={() => {
                  setDietaryTypeFilter((cur) => (cur === dt ? '' : dt));
                  setRespectProfileDiet(true);
                }}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-xs font-extrabold transition ${
                  active
                    ? 'bg-[#F6F1E7] text-[#0B5D3B]'
                    : 'bg-white/15 text-white hover:bg-white/25'
                }`}
              >
                <DietaryBadge dietaryType={dt} locale={locale} compact showLabel />
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setBefore9Pm((v) => !v)}
            className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
              before9Pm
                ? 'bg-[#F3C64F] text-[#18221D]'
                : 'bg-white/15 text-white hover:bg-white/25'
            }`}
          >
            Before 9 PM
          </button>
          <button
            type="button"
            onClick={() => setUnder200((v) => !v)}
            className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
              under200
                ? 'bg-[#F3C64F] text-[#18221D]'
                : 'bg-white/15 text-white hover:bg-white/25'
            }`}
          >
            Under ₹200
          </button>
        </div>

        {/* Collapsible Area & Radius Picker */}
        {areaSheetOpen && (
          <div className="mt-4 rounded-2xl bg-[#08492E] p-3.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-emerald-100">Choose your area</span>
              <button
                type="button"
                onClick={handleLocateMe}
                className="inline-flex items-center gap-1 rounded-full bg-[#F3C64F] px-3 py-1 font-extrabold text-[#18221D]"
              >
                <LocateFixed className="h-3.5 w-3.5" /> Use GPS
              </button>
            </div>
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {LAKHIMPUR_LOCALITIES.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setCoords(p);
                    setAreaSheetOpen(false);
                  }}
                  className={`rounded-full px-3 py-1 font-bold transition ${
                    coords.labelEn === p.labelEn
                      ? 'bg-white text-[#0B5D3B]'
                      : 'bg-white/15 text-emerald-50 hover:bg-white/25'
                  }`}
                >
                  {locale === 'hi' ? p.labelHi : p.labelEn}
                </button>
              ))}
            </div>
            <div className="mt-3 flex items-center gap-3 text-emerald-100">
              <span className="font-semibold">Radius: {radiusKm} km</span>
              <input
                type="range"
                min={1}
                max={15}
                value={radiusKm}
                onChange={(e) => setRadiusKm(Number(e.target.value))}
                className="h-1.5 flex-1 accent-[#F3C64F]"
              />
            </div>
          </div>
        )}
      </div>

      <div className="space-y-5 px-4 md:px-0">
        {activeProfileDiet && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#DCEADF] bg-[#EBF5EE] px-3.5 py-2 text-xs text-[#0B5D3B]">
            <span>
              {t(locale, 'dietPrefLabel')}:{' '}
              <strong>
                {t(locale, `dietPref_${activeProfileDiet}` as any)}
              </strong>{' '}
              ({locale === 'hi' ? 'प्रोफ़ाइल से लागू' : 'applied from your profile'})
            </span>
            <button
              type="button"
              onClick={() => setRespectProfileDiet(false)}
              className="font-bold underline"
            >
              Show everything
            </button>
          </div>
        )}

        {/* Search, Category & Allergen Exclusions */}
        <div className="space-y-3 rounded-3xl border border-[#E6DFD1] bg-white p-3.5 shadow-xs">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void loadListings();
              }}
              className="relative flex-1"
            >
              <Search className="absolute top-2.5 left-3.5 h-4 w-4 text-[#85918A]" />
              <input
                type="text"
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                placeholder={
                  locale === 'hi'
                    ? 'पेस्ट्री, केक, ब्रेड, भोजन खोजें...'
                    : 'Search pastries, cakes, sourdough, meals...'
                }
                className="w-full rounded-2xl border border-[#E6DFD1] bg-[#FAF7F0] py-2 pr-3 pl-10 text-sm focus:border-[#0B5D3B] focus:bg-white focus:outline-none"
              />
            </form>
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value)}
              className="rounded-2xl border border-[#E6DFD1] bg-[#FAF7F0] px-3 py-2 text-xs font-bold text-[#18221D]"
            >
              <option value="distance">Nearest</option>
              <option value="discount">Biggest % Off</option>
              <option value="price_asc">Lowest Price</option>
              <option value="pickup_soonest">Ending Soon</option>
              <option value="rating">Top Rated</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setCategory('')}
              className={`rounded-full px-3 py-1 text-xs font-bold transition ${
                category === ''
                  ? 'bg-[#0B5D3B] text-white'
                  : 'bg-[#F6F1E7] text-[#48574F]'
              }`}
            >
              All Categories
            </button>
            {LISTING_CATEGORIES.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setCategory(category === c ? '' : c)}
                className={`rounded-full px-3 py-1 text-xs font-bold transition ${
                  category === c
                    ? 'bg-[#0B5D3B] text-white'
                    : 'bg-[#F6F1E7] text-[#48574F]'
                }`}
              >
                {c}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="font-bold text-[#8A5A00]">Exclude allergen:</span>
            {ALLERGENS.filter((a) =>
              ['PEANUTS', 'DAIRY', 'GLUTEN', 'EGGS', 'TREE_NUTS'].includes(a),
            ).map((a) => (
              <button
                key={a}
                type="button"
                onClick={() => toggleAllergen(a)}
                className={`rounded-full border px-2.5 py-0.5 font-bold transition ${
                  excludedAllergens.includes(a)
                    ? 'border-[#C85A32] bg-[#FEF1EC] text-[#9A3412]'
                    : 'border-[#E6DFD1] bg-white text-[#5E6B63]'
                }`}
              >
                No {a}
              </button>
            ))}
          </div>
        </div>

        {error && (
          <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700">
            {error}
          </div>
        )}

        {/* Your Usuals / Favourites Carousel */}
        {session && favoriteListings.length > 0 && viewMode === 'list' && (
          <section className="space-y-3">
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-[#0B5D3B]" />
              <h2 className="text-base font-extrabold text-[#18221D]">
                {t(locale, 'favouritesHeading')}
              </h2>
            </div>
            <div className="no-scrollbar flex gap-4 overflow-x-auto pb-2 md:grid md:grid-cols-2 lg:grid-cols-3 md:overflow-visible">
              {favoriteListings.slice(0, 3).map((item) => (
                <div key={`fav-${item.id}`} className="w-72 shrink-0 md:w-auto">
                  {renderFeedCard(item)}
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Feed or Interactive Map */}
        {loading ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className="h-72 animate-pulse rounded-3xl border border-[#E6DFD1] bg-white"
              />
            ))}
          </div>
        ) : listings.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-[#D8D0C1] bg-white p-10 text-center">
            <Sparkles className="mx-auto h-7 w-7 text-[#0B5D3B]" />
            <p className="mt-2 text-sm font-extrabold text-[#18221D]">
              No matching surplus items within {radiusKm} km.
            </p>
            <p className="mt-1 text-xs text-[#5E6B63]">
              Try increasing the radius, clearing diet/allergen filters, or choosing another area.
            </p>
          </div>
        ) : viewMode === 'map' ? (
          <StorePinsMap
            listings={listings}
            centerLat={coords.lat}
            centerLng={coords.lng}
            onSelectListing={(id) => setSelectedId(id)}
            locale={locale}
          />
        ) : (
          <section className="space-y-3">
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-[#0B5D3B]" />
              <h2 className="text-base font-extrabold text-[#18221D]">
                {t(locale, 'allNearbyHeading')} ·{' '}
                {locale === 'hi' ? coords.labelHi : coords.labelEn}
              </h2>
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {listings.map(renderFeedCard)}
            </div>
          </section>
        )}
      </div>

      {/* Floating Basket CTA */}
      {cart && cart.items.length > 0 && (
        <div className="fixed right-4 bottom-20 left-4 z-30 mx-auto max-w-lg md:right-6 md:bottom-6 md:left-auto md:w-96">
          <button
            type="button"
            onClick={() => setCartOpen(true)}
            className="flex w-full items-center justify-between rounded-2xl bg-[#0B5D3B] px-4 py-3.5 text-white shadow-xl transition hover:bg-[#094C30]"
          >
            <div className="flex items-center gap-3 text-left">
              <ShoppingBag className="h-5 w-5 text-[#F3C64F]" />
              <div>
                <div className="text-[11px] font-semibold text-emerald-100">
                  {cart.businessName}
                </div>
                <div className="text-sm font-extrabold">
                  {cart.items.reduce((s, i) => s + i.quantity, 0)} item(s) ·{' '}
                  {t(locale, 'foodShort')} {formatInr(cartTotals.foodSubtotalPaise)} +{' '}
                  {t(locale, 'feeShort')}{' '}
                  {formatInr(cartTotals.platformFeePaise + cartTotals.platformFeeTaxPaise)}
                </div>
              </div>
            </div>
            <div className="text-sm font-extrabold text-[#F3C64F]">
              {t(locale, 'payLabel')} {formatInr(cartTotals.totalPayablePaise)} →
            </div>
          </button>
        </div>
      )}

      {/* Listing Detail Modal (Responsive Sheet on Mobile, Centered Card on Desktop) */}
      {detail && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/50 sm:items-center sm:p-4">
          <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-3xl bg-[#F6F1E7] p-4 shadow-2xl sm:rounded-3xl sm:p-6">
            <div className="flex items-center justify-between pb-3">
              <div className="flex items-center gap-2">
                <span className="text-xs font-extrabold uppercase tracking-wide text-[#0B5D3B]">
                  {detail.merchant.businessName} · {detail.location.name}
                </span>
                <DietaryBadge
                  dietaryType={detail.dietaryType}
                  allergens={detail.allergens}
                  dietaryTags={detail.dietaryTags}
                  locale={locale}
                />
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={(e) => void handleToggleFavorite(e, detail.locationId)}
                  className={`rounded-full p-2 ${
                    isFavorited(detail.locationId)
                      ? 'bg-[#F3C64F] text-[#18221D]'
                      : 'bg-white text-[#18221D]'
                  }`}
                >
                  {isFavorited(detail.locationId) ? (
                    <BellRing className="h-4 w-4" />
                  ) : (
                    <Bell className="h-4 w-4" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedId(null)}
                  className="rounded-full bg-white p-2 text-[#18221D]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="space-y-3">
              <div className="relative h-52 overflow-hidden rounded-2xl bg-[#EAE4D7]">
                <img
                  src={detail.imageUrl}
                  alt={detail.title}
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).src = '/assets/food-bakery.svg';
                  }}
                  className="h-full w-full object-cover"
                />
                <span className="absolute bottom-3 left-3 rounded-full bg-white/95 px-3 py-1 text-xs font-extrabold text-[#0B5D3B]">
                  {LISTING_TYPE_LABELS[detail.listingType as ListingType] ??
                    detail.category}{' '}
                  · {detail.availableQty} {t(locale, 'leftLabel')}
                </span>
              </div>

              {/* Hero Card: Exact Item + Prepay Price */}
              <div className="rounded-2xl border border-[#E6DFD1] bg-[#0B5D3B] p-4 text-white">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-extrabold">{detail.title}</h2>
                    {detail.portionLabel && (
                      <div className="mt-0.5 text-xs font-semibold text-emerald-100">
                        {detail.portionLabel}
                      </div>
                    )}
                  </div>
                  <div className="text-right">
                    <div className="text-xl font-extrabold text-[#F3C64F]">
                      {formatInr(detail.discountedPricePaise)}
                    </div>
                    <div className="text-xs text-emerald-100 line-through">
                      {formatInr(detail.originalPricePaise)} {t(locale, 'worthLabel')}
                    </div>
                  </div>
                </div>
              </div>

              {/* Prominent Pickup Slot */}
              <PickupSlotBanner
                pickupStart={detail.pickupStart}
                pickupEnd={detail.pickupEnd}
                locale={locale}
                variant="detail"
              />

              {/* What is Included */}
              <div className="rounded-2xl border border-[#E6DFD1] bg-white p-4 text-xs">
                <div className="font-extrabold text-[#18221D]">
                  {t(locale, 'whatYouGetLabel')}
                </div>
                <p className="mt-1 text-sm leading-relaxed text-[#48574F]">
                  {detail.description}
                </p>
              </div>

              {/* Location & Directions */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E6DFD1] bg-white p-4 text-xs">
                <div>
                  <div className="font-extrabold text-[#18221D]">
                    {detail.location.neighborhood} · {detail.location.city}
                  </div>
                  <div className="mt-0.5 text-[#5E6B63]">
                    {detail.location.addressLine1} (
                    {(detail.location.distanceMeters / 1000).toFixed(1)} km)
                  </div>
                </div>
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${detail.location.lat},${detail.location.lng}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-full border border-[#0B5D3B] px-3.5 py-1.5 font-bold text-[#0B5D3B] hover:bg-[#E3F2EA]"
                >
                  Directions <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>

              {/* Transparent Prepay Breakdown + Policy */}
              {(() => {
                const bd = calculateOrderTotals(
                  detail.discountedPricePaise * detailQty,
                  detail.feeRule ?? feeRule,
                );
                return (
                  <div className="space-y-2 rounded-2xl border border-[#E6DFD1] bg-white p-4">
                    <PricingBreakdown
                      foodSubtotalPaise={bd.foodSubtotalPaise}
                      platformFeePaise={bd.platformFeePaise}
                      platformFeeTaxPaise={bd.platformFeeTaxPaise}
                      totalPayablePaise={bd.totalPayablePaise}
                      locale={locale}
                    />
                    <p className="px-1 text-[11px] font-semibold text-[#0B5D3B]">
                      {t(locale, 'prepaidOnlineSummary')}
                    </p>
                    <PolicyNotice locale={locale} publicConfig={publicConfig} />
                  </div>
                );
              })()}

              {/* Food Safety */}
              <div className="space-y-1.5 rounded-2xl border border-amber-200 bg-amber-50/80 p-4 text-xs text-[#18221D]">
                <div className="flex items-center gap-1.5 font-extrabold text-amber-900">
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
                  <div className="flex items-center gap-1 font-semibold text-[#0B5D3B]">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    FSSAI Lic. No. {detail.merchant.fssaiLicenseNo} ·{' '}
                    {detail.merchant.businessName}
                  </div>
                )}
              </div>

              {detail.reviews.length > 0 && (
                <div className="space-y-2 rounded-2xl border border-[#E6DFD1] bg-white p-4 text-xs">
                  <div className="font-extrabold text-[#18221D]">
                    Customer Reviews
                  </div>
                  {detail.reviews.slice(0, 3).map((rv) => (
                    <div key={rv.id} className="border-t border-[#F1ECE0] pt-2">
                      <div className="font-bold text-[#18221D]">
                        {rv.customerName} · ★ {rv.rating}/5
                      </div>
                      <p className="text-[#5E6B63]">{rv.comment}</p>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex items-center gap-3 rounded-2xl border border-[#E6DFD1] bg-white p-3">
                <div className="flex items-center rounded-xl border border-[#D8D0C1]">
                  <button
                    type="button"
                    onClick={() => setDetailQty((q) => Math.max(1, q - 1))}
                    className="px-3.5 py-2 text-sm font-bold"
                  >
                    −
                  </button>
                  <span className="px-2.5 text-sm font-extrabold">{detailQty}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setDetailQty((q) =>
                        Math.min(detail.availableQty, detail.maxPerOrder, q + 1),
                      )
                    }
                    className="px-3.5 py-2 text-sm font-bold"
                  >
                    +
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => handleAddItem(detail, detailQty)}
                  className="flex-1 rounded-xl bg-[#0B5D3B] py-3 text-sm font-extrabold text-white shadow-xs transition hover:bg-[#094C30]"
                >
                  {t(locale, 'addToReservation')} ·{' '}
                  {formatInr(
                    calculateOrderTotals(
                      detail.discountedPricePaise * detailQty,
                      detail.feeRule ?? feeRule,
                    ).totalPayablePaise,
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Store Conflict Prompt */}
      {conflictPrompt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm rounded-3xl bg-white p-5 shadow-xl">
            <h3 className="text-base font-extrabold text-[#18221D]">
              Start a new store order?
            </h3>
            <p className="mt-1.5 text-xs text-[#5E6B63]">
              Orders apply to one pickup counter at a time. Your basket holds{' '}
              <strong>{conflictPrompt.conflictStore}</strong>.
            </p>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => setConflictPrompt(null)}
                className="flex-1 rounded-xl border border-[#D8D0C1] py-2.5 text-xs font-bold"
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
                      dietaryType: listing.dietaryType,
                      listingType: listing.listingType,
                      portionLabel: listing.portionLabel,
                      pickupStart: listing.pickupStart,
                      pickupEnd: listing.pickupEnd,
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
                className="flex-1 rounded-xl bg-[#0B5D3B] py-2.5 text-xs font-extrabold text-white"
              >
                Replace Basket
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Checkout Drawer */}
      {cartOpen && cart && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/50 sm:items-center sm:p-4">
          <div className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-5 shadow-xl sm:rounded-3xl">
            <div className="flex items-center justify-between border-b border-[#EFEAE0] pb-3">
              <div>
                <h3 className="text-base font-extrabold text-[#18221D]">
                  {t(locale, 'reservationSummary')}
                </h3>
                <p className="text-xs text-[#5E6B63]">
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
                className="rounded-full bg-[#F6F1E7] p-1.5"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {cart.items[0] && (
              <div className="mt-3">
                <PickupSlotBanner
                  pickupStart={cart.items[0].pickupStart}
                  pickupEnd={cart.items[0].pickupEnd}
                  locale={locale}
                  variant="detail"
                />
              </div>
            )}

            <div className="mt-3 space-y-2.5">
              {cart.items.map((item) => (
                <div
                  key={item.listingId}
                  className="flex items-center justify-between gap-2 rounded-2xl border border-[#E6DFD1] p-3"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-1.5">
                      <DietaryBadge
                        dietaryType={item.dietaryType}
                        locale={locale}
                        compact
                        showLabel={false}
                      />
                      <span className="truncate text-sm font-bold text-[#18221D]">
                        {item.title}
                      </span>
                    </div>
                    <div className="text-xs text-[#5E6B63]">
                      {formatInr(item.unitDiscountedPaise)} {t(locale, 'eachLabel')}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => updateCartQty(item.listingId, item.quantity - 1)}
                      className="rounded-lg bg-[#F6F1E7] px-2.5 py-1 text-xs font-extrabold"
                    >
                      −
                    </button>
                    <span className="text-xs font-extrabold">{item.quantity}</span>
                    <button
                      type="button"
                      onClick={() => updateCartQty(item.listingId, item.quantity + 1)}
                      className="rounded-lg bg-[#F6F1E7] px-2.5 py-1 text-xs font-extrabold"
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
                className="mt-4 w-full rounded-xl bg-[#0B5D3B] py-3.5 text-sm font-extrabold text-white shadow-xs hover:bg-[#094C30] disabled:opacity-50"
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
