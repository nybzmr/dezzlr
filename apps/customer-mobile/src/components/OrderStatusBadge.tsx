import { StyleSheet, Text, View } from 'react-native';
import { SupportedLocale } from '@dezzlr/shared';
import { t } from '../i18n/translations';

const STATUS_COLORS: Record<string, { bg: string; fg: string }> = {
  RESERVED: { bg: '#fef3c7', fg: '#78350f' },
  FEE_PENDING: { bg: '#fef3c7', fg: '#78350f' },
  PAYMENT_PENDING: { bg: '#fef3c7', fg: '#78350f' },
  CONFIRMED: { bg: '#d1fae5', fg: '#064e3b' },
  COLLECTED: { bg: '#ccfbf1', fg: '#115e59' },
  EXPIRED: { bg: '#e7e5e4', fg: '#44403c' },
  CANCELLED: { bg: '#e7e5e4', fg: '#44403c' },
  MERCHANT_CANCELLED: { bg: '#fee2e2', fg: '#991b1b' },
  FOOD_SAFETY_BLOCKED: { bg: '#fee2e2', fg: '#991b1b' },
  NO_SHOW: { bg: '#ffedd5', fg: '#9a3412' },
  NO_SHOW_FORFEITED: { bg: '#ffe4e6', fg: '#9f1239' },
  REFUND_REQUIRED: { bg: '#e0f2fe', fg: '#075985' },
  REFUNDED: { bg: '#e0f2fe', fg: '#075985' },
};

const KNOWN_STATUSES = new Set([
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

export function getMobileStatusMeta(status: string, locale: SupportedLocale) {
  const label = KNOWN_STATUSES.has(status) ? t(locale, `status_${status}`) : status;
  const palette = STATUS_COLORS[status] ?? { bg: '#f5f5f4', fg: '#292524' };
  return { label, ...palette };
}

export function OrderStatusBadge({
  status,
  locale,
}: {
  status: string;
  locale: SupportedLocale;
}) {
  const meta = getMobileStatusMeta(status, locale);
  return (
    <View style={[styles.pill, { backgroundColor: meta.bg }]}>
      <Text style={[styles.text, { color: meta.fg }]}>{meta.label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  text: {
    fontSize: 11,
    fontWeight: '800',
  },
});
