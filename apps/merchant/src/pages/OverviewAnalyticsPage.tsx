import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Banknote,
  CheckCircle2,
  Clock,
  Landmark,
  Package,
  Plus,
  QrCode,
  RefreshCw,
} from 'lucide-react';
import {
  formatInr,
  formatIstTimeRange,
  formatListingCategoryLabel,
  formatListingStatusLabel,
} from '@dezzlr/shared';
import { Link } from 'react-router-dom';
import { apiFetch } from '../lib/api';

interface AnalyticsPayload {
  businessModel: string;
  orders: {
    totalOrders: number;
    collectedOrders: number;
    pendingPickupOrders: number;
    activeReservations: number;
    expiredOrders: number;
    merchantCancelledOrders: number;
    refundedOrders: number;
    noShowPendingOrders?: number;
    noShowForfeitedOrders?: number;
  };
  prepaidSummary?: {
    prepaidSalesPaise: number;
    collectedSalesPaise: number;
    noShowForfeitsPaise: number;
    refundsPaise: number;
    platformFeesPaise: number;
    noShowPendingOrders: number;
    noShowForfeitedOrders: number;
  };
  inventory: {
    totalListings: number;
    activeListings: number;
    lowStockListings?: number;
    endingSoonListings?: number;
    pausedOrDraftListings?: number;
    availableUnits: number;
    reservedUnits: number;
    rescuedUnits: number;
  };
  topListings: Array<{
    id: string;
    productId?: string | null;
    locationId?: string | null;
    locationName?: string | null;
    title: string;
    category: string;
    totalQty: number;
    availableQty: number;
    reservedQty: number;
    collectedQty: number;
    discountedPricePaise: number;
    originalPricePaise?: number;
    status: string;
    pickupStart?: string | null;
    pickupEnd?: string | null;
    bestBefore?: string | null;
  }>;
}

interface MerchantPayoutSummary {
  accountConfigured: boolean;
  accountVerified: boolean;
  totals: {
    pendingHoldPaise: number;
    eligiblePaise: number;
    heldDisputePaise: number;
    inFlightPaise: number;
    paidPaise: number;
  };
}

type PerfFilter = 'ALL' | 'ATTENTION' | 'SELLING_WELL' | 'LOW_STOCK' | 'ENDING_SOON';

function isListingExpired(l: AnalyticsPayload['topListings'][number]): boolean {
  if (l.status === 'EXPIRED' || l.status === 'WITHDRAWN') return true;
  if (!l.pickupEnd) return false;
  const endMs = new Date(l.pickupEnd).getTime();
  return Number.isFinite(endMs) && endMs <= Date.now();
}

function isEndingSoon(l: AnalyticsPayload['topListings'][number]): boolean {
  if (l.status !== 'ACTIVE' || !l.pickupEnd) return false;
  const endMs = new Date(l.pickupEnd).getTime();
  const now = Date.now();
  return Number.isFinite(endMs) && endMs > now && endMs <= now + 60 * 60 * 1000;
}

function isLowStock(l: AnalyticsPayload['topListings'][number]): boolean {
  return l.status === 'ACTIVE' && !isListingExpired(l) && l.availableQty > 0 && l.availableQty <= 2;
}

