import { useEffect, useState } from 'react';
import { Banknote, Leaf, Package, Receipt } from 'lucide-react';
import { formatInr } from '@dezzlr/shared';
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
  };
  directFoodCollection: {
    merchantReportedCollectedPaise: number;
    upiConfirmedPaise: number;
    cashConfirmedPaise: number;
    cardOtherConfirmedPaise: number;
    reservedFoodBasketValuePaise: number;
    disclaimer: string;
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
  const [data, setData] = useState<AnalyticsPayload | null>(null);

  useEffect(() => {
    apiFetch<AnalyticsPayload>('/merchant/analytics').then(setData).catch(() => null);
  }, []);

  if (!data) {
    return <div className="h-48 animate-pulse rounded-2xl bg-white" />;
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-stone-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-stone-500">
            <span>Direct Food Collected</span>
            <Banknote className="h-4 w-4 text-emerald-700" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-stone-900">
            {formatInr(data.directFoodCollection.merchantReportedCollectedPaise)}
          </div>
          <div className="mt-1 text-xs text-stone-500">
            UPI {formatInr(data.directFoodCollection.upiConfirmedPaise)} · Cash{' '}
            {formatInr(data.directFoodCollection.cashConfirmedPaise)}
          </div>
          <div className="mt-1 text-[11px] font-medium text-emerald-800">
            Reserved food basket: {formatInr(data.directFoodCollection.reservedFoodBasketValuePaise)}
          </div>
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-stone-500">
            <span>Reservations & Pickups</span>
            <Receipt className="h-4 w-4 text-amber-600" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-stone-900">
            {data.orders.collectedOrders} collected
          </div>
          <div className="mt-1 text-xs font-semibold text-emerald-800">
            {data.orders.pendingPickupOrders} awaiting pickup ·{' '}
            {data.orders.activeReservations} fee pending
          </div>
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-stone-500">
            <span>Live Inventory</span>
            <Package className="h-4 w-4 text-sky-700" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-stone-900">
            {data.inventory.availableUnits} available
          </div>
          <div className="mt-1 text-xs text-stone-500">
            {data.inventory.activeListings} active listings ·{' '}
            {data.inventory.reservedUnits} held
          </div>
        </div>

        <div className="rounded-2xl border border-emerald-200 bg-emerald-950 p-4 text-white">
          <div className="flex items-center justify-between text-xs font-semibold text-emerald-200">
            <span>Sustainability Impact</span>
            <Leaf className="h-4 w-4 text-amber-300" />
          </div>
          <div className="mt-2 text-2xl font-extrabold">
            {data.inventory.estimatedFoodSavedKg} kg saved
          </div>
          <div className="mt-1 text-xs text-emerald-200">
            {data.inventory.estimatedCo2AvoidedKg} kg CO₂e avoided ({data.inventory.rescuedUnits} units)
          </div>
        </div>
      </div>

      <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-950">
        <strong>Direct Payment Model:</strong> {data.directFoodCollection.disclaimer}
      </div>

      <div className="rounded-2xl border border-stone-200 bg-white p-5">
        <h2 className="text-base font-extrabold text-stone-900">
          Listings Performance
        </h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-stone-200 text-stone-500">
              <tr>
                <th className="py-2 pr-3">Product</th>
                <th className="py-2 pr-3">Category</th>
                <th className="py-2 pr-3">Food Price (At Store)</th>
                <th className="py-2 pr-3">Avail / Res / Coll</th>
                <th className="py-2">Status</th>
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
                    {l.availableQty} / {l.reservedQty} / {l.collectedQty} (of{' '}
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
