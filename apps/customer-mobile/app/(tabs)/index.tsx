import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Location from 'expo-location';
import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import {
  calculateOrderTotals,
  DEFAULT_RESERVATION_FEE_CONFIG,
  DietaryType,
  formatInr,
  LAKHIMPUR_LOCALITIES,
  LISTING_TYPE_LABELS,
  ListingType,
} from '@dezzlr/shared';
import { DietaryBadge } from '../../src/components/DietaryBadge';
import { PickupSlotBanner } from '../../src/components/PickupSlotBanner';
import { useMobile } from '../../src/context/MobileContext';
import { t } from '../../src/i18n/translations';
import { ASSET_BASE_URL, mobileFetch } from '../../src/lib/api';

interface DiscoveryItem {
  id: string;
  locationId: string;
  businessName: string;
  locationName: string;
  neighborhood: string;
  avgRating: number;
  reviewCount: number;
  title: string;
  description: string;
  category: string;
  listingType: ListingType;
  dietaryType?: DietaryType;
  portionLabel?: string | null;
  imageUrl: string;
  originalPricePaise: number;
  discountedPricePaise: number;
  availableQty: number;
  soldTonightCount?: number;
  pickupStart: string;
  pickupEnd: string;
  allergens: string[];
  dietaryTags: string[];
  estimatedPlatformFeePaise?: number;
}

type DietFilter = 'ALL' | 'VEG' | 'EGG' | 'NON_VEG';

