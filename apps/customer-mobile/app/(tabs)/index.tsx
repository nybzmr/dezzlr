import { useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as Location from 'expo-location';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import {
  ALLERGENS,
  calculateOrderTotals,
  DEFAULT_RESERVATION_FEE_CONFIG,
  DIETARY_TAGS,
  formatInr,
  LAKHIMPUR_LOCALITIES,
  LISTING_CATEGORIES,
} from '@dezzlr/shared';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useMobile } from '../../src/context/MobileContext';
import { t } from '../../src/i18n/translations';
import { ASSET_BASE_URL, mobileFetch } from '../../src/lib/api';

interface DiscoveryItem {
  id: string;
  title: string;
  description: string;
  category: string;
  listingType: string;
  imageUrl: string;
  originalPricePaise: number;
  discountedPricePaise: number;
  discountPercent: number;
  estimatedReservationFeePaise: number;
  estimatedPayAtPickupPaise: number;
  availableQty: number;
  pickupStart: string;
  pickupEnd: string;
  allergens: string[];
  dietaryTags: string[];
  merchant: { businessName: string };
  location: {
    name: string;
    neighborhood: string;
    city: string;
    avgRating: number;
    reviewCount: number;
    distanceMeters: number;
  };
}

function resolveImg(url: string): string {
  if (url.startsWith('/assets/')) return `${ASSET_BASE_URL}${url}`;
  return url;
}

