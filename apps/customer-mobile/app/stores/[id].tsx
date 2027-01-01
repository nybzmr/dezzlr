import { bookingLabel } from '@dezzlr/shared';
import { useBookingWindow } from '../../src/lib/useBookingWindow';
import { useState } from 'react';
import { Reviews } from '../../src/components/Reviews';
import { BasketBar } from '../../src/context/Basket';
import {
  Alert,
  Linking,
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import {
  matchesItem,
  formatInr,
  includedFees,
  StorefrontDetailResponse,
  formatListingCategoryLabel,
  formatDietaryTypeLabel,
} from '@dezzlr/shared';
import { ShopImage } from '../../src/components/ShopImage';
import { DietaryBadge } from '../../src/components/DietaryBadge';
import { PickupSlotBanner } from '../../src/components/PickupSlotBanner';
import { useMobile } from '../../src/context/MobileContext';
import { t } from '../../src/i18n/translations';
import { mobileFetch } from '../../src/lib/api';

function BookingDeadline({ end, locale }: { end: string; locale: string }) {
  const timestamp = Date.parse(end);
  const open = useBookingWindow(timestamp);
  const text = bookingLabel(timestamp, locale, open);
  return <Text style={styles.note}>{text}</Text>;
}

export default function StoreScreen() {
  const params = useLocalSearchParams<{
    id: string;
    q?: string;
    dietaryType?: string;
    maxTotalPaise?: string;
    category?: string;
    excludeAllergen?: string;
    pickupWithinHours?: string;
  }>();
  const { locale, locality, session, isFavorited, toggleFavorite } = useMobile();
  const [search, setSearch] = useState(typeof params.q === 'string' ? params.q : '');
  const [category, setCategory] = useState('');
  const [diet, setDiet] = useState('');
  const [saving, setSaving] = useState(false);
  const hi = locale === 'hi';
  const query = new URLSearchParams({ lat: String(locality.lat), lng: String(locality.lng) });
  const filters = [
    'dietaryType',
    'maxTotalPaise',
    'category',
    'excludeAllergen',
    'pickupWithinHours',
  ] as const;
  for (const key of filters) {
    const value = params[key];
    if (value) query.set(key, value);
  }
  const path = `/discovery/stores/${params.id}?${query}`;
  const { data, isLoading, isFetching, isError, refetch } = useQuery({
    queryKey: ['store', path],
    queryFn: () => mobileFetch<StorefrontDetailResponse>(path, { auth: false }),
  });

  const rows = data?.listings ?? [];
  const matches = rows.filter(
    (i) => matchesItem(i, search) && (!category || i.category === category) && (!diet || i.dietaryType === diet),
  );
  const choose = (
    values: string[],
    current: string,
    select: (v: string) => void,
    label: (v: string) => string,
  ) =>
    values.length > 1 && (
      <View style={styles.wrap}>
        {['', ...values].map((v) => (
          <Pressable
            key={v}
            onPress={() => select(v)}
            style={[styles.chip, current === v && { backgroundColor: '#0B5D3B' }]}
          >
            <Text
              style={{
                fontWeight: '700',
                fontSize: 12,
                color: current === v ? 'white' : '#0B5D3B',
              }}
            >
              {v ? label(v) : hi ? 'सभी' : 'All'}
            </Text>
          </Pressable>
        ))}
      </View>
    );
  async function follow() {
    if (!session) return router.push('/(tabs)/account');
    try {
      setSaving(true);
      await toggleFavorite(params.id);
    } catch {
      Alert.alert(t(locale, 'offlineRetry'));
    } finally {
      setSaving(false);
    }
  }
  return (
    <SafeAreaView style={styles.page} edges={['bottom']}>
      <Stack.Screen options={{ title: data?.store.businessName ?? (hi ? 'दुकान' : 'Shop') }} />
      <FlatList
        contentContainerStyle={styles.list}
        data={matches}
        keyExtractor={(item) => item.id}
        refreshing={isFetching && !isLoading}
        onRefresh={() => void refetch()}
        ListHeaderComponent={
          data ? (
            <View style={{ gap: 14 }}>
              <View style={styles.card}>
                <ShopImage path={data.store.coverImageUrl} style={styles.cover} />
                <Text accessibilityRole="header" style={styles.heading}>
                  {data.store.businessName}
                </Text>
                <Text style={styles.note}>
                  {data.location.name} · {data.location.addressLine1}, {data.location.city} ·{' '}
                  {(data.location.distanceMeters / 1000).toFixed(1)} km
                </Text>
                {data.location.reviewCount > 0 && (
                  <Text style={styles.note}>
                    ★ {data.location.avgRating.toFixed(1)} ({data.location.reviewCount})
                  </Text>
                )}
                <View style={styles.wrap}>
                  <Pressable style={styles.chip} disabled={saving} onPress={() => void follow()}>
                    <Text style={styles.action}>
                      {isFavorited(params.id)
                        ? hi
                          ? 'अलर्ट चालू'
                          : 'Following'
                        : hi
                          ? 'अलर्ट पाएँ'
                          : 'Follow shop'}
                    </Text>
                  </Pressable>
                  <Pressable
                    style={styles.chip}
                    onPress={() =>
                      void Linking.openURL(
                        `https://www.google.com/maps/search/?api=1&query=${data.location.lat},${data.location.lng}`,
                      )
                    }
                  >
                    <Text style={styles.action}>{hi ? 'रास्ता देखें' : 'Directions'} ↗</Text>
                  </Pressable>
                </View>
                {data.otherLocations
                  .filter((l) => l.id !== data.location.id)
                  .map((l) => (
                    <Pressable key={l.id} onPress={() => router.replace(`/stores/${l.id}`)}>
                      <Text style={styles.action}>
                        {l.name} · {l.neighborhood} →
                      </Text>
                    </Pressable>
                  ))}
                {data.store.openingHoursText && <Text>{data.store.openingHoursText}</Text>}
                {data.store.publicDescription && <Text>{data.store.publicDescription}</Text>}
                <Text style={styles.note}>FSSAI {data.store.fssaiLicenseNo}</Text>
                {filters.some((key) => params[key]) && (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => router.replace(`/stores/${params.id}`)}
                  >
                    <Text style={styles.link}>
                      {hi ? 'फ़िल्टर हटाएँ' : 'Clear filters and show all items'}
                    </Text>
                  </Pressable>
                )}
              </View>
              <Text style={styles.heading}>
                {hi ? 'उपलब्ध आइटम' : 'Available items'} · {matches.length}
              </Text>
              <TextInput value={search} onChangeText={setSearch} maxLength={100}
                accessibilityLabel={hi ? 'इस दुकान में खोजें' : 'Search this shop'}
                placeholder={hi ? 'इस दुकान में खोजें' : 'Search this shop'}
                placeholderTextColor="#52635c"
                style={{ padding: 12, color: '#18221D', backgroundColor: 'white', borderRadius: 12 }} />
              {search || category || diet ? (
                <Pressable onPress={() => { setSearch(''); setCategory(''); setDiet(''); }}>
                  <Text style={styles.link}>{hi ? 'खोज और फ़िल्टर हटाएँ' : 'Clear shop search and filters'}</Text>
                </Pressable>
              ) : null}
              {choose(
                [...new Set(rows.map((i) => i.category))],
                category,
                setCategory,
                formatListingCategoryLabel,
              )}
              {choose([...new Set(rows.map((i) => i.dietaryType))], diet, setDiet, (v) =>
                formatDietaryTypeLabel(v),
              )}
            </View>
          ) : undefined
        }
        ListFooterComponent={<Reviews items={data?.reviews ?? []} />}
        ListEmptyComponent={
          isLoading ? (
            <ActivityIndicator color="#0B5D3B" />
          ) : (
            <View style={styles.card}>
              <Text>
                {isError
                  ? t(locale, 'offlineRetry')
                  : hi
                    ? 'अभी कोई आइटम उपलब्ध नहीं है।'
                    : 'No matching items available right now.'}
              </Text>
              <Pressable accessibilityRole="button" onPress={() => void refetch()}>
                <Text style={styles.link}>{t(locale, 'retry')}</Text>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={() => router.replace('/(tabs)')}>
                <Text style={styles.link}>{hi ? 'दूसरी दुकानें देखें' : 'Browse other shops'}</Text>
              </Pressable>
            </View>
          )
        }
        renderItem={({ item }) => (
          <Pressable
            style={styles.card}
            accessibilityRole="button"
            onPress={() => router.push(`/listing/${item.id}`)}
          >
            <ShopImage path={item.imageUrl} style={styles.cover} />
            <DietaryBadge
              dietaryType={item.dietaryType}
              allergens={item.allergens}
              dietaryTags={item.dietaryTags}
              locale={locale}
              compact
            />
            <Text style={styles.heading}>{item.title}</Text>
            <Text style={styles.note} numberOfLines={2}>
              {item.description}
            </Text>
            {item.portionLabel && <Text>{item.portionLabel}</Text>}
            {item.availableQty > 0 && <BookingDeadline end={item.pickupEnd} locale={locale} />}
            <PickupSlotBanner
              pickupStart={item.pickupStart}
              pickupEnd={item.pickupEnd}
              locale={locale}
              variant="card"
            />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
              <Text style={styles.link}>{formatInr(item.estimatedTotalPayablePaise)}</Text>
              <Text style={{ textDecorationLine: 'line-through', color: '#647069' }}>
                {formatInr(item.originalPricePaise)}
              </Text>
              <Text style={styles.note}>
                {item.availableQty > 0
                  ? `${item.availableQty} ${t(locale, 'leftLabel')}`
                  : (hi ? 'बिक गया' : 'Sold out')}
              </Text>
              <Text style={[styles.action, { marginLeft: 'auto' }]}>{hi ? 'देखें' : 'View'} ›</Text>
            </View>
            <Text style={styles.note}>
              {includedFees(
                locale,
                item.estimatedPlatformFeePaise,
                item.estimatedPlatformFeeTaxPaise,
              )}
            </Text>
          </Pressable>
        )}
      />
      <BasketBar />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#F6F1E7' },
  list: { padding: 16, gap: 14, maxWidth: 760, width: '100%', alignSelf: 'center' },
  wrap: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  chip: { padding: 12, borderRadius: 16, backgroundColor: '#E4F3EB' },
  action: { fontWeight: '800', fontSize: 14, color: '#0B5D3B' },
  card: {
    borderColor: '#E6DFD1',
    borderWidth: 1,
    borderRadius: 20,
    backgroundColor: 'white',
    padding: 14,
    gap: 8,
  },
  cover: { height: 150, width: '100%', borderRadius: 14 },
  heading: { fontSize: 19, fontWeight: '800', color: '#18221D' },
  link: { fontSize: 16, color: '#0B5D3B', fontWeight: '800', paddingVertical: 8 },
  note: { fontSize: 13, color: '#4F5B54' },
});
