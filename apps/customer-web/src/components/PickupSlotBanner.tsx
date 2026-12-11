import { Clock } from 'lucide-react';
import { SupportedLocale } from '@dezzlr/shared';
import { t } from '../lib/translations';

export function formatSlotWindow(
  startIso?: string | null,
  endIso?: string | null,
  locale: SupportedLocale = 'en',
): string {
  if (!startIso || !endIso) return '';
  const start = new Date(startIso);
  const end = new Date(endIso);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return '';

  const now = new Date();
  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();

  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);

  const dayLabel = sameDay(start, now)
    ? t(locale, 'todayLabel')
    : sameDay(start, tomorrow)
      ? t(locale, 'tomorrowLabel')
      : start.toLocaleDateString([], { day: 'numeric', month: 'short' });

  const fmtTime = (d: Date) =>
    d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

  return `${dayLabel}, ${fmtTime(start)} – ${fmtTime(end)}`;
}

export function PickupSlotBanner({
  pickupStart,
  pickupEnd,
  locale = 'en',
  variant = 'card',
}: {
  pickupStart?: string | null;
  pickupEnd?: string | null;
  locale?: SupportedLocale;
  variant?: 'card' | 'detail';
}) {
  const formatted = formatSlotWindow(pickupStart, pickupEnd, locale);
  if (!formatted) return null;

  const endMs = pickupEnd ? new Date(pickupEnd).getTime() : 0;
  const minsRemaining = endMs > 0 ? Math.floor((endMs - Date.now()) / 60_000) : null;
  const closingSoon = minsRemaining !== null && minsRemaining > 0 && minsRemaining <= 60;

  if (variant === 'detail') {
    return (
      <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#D8E7DC] bg-[#EBF5EE] px-4 py-3 text-[#0B5D3B]">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0B5D3B] text-white">
            <Clock className="h-5 w-5" />
          </div>
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#2F6E51]">
              {t(locale, 'collectPrefix')}
            </div>
            <div className="text-sm font-extrabold text-[#123828]">{formatted}</div>
          </div>
        </div>
        {closingSoon && (
          <span className="rounded-full bg-[#FEF3D6] px-2.5 py-1 text-[11px] font-extrabold text-[#8A5A00]">
            {minsRemaining}m left
          </span>
        )}
      </div>
    );
  }

  return (
    <div className="flex items-center justify-between gap-2 rounded-xl border border-[#DCEADF] bg-[#F2F8F4] px-2.5 py-1.5 text-xs">
      <span className="inline-flex items-center gap-1.5 font-bold text-[#14432F]">
        <Clock className="h-3.5 w-3.5 shrink-0 text-[#0B5D3B]" />
        <span>{formatted}</span>
      </span>
      {closingSoon && (
        <span className="shrink-0 rounded-full bg-[#FEF3D6] px-2 py-0.5 text-[10px] font-extrabold text-[#8A5A00]">
          {minsRemaining}m left
        </span>
      )}
    </div>
  );
}
