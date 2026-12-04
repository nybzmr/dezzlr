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
import { formatInr } from '@dezzlr/shared';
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
  amountCollectedByDezzlrPaise: number;
  pickupCode: string | null;
  dezzlrReceiptNumber: string | null;
  createdAt: string;
}

export default function OrdersScreen() {
  const router = useRouter();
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
        contentContainerStyle={styles.list}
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
        renderItem={({ item }) => (
          <Pressable
            onPress={() => router.push(`/orders/${item.id}`)}
            style={styles.card}
          >
            <View style={styles.rowBetween}>
              <Text style={styles.orderNum}>{item.orderNumber}</Text>
              <Text style={styles.statusPill}>{item.status}</Text>
            </View>
            <Text style={styles.store}>{item.businessName}</Text>
            <Text style={styles.loc}>{item.locationName}</Text>

            <View style={styles.splitRow}>
              <Text style={styles.feeLine}>
                Dezzlr fee: {formatInr(item.amountCollectedByDezzlrPaise)}
              </Text>
              <Text style={styles.pickupLine}>
                {t(locale, 'payAtPickup')}: {formatInr(item.foodSubtotalPaise)}
              </Text>
            </View>
            {item.pickupCode ? (
              <Text style={styles.codeHint}>Pickup Code: {item.pickupCode}</Text>
            ) : null}
          </Pressable>
        )}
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
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  orderNum: { fontSize: 12, fontWeight: '700', color: '#78716c' },
  statusPill: {
    fontSize: 11,
    fontWeight: '800',
    color: '#064e3b',
    backgroundColor: '#ecfdf5',
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
  },
  store: { fontSize: 16, fontWeight: '800', color: '#1c1917' },
  loc: { fontSize: 12, color: '#57534e' },
  splitRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: '#f5f5f4',
    paddingTop: 8,
    marginTop: 6,
  },
  feeLine: { fontSize: 12, fontWeight: '700', color: '#065f46' },
  pickupLine: { fontSize: 12, fontWeight: '800', color: '#92400e' },
  codeHint: { fontSize: 12, fontWeight: '800', color: '#064e3b', marginTop: 2 },
});
