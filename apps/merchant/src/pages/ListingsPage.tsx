import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  Clock,
  Edit3,
  Package,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Rocket,
  RotateCcw,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import {
  formatInr,
  formatIstDate,
  formatIstTimeRange,
  formatListingCategoryLabel,
  formatListingStatusLabel,
} from '@dezzlr/shared';
import { AsyncButton, ConfirmDialog, useToast } from '@dezzlr/shared-ui';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  apiFetch,
  MerchantListingItem,
  MerchantLocationItem,
  MerchantProductItem,
} from '../lib/api';

type InventoryTab = 'ACTIVE_UPCOMING' | 'PAST' | 'ARCHIVED' | 'PRODUCTS';
type SortOption = 'pickup_soonest' | 'updated_desc' | 'created_desc' | 'price_asc' | 'price_desc';

function isSlotEnded(item: MerchantListingItem): boolean {
  if (item.status === 'EXPIRED' || item.status === 'WITHDRAWN') return true;
  const nowMs = Date.now();
  const pickupEndMs = new Date(item.pickupEnd).getTime();
  const bestBeforeMs = item.bestBefore ? new Date(item.bestBefore).getTime() : NaN;
  return (
    (Number.isFinite(pickupEndMs) && pickupEndMs <= nowMs) ||
    (Number.isFinite(bestBeforeMs) && bestBeforeMs <= nowMs)
  );
}

