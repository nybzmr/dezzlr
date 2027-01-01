import { StyleSheet, Text, View } from 'react-native';
import Svg, { Polygon } from 'react-native-svg';
import { DietaryType, SupportedLocale } from '@dezzlr/shared';
import { t } from '../i18n/translations';

function resolveMobileDietaryType(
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
  const resolved = resolveMobileDietaryType(dietaryType, allergens, dietaryTags);

  const meta =
    resolved === 'EGG'
      ? {
          border: '#D97706',
          bg: '#FEF3D6',
          fg: '#78350F',
          stroke: '#D97706',
          label: compact ? t(locale, 'dietEggShort') : t(locale, 'dietEgg'),
        }
      : resolved === 'NON_VEG'
        ? {
            border: '#B91C1C',
            bg: '#FEE2E2',
            fg: '#7F1D1D',
            stroke: '#B91C1C',
            label: compact ? t(locale, 'dietNonVegShort') : t(locale, 'dietNonVeg'),
          }
        : {
            border: '#0B5D3B',
            bg: '#E3F2EA',
            fg: '#0B5D3B',
            stroke: '#0B5D3B',
            label: compact ? t(locale, 'dietVegShort') : t(locale, 'dietVeg'),
          };

  return (
    <View accessible accessibilityLabel={meta.label} style={[styles.pill, { backgroundColor: meta.bg, borderColor: meta.border + '40' }]}>
      <View style={[styles.markBox, { borderColor: meta.border }]}>
        {resolved === 'VEG' ? (
          <View style={[styles.dot, { backgroundColor: meta.stroke }]} />
        ) : (
          <Svg width={8} height={8} viewBox="0 0 10 10">
            <Polygon points="5,1.5 9,8.5 1,8.5" fill={meta.stroke} />
          </Svg>
        )}
      </View>
      {showLabel ? <Text style={[styles.label, { color: meta.fg }]}>{meta.label}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    alignSelf: 'flex-start',
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  markBox: {
    width: 13,
    height: 13,
    borderRadius: 3,
    borderWidth: 1.5,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 99,
  },
  label: {
    flexShrink: 1,
    fontSize: 11,
    fontWeight: '800',
  },
});
