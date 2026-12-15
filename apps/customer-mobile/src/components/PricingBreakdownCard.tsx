import { StyleSheet, Text, View } from 'react-native';
import { formatInr, SupportedLocale } from '@dezzlr/shared';
import { t } from '../i18n/translations';

export type PricingBreakdownMode = 'due' | 'paid' | 'refunded' | 'summary';

export function PricingBreakdownCard({
  foodSubtotalPaise,
  platformFeePaise,
  platformFeeTaxPaise = 0,
  totalPayablePaise,
  locale,
  mode = 'due',
  title,
  footerNote,
}: {
  foodSubtotalPaise: number;
  platformFeePaise: number;
  platformFeeTaxPaise?: number;
  totalPayablePaise: number;
  locale: SupportedLocale;
  mode?: PricingBreakdownMode;
  title?: string;
  footerNote?: string;
}) {
  const totalLabelKey =
    mode === 'paid'
      ? 'totalPaid'
      : mode === 'refunded'
        ? 'amountPaid'
        : mode === 'summary'
          ? 'orderTotal'
          : 'totalToPayNow';

  return (
    <View style={styles.card}>
      {title ? <Text style={styles.heading}>{title}</Text> : null}
      <View style={styles.row}>
        <Text style={styles.label}>{t(locale, 'foodPrice')}</Text>
        <Text style={styles.val}>{formatInr(foodSubtotalPaise)}</Text>
      </View>
      <View style={styles.row}>
        <Text style={styles.label}>{t(locale, 'platformFee')}</Text>
        <Text style={styles.val}>{formatInr(platformFeePaise)}</Text>
      </View>
      {platformFeeTaxPaise > 0 ? (
        <View style={styles.row}>
          <Text style={styles.label}>{t(locale, 'platformFeeTax')}</Text>
          <Text style={styles.val}>{formatInr(platformFeeTaxPaise)}</Text>
        </View>
      ) : null}
      <View style={styles.divider} />
      <View style={styles.row}>
        <Text style={styles.totalLabel}>{t(locale, totalLabelKey)}</Text>
        <Text style={styles.totalVal}>{formatInr(totalPayablePaise)}</Text>
      </View>
      {footerNote ? <Text style={styles.footer}>{footerNote}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#ecfdf5',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: '#a7f3d0',
    gap: 6,
  },
  heading: { fontSize: 14, fontWeight: '800', color: '#064e3b', marginBottom: 2 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  label: { fontSize: 13, color: '#292524' },
  val: { fontSize: 13, fontWeight: '700', color: '#1c1917' },
  divider: { height: 1, backgroundColor: '#a7f3d0', marginVertical: 4 },
  totalLabel: { fontSize: 15, fontWeight: '800', color: '#064e3b' },
  totalVal: { fontSize: 16, fontWeight: '900', color: '#064e3b' },
  footer: { fontSize: 11, color: '#047857', fontWeight: '600', marginTop: 2 },
});