export function ListingsPage({
  locations,
  verificationStatus = 'PENDING',
}: {
  locations: Pick<MerchantLocationItem, 'id' | 'name'>[];
  verificationStatus?: string;
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();
  const isVerified = verificationStatus === 'VERIFIED';

  const [listings, setListings] = useState<MerchantListingItem[]>([]);
  const [products, setProducts] = useState<MerchantProductItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const lastFlashKeyRef = useRef<string | null>(null);

  useEffect(() => {
    const flash = (location.state as { flash?: string } | null)?.flash;
    if (flash) {
      if (lastFlashKeyRef.current !== `${location.key}:${flash}`) {
        lastFlashKeyRef.current = `${location.key}:${flash}`;
        setNotice(flash);
        toast.success(flash);
      }
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [location.key, location.state, location.pathname, navigate, toast]);

  const [tab, setTab] = useState<InventoryTab>('ACTIVE_UPCOMING');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<SortOption>('pickup_soonest');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [locationFilter, setLocationFilter] = useState<string>('ALL');
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  const [pausingIds, setPausingIds] = useState<Set<string>>(() => new Set());
  const [publishingIds, setPublishingIds] = useState<Set<string>>(() => new Set());
  const [archiveTarget, setArchiveTarget] = useState<MerchantListingItem | null>(null);
  const [archiving, setArchiving] = useState(false);
  const [archiveErr, setArchiveErr] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [listingRows, productRows] = await Promise.all([
        apiFetch<MerchantListingItem[]>('/merchant/listings?includeArchived=true'),
        apiFetch<MerchantProductItem[]>('/merchant/products?includeArchived=false'),
      ]);
      setListings(listingRows);
      setProducts(productRows);
    } catch (e: any) {
      setError(e?.message || 'Could not load your store inventory.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const counts = useMemo(() => {
    let activeUpcoming = 0;
    let pastSlots = 0;
    let archived = 0;
    for (const l of listings) {
      if (l.archivedAt) {
        archived += 1;
      } else if (isSlotEnded(l)) {
        pastSlots += 1;
      } else {
        activeUpcoming += 1;
      }
    }
    return { activeUpcoming, pastSlots, archived, products: products.length };
  }, [listings, products]);

  const filteredListings = useMemo(() => {
    const q = search.trim().toLowerCase();
    const rows = listings.filter((l) => {
      const archived = Boolean(l.archivedAt);
      const ended = isSlotEnded(l);

      if (tab === 'ARCHIVED') {
        if (!archived) return false;
      } else if (tab === 'PAST') {
        if (archived || !ended) return false;
      } else if (tab === 'ACTIVE_UPCOMING') {
        if (archived || ended) return false;
      }

      if (locationFilter !== 'ALL' && l.locationId !== locationFilter) return false;
      if (statusFilter !== 'ALL') {
        if (tab === 'PAST' && statusFilter === 'SLOT_ENDED') {
          if (l.status === 'WITHDRAWN') return false;
        } else if (l.status !== statusFilter) {
          return false;
        }
      }

      if (q) {
        const hay = `${l.title} ${l.description} ${l.portionLabel ?? ''} ${l.locationName ?? ''} ${l.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...rows].sort((a, b) => {
      if (sortBy === 'price_asc') return a.discountedPricePaise - b.discountedPricePaise;
      if (sortBy === 'price_desc') return b.discountedPricePaise - a.discountedPricePaise;
      if (sortBy === 'created_desc') {
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      }
      if (sortBy === 'updated_desc') {
        return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
      }
      return new Date(a.pickupStart).getTime() - new Date(b.pickupStart).getTime();
    });
  }, [listings, tab, locationFilter, statusFilter, search, sortBy]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return products;
    return products.filter((p) =>
      `${p.title} ${p.description} ${p.portionLabel ?? ''} ${p.category}`
        .toLowerCase()
        .includes(q),
    );
  }, [products, search]);

  const togglePause = async (item: MerchantListingItem) => {
    if (pausingIds.has(item.id) || publishingIds.has(item.id)) return;
    setPausingIds((prev) => new Set(prev).add(item.id));
    setError('');
    setNotice('');
    try {
      const endpoint =
        item.status === 'PAUSED'
          ? `/merchant/listings/${item.id}/resume`
          : `/merchant/listings/${item.id}/pause`;
      await apiFetch(endpoint, { method: 'POST' });
      const msgText =
        item.status === 'PAUSED'
          ? `"${item.title}" is now live.`
          : `"${item.title}" has been paused.`;
      setNotice(msgText);
      toast.success(msgText);
      await loadData();
    } catch (e: any) {
      const text = e?.message || 'Unable to update listing status.';
      setError(text);
      toast.error(text);
    } finally {
      setPausingIds((prev) => {
        const next = new Set(prev);
        next.delete(item.id);
        return next;
      });
    }
  };

  const publishDraft = async (item: MerchantListingItem) => {
    if (publishingIds.has(item.id) || pausingIds.has(item.id)) return;
    setPublishingIds((prev) => new Set(prev).add(item.id));
    setError('');
    setNotice('');
    try {
      await apiFetch(`/merchant/listings/${item.id}/publish`, { method: 'POST' });
      const msgText = `"${item.title}" is now published live.`;
      setNotice(msgText);
      toast.success(msgText);
      await loadData();
    } catch (e: any) {
      const text = e?.message || 'Unable to publish draft listing.';
      setError(text);
      toast.error(text);
    } finally {
      setPublishingIds((prev) => {
        const next = new Set(prev);
        next.delete(item.id);
        return next;
      });
    }
  };

  const confirmArchive = async () => {
    if (!archiveTarget || archiving) return;
    setArchiving(true);
    setArchiveErr('');
    setError('');
    setNotice('');
    try {
      await apiFetch(`/merchant/listings/${archiveTarget.id}/archive`, {
        method: 'POST',
      });
      const msgText = `"${archiveTarget.title}" moved to Archived. Past orders remain intact.`;
      setArchiveTarget(null);
      setNotice(msgText);
      toast.success(msgText);
      await loadData();
    } catch (e: any) {
      const text = e?.message || 'Could not archive this listing.';
      setArchiveErr(text);
      toast.error(text);
    } finally {
      setArchiving(false);
    }
  };

  const statusOptions = useMemo(() => {
    if (tab === 'PAST') {
      return [
        ['ALL', 'All past slots'],
        ['SLOT_ENDED', 'Slot ended'],
        ['WITHDRAWN', 'Withdrawn'],
      ];
    }
    if (tab === 'ARCHIVED') {
      return [['ALL', 'All archived']];
    }
    return [
      ['ALL', 'All statuses'],
      ['ACTIVE', 'Live'],
      ['PAUSED', 'Paused'],
      ['SOLD_OUT', 'Sold out'],
      ['DRAFT', 'Draft'],
    ];
  }, [tab]);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-[#18221D]">
            Listings & Inventory
          </h1>
          <p className="text-xs text-stone-600">
            Manage live surplus offers, schedule saved products, or relist past batches for new pickup windows.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadData()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#D8D0C2] bg-white px-3 py-2 text-xs font-bold text-[#18221D] hover:bg-stone-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            {loading ? 'Refreshing...' : 'Refresh'}
          </button>
          <Link
            to="/listings/new"
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B5D3B] px-4 py-2 text-xs font-bold text-white hover:bg-[#08452B]"
          >
            <Plus className="h-4 w-4" /> New Listing
          </Link>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-900">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-950">
          {notice}
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4DDD0] pb-2">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['ACTIVE_UPCOMING', `Live & Upcoming (${counts.activeUpcoming})`],
              ['PAST', `Past Slots (${counts.pastSlots})`],
              ['PRODUCTS', `Saved Products (${counts.products})`],
              ['ARCHIVED', `Archived (${counts.archived})`],
            ] as Array<[InventoryTab, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                setTab(key);
                setStatusFilter('ALL');
              }}
              className={`rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                tab === key
                  ? 'bg-[#0B5D3B] text-white'
                  : 'bg-white text-stone-700 hover:bg-stone-100'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Search, Sort & Contextual Filters */}
      <div className="rounded-2xl border border-[#E4DDD0] bg-white p-3.5">
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-12">
          <div className="flex items-center gap-2 md:col-span-5">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-stone-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  tab === 'PRODUCTS'
                    ? 'Search saved products by name or category...'
                    : 'Search listings by name, portion, or counter...'
                }
                className="w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] py-2 pr-3 pl-9 text-xs text-[#18221D] focus:border-[#0B5D3B] focus:outline-none"
              />
            </div>
            {tab !== 'PRODUCTS' && (
              <button
                type="button"
                onClick={() => setMobileFiltersOpen((v) => !v)}
                aria-expanded={mobileFiltersOpen}
                className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 text-xs font-bold text-[#18221D] md:hidden"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                Filters
              </button>
            )}
          </div>

          {tab !== 'PRODUCTS' && (
            <div
              className={`grid grid-cols-1 gap-2 sm:grid-cols-3 md:col-span-7 md:grid ${
                mobileFiltersOpen ? 'grid' : 'hidden'
              }`}
            >
              <select
                aria-label="Sort listings"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOption)}
                className="rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 text-xs font-semibold text-[#18221D]"
              >
                <option value="pickup_soonest">Sort: Pickup timing</option>
                <option value="updated_desc">Sort: Recently updated</option>
                <option value="created_desc">Sort: Creation date</option>
                <option value="price_asc">Sort: Price low to high</option>
                <option value="price_desc">Sort: Price high to low</option>
              </select>

              <select
                aria-label="Filter by status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                disabled={statusOptions.length <= 1}
                className="rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 text-xs font-semibold text-[#18221D] disabled:opacity-60"
              >
                {statusOptions.map(([val, label]) => (
                  <option key={val} value={val}>
                    {label}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by location"
                value={locationFilter}
                onChange={(e) => setLocationFilter(e.target.value)}
                className="rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 text-xs font-semibold text-[#18221D]"
              >
                <option value="ALL">All locations</option>
                {locations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </div>

      {/* Loading Skeleton */}
      {loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-44 animate-pulse rounded-2xl border border-[#E4DDD0] bg-white" />
          ))}
        </div>
      ) : error && !listings.length && !products.length ? null : tab === 'PRODUCTS' ? (
        /* Saved Reusable Products Tab */
        filteredProducts.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#D8D0C2] bg-white p-10 text-center">
            <Package className="mx-auto h-8 w-8 text-stone-400" />
            <h2 className="mt-2 text-sm font-bold text-[#18221D]">No saved products yet</h2>
            <p className="mt-1 text-xs text-stone-500">
              Products you create are saved here automatically so you can republish them without re-uploading photos.
            </p>
            <Link
              to="/listings/new"
              className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-[#0B5D3B] px-4 py-2 text-xs font-bold text-white"
            >
              <Plus className="h-3.5 w-3.5" /> Create New Product
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {filteredProducts.map((prod) => (
              <div
                key={prod.id}
                className="flex flex-col justify-between gap-3 rounded-2xl border border-[#E4DDD0] bg-white p-4"
              >
                <div className="flex gap-3">
                  <img
                    src={prod.imageUrl}
                    alt={prod.title}
                    className="h-18 w-18 shrink-0 rounded-xl border border-stone-200 bg-[#FAF7F2] object-cover"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-[11px] font-bold uppercase tracking-wide text-[#0B5D3B]">
                      {formatListingCategoryLabel(prod.category)}
                    </div>
                    <h3 className="mt-0.5 truncate text-sm font-extrabold text-[#18221D]">
                      {prod.title}
                    </h3>
                    {prod.portionLabel && (
                      <p className="truncate text-xs text-stone-500">{prod.portionLabel}</p>
                    )}
                    <p className="mt-1 text-[11px] font-semibold text-stone-600">
                      {prod.activeListingCount ?? 0} active listing
                      {(prod.activeListingCount ?? 0) === 1 ? '' : 's'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 border-t border-stone-100 pt-3">
                  <button
                    type="button"
                    onClick={() => navigate(`/listings/new?productId=${prod.id}`)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B5D3B] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#08452B]"
                  >
                    <Plus className="h-3.5 w-3.5" /> Create Daily Listing
                  </button>
                </div>
              </div>
            ))}
          </div>
        )
      ) : filteredListings.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#D8D0C2] bg-white p-10 text-center">
          <Package className="mx-auto h-8 w-8 text-stone-400" />
          <h2 className="mt-2 text-sm font-bold text-[#18221D]">
            {tab === 'ACTIVE_UPCOMING'
              ? 'No active or upcoming listings'
              : tab === 'PAST'
                ? 'No ended pickup batches'
                : 'No archived listings yet'}
          </h2>
          <p className="mt-1 text-xs text-stone-500">
            {tab === 'ACTIVE_UPCOMING'
              ? 'Publish a new surplus item or select a saved product for tonight’s pickup slot.'
              : tab === 'PAST'
                ? 'Finished pickup windows appear here so you can cleanly relist or archive them.'
                : 'Archived historical listings stay preserved for completed order records.'}
          </p>
          {tab === 'ACTIVE_UPCOMING' && (
            <Link
              to="/listings/new"
              className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-[#0B5D3B] px-4 py-2 text-xs font-bold text-white"
            >
              <Plus className="h-3.5 w-3.5" /> Create Listing
            </Link>
          )}
        </div>
      ) : (
        /* Compact Professional Listing Cards */
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filteredListings.map((item) => {
            const ended = isSlotEnded(item);
            const displayLabel =
              item.status === 'WITHDRAWN'
                ? 'Withdrawn'
                : ended
                  ? 'Slot ended'
                  : formatListingStatusLabel(item.status);
            const statusTone =
              !ended && item.status === 'ACTIVE'
                ? 'bg-emerald-50 text-[#0B5D3B] border-emerald-200'
                : !ended && item.status === 'PAUSED'
                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                  : 'bg-stone-100 text-stone-600 border-stone-200';
            const toggling = pausingIds.has(item.id);
            const publishing = publishingIds.has(item.id);

            return (
              <div
                key={item.id}
                className="flex flex-col justify-between gap-3 rounded-2xl border border-[#E4DDD0] bg-white p-4 transition hover:border-[#CBBFA8]"
              >
                <div className="flex gap-3">
                  <img
                    src={item.imageUrl}
                    alt={item.title}
                    className="h-20 w-20 shrink-0 rounded-xl border border-stone-200 bg-[#FAF7F2] object-cover"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <span className="truncate text-[11px] font-semibold text-stone-500">
                        {item.locationName ||
                          locations.find((loc) => loc.id === item.locationId)?.name ||
                          'Store counter'}
                      </span>
                      <span
                        className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-bold ${statusTone}`}
                      >
                        {displayLabel}
                      </span>
                    </div>

                    <Link
                      to={`/listings/${item.id}`}
                      className="mt-0.5 block truncate text-sm font-extrabold text-[#18221D] hover:text-[#0B5D3B]"
                    >
                      {item.title}
                    </Link>

                    <div className="mt-1 flex items-baseline gap-2">
                      <span className="text-base font-extrabold text-[#0B5D3B]">
                        {formatInr(item.discountedPricePaise)}
                      </span>
                      <span className="text-xs text-stone-400 line-through">
                        {formatInr(item.originalPricePaise)}
                      </span>
                      <span className="ml-auto text-xs font-bold text-[#18221D]">
                        {item.availableQty} left
                      </span>
                    </div>

                    <div className="mt-1.5 flex items-center gap-1.5 text-[11px] font-medium text-stone-600">
                      <Clock className="h-3.5 w-3.5 shrink-0 text-stone-400" />
                      <span className="truncate">
                        {formatIstDate(item.pickupStart)},{' '}
                        {formatIstTimeRange(item.pickupStart, item.pickupEnd)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 pt-3">
                  <span className="text-[11px] font-semibold text-stone-500">
                    {item.reservedQty} reserved · {item.collectedQty} collected
                  </span>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {!item.archivedAt && !ended && (
                      <>
                        {item.status === 'DRAFT' && isVerified && (
                          <AsyncButton
                            type="button"
                            busy={publishing}
                            busyLabel="Publishing..."
                            icon={<Rocket className="h-3 w-3" />}
                            onClick={() => void publishDraft(item)}
                            className="rounded-lg bg-[#0B5D3B] px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-[#08452B]"
                          >
                            Publish
                          </AsyncButton>
                        )}
                        {item.status !== 'DRAFT' && item.status !== 'MODERATED_BLOCKED' && (
                          <AsyncButton
                            type="button"
                            busy={toggling}
                            busyLabel={item.status === 'PAUSED' ? 'Resuming...' : 'Pausing...'}
                            icon={
                              item.status === 'PAUSED' ? (
                                <Play className="h-3 w-3" />
                              ) : (
                                <Pause className="h-3 w-3" />
                              )
                            }
                            onClick={() => void togglePause(item)}
                            className="rounded-lg border border-[#D8D0C2] bg-[#FAF7F2] px-2.5 py-1.5 text-[11px] font-bold text-[#18221D] hover:bg-stone-100"
                          >
                            {item.status === 'PAUSED' ? 'Resume' : 'Pause'}
                          </AsyncButton>
                        )}
                        <Link
                          to={`/listings/${item.id}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#0B5D3B] bg-white px-3 py-1.5 text-[11px] font-bold text-[#0B5D3B] hover:bg-emerald-50"
                        >
                          <Edit3 className="h-3 w-3" /> Edit
                        </Link>
                      </>
                    )}

                    {!item.archivedAt && ended && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setArchiveErr('');
                            setArchiveTarget(item);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-stone-200 px-2.5 py-1.5 text-[11px] font-semibold text-stone-600 hover:bg-stone-100"
                        >
                          <Archive className="h-3 w-3" /> Archive
                        </button>
                        <Link
                          to={`/listings/new?reuseListingId=${item.id}`}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#0B5D3B] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#08452B]"
                        >
                          <RotateCcw className="h-3 w-3" /> Relist
                        </Link>
                      </>
                    )}

                    {item.archivedAt && (
                      <Link
                        to={`/listings/new?reuseListingId=${item.id}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#0B5D3B] px-3 py-1.5 text-[11px] font-bold text-[#0B5D3B] hover:bg-emerald-50"
                      >
                        <RotateCcw className="h-3 w-3" /> Schedule Again
                      </Link>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(archiveTarget)}
        title="Archive this listing?"
        message={
          archiveTarget
            ? `"${archiveTarget.title}" will move to the Archived tab so it stays out of active inventory. Historical orders and financial records remain intact.`
            : ''
        }
        confirmLabel="Archive"
        cancelLabel="Cancel"
        tone="primary"
        busy={archiving}
        error={archiveErr || undefined}
        onConfirm={() => void confirmArchive()}
        onCancel={() => {
          setArchiveErr('');
          setArchiveTarget(null);
        }}
      />
    </div>
  );
}
