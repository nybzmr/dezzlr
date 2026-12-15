import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Archive,
  Clock,
  Edit3,
  Package,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
} from 'lucide-react';
import {
  formatInr,
  formatIstDate,
  formatIstTimeRange,
  formatListingCategoryLabel,
  formatListingStatusLabel,
} from '@dezzlr/shared';
import { ConfirmDialog } from '@dezzlr/shared-ui';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  apiFetch,
  MerchantListingItem,
  MerchantLocationItem,
  MerchantProductItem,
} from '../lib/api';

type InventoryTab = 'ACTIVE_UPCOMING' | 'EXPIRED' | 'ARCHIVED' | 'PRODUCTS';
type SortOption = 'pickup_soonest' | 'updated_desc' | 'created_desc' | 'price_asc' | 'price_desc';

function isListingExpired(item: MerchantListingItem): boolean {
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
}: {
  locations: Pick<MerchantLocationItem, 'id' | 'name'>[];
  verificationStatus?: string;
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const [listings, setListings] = useState<MerchantListingItem[]>([]);
  const [products, setProducts] = useState<MerchantProductItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    const flash = (location.state as { flash?: string } | null)?.flash;
    if (flash) {
      setNotice(flash);
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [location.state, location.pathname, navigate]);

  const [tab, setTab] = useState<InventoryTab>('ACTIVE_UPCOMING');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<SortOption>('pickup_soonest');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [locationFilter, setLocationFilter] = useState<string>('ALL');
  const [hideExpiredInSearch, setHideExpiredInSearch] = useState(true);

  const [archiveTarget, setArchiveTarget] = useState<MerchantListingItem | null>(null);
  const [archiving, setArchiving] = useState(false);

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
    let expired = 0;
    let archived = 0;
    for (const l of listings) {
      if (l.archivedAt) {
        archived += 1;
      } else if (isListingExpired(l)) {
        expired += 1;
      } else {
        activeUpcoming += 1;
      }
    }
    return { activeUpcoming, expired, archived, products: products.length };
  }, [listings, products]);

  const filteredListings = useMemo(() => {
    const q = search.trim().toLowerCase();
    const rows = listings.filter((l) => {
      const archived = Boolean(l.archivedAt);
      const expired = isListingExpired(l);

      if (tab === 'ARCHIVED') {
        if (!archived) return false;
      } else if (tab === 'EXPIRED') {
        if (archived || !expired) return false;
      } else if (tab === 'ACTIVE_UPCOMING') {
        if (archived) return false;
        if (hideExpiredInSearch && expired) return false;
      }

      if (locationFilter !== 'ALL' && l.locationId !== locationFilter) return false;
      if (statusFilter !== 'ALL' && l.status !== statusFilter) return false;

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
  }, [listings, tab, hideExpiredInSearch, locationFilter, statusFilter, search, sortBy]);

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
    setError('');
    setNotice('');
    try {
      const endpoint =
        item.status === 'PAUSED'
          ? `/merchant/listings/${item.id}/resume`
          : `/merchant/listings/${item.id}/pause`;
      await apiFetch(endpoint, { method: 'POST' });
      setNotice(
        item.status === 'PAUSED'
          ? `"${item.title}" is now live.`
          : `"${item.title}" has been paused.`,
      );
      await loadData();
    } catch (e: any) {
      setError(e?.message || 'Unable to update listing status.');
    }
  };

  const confirmArchive = async () => {
    if (!archiveTarget) return;
    setArchiving(true);
    setError('');
    setNotice('');
    try {
      await apiFetch(`/merchant/listings/${archiveTarget.id}/archive`, {
        method: 'POST',
      });
      setNotice(`"${archiveTarget.title}" moved to Archived. Past orders remain intact.`);
      setArchiveTarget(null);
      await loadData();
    } catch (e: any) {
      setError(e?.message || 'Could not archive this listing.');
    } finally {
      setArchiving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-[#18221D]">
            Listings & Inventory
          </h1>
          <p className="text-xs text-stone-600">
            Manage live surplus offers, reuse saved products, or bring expired items live again for a new pickup slot.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#D8D0C2] bg-white px-3 py-2 text-xs font-bold text-[#18221D] hover:bg-stone-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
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
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-900">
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
              ['ACTIVE_UPCOMING', `Active & Upcoming (${counts.activeUpcoming})`],
              ['EXPIRED', `Expired (${counts.expired})`],
              ['ARCHIVED', `Archived (${counts.archived})`],
              ['PRODUCTS', `Saved Products (${counts.products})`],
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

        {tab === 'ACTIVE_UPCOMING' && counts.expired > 0 && (
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-stone-600">
            <input
              type="checkbox"
              checked={hideExpiredInSearch}
              onChange={(e) => setHideExpiredInSearch(e.target.checked)}
              className="h-3.5 w-3.5 accent-[#0B5D3B]"
            />
            Hide expired listings
          </label>
        )}
      </div>

      {/* Search, Sort & Filters */}
      <div className="grid grid-cols-1 gap-2.5 rounded-2xl border border-[#E4DDD0] bg-white p-3.5 md:grid-cols-12">
        <div className="relative md:col-span-5">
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
          <>
            <select
              aria-label="Sort listings"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              className="rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 text-xs font-semibold text-[#18221D] md:col-span-3"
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
              className="rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 text-xs font-semibold text-[#18221D] md:col-span-2"
            >
              <option value="ALL">All statuses</option>
              <option value="ACTIVE">Live</option>
              <option value="PAUSED">Paused</option>
              <option value="SOLD_OUT">Sold out</option>
              <option value="DRAFT">Draft</option>
              <option value="EXPIRED">Expired</option>
              <option value="WITHDRAWN">Withdrawn</option>
            </select>

            <select
              aria-label="Filter by location"
              value={locationFilter}
              onChange={(e) => setLocationFilter(e.target.value)}
              className="rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 text-xs font-semibold text-[#18221D] md:col-span-2"
            >
              <option value="ALL">All locations</option>
              {locations.map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {loc.name}
                </option>
              ))}
            </select>
          </>
        )}
      </div>

      {/* Loading Skeleton */}
      {loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-44 animate-pulse rounded-2xl border border-[#E4DDD0] bg-white" />
          ))}
        </div>
      ) : tab === 'PRODUCTS' ? (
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
              : tab === 'EXPIRED'
                ? 'No expired listings waiting for cleanup'
                : 'No archived listings yet'}
          </h2>
          <p className="mt-1 text-xs text-stone-500">
            {tab === 'ACTIVE_UPCOMING'
              ? 'Publish a new surplus item or select a saved product for tonight’s pickup slot.'
              : tab === 'EXPIRED'
                ? 'Expired listings appear here so your main inventory stays focused.'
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
            const expired = isListingExpired(item);
            const displayStatus =
              expired && item.status === 'ACTIVE' ? 'EXPIRED' : item.status;
            const statusTone =
              displayStatus === 'ACTIVE'
                ? 'bg-emerald-50 text-[#0B5D3B] border-emerald-200'
                : displayStatus === 'PAUSED'
                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                  : 'bg-stone-100 text-stone-600 border-stone-200';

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
                        {formatListingStatusLabel(displayStatus)}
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
                    {!item.archivedAt && !expired && (
                      <>
                        {item.status !== 'DRAFT' && item.status !== 'MODERATED_BLOCKED' && (
                          <button
                            type="button"
                            onClick={() => void togglePause(item)}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#D8D0C2] bg-[#FAF7F2] px-2.5 py-1.5 text-[11px] font-bold text-[#18221D] hover:bg-stone-100"
                          >
                            {item.status === 'PAUSED' ? (
                              <>
                                <Play className="h-3 w-3" /> Resume
                              </>
                            ) : (
                              <>
                                <Pause className="h-3 w-3" /> Pause
                              </>
                            )}
                          </button>
                        )}
                        <Link
                          to={`/listings/${item.id}`}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#0B5D3B] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#08452B]"
                        >
                          <Edit3 className="h-3 w-3" /> Edit
                        </Link>
                      </>
                    )}

                    {!item.archivedAt && expired && (
                      <>
                        <button
                          type="button"
                          onClick={() => setArchiveTarget(item)}
                          className="inline-flex items-center gap-1 rounded-lg border border-stone-200 px-2.5 py-1.5 text-[11px] font-semibold text-stone-600 hover:bg-stone-100"
                        >
                          <Archive className="h-3 w-3" /> Archive
                        </button>
                        <Link
                          to={`/listings/new?reuseListingId=${item.id}`}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#0B5D3B] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#08452B]"
                        >
                          <RotateCcw className="h-3 w-3" /> Republish
                        </Link>
                      </>
                    )}

                    {item.archivedAt && (
                      <Link
                        to={`/listings/new?reuseListingId=${item.id}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#0B5D3B] px-3 py-1.5 text-[11px] font-bold text-[#0B5D3B] hover:bg-emerald-50"
                      >
                        <RotateCcw className="h-3 w-3" /> Bring Live Again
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
        onConfirm={() => void confirmArchive()}
        onCancel={() => setArchiveTarget(null)}
      />
    </div>
  );
}
