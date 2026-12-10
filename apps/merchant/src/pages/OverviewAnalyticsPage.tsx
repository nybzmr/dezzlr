import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  Leaf,
  Package,
  Receipt,
  RotateCcw,
} from 'lucide-react';
import { formatInr } from '@dezzlr/shared';
import { apiFetch } from '../lib/api';
import { useMerchantI18n } from '../lib/i18n';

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
    availableUnits: number;
    reservedUnits: number;
    rescuedUnits: number;
    estimatedFoodSavedKg: number;
    estimatedCo2AvoidedKg: number;
  };
  topListings: Array<{
    id: string;
    title: string;
    category: string;
    totalQty: number;
    availableQty: number;
    reservedQty: number;
    collectedQty: number;
    discountedPricePaise: number;
    status: string;
  }>;
}

export function OverviewAnalyticsPage() {
  const { t } = useMerchantI18n();
  const [data, setData] = useState<AnalyticsPayload | null>(null);

  useEffect(() => {
    apiFetch<AnalyticsPayload>('/merchant/analytics')
      .then(setData)
      .catch(() => null);
  }, []);

  if (!data) {
    return <div className="h-48 animate-pulse rounded-2xl bg-white" />;
  }

  const summary = data.prepaidSummary ?? {
    prepaidSalesPaise: 0,
    collectedSalesPaise: 0,
    noShowForfeitsPaise: 0,
    refundsPaise: 0,
    platformFeesPaise: 0,
    noShowPendingOrders: 0,
    noShowForfeitedOrders: 0,
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-stone-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-stone-500">
            <span>{t('prepaidSalesTitle')}</span>
            <Banknote className="h-4 w-4 text-emerald-700" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-stone-900">
            {formatInr(summary.prepaidSalesPaise)}
          </div>
          <div className="mt-1 text-xs text-stone-600">
            {t('collectedSubLabel')}:{' '}
            <strong>{formatInr(summary.collectedSalesPaise)}</strong>
          </div>
          <div className="mt-1 text-[11px] font-medium text-emerald-800">
            {data.orders.collectedOrders} {t('collectedSubLabel').toLowerCase()} ·{' '}
            {data.orders.pendingPickupOrders} {t('awaitingPickupSubLabel').toLowerCase()}
          </div>
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-stone-500">
            <span>{t('noShowForfeitsTitle')}</span>
            <AlertTriangle className="h-4 w-4 text-amber-600" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-stone-900">
            {formatInr(summary.noShowForfeitsPaise)}
          </div>
          <div className="mt-1 text-xs font-semibold text-amber-800">
            {summary.noShowForfeitedOrders} {t('forfeitedOrdersSubLabel')}
          </div>
          <div className="mt-1 text-[11px] text-stone-500">
            {summary.noShowPendingOrders} {t('pendingDecisionSubLabel')}
          </div>
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-stone-500">
            <span>{t('refundsTitle')}</span>
            <RotateCcw className="h-4 w-4 text-sky-700" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-stone-900">
            {formatInr(summary.refundsPaise)}
          </div>
          <div className="mt-1 text-xs text-stone-600">
            {data.orders.refundedOrders} {t('refundedOrdersSubLabel')}
          </div>
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-stone-500">
            <span>{t('platformFeesTitle')}</span>
            <Receipt className="h-4 w-4 text-stone-600" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-stone-900">
            {formatInr(summary.platformFeesPaise)}
          </div>
          <div className="mt-1 text-xs text-stone-500">
            {t('platformFeesNote')}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="rounded-2xl border border-stone-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-stone-500">
            <span>{t('liveInventoryTitle')}</span>
            <Package className="h-4 w-4 text-sky-700" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-stone-900">
            {data.inventory.availableUnits} {t('availableSubLabel')}
          </div>
          <div className="mt-1 text-xs text-stone-500">
            {data.inventory.activeListings} {t('activeListingsSubLabel')} ·{' '}
            {data.inventory.reservedUnits} {t('heldSubLabel')}
          </div>
        </div>

        <div className="rounded-2xl border border-emerald-200 bg-emerald-950 p-4 text-white">
          <div className="flex items-center justify-between text-xs font-semibold text-emerald-200">
            <span>{t('sustainabilityTitle')}</span>
            <Leaf className="h-4 w-4 text-amber-300" />
          </div>
          <div className="mt-2 text-2xl font-extrabold">
            {data.inventory.estimatedFoodSavedKg} {t('kgSavedLabel')}
          </div>
          <div className="mt-1 text-xs text-emerald-200">
            {data.inventory.estimatedCo2AvoidedKg} {t('co2AvoidedLabel')} (
            {data.inventory.rescuedUnits} {t('unitsLabel')})
          </div>
        </div>
      </div>

      <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-950">
        {t('prepayModelBanner')}
      </div>

      <div className="rounded-2xl border border-stone-200 bg-white p-5">
        <h2 className="text-base font-extrabold text-stone-900">
          {t('listingsPerformanceTitle')}
        </h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-stone-200 text-stone-500">
              <tr>
                <th className="py-2 pr-3">{t('colProduct')}</th>
                <th className="py-2 pr-3">{t('colCategory')}</th>
                <th className="py-2 pr-3">{t('colFoodPriceShort')}</th>
                <th className="py-2 pr-3">{t('colAvailResColl')}</th>
                <th className="py-2">{t('colStatus')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {data.topListings.map((l) => (
                <tr key={l.id}>
                  <td className="py-2.5 pr-3 font-semibold text-stone-900">
                    {l.title}
                  </td>
                  <td className="py-2.5 pr-3">{l.category}</td>
                  <td className="py-2.5 pr-3 font-semibold text-emerald-800">
                    {formatInr(l.discountedPricePaise)}
                  </td>
                  <td className="py-2.5 pr-3 font-mono">
                    {l.availableQty} / {l.reservedQty} / {l.collectedQty} (
                    {l.totalQty})
                  </td>
                  <td className="py-2.5">
                    <span className="rounded-full bg-stone-100 px-2 py-0.5 font-semibold">
                      {l.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