export default function DiscoverScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const {
    locale,
    setLocale,
    locality,
    setLocality,
    radiusKm,
    setRadiusKm,
    publicConfig,
  } = useMobile();
  const feeRule = publicConfig?.feeRule ?? DEFAULT_RESERVATION_FEE_CONFIG;

  const [searchText, setSearchText] = useState('');
  const [submittedSearch, setSubmittedSearch] = useState('');
  const [category, setCategory] = useState('');
  const [dietary, setDietary] = useState('');
  const [excludeAllergens, setExcludeAllergens] = useState<string[]>([]);
  const [maxPricePaise, setMaxPricePaise] = useState<number | undefined>(undefined);
  const [sort, setSort] = useState<'distance' | 'discount' | 'price_asc' | 'pickup_soonest'>('distance');
  const [gpsStatus, setGpsStatus] = useState('');

  const { data, isLoading, isError, refetch, isRefetching } = useQuery({
    queryKey: [
      'discovery',
      locality.lat,
      locality.lng,
      radiusKm,
      submittedSearch,
      category,
      dietary,
      excludeAllergens.join(','),
      maxPricePaise ?? '',
      sort,
    ],
    queryFn: () => {
      const qs = new URLSearchParams({
        lat: String(locality.lat),
        lng: String(locality.lng),
        radiusKm: String(radiusKm),
        sort,
      });
      if (submittedSearch) qs.set('q', submittedSearch);
      if (category) qs.set('category', category);
      if (dietary) qs.set('dietary', dietary);
      if (excludeAllergens.length > 0) qs.set('excludeAllergen', excludeAllergens.join(','));
      if (maxPricePaise) qs.set('maxPricePaise', String(maxPricePaise));
      return mobileFetch<{ items: DiscoveryItem[] }>(`/discovery/listings?${qs.toString()}`, {
        auth: false,
      });
    },
  });

  const handleUseGps = async () => {
    setGpsStatus('');
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') {
        setGpsStatus(t(locale, 'locationDeniedFallback'));
        return;
      }
      const pos = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      setLocality({
        labelEn: 'Current GPS',
        labelHi: 'वर्तमान स्थान',
        city: 'Lakhimpur',
        lat: Number(pos.coords.latitude.toFixed(5)),
        lng: Number(pos.coords.longitude.toFixed(5)),
        isGps: true,
      });
    } catch {
      setGpsStatus(t(locale, 'locationReadFallback'));
    }
  };

  const toggleAllergen = (a: string) => {
    setExcludeAllergens((prev) =>
      prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a],
    );
  };

  return (
    <View style={styles.container}>
      <FlatList
        data={data?.items ?? []}
        keyExtractor={(item) => item.id}
        contentContainerStyle={[
          styles.listContent,
          { paddingBottom: Math.max(32, insets.bottom + 16) },
        ]}
        refreshControl={
          <RefreshControl refreshing={isRefetching} onRefresh={() => void refetch()} />
        }
        ListHeaderComponent={
          <View style={styles.headerBlock}>
            {/* Location & Language Banner */}
            <View style={styles.locationCard}>
              <View style={styles.rowBetween}>
                <View style={styles.rowCenter}>
                  <Ionicons name="location" size={16} color="#fbbf24" />
                  <Text style={styles.locationTitle}>
                    {t(locale, 'pickupNear')}:{' '}
                    {locale === 'hi' ? locality.labelHi : locality.labelEn},{' '}
                    {locality.city}
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void setLocale(locale === 'en' ? 'hi' : 'en')}
                  style={styles.langPill}
                >
                  <Text style={styles.langPillText}>
                    {locale === 'en' ? 'हिन्दी' : 'English'}
                  </Text>
                </Pressable>
              </View>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.chipRow}
              >
                <Pressable onPress={() => void handleUseGps()} style={styles.gpsBtn}>
                  <Ionicons name="navigate" size={12} color="#064e3b" />
                  <Text style={styles.gpsBtnText}>{t(locale, 'useGps')}</Text>
                </Pressable>
                {LAKHIMPUR_LOCALITIES.map((loc) => {
                  const active = !locality.isGps && locality.labelEn === loc.labelEn;
                  return (
                    <Pressable
                      key={loc.id}
                      onPress={() => setLocality(loc)}
                      style={[styles.locChip, active && styles.locChipActive]}
                    >
                      <Text
                        style={[
                          styles.locChipText,
                          active && styles.locChipTextActive,
                        ]}
                      >
                        {locale === 'hi' ? loc.labelHi : loc.labelEn}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              <View style={styles.radiusRow}>
                <Text style={styles.radiusLabel}>Radius: {radiusKm} km</Text>
                {[3, 8, 15].map((r) => (
                  <Pressable
                    key={r}
                    onPress={() => setRadiusKm(r)}
                    style={[
                      styles.radiusChip,
                      radiusKm === r && styles.radiusChipActive,
                    ]}
                  >
                    <Text style={styles.radiusChipText}>{r} km</Text>
                  </Pressable>
                ))}
              </View>
              {gpsStatus ? <Text style={styles.gpsWarn}>{gpsStatus}</Text> : null}
            </View>

            {/* Search & Filters */}
            <View style={styles.searchCard}>
              <View style={styles.searchInputRow}>
                <Ionicons name="search" size={16} color="#78716c" />
                <TextInput
                  value={searchText}
                  onChangeText={setSearchText}
                  onSubmitEditing={() => setSubmittedSearch(searchText.trim())}
                  placeholder={t(locale, 'searchPlaceholder')}
                  placeholderTextColor="#a8a29e"
                  style={styles.searchInput}
                  returnKeyType="search"
                />
                {searchText ? (
                  <Pressable
                    onPress={() => {
                      setSearchText('');
                      setSubmittedSearch('');
                    }}
                  >
                    <Ionicons name="close-circle" size={18} color="#78716c" />
                  </Pressable>
                ) : null}
              </View>

              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipRow}>
                <Pressable
                  onPress={() => setCategory('')}
                  style={[styles.filterChip, category === '' && styles.filterChipActive]}
                >
                  <Text style={[styles.filterText, category === '' && styles.filterTextActive]}>
                    {t(locale, 'allCategories')}
                  </Text>
                </Pressable>
                {LISTING_CATEGORIES.map((c) => (
                  <Pressable
                    key={c}
                    onPress={() => setCategory(category === c ? '' : c)}
                    style={[styles.filterChip, category === c && styles.filterChipActive]}
                  >
                    <Text style={[styles.filterText, category === c && styles.filterTextActive]}>
                      {c}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>

              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipRow}>
                {(['distance', 'discount', 'price_asc', 'pickup_soonest'] as const).map((s) => (
                  <Pressable
                    key={s}
                    onPress={() => setSort(s)}
                    style={[styles.sortChip, sort === s && styles.sortChipActive]}
                  >
                    <Text style={styles.sortText}>
                      {s === 'distance'
                        ? 'Nearest'
                        : s === 'discount'
                          ? '% Off'
                          : s === 'price_asc'
                            ? 'Lowest ₹'
                            : 'Ending Soon'}
                    </Text>
                  </Pressable>
                ))}
                <Pressable
                  onPress={() => setMaxPricePaise(maxPricePaise ? undefined : 15000)}
                  style={[styles.sortChip, maxPricePaise ? styles.sortChipActive : null]}
                >
                  <Text style={styles.sortText}>Under ₹150</Text>
                </Pressable>
                {DIETARY_TAGS.slice(0, 2).map((d) => (
                  <Pressable
                    key={d}
                    onPress={() => setDietary(dietary === d ? '' : d)}
                    style={[styles.sortChip, dietary === d && styles.sortChipActive]}
                  >
                    <Text style={styles.sortText}>{d}</Text>
                  </Pressable>
                ))}
              </ScrollView>

              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipRow}>
                {ALLERGENS.filter((a) => ['GLUTEN', 'DAIRY', 'PEANUTS', 'EGGS'].includes(a)).map(
                  (a) => {
                    const active = excludeAllergens.includes(a);
                    return (
                      <Pressable
                        key={a}
                        onPress={() => toggleAllergen(a)}
                        style={[styles.allergenChip, active && styles.allergenChipActive]}
                      >
                        <Text style={styles.allergenChipText}>No {a}</Text>
                      </Pressable>
                    );
                  },
                )}
              </ScrollView>
            </View>
          </View>
        }
        ListEmptyComponent={
          isLoading ? (
            <ActivityIndicator size="large" color="#064e3b" style={{ marginTop: 40 }} />
          ) : isError ? (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyText}>{t(locale, 'offlineRetry')}</Text>
              <Pressable onPress={() => void refetch()} style={styles.retryBtn}>
                <Text style={styles.retryBtnText}>{t(locale, 'retry')}</Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyText}>{t(locale, 'noDeals')}</Text>
            </View>
          )
        }
        renderItem={({ item }) => (
          <Pressable
            onPress={() => router.push(`/listing/${item.id}`)}
            style={styles.card}
          >
            <View style={styles.imgWrap}>
              <Image
                source={{ uri: resolveImg(item.imageUrl) }}
                style={styles.cardImg}
                resizeMode="cover"
              />
              <View style={styles.discountBadge}>
                <Text style={styles.discountBadgeText}>-{item.discountPercent}%</Text>
              </View>
              <View style={styles.stockBadge}>
                <Text style={styles.stockBadgeText}>{item.availableQty} left</Text>
              </View>
            </View>

            <View style={styles.cardBody}>
              <View style={styles.rowBetween}>
                <Text style={styles.merchantName} numberOfLines={1}>
                  {item.merchant.businessName} · {item.location.neighborhood}
                </Text>
                <Text style={styles.distText}>
                  {(item.location.distanceMeters / 1000).toFixed(1)} km
                </Text>
              </View>

              <Text style={styles.cardTitle}>{item.title}</Text>

              <View style={styles.priceSplitRow}>
                {(() => {
                  const totals = calculateOrderTotals(item.discountedPricePaise, feeRule);
                  const feeAndTax =
                    totals.platformFeePaise + totals.platformFeeTaxPaise;
                  return (
                    <View>
                      <Text style={styles.payPickup}>
                        <Text style={styles.payPickupBold}>
                          {formatInr(totals.totalPayablePaise)}
                        </Text>{' '}
                        <Text style={styles.payNowFee}>
                          {t(locale, 'prepaidFeedTag')}
                        </Text>{' '}
                        <Text style={styles.origStrike}>
                          {formatInr(item.originalPricePaise)}
                        </Text>
                      </Text>
                      <Text style={styles.payNowFee}>
                        {t(locale, 'foodShort')} {formatInr(totals.foodSubtotalPaise)} +{' '}
                        {t(locale, 'feeShort')} {formatInr(feeAndTax)}
                      </Text>
                    </View>
                  );
                })()}

                {item.location.reviewCount > 0 ? (
                  <View style={styles.ratingBadge}>
                    <Ionicons name="star" size={12} color="#d97706" />
                    <Text style={styles.ratingText}>
                      {item.location.avgRating.toFixed(1)}
                    </Text>
                  </View>
                ) : null}
              </View>

              <View style={styles.metaFooter}>
                <Text style={styles.windowText}>
                  Pickup ends{' '}
                  {new Date(item.pickupEnd).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </Text>
                <Text style={styles.allergenSummary} numberOfLines={1}>
                  Allergens: {item.allergens.join(', ')}
                </Text>
              </View>
            </View>
          </Pressable>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f5f5f4' },
  listContent: { padding: 14, paddingBottom: 32 },
  headerBlock: { gap: 12, marginBottom: 12 },
  locationCard: {
    backgroundColor: '#064e3b',
    borderRadius: 18,
    padding: 14,
    gap: 10,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  rowCenter: { flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 },
  locationTitle: { color: '#ecfdf5', fontWeight: '700', fontSize: 13, flexShrink: 1 },
  langPill: {
    backgroundColor: '#047857',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  langPillText: { color: '#ffffff', fontSize: 12, fontWeight: '700' },
  chipRow: { flexDirection: 'row' },
  gpsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#fbbf24',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    marginRight: 6,
  },
  gpsBtnText: { color: '#064e3b', fontSize: 12, fontWeight: '800' },
  locChip: {
    backgroundColor: '#065f46',
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    marginRight: 6,
  },
  locChipActive: { backgroundColor: '#ecfdf5' },
  locChipText: { color: '#d1fae5', fontSize: 12, fontWeight: '600' },
  locChipTextActive: { color: '#064e3b', fontWeight: '800' },
  radiusRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  radiusLabel: { color: '#a7f3d0', fontSize: 12, fontWeight: '600' },
  radiusChip: {
    backgroundColor: '#065f46',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
  },
  radiusChipActive: { backgroundColor: '#fbbf24' },
  radiusChipText: { color: '#ecfdf5', fontSize: 11, fontWeight: '700' },
  gpsWarn: { color: '#fde68a', fontSize: 11 },
  searchCard: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: '#e7e5e4',
    gap: 8,
  },
  searchInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#f5f5f4',
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  searchInput: { flex: 1, fontSize: 14, color: '#1c1917' },
  filterChip: {
    backgroundColor: '#f5f5f4',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    marginRight: 6,
  },
  filterChipActive: { backgroundColor: '#064e3b' },
  filterText: { fontSize: 12, fontWeight: '700', color: '#44403c' },
  filterTextActive: { color: '#ffffff' },
  sortChip: {
    borderWidth: 1,
    borderColor: '#d6d3d1',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    marginRight: 6,
  },
  sortChipActive: { backgroundColor: '#ecfdf5', borderColor: '#059669' },
  sortText: { fontSize: 11, fontWeight: '600', color: '#292524' },
  allergenChip: {
    borderWidth: 1,
    borderColor: '#fde68a',
    backgroundColor: '#fffbeb',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
    marginRight: 6,
  },
  allergenChipActive: { backgroundColor: '#fbbf24', borderColor: '#d97706' },
  allergenChipText: { fontSize: 11, fontWeight: '700', color: '#78350f' },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 18,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: '#e7e5e4',
    overflow: 'hidden',
  },
  imgWrap: { height: 140, backgroundColor: '#e7e5e4', position: 'relative' },
  cardImg: { width: '100%', height: '100%' },
  discountBadge: {
    position: 'absolute',
    top: 10,
    left: 10,
    backgroundColor: '#064e3b',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  discountBadgeText: { color: '#ffffff', fontWeight: '800', fontSize: 12 },
  stockBadge: {
    position: 'absolute',
    top: 10,
    right: 10,
    backgroundColor: '#fef3c7',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  stockBadgeText: { color: '#78350f', fontWeight: '800', fontSize: 12 },
  cardBody: { padding: 14, gap: 6 },
  merchantName: { fontSize: 12, fontWeight: '700', color: '#047857', flex: 1 },
  distText: { fontSize: 12, fontWeight: '600', color: '#78716c' },
  cardTitle: { fontSize: 16, fontWeight: '800', color: '#1c1917' },
  priceSplitRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 4,
  },
  payPickup: { fontSize: 13, color: '#44403c' },
  payPickupBold: { fontWeight: '800', color: '#1c1917', fontSize: 15 },
  origStrike: { textDecorationLine: 'line-through', color: '#a8a29e', fontSize: 12 },
  payNowFee: { fontSize: 12, fontWeight: '700', color: '#065f46', marginTop: 2 },
  ratingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#fffbeb',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  ratingText: { fontSize: 12, fontWeight: '700', color: '#92400e' },
  metaFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: '#f5f5f4',
    paddingTop: 8,
    marginTop: 4,
  },
  windowText: { fontSize: 11, fontWeight: '600', color: '#57534e' },
  allergenSummary: { fontSize: 11, color: '#b45309', maxWidth: '52%' },
  emptyBox: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 28,
    alignItems: 'center',
    gap: 12,
  },
  emptyText: { fontSize: 14, color: '#57534e', textAlign: 'center' },
  retryBtn: {
    backgroundColor: '#064e3b',
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 10,
  },
  retryBtnText: { color: '#ffffff', fontWeight: '700' },
});
