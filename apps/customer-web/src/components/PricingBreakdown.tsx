import { formatInr, SupportedLocale } from '@dezzlr/shared';
import { t } from '../lib/translations';

export type PricingBreakdownMode = 'due' | 'paid' | 'refunded' | 'summary';

export interface PricingBreakdownProps {
  foodSubtotalPaise: number;
  platformFeePaise: number;
  platformFeeTaxPaise?: number;
  totalPayablePaise: number;
  locale?: SupportedLocale;
  mode?: PricingBreakdownMode;
  className?: string;
}

export function PricingBreakdown({
  foodSubtotalPaise,
  platformFeePaise,
  platformFeeTaxPaise = 0,
  totalPayablePaise,
  locale = 'en',
  mode = 'due',
  className = '',
}: PricingBreakdownProps) {
  const totalLabelKey =
    mode === 'paid'
      ? 'totalPaid'
      : mode === 'refunded'
        ? 'amountPaid'
        : mode === 'summary'
          ? 'orderTotal'
          : 'totalToPayNow';

  return (
    <div
      className={`space-y-1 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-stone-800 ${className}`}
    >
      <div className="flex justify-between">
        <span>{t(locale, 'foodPrice')}</span>
        <strong>{formatInr(foodSubtotalPaise)}</strong>
      </div>
      <div className="flex justify-between">
        <span>{t(locale, 'platformFee')}</span>
        <strong>{formatInr(platformFeePaise)}</strong>
      </div>
      {platformFeeTaxPaise > 0 && (
        <div className="flex justify-between">
          <span>{t(locale, 'platformFeeTax')}</span>
          <strong>{formatInr(platformFeeTaxPaise)}</strong>
        </div>
      )}
      <div className="flex justify-between border-t border-emerald-200 pt-1.5 text-sm font-extrabold text-emerald-950">
        <span>{t(locale, totalLabelKey)}</span>
        <span>{formatInr(totalPayablePaise)}</span>
      </div>
    </div>
  );
}
