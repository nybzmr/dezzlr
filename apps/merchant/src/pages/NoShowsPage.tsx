import { useEffect, useState } from 'react';
import { formatInr, formatIstDateTime, formatSettlementOutcomeLabel } from '@dezzlr/shared';
import { apiFetch } from '../lib/api';
import { useMerchantI18n } from '../lib/i18n';

interface MissedPickup {
  orderId: string;
  orderNumber: string;
  locationName: string;
  noShowAt: string;
  settlementOutcome: string | null;
  amounts: { foodSubtotalPaise: number; refundedPaise: number };
  items: Array<{ listingId: string; title: string; quantity: number }>;
}

export function NoShowsPage() {
  const { t } = useMerchantI18n();
  const [orders, setOrders] = useState<MissedPickup[]>([]);
  const [refresh, setRefresh] = useState(0);
  const [state, setState] = useState<'busy' | 'ready' | 'error'>('busy');

  useEffect(() => {
    let active = true;
    setState('busy');
    apiFetch<{ orders: MissedPickup[] }>('/merchant/no-shows')
      .then(result => {
        if (!active) return;
        setOrders(result.orders);
        setState('ready');
      })
      .catch(() => { if (active) setState('error'); });
    return () => { active = false; };
  }, [refresh]);

  return (
    <section className="space-y-4" aria-busy={state === 'busy'}>
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-xl font-extrabold">{t('noShowsTitle')}</h1>
        <button type="button" className="rounded-xl border px-4 py-2 text-sm font-bold disabled:opacity-50"
          disabled={state === 'busy'} onClick={() => setRefresh(n => n + 1)}>{t('refresh')}</button>
      </div>
      <p className="text-sm text-stone-600">{t('noShowsSubtitle')}</p>
      {state === 'error' && <p role="alert">{t('missedLoadError')}</p>}
      {state === 'ready' && !orders.length && <p>{t('noMissedPickups')}</p>}
      {orders.map(order => (
        <article key={order.orderId} className="space-y-2 rounded-2xl border border-stone-200 bg-white p-4 text-sm">
          <h2 className="font-bold">{order.orderNumber} · {order.locationName}</h2>
          <p>{formatIstDateTime(order.noShowAt)} · {formatSettlementOutcomeLabel(order.settlementOutcome)}</p>
          <ul>{order.items.map(item => <li key={item.listingId}>{item.quantity} × {item.title}</li>)}</ul>
          <p>{t('foodPortionLabel')} · {formatInr(order.amounts.foodSubtotalPaise)}</p>
          {order.amounts.refundedPaise > 0 && <p>{t('refundedAmountLabel')} · {formatInr(order.amounts.refundedPaise)}</p>}
        </article>
      ))}
    </section>
  );
}
