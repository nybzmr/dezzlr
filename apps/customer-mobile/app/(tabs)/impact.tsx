import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { formatInr } from '@dezzlr/shared';
import { useMobile } from '../../src/context/MobileContext';
import { CustomerImpactSummary, mobileFetch } from '../../src/lib/api';

export default function ImpactTab() {
  const { session, locale } = useMobile();
  const hi = locale === 'hi';
  const [failed, setFailed] = useState(false);
  const { width } = useWindowDimensions();
  const containerStyle = {
    width: '100%' as const,
    maxWidth: Math.min(width, 920),
    alignSelf: 'center' as const,
  };

  const [data, setData] = useState<CustomerImpactSummary | null>(null);
  const [loading, setLoading] = useState(false);

  const loadImpact = useCallback(async () => {
    if (!session) {
      setData(null);
      return;
    }
    setFailed(false);
    setLoading(true);
    try {
      const res = await mobileFetch<CustomerImpactSummary>('/orders/impact');
      setData(res);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [session]);

  useFocusEffect(
    useCallback(() => {
      void loadImpact();
    }, [loadImpact]),
  );

  if (!session) {
    return (
      <SafeAreaView style={styles.safe} edges={[]}>
        <View style={[styles.container, containerStyle, { paddingTop: 24 }]}>
          <View style={styles.guestCard}>
            <View style={styles.iconCircle}>
              <Ionicons name="leaf" size={26} color="#0B5D3B" />
            </View>
            <Text style={styles.guestTitle}>Your Rescue Impact</Text>
            <Text style={styles.guestSub}>
              Sign in to see rupees saved, CO2 avoided, and surplus bakery & kitchen meals rescued.
            </Text>
            <Pressable onPress={() => router.push('/(tabs)/account')} style={styles.primaryBtn}>
              <Text style={styles.primaryBtnText}>Sign In / Register</Text>
            </Pressable>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={[]}>
      <ScrollView
        contentContainerStyle={{ paddingBottom: 32 }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void loadImpact()} />}
      >
        {/* Emerald Hero */}
        <View style={styles.headerBanner}>
          <View style={containerStyle}>
            <Text style={styles.headerKicker}>DEZZLR IMPACT</Text>
            <Text style={styles.headerTitle}>
              {hi ? 'हर पिकअप से खाना बचता है' : 'Every pickup saves fresh food'}
            </Text>
            <View style={styles.statsRow}>
              <View style={styles.statBox}>
                <Text style={styles.statVal}>{formatInr(data?.totalMoneySavedPaise ?? 0)}</Text>
                <Text style={styles.statLbl}>Saved by you</Text>
              </View>
              <View style={styles.statBox}>
                <Text style={styles.statVal}>{data?.collectedOrdersCount ?? 0}</Text>
                <Text style={styles.statLbl}>Orders collected</Text>
              </View>
              <View style={styles.statBox}>
                <Text style={styles.statVal}>
                  {(data?.estimatedCo2AvoidedKg ?? 0).toFixed(1)} kg
                </Text>
                <Text style={styles.statLbl}>CO2 avoided</Text>
              </View>
            </View>
          </View>
        </View>

        <View style={[styles.container, containerStyle]}>
          {loading && !data ? (
            <ActivityIndicator color="#0B5D3B" style={{ marginTop: 24 }} />
          ) : null}

          {failed && (
            <Pressable onPress={() => void loadImpact()}>
              <Text style={styles.muted}>Unable to refresh impact · Retry</Text>
            </Pressable>
          )}
          {data && (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>{hi ? 'भोजन की कीमत' : 'Food value'}</Text>
              <Text style={styles.muted}>
                {hi ? 'मूल कीमत' : 'Original price'} · {formatInr(data.totalOriginalValuePaise)}
              </Text>
              <Text style={styles.rescueSaved}>
                {hi ? 'भुगतान' : 'Paid for food'} · {formatInr(data.totalPaidFoodPaise)}
              </Text>
              <Text style={styles.muted}>
                Community · {data.communityStats.totalItemsRescued} items ·{' '}
                {data.communityStats.estimatedCo2AvoidedKg.toFixed(1)} kg CO₂ avoided (estimate)
              </Text>
            </View>
          )}
          <View style={styles.twoCol}>
            <View style={styles.metricCard}>
              <Ionicons name="scale-outline" size={20} color="#0B5D3B" />
              <Text style={styles.metricBig}>
                {(data?.estimatedFoodSavedKg ?? 0).toFixed(2)} kg
              </Text>
              <Text style={styles.metricLabel}>
                Estimated surplus rescued ({data?.totalItemsRescued ?? 0} items)
              </Text>
            </View>

            <View style={styles.metricCard}>
              <Ionicons name="earth-outline" size={20} color="#0B5D3B" />
              <Text style={styles.metricBig}>{data?.communityStats.totalOrdersCollected ?? 0}</Text>
              <Text style={styles.metricLabel}>
                Community pickups ({(data?.communityStats.estimatedFoodSavedKg ?? 0).toFixed(1)} kg
                food rescued)
              </Text>
            </View>
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Recent Rescued Pickups</Text>
            {!data || data.recentRescues.length === 0 ? (
              <Text style={styles.muted}>
                Complete your first pickup to build your rescue history here.
              </Text>
            ) : (
              data.recentRescues.map((rescue) => (
                <Pressable
                  key={rescue.orderId}
                  onPress={() => router.push(`/orders/${rescue.orderId}`)}
                  style={styles.rescueRow}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rescueBiz}>{rescue.businessName}</Text>
                    <Text style={styles.rescueSub}>
                      {rescue.orderNumber} · {rescue.itemsCount} item(s)
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={styles.rescueSaved}>Saved {formatInr(rescue.savedPaise)}</Text>
                    <Text style={styles.rescueSub}>{rescue.foodSavedKg.toFixed(2)} kg</Text>
                  </View>
                </Pressable>
              ))
            )}
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F6F1E7' },
  headerBanner: {
    marginHorizontal: 16,
    marginTop: 12,
    borderRadius: 24,
    backgroundColor: '#0B5D3B',
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 22,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
  },
  headerKicker: {
    color: '#F3C64F',
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 0.8,
  },
  headerTitle: {
    color: '#FFFFFF',
    fontSize: 22,
    fontWeight: '900',
    marginTop: 4,
  },
  statsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 14,
  },
  statBox: {
    flex: 1,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.12)',
    padding: 12,
  },
  statVal: { color: '#FFFFFF', fontSize: 16, fontWeight: '900' },
  statLbl: { color: '#D1FAE5', fontSize: 11, fontWeight: '700', marginTop: 2 },
  container: { paddingHorizontal: 16, paddingTop: 16, gap: 14 },
  twoCol: { flexDirection: 'row', gap: 10 },
  metricCard: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#E6DFD1',
    padding: 14,
    gap: 6,
  },
  metricBig: { fontSize: 20, fontWeight: '900', color: '#18221D' },
  metricLabel: { fontSize: 11, color: '#5E6B63', fontWeight: '600', lineHeight: 15 },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#E6DFD1',
    padding: 16,
    gap: 10,
  },
  cardTitle: { fontSize: 15, fontWeight: '900', color: '#18221D' },
  muted: { fontSize: 12, color: '#5E6B63', lineHeight: 17 },
  rescueRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: '#EFE8DA',
    paddingTop: 10,
  },
  rescueBiz: { fontSize: 13, fontWeight: '800', color: '#18221D' },
  rescueSub: { fontSize: 11, color: '#5E6B63', marginTop: 2 },
  rescueSaved: { fontSize: 13, fontWeight: '900', color: '#0B5D3B' },
  guestCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#E6DFD1',
    padding: 24,
    alignItems: 'center',
    gap: 10,
  },
  iconCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: '#E3F2EA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  guestTitle: { fontSize: 18, fontWeight: '900', color: '#18221D' },
  guestSub: { fontSize: 13, color: '#5E6B63', textAlign: 'center', lineHeight: 18 },
  primaryBtn: {
    marginTop: 6,
    backgroundColor: '#0B5D3B',
    borderRadius: 14,
    paddingHorizontal: 22,
    paddingVertical: 12,
  },
  primaryBtnText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
});
