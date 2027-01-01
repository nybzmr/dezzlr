import { closedPaymentNote } from '@dezzlr/shared';
import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, router } from 'expo-router';
import { formatInr, LISTING_TYPE_LABELS, ListingType } from '@dezzlr/shared';
import { DietaryBadge } from '../../src/components/DietaryBadge';
import { OrderStatusBadge } from '../../src/components/OrderStatusBadge';
import { PickupSlotBanner } from '../../src/components/PickupSlotBanner';
import { useMobile } from '../../src/context/MobileContext';
import { t } from '../../src/i18n/translations';
import { mobileFetch, MobileOrderDetail } from '../../src/lib/api';

const ACTIVE_STATUSES = new Set([
  'FEE_PENDING',
  'RESERVED',
  'PAYMENT_PENDING',
  'CONFIRMED',
  'REFUND_REQUIRED',
]);

export default function OrdersTab() {
  const { session, locale } = useMobile();
  const { width } = useWindowDimensions();
  const maxWidth = Math.min(width, 920);

  const [orders, setOrders] = useState<MobileOrderDetail[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [tab, setTab] = useState<'ACTIVE' | 'PAST'>('ACTIVE');

  const loadOrders = useCallback(async () => {
    if (!session) return;
    setLoading(true);
    setFailed(false);
    try {
      const data = await mobileFetch<MobileOrderDetail[]>('/orders/my');
      setOrders(Array.isArray(data) ? data : []);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [session]);

  useFocusEffect(
    useCallback(() => {
      void loadOrders();
    }, [loadOrders]),
  );

  const activeOrders = useMemo(
    () => orders.filter((o) => ACTIVE_STATUSES.has(o.status)),
    [orders],
  );
  const pastOrders = useMemo(
    () => orders.filter((o) => !ACTIVE_STATUSES.has(o.status)),
    [orders],
  );
  const visibleOrders = tab === 'ACTIVE' ? activeOrders : pastOrders;

  if (!session) {
    return (
      <SafeAreaView style={styles.safe} edges={[]}>
        <View style={[styles.guestWrap, { maxWidth, alignSelf: 'center', width: '100%' }]}>
          <View style={styles.guestCard}>
            <View style={styles.iconCircle}>
              <Ionicons name="bag-handle-outline" size={26} color="#0B5D3B" />
            </View>
            <Text style={styles.guestTitle}>Your Orders</Text>
            <Text style={styles.guestSub}>
              Sign in to view your active orders, pickup slots, order history, and single-use QR tickets.
            </Text>
            <Pressable
              onPress={() => router.push('/(tabs)/account')}
              style={styles.primaryBtn}
            >
              <Text style={styles.primaryBtnText}>Sign In / Register</Text>
            </Pressable>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  const headerComponent = (
    <View style={styles.headerBanner}>
      <View style={{ maxWidth, width: '100%', alignSelf: 'center', gap: 12 }}>
        <View style={styles.rowBetween}>
          <View>
            <Text style={styles.headerTitle}>{t(locale, 'navOrders')}</Text>
            <Text style={styles.headerSub}>{t(locale, 'prepaidOnlineSummary')}</Text>
          </View>
          <Pressable onPress={() => void loadOrders()} style={styles.refreshPill}>
            <Ionicons name="refresh" size={16} color="#FFFFFF" />
          </Pressable>
        </View>

        <View style={styles.segRow}>
          <Pressable
            onPress={() => setTab('ACTIVE')}
            style={[styles.segBtn, tab === 'ACTIVE' && styles.segBtnActive]}
          >
            <Text
              style={[styles.segText, tab === 'ACTIVE' && styles.segTextActive]}
            >
              {t(locale, 'activeTab')} · {activeOrders.length}
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setTab('PAST')}
            style={[styles.segBtn, tab === 'PAST' && styles.segBtnActive]}
          >
            <Text style={[styles.segText, tab === 'PAST' && styles.segTextActive]}>
              {t(locale, 'pastTab')} · {pastOrders.length}
            </Text>
          </Pressable>
        </View>
      </View>
    </View>
  );

  return (
    <SafeAreaView style={styles.safe} edges={[]}>
      {failed && (
        <View style={styles.emptyCard}>
          <Text accessibilityRole="alert" style={styles.emptyTitle}>{t(locale, 'offlineRetry')}</Text>
          <Pressable accessibilityRole="button" onPress={() => void loadOrders()} style={styles.refreshPill}>
            <Text style={{ color: 'white' }}>{t(locale, 'retry')}</Text>
          </Pressable>
        </View>
      )}
      <FlatList
        data={visibleOrders}
        keyExtractor={(item) => item.id}
        ListHeaderComponent={headerComponent}
        contentContainerStyle={{ paddingBottom: 32, gap: 14 }}
        refreshControl={
          <RefreshControl refreshing={loading} onRefresh={() => void loadOrders()} />
        }
        renderItem={({ item }) => {
          const totalPayable =
            item.totalPayablePaise ??
            item.foodSubtotalPaise +
              (item.platformFeePaise ?? 0) +
              (item.platformFeeTaxPaise ?? 0);
          const slotStart = item.pickupSlotStart ?? item.items[0]?.pickupStart;
          const slotEnd = item.pickupSlotEnd ?? item.items[0]?.pickupEnd;
          const isUnpaidHold = ['FEE_PENDING', 'RESERVED', 'PAYMENT_PENDING'].includes(
            item.status,
          );
          const refundedPaise = item.refundedPaise ?? 0;
          const isRefunded =
            item.status === 'REFUNDED' ||
            (refundedPaise > 0 && item.status !== 'NO_SHOW_FORFEITED');
          const wasPaid =
            isRefunded ||
            ['CONFIRMED', 'COLLECTED', 'NO_SHOW_FORFEITED', 'REFUND_REQUIRED'].includes(
              item.status,
            );

          return (
            <View style={{ maxWidth, width: '100%', alignSelf: 'center', paddingHorizontal: 16 }}>
              <Pressable
                onPress={() => router.push(`/orders/${item.id}`)}
                style={styles.orderCard}
              >
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.storeName}>{item.businessName}</Text>
                    <Text style={styles.metaText}>
                      {item.locationName}, {item.neighborhood} · {item.orderNumber}
                    </Text>
                  </View>
                  <OrderStatusBadge status={item.status} locale={locale} />
                </View>

                {!!closedPaymentNote(item, locale) && (
                  <Text style={styles.metaText}>{closedPaymentNote(item, locale)}</Text>
                )}
                {tab === 'ACTIVE' ? (
                  <PickupSlotBanner
                    pickupStart={slotStart}
                    pickupEnd={slotEnd}
                    locale={locale}
                    variant="detail"
                  />
                ) : null}

                <View style={styles.itemsBox}>
                  {item.items.map((line) => (
                    <View key={line.id} style={styles.lineRow}>
                      <View style={styles.lineLeft}>
                        <Text style={styles.lineTitle}>
                          {line.quantity}× {line.title}
                        </Text>
                        {tab === 'ACTIVE' && line.dietaryType ? (
                          <DietaryBadge
                            dietaryType={line.dietaryType}
                            locale={locale}
                            compact
                          />
                        ) : null}
                        {tab === 'ACTIVE' && line.listingType ? (
                          <Text style={styles.typeTag}>
                            {LISTING_TYPE_LABELS[line.listingType as ListingType] ??
                              line.listingType}
                          </Text>
                        ) : null}
                      </View>
                      <Text style={styles.linePrice}>
                        {formatInr(line.lineTotalPaise)}
                      </Text>
                    </View>
                  ))}
                </View>

                <View style={styles.rowBetween}>
                  {isUnpaidHold ? (
                    <Text style={styles.totalLabel}>
                      {t(locale, 'totalToPayNow')}:{' '}
                      <Text style={styles.totalVal}>{formatInr(totalPayable)}</Text>
                    </Text>
                  ) : isRefunded ? (
                    <Text style={styles.totalLabel}>
                      {t(locale, 'refundedLabel')}:{' '}
                      <Text style={styles.totalVal}>
                        {formatInr(refundedPaise)} {t(locale, 'ofPaidLabel')}{' '}
                        {formatInr(item.amountChargedPaise ?? totalPayable)}
                      </Text>
                    </Text>
                  ) : !wasPaid ? (
                    <Text style={styles.totalLabel}>
                      {t(locale, 'notChargedLabel')}
                    </Text>
                  ) : (
                    <Text style={styles.totalLabel}>
                      {t(locale, 'totalPaid')}:{' '}
                      <Text style={styles.totalVal}>
                        {formatInr(item.amountChargedPaise ?? totalPayable)}
                      </Text>
                    </Text>
                  )}
                  <Text style={styles.viewDetail}>
                    {item.status === 'CONFIRMED' && item.pickupCode
                      ? `Code: ${item.pickupCode} ›`
                      : 'View details ›'}
                  </Text>
                </View>
              </Pressable>
            </View>
          );
        }}
        ListEmptyComponent={
          failed ? undefined : loading && orders.length === 0 ? (
            <ActivityIndicator color="#0B5D3B" style={{ marginTop: 32 }} />
          ) : (
            <View
              style={{
                maxWidth: Math.min(maxWidth, 640),
                width: '100%',
                alignSelf: 'center',
                paddingHorizontal: 16,
                gap: 14,
              }}
            >
              <View style={styles.emptyCard}>
                <View style={styles.iconCircle}>
                  <Ionicons name="bag-outline" size={24} color="#0B5D3B" />
                </View>
                <Text style={styles.emptyTitle}>
                  {orders.length === 0
                    ? 'No orders yet'
                    : tab === 'ACTIVE'
                      ? t(locale, 'noActiveOrders')
                      : t(locale, 'noPastOrders')}
                </Text>
                <Text style={styles.emptySub}>{t(locale, 'noOrdersYet')}</Text>
                <Pressable
                  onPress={() => router.push('/(tabs)')}
                  style={styles.primaryBtnFull}
                >
                  <Text style={styles.primaryBtnText}>
                    {t(locale, 'seeTonightsItems')}
                  </Text>
                </Pressable>
              </View>

              <View style={styles.guideCard}>
                <Text style={styles.guideHeading}>
                  {t(locale, 'howPickupWorks').toUpperCase()}
                </Text>
                <View style={styles.stepRow}>
                  <View style={[styles.stepIcon, { backgroundColor: '#E3F2EA' }]}>
                    <Ionicons name="bag-check-outline" size={16} color="#0B5D3B" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.stepTitle}>{t(locale, 'step1Title')}</Text>
                    <Text style={styles.stepBody}>{t(locale, 'step1Body')}</Text>
                  </View>
                </View>
                <View style={styles.stepRow}>
                  <View style={[styles.stepIcon, { backgroundColor: '#FCEBE6' }]}>
                    <Ionicons name="lock-open-outline" size={16} color="#C85A32" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.stepTitle}>{t(locale, 'step2Title')}</Text>
                    <Text style={styles.stepBody}>{t(locale, 'step2Body')}</Text>
                  </View>
                </View>
                <View style={styles.stepRow}>
                  <View style={[styles.stepIcon, { backgroundColor: '#E3F2EA' }]}>
                    <Ionicons name="checkmark-circle-outline" size={16} color="#0B5D3B" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.stepTitle}>{t(locale, 'step3Title')}</Text>
                    <Text style={styles.stepBody}>{t(locale, 'step3Body')}</Text>
                  </View>
                </View>
              </View>
            </View>
          )
        }
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F6F1E7' },
  headerBanner: {
    marginHorizontal:16,marginTop:12,borderRadius:24,
    backgroundColor: '#0B5D3B',
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 18,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
  },
  headerTitle: { color: '#FFFFFF', fontSize: 24, fontWeight: '900' },
  headerSub: { color: '#D1FAE5', fontSize: 12, marginTop: 2 },
  refreshPill: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  segRow: {
    flexDirection: 'row',
    backgroundColor: '#08452B',
    borderRadius: 16,
    padding: 4,
    gap: 4,
  },
  segBtn: { flex: 1, paddingVertical: 9, borderRadius: 12, alignItems: 'center' },
  segBtnActive: { backgroundColor: '#F6F1E7' },
  segText: { color: '#D1FAE5', fontSize: 12, fontWeight: '800' },
  segTextActive: { color: '#0B5D3B' },
  orderCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: '#E6DFD1',
    padding: 16,
    gap: 12,
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
  },
  storeName: { fontSize: 16, fontWeight: '900', color: '#18221D' },
  metaText: { fontSize: 11, color: '#5E6B63', marginTop: 2 },
  itemsBox: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#EFE8DA',
    backgroundColor: '#FBF9F4',
    padding: 10,
    gap: 8,
  },
  lineRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  lineLeft: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  lineTitle: { fontSize: 12, fontWeight: '800', color: '#18221D' },
  typeTag: {
    fontSize: 10,
    fontWeight: '700',
    color: '#4F5B54',
    backgroundColor: '#EFE8DA',
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  linePrice: { fontSize: 12, fontWeight: '800', color: '#18221D' },
  totalLabel: { fontSize: 12, color: '#4F5B54', fontWeight: '700' },
  totalVal: { fontWeight: '900', color: '#0B5D3B' },
  viewDetail: { fontSize: 12, fontWeight: '900', color: '#0B5D3B' },
  emptyCard: {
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
  emptyTitle: { fontSize: 17, fontWeight: '900', color: '#18221D' },
  emptySub: { fontSize: 12, color: '#5E6B63', textAlign: 'center', lineHeight: 17 },
  primaryBtnFull: {
    marginTop: 6,
    width: '100%',
    backgroundColor: '#0B5D3B',
    borderRadius: 14,
    paddingVertical: 13,
    alignItems: 'center',
  },
  guideCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: '#E6DFD1',
    padding: 16,
    gap: 12,
  },
  guideHeading: { fontSize: 11, fontWeight: '900', color: '#0B5D3B', letterSpacing: 0.6 },
  stepRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  stepIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepTitle: { fontSize: 13, fontWeight: '800', color: '#18221D' },
  stepBody: { fontSize: 12, color: '#5E6B63', marginTop: 1, lineHeight: 16 },
  guestWrap: { flex: 1, justifyContent: 'center', padding: 18 },
  guestCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#E6DFD1',
    padding: 24,
    alignItems: 'center',
    gap: 10,
  },
  guestTitle: { fontSize: 19, fontWeight: '900', color: '#18221D' },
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
