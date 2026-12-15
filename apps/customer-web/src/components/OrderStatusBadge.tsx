import { SupportedLocale } from '@dezzlr/shared';
import { t, TranslationKey } from '../lib/translations';

export interface OrderStatusMeta {
  status: string;
  label: string;
  badgeClass: string;
}

const STATUS_STYLE_MAP: Record<string, string> = {
  RESERVED: 'bg-amber-100 text-amber-900',
  FEE_PENDING: 'bg-amber-100 text-amber-900',
  PAYMENT_PENDING: 'bg-amber-100 text-amber-900',
  CONFIRMED: 'bg-emerald-100 text-emerald-900',
  COLLECTED: 'bg-teal-100 text-teal-900',
  EXPIRED: 'bg-stone-200 text-stone-700',
  CANCELLED: 'bg-stone-200 text-stone-700',
  MERCHANT_CANCELLED: 'bg-red-100 text-red-800',
  FOOD_SAFETY_BLOCKED: 'bg-red-100 text-red-800',
  NO_SHOW: 'bg-orange-100 text-orange-900',
  NO_SHOW_FORFEITED: 'bg-rose-100 text-rose-900',
  REFUND_REQUIRED: 'bg-sky-100 text-sky-900',
  REFUNDED: 'bg-sky-100 text-sky-900',
};

const KNOWN_STATUS_KEYS = new Set<string>([
  'RESERVED',
  'FEE_PENDING',
  'PAYMENT_PENDING',
  'CONFIRMED',
  'COLLECTED',
  'EXPIRED',
  'CANCELLED',
  'MERCHANT_CANCELLED',
  'FOOD_SAFETY_BLOCKED',
  'NO_SHOW',
  'NO_SHOW_FORFEITED',
  'REFUND_REQUIRED',
  'REFUNDED',
]);

export function getOrderStatusMeta(
  status: string,
  locale: SupportedLocale = 'en',
): OrderStatusMeta {
  const label = KNOWN_STATUS_KEYS.has(status)
    ? t(locale, `status_${status}` as TranslationKey)
    : status;
  const badgeClass = STATUS_STYLE_MAP[status] ?? 'bg-stone-100 text-stone-800';
  return { status, label, badgeClass };
}

export function OrderStatusBadge({
  status,
  refundBadge,
  locale = 'en',
}: {
  status: string;
  refundBadge?: 'Refunded' | 'Refunding' | null;
  locale?: SupportedLocale;
}) {
  const meta = getOrderStatusMeta(status, locale);
  const showRefundTag =
    refundBadge &&
    status !== 'REFUNDED' &&
    status !== 'REFUND_REQUIRED';
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <span
        data-status={status}
        className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold ${meta.badgeClass}`}
      >
        {meta.label}
      </span>
      {showRefundTag && (
        <span className="inline-flex items-center rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-[#0B5D3B]">
          {refundBadge}
        </span>
      )}
    </span>
  );
}