export default function TonightScreen() {
  const {
    session,
    locale,
    locality,
    setLocality,
    radiusKm,
    publicConfig,
    favorites,
    isFavorited,
    toggleFavorite,
  } = useMobile();
  const { width } = useWindowDimensions();
  const numColumns = width >= 900 ? 2 : 1;
  const maxWidth = Math.min(width, 980);

  const [search, setSearch] = useState('');
  const [dietFilter, setDietFilter] = useState<DietFilter>(
    session?.user.dietPreference &&
      session.user.dietPreference !== 'ALL'
      ? (session.user.dietPreference as DietFilter)
      : 'ALL',
  );
  const [before9Pm, setBefore9Pm] = useState(false);
  const [under200, setUnder200] = useState(false);
  const [viewMode, setViewMode] = useState<'LIST' | 'MAP'>('LIST');
  const [locModalOpen, setLocModalOpen] = useState(false);
  const [gpsStatusMsg, setGpsStatusMsg] = useState('');

  const { data, isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: [
      'mobile-discovery',
      locality.lat,
      locality.lng,
      radiusKm,
      search,
      dietFilter,
    ],
    queryFn: async () => {
      const qs = new URLSearchParams({
        lat: String(locality.lat),
        lng: String(locality.lng),
        radiusKm: String(radiusKm),
      });
      if (search.trim()) qs.set('q', search.trim());
      if (dietFilter !== 'ALL') qs.set('dietaryType', dietFilter);
      return mobileFetch<{ items: DiscoveryItem[] }>(
        `/discovery/listings?${qs.toString()}`,
        { auth: false },
      );
    },
  });

  const feeRule = publicConfig?.feeRule ?? DEFAULT_RESERVATION_FEE_CONFIG;

  const items = useMemo(() => {
    const raw = data?.items ?? [];
    return raw.filter((item) => {
      if (under200 && item.discountedPricePaise > 20_000) return false;
      if (before9Pm) {
        const endDate = new Date(item.pickupEnd);
        if (endDate.getHours() > 21 || (endDate.getHours() === 21 && endDate.getMinutes() > 0)) {
          return false;
        }
      }
      return true;
    });
  }, [data?.items, before9Pm, under200]);

  const totalRemaining = useMemo(
    () => items.reduce((acc, item) => acc + item.availableQty, 0),
    [items],
  );

  const handleUseGps = async () => {
    setGpsStatusMsg('');
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') {
        setGpsStatusMsg(t(locale, 'locationDeniedFallback'));
        return;
      }
      const pos = await Location.getCurrentPositionAsync({});
      setLocality({
        labelEn: 'Current GPS',
        labelHi: 'वर्तमान जीपीएस',
        city: 'Lakhimpur',
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        isGps: true,
      });
      setLocModalOpen(false);
    } catch {
      setGpsStatusMsg(t(locale, 'locationReadFallback'));
    }
  };

  const handleBellPress = async (locationId: string) => {
    if (!session) {
      router.push('/(tabs)/account');
      return;
    }
    try {
      await toggleFavorite(locationId);
    } catch {
      Alert.alert('Could not update favorite', 'Please try again.');
    }
  };

  const renderCard = ({ item }: { item: DiscoveryItem }) => {
    const imgSrc = item.imageUrl.startsWith('/assets/')
      ? `${ASSET_BASE_URL}${item.imageUrl}`
      : item.imageUrl;
    const totals = calculateOrderTotals(item.discountedPricePaise, feeRule);
    const fee = item.estimatedPlatformFeePaise ?? totals.platformFeePaise;
    const bellActive = isFavorited(item.locationId);

    return (
      <Pressable
        onPress={() => router.push(`/listing/${item.id}`)}
        style={[
          styles.card,
          numColumns > 1 ? { flex: 1, marginHorizontal: 6 } : undefined,
        ]}
      >
        <View style={styles.imageWrap}>
          <Image source={{ uri: imgSrc }} style={styles.cardImage} />
          <View style={styles.stockBadge}>
            <Text style={styles.stockBadgeText}>
              {item.availableQty === 1
                ? t(locale, 'lastOneLabel')
                : `${item.availableQty} ${t(locale, 'leftLabel')}`}
            </Text>
          </View>
          <Pressable
            onPress={() => void handleBellPress(item.locationId)}
            style={[styles.bellBtn, bellActive && styles.bellBtnActive]}
          >
            <Ionicons
              name={bellActive ? 'notifications' : 'notifications-outline'}
              size={18}
              color={bellActive ? '#0B5D3B' : '#18221D'}
            />
          </Pressable>
        </View>

        <View style={styles.cardBody}>
          <View style={styles.titleRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.cardTitle} numberOfLines={2}>
                {item.title}
              </Text>
              <Text style={styles.storeLine}>
                {item.businessName} · {item.neighborhood}
              </Text>
            </View>
            <DietaryBadge
              dietaryType={item.dietaryType}
              allergens={item.allergens}
              dietaryTags={item.dietaryTags}
              locale={locale}
              compact
            />
          </View>

          <View style={styles.metaRow}>
            <View style={styles.typePill}>
              <Text style={styles.typePillText}>
                {LISTING_TYPE_LABELS[item.listingType] ?? item.listingType}
              </Text>
            </View>
            {item.portionLabel ? (
              <Text style={styles.portionText}>{item.portionLabel}</Text>
            ) : null}
            {item.reviewCount > 0 ? (
              <Text style={styles.ratingText}>
                ★ {Number(item.avgRating).toFixed(1)} ({item.reviewCount})
              </Text>
            ) : null}
          </View>

          <PickupSlotBanner
            pickupStart={item.pickupStart}
            pickupEnd={item.pickupEnd}
            locale={locale}
            variant="card"
          />

          <View style={styles.priceRow}>
            <View style={styles.priceLeft}>
              <Text style={styles.priceNow}>
                {formatInr(item.discountedPricePaise)}
              </Text>
              <Text style={styles.priceWorth}>
                {formatInr(item.originalPricePaise)} {t(locale, 'worthLabel')}
              </Text>
              {item.soldTonightCount ? (
                <Text style={styles.goneText}>
                  · {item.soldTonightCount} {t(locale, 'goneTonightLabel')}
                </Text>
              ) : null}
            </View>
            <Text style={styles.feeTag}>+{formatInr(fee)} fee</Text>
          </View>

          <Text style={styles.desc} numberOfLines={2}>
            {item.description}
          </Text>
        </View>
      </Pressable>
    );
  };

  const initials = session?.user.fullName
    ? session.user.fullName.trim().slice(0, 1).toUpperCase()
    : 'D';

  const headerComponent = (
    <View style={{ gap: 14, paddingBottom: 10 }}>
      {/* Emerald Header */}
      <View style={styles.heroBanner}>
        <View style={[styles.centerWrap, { maxWidth }]}>
          <View style={styles.topRow}>
            <Pressable
              onPress={() => setLocModalOpen(true)}
              style={styles.locPill}
            >
              <Ionicons name="location" size={16} color="#F3C64F" />
              <View>
                <Text style={styles.locCity}>{locality.city}</Text>
                <Text style={styles.locArea}>
                  {locale === 'hi' ? locality.labelHi : locality.labelEn} ▾
                </Text>
              </View>
            </Pressable>

            <View style={styles.topActions}>
              <Pressable
                onPress={() =>
                  setViewMode((prev) => (prev === 'LIST' ? 'MAP' : 'LIST'))
                }
                style={styles.iconPill}
              >
                <Ionicons
                  name={viewMode === 'LIST' ? 'map-outline' : 'list-outline'}
                  size={18}
                  color="#FFFFFF"
                />
              </Pressable>
              <Pressable
                onPress={() => router.push('/(tabs)/account')}
                style={styles.avatarCircle}
              >
                <Text style={styles.avatarText}>{initials}</Text>
              </Pressable>
            </View>
          </View>

          <View style={styles.heroCountRow}>
            <Text style={styles.heroTitle}>{t(locale, 'navTonight')}</Text>
            <Text style={styles.heroCount}>
              {totalRemaining} items {t(locale, 'leftLabel')}
            </Text>
          </View>

          {/* Search */}
          <View style={styles.searchWrap}>
            <Ionicons name="search" size={16} color="#5E6B63" />
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder={t(locale, 'searchPlaceholder')}
              placeholderTextColor="#6E7A72"
              style={styles.searchInput}
            />
          </View>

          {/* Diet & Quick Filter Chips */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterScroll}
          >
            {(
              [
                { key: 'ALL', label: t(locale, 'dietAll') },
                { key: 'VEG', label: t(locale, 'dietVeg') },
                { key: 'EGG', label: t(locale, 'dietEgg') },
                { key: 'NON_VEG', label: t(locale, 'dietNonVeg') },
              ] as Array<{ key: DietFilter; label: string }>
            ).map((opt) => (
              <Pressable
                key={opt.key}
                onPress={() => setDietFilter(opt.key)}
                style={[
                  styles.filterChip,
                  dietFilter === opt.key && styles.filterChipActive,
                ]}
              >
                <Text
                  style={[
                    styles.filterChipText,
                    dietFilter === opt.key && styles.filterChipTextActive,
                  ]}
                >
                  {opt.label}
                </Text>
              </Pressable>
            ))}

            <Pressable
              onPress={() => setBefore9Pm((p) => !p)}
              style={[styles.filterChip, before9Pm && styles.filterChipActive]}
            >
              <Text
                style={[
                  styles.filterChipText,
                  before9Pm && styles.filterChipTextActive,
                ]}
              >
                Before 9 PM
              </Text>
            </Pressable>

            <Pressable
              onPress={() => setUnder200((p) => !p)}
              style={[styles.filterChip, under200 && styles.filterChipActive]}
            >
              <Text
                style={[
                  styles.filterChipText,
                  under200 && styles.filterChipTextActive,
                ]}
              >
                Under ₹200
              </Text>
            </Pressable>
          </ScrollView>
        </View>
      </View>

      {/* Your Usuals Strip */}
      {favorites.length > 0 ? (
        <View style={[styles.sectionPad, { maxWidth, alignSelf: 'center', width: '100%' }]}>
          <Text style={styles.sectionHeading}>{t(locale, 'favouritesHeading')}</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 10 }}
          >
            {favorites.map((fav) => (
              <Pressable
                key={fav.locationId}
                onPress={() => setSearch(fav.businessName)}
                style={styles.usualChip}
              >
                <Ionicons name="notifications" size={14} color="#0B5D3B" />
                <View>
                  <Text style={styles.usualName}>{fav.businessName}</Text>
                  <Text style={styles.usualMeta}>
                    {fav.neighborhood} · {fav.activeListingCount} live
                  </Text>
                </View>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      ) : null}

      {/* Map View Switcher */}
      {viewMode === 'MAP' ? (
        <View style={[styles.sectionPad, { maxWidth, alignSelf: 'center', width: '100%' }]}>
          <View style={styles.mapCard}>
            <Text style={styles.mapTitle}>
              Area Pins in {locality.city}
            </Text>
            <View style={styles.pinGrid}>
              {LAKHIMPUR_LOCALITIES.map((loc) => {
                const selected = loc.labelEn === locality.labelEn;
                return (
                  <Pressable
                    key={loc.id}
                    onPress={() => setLocality(loc)}
                    style={[styles.pinBtn, selected && styles.pinBtnActive]}
                  >
                    <Ionicons
                      name="location"
                      size={14}
                      color={selected ? '#FFFFFF' : '#0B5D3B'}
                    />
                    <Text
                      style={[
                        styles.pinText,
                        selected && styles.pinTextActive,
                      ]}
                    >
                      {locale === 'hi' ? loc.labelHi : loc.labelEn}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </View>
      ) : null}

      <View style={[styles.sectionPad, { maxWidth, alignSelf: 'center', width: '100%' }]}>
        <Text style={styles.sectionHeading}>{t(locale, 'allNearbyHeading')}</Text>
      </View>
    </View>
  );

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <FlatList
        key={numColumns}
        data={items}
        numColumns={numColumns}
        keyExtractor={(item) => item.id}
        renderItem={renderCard}
        ListHeaderComponent={headerComponent}
        contentContainerStyle={{ paddingBottom: 30 }}
        columnWrapperStyle={
          numColumns > 1
            ? { maxWidth, alignSelf: 'center', width: '100%', paddingHorizontal: 10 }
            : undefined
        }
        ItemSeparatorComponent={() => <View style={{ height: 14 }} />}
        refreshControl={
          <RefreshControl
            refreshing={isFetching && !isLoading}
            onRefresh={() => void refetch()}
          />
        }
        ListEmptyComponent={
          isLoading ? (
            <ActivityIndicator color="#0B5D3B" style={{ marginTop: 32 }} />
          ) : (
            <View style={[styles.emptyBox, { maxWidth: 520, alignSelf: 'center' }]}>
              <Text style={styles.emptyText}>
                {isError ? t(locale, 'offlineRetry') : t(locale, 'noDeals')}
              </Text>
              <Pressable onPress={() => void refetch()} style={styles.retryBtn}>
                <Text style={styles.retryBtnText}>{t(locale, 'retry')}</Text>
              </Pressable>
            </View>
          )
        }
      />

      {/* Locality Modal */}
      <Modal
        visible={locModalOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setLocModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>{t(locale, 'pickupNear')}</Text>
            <Pressable onPress={() => void handleUseGps()} style={styles.gpsBtn}>
              <Ionicons name="navigate" size={16} color="#FFFFFF" />
              <Text style={styles.gpsBtnText}>{t(locale, 'useGps')}</Text>
            </Pressable>
            {gpsStatusMsg ? (
              <Text style={styles.gpsErr}>{gpsStatusMsg}</Text>
            ) : null}
            {LAKHIMPUR_LOCALITIES.map((loc) => (
              <Pressable
                key={loc.id}
                onPress={() => {
                  setLocality(loc);
                  setLocModalOpen(false);
                }}
                style={[
                  styles.locOption,
                  locality.labelEn === loc.labelEn && styles.locOptionActive,
                ]}
              >
                <Text style={styles.locOptionText}>
                  {locale === 'hi' ? loc.labelHi : loc.labelEn} · {loc.city}
                </Text>
              </Pressable>
            ))}
            <Pressable
              onPress={() => setLocModalOpen(false)}
              style={styles.closeBtn}
            >
              <Text style={styles.closeBtnText}>{t(locale, 'close')}</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F6F1E7' },
  centerWrap: { width: '100%', alignSelf: 'center', gap: 12 },
  heroBanner: {
    backgroundColor: '#0B5D3B',
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 18,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
  },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  locPill: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  locCity: { color: '#FFFFFF', fontSize: 15, fontWeight: '900' },
  locArea: { color: '#D1FAE5', fontSize: 12, fontWeight: '600' },
  topActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  iconPill: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#F3C64F',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: '#18221D', fontSize: 15, fontWeight: '900' },
  heroCountRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' },
  heroTitle: { color: '#FFFFFF', fontSize: 28, fontWeight: '900', letterSpacing: -0.5 },
  heroCount: { color: '#A7F3D0', fontSize: 13, fontWeight: '800' },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  searchInput: { flex: 1, fontSize: 13, color: '#18221D' },
  filterScroll: { gap: 8, paddingVertical: 2 },
  filterChip: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
    backgroundColor: 'rgba(255,255,255,0.1)',
    paddingHorizontal: 13,
    paddingVertical: 7,
  },
  filterChipActive: { backgroundColor: '#F6F1E7', borderColor: '#F6F1E7' },
  filterChipText: { color: '#ECFDF5', fontSize: 12, fontWeight: '800' },
  filterChipTextActive: { color: '#0B5D3B' },
  sectionPad: { paddingHorizontal: 16, gap: 8 },
  sectionHeading: { fontSize: 16, fontWeight: '900', color: '#18221D' },
  usualChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E6DFD1',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  usualName: { fontSize: 13, fontWeight: '800', color: '#18221D' },
  usualMeta: { fontSize: 11, color: '#5E6B63' },
  mapCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#E6DFD1',
    padding: 14,
    gap: 10,
  },
  mapTitle: { fontSize: 13, fontWeight: '900', color: '#18221D' },
  pinGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pinBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#CBE2D2',
    backgroundColor: '#F2F8F4',
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  pinBtnActive: { backgroundColor: '#0B5D3B', borderColor: '#0B5D3B' },
  pinText: { fontSize: 12, fontWeight: '800', color: '#0B5D3B' },
  pinTextActive: { color: '#FFFFFF' },
  card: {
    marginHorizontal: 16,
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: '#E6DFD1',
    overflow: 'hidden',
  },
  imageWrap: { height: 160, position: 'relative' },
  cardImage: { width: '100%', height: '100%' },
  stockBadge: {
    position: 'absolute',
    top: 10,
    left: 10,
    borderRadius: 999,
    backgroundColor: '#EFF7F1',
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  stockBadgeText: { fontSize: 11, fontWeight: '900', color: '#0B5D3B' },
  bellBtn: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.92)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bellBtnActive: { backgroundColor: '#E3F2EA' },
  cardBody: { padding: 14, gap: 8 },
  titleRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  cardTitle: { fontSize: 16, fontWeight: '900', color: '#18221D' },
  storeLine: { fontSize: 12, fontWeight: '700', color: '#0B5D3B', marginTop: 2 },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  typePill: {
    borderRadius: 999,
    backgroundColor: '#F6F1E7',
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  typePillText: { fontSize: 10, fontWeight: '800', color: '#4F5B54' },
  portionText: { fontSize: 11, fontWeight: '600', color: '#5E6B63' },
  ratingText: { fontSize: 11, fontWeight: '800', color: '#8A5A00' },
  priceRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  priceLeft: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', gap: 6 },
  priceNow: { fontSize: 20, fontWeight: '900', color: '#0B5D3B' },
  priceWorth: {
    fontSize: 12,
    color: '#6E7A72',
    textDecorationLine: 'line-through',
  },
  goneText: { fontSize: 11, fontWeight: '700', color: '#5E6B63' },
  feeTag: { fontSize: 11, fontWeight: '800', color: '#5E6B63' },
  desc: { fontSize: 12, color: '#4F5B54', lineHeight: 17 },
  emptyBox: {
    margin: 20,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#E6DFD1',
    padding: 20,
    alignItems: 'center',
    gap: 10,
  },
  emptyText: { fontSize: 13, color: '#5E6B63', textAlign: 'center' },
  retryBtn: {
    backgroundColor: '#0B5D3B',
    borderRadius: 12,
    paddingHorizontal: 18,
    paddingVertical: 9,
  },
  retryBtnText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    gap: 10,
  },
  modalTitle: { fontSize: 17, fontWeight: '900', color: '#18221D' },
  gpsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#0B5D3B',
    borderRadius: 12,
    paddingVertical: 11,
  },
  gpsBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  gpsErr: { fontSize: 12, color: '#B45309' },
  locOption: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E6DFD1',
    backgroundColor: '#FBF9F4',
    padding: 12,
  },
  locOptionActive: { borderColor: '#0B5D3B', backgroundColor: '#EFF7F1' },
  locOptionText: { fontSize: 13, fontWeight: '800', color: '#18221D' },
  closeBtn: { alignItems: 'center', paddingVertical: 10 },
  closeBtnText: { fontSize: 13, fontWeight: '800', color: '#5E6B63' },
});