export function OverviewAnalyticsPage({
  confirmedCount = 0,
  canManageFinance = true,
}: {
  confirmedCount?: number;
  canManageFinance?: boolean;
}) {
  const [data, setData] = useState<AnalyticsPayload | null>(null);
  const [payouts, setPayouts] = useState<MerchantPayoutSummary | null>(null);
  const [payoutsUnavailable, setPayoutsUnavailable] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [perfFilter, setPerfFilter] = useState<PerfFilter>('ALL');

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError('');
    setPayoutsUnavailable(false);
    try {
      const [analyticsRes, payoutsRes] = await Promise.all([
        apiFetch<AnalyticsPayload>('/merchant/analytics'),
        canManageFinance
          ? apiFetch<MerchantPayoutSummary>('/merchant/payouts').catch(() => {
              setPayoutsUnavailable(true);
              return null;
            })
          : Promise.resolve(null),
      ]);
      setData(analyticsRes);
      setPayouts(payoutsRes);
    } catch (e: any) {
      setError(e?.message || 'Unable to load dashboard metrics right now.');
    } finally {
      setLoading(false);
    }
  }, [canManageFinance]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const attentionItems = useMemo(() => {
    if (!data) return [];
    const list: Array<{ label: string; tone: 'amber' | 'red' | 'emerald'; to: string }> = [];
    const lowStock = data.inventory.lowStockListings ?? 0;
    const endingSoon = data.inventory.endingSoonListings ?? 0;
    const pausedOrDraft = data.inventory.pausedOrDraftListings ?? 0;
    const pendingNoShow =
      data.prepaidSummary?.noShowPendingOrders ?? data.orders.noShowPendingOrders ?? 0;

    if (pendingNoShow > 0 && canManageFinance) {
      list.push({
        label: `${pendingNoShow} missed pickup${pendingNoShow === 1 ? '' : 's'} awaiting decision`,
        tone: 'red',
        to: '/no-shows',
      });
    }
    if (lowStock > 0) {
      list.push({
        label: `${lowStock} active listing${lowStock === 1 ? '' : 's'} running low on stock`,
        tone: 'amber',
        to: '/listings',
      });
    }
    if (endingSoon > 0) {
      list.push({
        label: `${endingSoon} pickup window${endingSoon === 1 ? '' : 's'} closing within 1 hour`,
        tone: 'amber',
        to: '/scan',
      });
    }
    if (pausedOrDraft > 0) {
      list.push({
        label: `${pausedOrDraft} paused or draft listing${pausedOrDraft === 1 ? '' : 's'} need review`,
        tone: 'amber',
        to: '/listings',
      });
    }
    if (canManageFinance && payouts && (!payouts.accountConfigured || !payouts.accountVerified)) {
      list.push({
        label: payouts.accountConfigured
          ? 'Payout account pending admin verification'
          : 'Add your UPI or bank account to receive payouts',
        tone: 'amber',
        to: '/payouts',
      });
    }
    return list;
  }, [data, payouts, canManageFinance]);

  const filteredPerformance = useMemo(() => {
    const rows = data?.topListings ?? [];
    if (perfFilter === 'ALL') return rows;
    if (perfFilter === 'LOW_STOCK') return rows.filter((l) => isLowStock(l));
    if (perfFilter === 'ENDING_SOON') return rows.filter((l) => isEndingSoon(l));
    if (perfFilter === 'SELLING_WELL') {
      return rows
        .filter((l) => l.reservedQty + l.collectedQty > 0)
        .sort((a, b) => b.reservedQty + b.collectedQty - (a.reservedQty + a.collectedQty));
    }
    return rows.filter(
      (l) =>
        isLowStock(l) ||
        isEndingSoon(l) ||
        l.status === 'PAUSED' ||
        l.status === 'DRAFT' ||
        l.status === 'MODERATED_BLOCKED',
    );
  }, [data, perfFilter]);

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 animate-pulse rounded-2xl border border-[#E4DDD0] bg-white" />
          ))}
        </div>
        <div className="h-64 animate-pulse rounded-2xl border border-[#E4DDD0] bg-white" />
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="rounded-2xl border border-red-200 bg-white p-6 text-center">
        <AlertCircle className="mx-auto h-7 w-7 text-red-600" />
        <h2 className="mt-2 text-sm font-bold text-[#18221D]">Unable to load dashboard</h2>
        <p className="mt-1 text-xs text-stone-600">{error}</p>
        <button
          type="button"
          onClick={() => void loadDashboard()}
          className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-[#0B5D3B] px-4 py-2 text-xs font-bold text-white hover:bg-[#08452B]"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Retry
        </button>
      </div>
    );
  }

  if (!data) return null;

  const summary = data.prepaidSummary ?? {
    prepaidSalesPaise: 0,
    collectedSalesPaise: 0,
    noShowForfeitsPaise: 0,
    refundsPaise: 0,
    platformFeesPaise: 0,
    noShowPendingOrders: 0,
    noShowForfeitedOrders: 0,
  };
  const liveOrdersAwaiting = Math.max(data.orders.pendingPickupOrders, confirmedCount);
  const attentionCount =
    (data.inventory.lowStockListings ?? 0) +
    (data.inventory.endingSoonListings ?? 0) +
    (data.inventory.pausedOrDraftListings ?? 0);

  return (
    <div className="space-y-6">
      {/* Page Header & Quick Operational Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-[#18221D]">
            Store Operations
          </h1>
          <p className="text-xs text-stone-600">
            Live order queue, active inventory, items needing attention, and payout readiness.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadDashboard()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#D8D0C2] bg-white px-3 py-2 text-xs font-bold text-[#18221D] hover:bg-stone-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            {loading ? 'Refreshing...' : 'Refresh'}
          </button>
          <Link
            to="/scan"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#0B5D3B]/30 bg-white px-3.5 py-2 text-xs font-bold text-[#0B5D3B] hover:bg-emerald-50"
          >
            <QrCode className="h-3.5 w-3.5" />
            Scan Pickup QR ({liveOrdersAwaiting})
          </Link>
          <Link
            to="/listings/new"
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B5D3B] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#08452B]"
          >
            <Plus className="h-3.5 w-3.5" />
            Publish Listing
          </Link>
        </div>
      </div>

      {error && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-900">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void loadDashboard()}
            className="rounded-lg bg-white px-2.5 py-1 font-bold text-red-800 hover:bg-red-100"
          >
            Retry
          </button>
        </div>
      )}

      {/* Primary Operational Metrics */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-[#E4DDD0] bg-white p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-stone-500">
            <span>New & Awaiting Pickup</span>
            <QrCode className="h-4 w-4 text-[#0B5D3B]" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-extrabold text-[#18221D]">
              {liveOrdersAwaiting}
            </span>
            <span className="text-xs font-semibold text-stone-500">
              ready to collect
            </span>
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-stone-600">
            <span>
              <strong className="text-[#0B5D3B]">{data.orders.collectedOrders}</strong> collected
            </span>
            {data.orders.activeReservations > 0 && (
              <span className="text-amber-700">
                {data.orders.activeReservations} checkout hold
              </span>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-[#E4DDD0] bg-white p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-stone-500">
            <span>Active Inventory</span>
            <Package className="h-4 w-4 text-[#0B5D3B]" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-extrabold text-[#18221D]">
              {data.inventory.availableUnits}
            </span>
            <span className="text-xs font-semibold text-stone-500">units available</span>
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-stone-600">
            <span>
              <strong>{data.inventory.activeListings}</strong> live listings
            </span>
            <span>
              <strong>{data.inventory.reservedUnits}</strong> reserved
            </span>
          </div>
        </div>

        <div className="rounded-2xl border border-[#E4DDD0] bg-white p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-stone-500">
            <span>Needs Attention</span>
            <AlertTriangle
              className={`h-4 w-4 ${attentionCount > 0 || summary.noShowPendingOrders > 0 ? 'text-amber-600' : 'text-stone-400'}`}
            />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-extrabold text-[#18221D]">
              {attentionCount + (canManageFinance ? summary.noShowPendingOrders : 0)}
            </span>
            <span className="text-xs font-semibold text-stone-500">open items</span>
          </div>
          <div className="mt-2 text-xs text-stone-600">
            {data.inventory.lowStockListings ?? 0} low stock ·{' '}
            {data.inventory.endingSoonListings ?? 0} ending soon
          </div>
        </div>

        {canManageFinance ? (
          <div className="rounded-2xl border border-[#E4DDD0] bg-white p-4">
            <div className="flex items-center justify-between text-xs font-semibold text-stone-500">
              <span>Payout Status</span>
              <Landmark className="h-4 w-4 text-[#0B5D3B]" />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl font-extrabold text-[#0B5D3B]">
                {payoutsUnavailable ? '—' : formatInr(payouts?.totals.eligiblePaise ?? 0)}
              </span>
              {!payoutsUnavailable && (
                <span className="text-xs font-semibold text-stone-500">eligible</span>
              )}
            </div>
            <div className="mt-2 flex items-center justify-between text-xs text-stone-600">
              <span>
                {payoutsUnavailable ? (
                  <span className="text-amber-700">Payout summary unavailable</span>
                ) : (
                  <>
                    On hold: <strong>{formatInr(payouts?.totals.pendingHoldPaise ?? 0)}</strong>
                  </>
                )}
              </span>
              <Link to="/payouts" className="font-bold text-[#0B5D3B] hover:underline">
                View payouts
              </Link>
            </div>
          </div>
        ) : (
          <div className="rounded-2xl border border-[#E4DDD0] bg-white p-4">
            <div className="flex items-center justify-between text-xs font-semibold text-stone-500">
              <span>Prepaid Food Sales</span>
              <Banknote className="h-4 w-4 text-[#0B5D3B]" />
            </div>
            <div className="mt-2 text-2xl font-extrabold text-[#18221D]">
              {formatInr(summary.prepaidSalesPaise)}
            </div>
            <div className="mt-2 text-xs text-stone-600">
              Collected: <strong>{formatInr(summary.collectedSalesPaise)}</strong> ·{' '}
              {data.orders.refundedOrders} refunded
            </div>
          </div>
        )}
      </div>

      {/* Action Queue Strip */}
      {attentionItems.length > 0 ? (
        <div className="rounded-2xl border border-amber-200 bg-amber-50/80 p-4">
          <div className="text-xs font-extrabold uppercase tracking-wide text-amber-900">
            Action Required Today
          </div>
          <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {attentionItems.map((item) => (
              <Link
                key={item.label}
                to={item.to}
                className="flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-[#18221D] hover:border-[#0B5D3B]"
              >
                <span className="inline-flex items-center gap-2">
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      item.tone === 'red' ? 'bg-red-600' : 'bg-amber-500'
                    }`}
                  />
                  {item.label}
                </span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0 text-stone-400" />
              </Link>
            ))}
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-950">
          <span className="inline-flex items-center gap-2 font-semibold">
            <CheckCircle2 className="h-4 w-4 text-[#0B5D3B]" />
            No urgent issues right now. Prepaid sales total{' '}
            <strong>{formatInr(summary.prepaidSalesPaise)}</strong> ({data.orders.collectedOrders} collected orders).
          </span>
          {canManageFinance && (
            <Link to="/payouts" className="font-bold text-[#0B5D3B] hover:underline">
              Payout ledger
            </Link>
          )}
        </div>
      )}

      {/* Actionable Listings Performance */}
      <div className="rounded-2xl border border-[#E4DDD0] bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-extrabold text-[#18221D]">
              Listings Performance
            </h2>
            <p className="text-xs text-stone-500">
              Track stock levels, active pickup windows, and units reserved or collected.
            </p>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['ALL', 'All recent'],
                ['ATTENTION', 'Requires attention'],
                ['SELLING_WELL', 'Selling well'],
                ['LOW_STOCK', 'Low stock'],
                ['ENDING_SOON', 'Ending soon'],
              ] as Array<[PerfFilter, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setPerfFilter(key)}
                className={`rounded-full px-3 py-1.5 text-xs font-bold transition ${
                  perfFilter === key
                    ? 'bg-[#0B5D3B] text-white'
                    : 'bg-[#F6F1E7] text-stone-700 hover:bg-[#EAE2D3]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {filteredPerformance.length === 0 ? (
          <div className="mt-6 rounded-2xl border border-dashed border-[#D8D0C2] bg-[#FAF7F2] p-8 text-center">
            <p className="text-sm font-bold text-[#18221D]">
              {data.topListings.length === 0
                ? 'No listings published yet'
                : 'No listings match this filter'}
            </p>
            <p className="mt-1 text-xs text-stone-500">
              {data.topListings.length === 0
                ? 'Create your first surplus offer to start accepting prepaid reservations.'
                : 'Try switching back to All recent or publish a new listing.'}
            </p>
            {data.topListings.length === 0 && (
              <Link
                to="/listings/new"
                className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-[#0B5D3B] px-4 py-2 text-xs font-bold text-white hover:bg-[#08452B]"
              >
                <Plus className="h-3.5 w-3.5" /> Create First Listing
              </Link>
            )}
          </div>
        ) : (
          <div className="mt-4 divide-y divide-stone-100">
            {filteredPerformance.map((l) => {
              const expired = isListingExpired(l);
              const lowStock = isLowStock(l);
              const endingSoon = isEndingSoon(l);
              const committed = l.reservedQty + l.collectedQty;
              const sellThrough =
                l.totalQty > 0 ? Math.min(100, Math.round((committed / l.totalQty) * 100)) : 0;

              return (
                <div
                  key={l.id}
                  className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        to={`/listings/${l.id}`}
                        className="truncate text-sm font-bold text-[#18221D] hover:text-[#0B5D3B] hover:underline"
                      >
                        {l.title}
                      </Link>
                      <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[11px] font-semibold text-stone-700">
                        {l.status === 'WITHDRAWN'
                          ? 'Withdrawn'
                          : expired
                            ? 'Slot ended'
                            : formatListingStatusLabel(l.status)}
                      </span>
                      {lowStock && (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900">
                          Low stock ({l.availableQty} left)
                        </span>
                      )}
                      {endingSoon && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-bold text-red-700">
                          <Clock className="h-3 w-3" /> Closing soon
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-stone-500">
                      {l.locationName && <span>{l.locationName}</span>}
                      <span>{formatListingCategoryLabel(l.category)}</span>
                      <span className="font-semibold text-[#0B5D3B]">
                        {formatInr(l.discountedPricePaise)}
                      </span>
                      {l.pickupStart && l.pickupEnd && (
                        <span>{formatIstTimeRange(l.pickupStart, l.pickupEnd)}</span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-5 sm:justify-end">
                    <div className="w-36 text-right">
                      <div className="text-xs font-bold text-[#18221D]">
                        {l.availableQty} avail · {l.reservedQty} res · {l.collectedQty} coll
                      </div>
                      <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-stone-200">
                        <div
                          className="h-full rounded-full bg-[#0B5D3B]"
                          style={{ width: `${sellThrough}%` }}
                        />
                      </div>
                    </div>

                    <Link
                      to={expired ? `/listings/new?reuseListingId=${l.id}` : `/listings/${l.id}`}
                      className="rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-1.5 text-xs font-bold text-[#18221D] hover:border-[#0B5D3B] hover:text-[#0B5D3B]"
                    >
                      {expired ? 'Relist' : 'Manage'}
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
