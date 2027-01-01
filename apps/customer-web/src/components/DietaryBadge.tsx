import { DietaryType, SupportedLocale } from '@dezzlr/shared';
import { t } from '../lib/translations';

function resolveDietaryType(
  dietaryType?: string | null,
  allergens?: string[],
  dietaryTags?: string[],
): DietaryType {
  if (dietaryType === 'VEG' || dietaryType === 'EGG' || dietaryType === 'NON_VEG') {
    return dietaryType;
  }
  if (dietaryTags?.includes('NON_VEG')) return 'NON_VEG';
  if (dietaryTags?.includes('EGG') || allergens?.includes('EGGS')) return 'EGG';
  return 'VEG';
}

export function DietaryBadge({
  dietaryType,
  allergens,
  dietaryTags,
  locale = 'en',
  compact = false,
  showLabel = true,
}: {
  dietaryType?: string | null;
  allergens?: string[];
  dietaryTags?: string[];
  locale?: SupportedLocale;
  compact?: boolean;
  showLabel?: boolean;
}) {
  const resolved = resolveDietaryType(dietaryType, allergens, dietaryTags);

  const meta =
    resolved === 'EGG'
      ? {
          borderColor: 'border-amber-600',
          pillClass: 'border-amber-300 bg-amber-50 text-amber-950',
          symbolColor: 'text-amber-600',
          label: compact ? t(locale, 'dietEggShort') : t(locale, 'dietEgg'),
          title: t(locale, 'dietEgg'),
          shape: 'triangle' as const,
        }
      : resolved === 'NON_VEG'
        ? {
            borderColor: 'border-red-700',
            pillClass: 'border-red-300 bg-red-50 text-red-900',
            symbolColor: 'text-red-700',
            label: compact ? t(locale, 'dietNonVegShort') : t(locale, 'dietNonVeg'),
            title: t(locale, 'dietNonVeg'),
            shape: 'triangle' as const,
          }
        : {
            borderColor: 'border-emerald-700',
            pillClass: 'border-emerald-300 bg-emerald-50 text-emerald-950',
            symbolColor: 'text-emerald-700',
            label: compact ? t(locale, 'dietVegShort') : t(locale, 'dietVeg'),
            title: t(locale, 'dietVeg'),
            shape: 'dot' as const,
          };

  return (
    <span
      data-dietary-type={resolved}
      title={meta.title}
      className={`inline-flex w-fit max-w-full items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-bold ${meta.pillClass}`}
    >
      <span
        className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[3px] border-[1.5px] bg-white ${meta.borderColor}`}
        aria-hidden="true"
      >
        {meta.shape === 'dot' ? (
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-700" />
        ) : (
          <svg
            viewBox="0 0 10 10"
            className={`h-2 w-2 fill-current ${meta.symbolColor}`}
          >
            <polygon points="5,1.5 9,8.5 1,8.5" />
          </svg>
        )}
      </span>
      {showLabel && <span>{meta.label}</span>}
    </span>
  );
}
