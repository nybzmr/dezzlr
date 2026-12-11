import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';
import { SupportedLocale } from '@dezzlr/shared';
import { t } from '../i18n/translations';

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
      <View style={styles.detailBox}>
        <View style={styles.detailLeft}>
          <View style={styles.iconCircle}>
            <Ionicons name="time" size={18} color="#FFFFFF" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.detailKicker}>{t(locale, 'collectPrefix')}</Text>
            <Text style={styles.detailTime}>{formatted}</Text>
          </View>
        </View>
        {closingSoon ? (
          <View style={styles.soonBadge}>
            <Text style={styles.soonText}>{minsRemaining}m left</Text>
          </View>
        ) : null}
      </View>
    );
  }

  return (
    <View style={styles.cardBox}>
      <View style={styles.cardLeft}>
        <Ionicons name="time-outline" size={14} color="#0B5D3B" />
        <Text style={styles.cardTime}>{formatted}</Text>
      </View>
      {closingSoon ? (
        <View style={styles.soonBadge}>
          <Text style={styles.soonText}>{minsRemaining}m left</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  cardBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#DCEADF',
    backgroundColor: '#F2F8F4',
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  cardLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  cardTime: {
    fontSize: 12,
    fontWeight: '800',
    color: '#14432F',
  },
  detailBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#CBE2D2',
    backgroundColor: '#EFF7F1',
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  detailLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  iconCircle: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: '#0B5D3B',
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailKicker: {
    fontSize: 10,
    fontWeight: '800',
    textTransform: 'uppercase',
    color: '#2F6E51',
    letterSpacing: 0.5,
  },
  detailTime: {
    fontSize: 14,
    fontWeight: '900',
    color: '#123828',
    marginTop: 1,
  },
  soonBadge: {
    borderRadius: 999,
    backgroundColor: '#FEF3D6',
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  soonText: {
    fontSize: 10,
    fontWeight: '900',
    color: '#8A5A00',
  },
});
