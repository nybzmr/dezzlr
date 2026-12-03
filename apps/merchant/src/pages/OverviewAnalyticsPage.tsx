import { useEffect, useState } from 'react';
import { Leaf, Package, Receipt, TrendingUp } from 'lucide-react';
import { formatInr } from '@dezzlr/shared';
import { apiFetch } from '../lib/api';

interface AnalyticsPayload {
  orders: {
    totalOrders: number;
    collectedOrders: number;
    pendingPickupOrders: number;
    activeReservations: number;
    expiredOrders: number;
    refundedOrders: number;
  };
  financials: {
    grossRevenuePaise: number;
    commissionPaise: number;
    netPayoutPaise: number;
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
            <span>Net Merchant Payout</span>
            <TrendingUp className="h-4 w-4 text-emerald-700" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-stone-900">
            {formatInr(data.financials.netPayoutPaise)}
          </div>
          <div className="mt-1 text-xs text-stone-500">
            Gross: {formatInr(data.financials.grossRevenuePaise)}
          </div>
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-stone-500">
            <span>Orders & Pickups</span>
            <Receipt className="h-4 w-4 text-amber-600" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-stone-900">
            {data.orders.collectedOrders} collected
          </div>
          <div className="mt-1 text-xs text-emerald-800 font-semibold">
            {data.orders.pendingPickupOrders} awaiting pickup ·{' '}
            {data.orders.activeReservations} reserved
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
                <th className="py-2 pr-3">Price</th>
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
