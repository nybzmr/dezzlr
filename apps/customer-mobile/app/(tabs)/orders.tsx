import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatInr } from '@dezzlr/shared';
import { OrderStatusBadge } from '../../src/components/OrderStatusBadge';
import { useMobile } from '../../src/context/MobileContext';
import { t } from '../../src/i18n/translations';
import { mobileFetch } from '../../src/lib/api';

interface ReservationSummary {
  id: string;
  orderNumber: string;
  businessName: string;
  locationName: string;
  status: string;
  foodSubtotalPaise: number;
  platformFeePaise?: number;
  platformFeeTaxPaise?: number;
  totalPayablePaise?: number;
  reservationFeePaise?: number;
  reservationFeeTaxPaise?: number;
  amountCollectedByDezzlrPaise: number;
  pickupCode: string | null;
  dezzlrReceiptNumber: string | null;
  createdAt: string;
}

export default function OrdersScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { session, locale } = useMobile();

  const { data, isLoading, refetch, isRefetching } = useQuery({
    queryKey: ['my-orders', session?.user.id],
    queryFn: () => mobileFetch<ReservationSummary[]>('/orders/my'),
    enabled: Boolean(session),
  });

  if (!session) {
    return (
      <View style={styles.centerBox}>
        <Text style={styles.msg}>
          Sign in to view your active reservations and QR pickup tickets.
        </Text>
        <Pressable
          onPress={() => router.push('/(tabs)/account')}
          style={styles.btn}
        >
          <Text style={styles.btnText}>{t(locale, 'signIn')}</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <FlatList
        data={data ?? []}
        keyExtractor={(o) => o.id}
        contentContainerStyle={[
          styles.list,
          { paddingBottom: Math.max(24, insets.bottom + 14) },
        ]}
        refreshControl={
          <RefreshControl refreshing={isRefetching} onRefresh={() => void refetch()} />
        }
        ListEmptyComponent={
          isLoading ? (
            <ActivityIndicator size="large" color="#064e3b" style={{ marginTop: 40 }} />
          ) : (
            <View style={styles.centerBox}>
              <Text style={styles.msg}>No reservations yet.</Text>
            </View>
          )
        }
        renderItem={({ item }) => {
          const foodPaise = item.foodSubtotalPaise ?? 0;
          const feePaise =
            (item.platformFeePaise ?? item.reservationFeePaise ?? 0) +
            (item.platformFeeTaxPaise ?? item.reservationFeeTaxPaise ?? 0);
          const totalPaise =
            item.totalPayablePaise ??
            item.amountCollectedByDezzlrPaise ??
            foodPaise + feePaise;

          return (
            <Pressable
              onPress={() => router.push(`/orders/${item.id}`)}
              style={styles.card}
            >
              <View style={styles.rowBetween}>
                <Text style={styles.orderNum}>{item.orderNumber}</Text>
                <OrderStatusBadge status={item.status} locale={locale} />
              </View>
              <Text style={styles.store}>{item.businessName}</Text>
              <Text style={styles.loc}>{item.locationName}</Text>

              <View style={styles.splitRow}>
                <Text style={styles.feeLine}>
                  {t(locale, 'foodShort')} {formatInr(foodPaise)} +{' '}
                  {t(locale, 'feeShort')} {formatInr(feePaise)}
                </Text>
                <Text style={styles.totalLine}>
                  {t(locale, 'totalToPayNow')}: {formatInr(totalPaise)}
                </Text>
              </View>
              {item.pickupCode ? (
                <Text style={styles.codeHint}>
                  {t(locale, 'backupCode')}: {item.pickupCode}
                </Text>
              ) : null}
            </Pressable>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f5f5f4' },
  list: { padding: 14, gap: 12 },
  centerBox: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 28,
    gap: 14,
  },
  msg: { fontSize: 14, color: '#57534e', textAlign: 'center' },
  btn: {
    backgroundColor: '#064e3b',
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 12,
  },
  btnText: { color: '#ffffff', fontWeight: '800' },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: '#e7e5e4',
    gap: 4,
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  orderNum: { fontSize: 12, fontWeight: '700', color: '#78716c' },
  store: { fontSize: 16, fontWeight: '800', color: '#1c1917' },
  loc: { fontSize: 12, color: '#57534e' },
  splitRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 4,
    borderTopWidth: 1,
    borderTopColor: '#f5f5f4',
    paddingTop: 8,
    marginTop: 6,
  },
  feeLine: { fontSize: 12, fontWeight: '600', color: '#44403c' },
  totalLine: { fontSize: 12, fontWeight: '800', color: '#064e3b' },
  codeHint: { fontSize: 12, fontWeight: '800', color: '#064e3b', marginTop: 2 },
});
