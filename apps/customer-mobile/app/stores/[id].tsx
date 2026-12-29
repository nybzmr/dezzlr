import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { formatInr, includedFees, StorefrontDetailResponse } from '@dezzlr/shared';
import { ShopImage } from '../../src/components/ShopImage';
import { DietaryBadge } from '../../src/components/DietaryBadge';
import { PickupSlotBanner } from '../../src/components/PickupSlotBanner';
import { useMobile } from '../../src/context/MobileContext';
import { t } from '../../src/i18n/translations';
import { mobileFetch } from '../../src/lib/api';

export default function StoreScreen() {
  const params = useLocalSearchParams<{ id: string; dietaryType?: string; maxTotalPaise?: string; pickupEndBy21Ist?: string }>();
  const { locale, locality } = useMobile();
  const hi = locale === 'hi';
  const query = new URLSearchParams({ lat: String(locality.lat), lng: String(locality.lng) });
  const filters = ['dietaryType', 'maxTotalPaise', 'pickupEndBy21Ist'] as const;
  for (const key of filters) {
    const value = params[key];
    if (value) query.set(key, value);
  }
  const path = `/discovery/stores/${params.id}?${query}`;
  const { data, isLoading, isFetching, isError, refetch } = useQuery({
    queryKey: ['store', path],
    queryFn: () => mobileFetch<StorefrontDetailResponse>(path, { auth: false }),
  });

  return (
    <SafeAreaView style={styles.page} edges={['bottom']}>
      <Stack.Screen options={{ title: data?.store.businessName ?? (hi ? 'दुकान' : 'Shop') }} />
      <FlatList
        contentContainerStyle={styles.list}
        data={data?.listings ?? []}
        keyExtractor={item => item.id}
        refreshing={isFetching && !isLoading}
        onRefresh={() => void refetch()}
        ListHeaderComponent={data ? (
          <View style={styles.card}>
            <ShopImage path={data.store.coverImageUrl} style={styles.cover} />
            <Text accessibilityRole="header" style={styles.heading}>{data.store.businessName}</Text>
            <Text>{data.location.name} · {data.location.addressLine1}, {data.location.city}</Text>
            {data.store.openingHoursText && <Text>{data.store.openingHoursText}</Text>}
            {data.store.publicDescription && <Text>{data.store.publicDescription}</Text>}
            <Text style={styles.note}>FSSAI {data.store.fssaiLicenseNo}</Text>
            {filters.some(key => params[key]) && (
              <Pressable accessibilityRole="button" onPress={() => router.replace(`/stores/${params.id}`)}>
                <Text style={styles.link}>{hi ? 'फ़िल्टर हटाएँ' : 'Clear filters and show all items'}</Text>
              </Pressable>
            )}
          </View>
        ) : undefined}
        ListEmptyComponent={isLoading ? <ActivityIndicator color="#0B5D3B" /> : (
          <View style={styles.card}>
            <Text>{isError ? t(locale, 'offlineRetry') : hi ? 'अभी कोई आइटम उपलब्ध नहीं है।' : 'No matching items available right now.'}</Text>
            <Pressable accessibilityRole="button" onPress={() => void refetch()}>
              <Text style={styles.link}>{t(locale, 'retry')}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => router.replace('/(tabs)')}>
              <Text style={styles.link}>{hi ? 'दूसरी दुकानें देखें' : 'Browse other shops'}</Text>
            </Pressable>
          </View>
        )}
        renderItem={({ item }) => (
          <Pressable style={styles.card} accessibilityRole="button" onPress={() => router.push(`/listing/${item.id}`)}>
            <ShopImage path={item.imageUrl} style={styles.cover} />
            <DietaryBadge dietaryType={item.dietaryType} allergens={item.allergens}
              dietaryTags={item.dietaryTags} locale={locale} compact />
            <Text style={styles.heading}>{item.title}</Text>
            {item.portionLabel && <Text>{item.portionLabel}</Text>}
            <PickupSlotBanner pickupStart={item.pickupStart} pickupEnd={item.pickupEnd} locale={locale} variant="card" />
            <Text style={styles.link}>{formatInr(item.estimatedTotalPayablePaise)} · {item.availableQty} {t(locale, 'leftLabel')}</Text>
            <Text style={styles.note}>{includedFees(locale, item.estimatedPlatformFeePaise, item.estimatedPlatformFeeTaxPaise)}</Text>
          </Pressable>
        )}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#F6F1E7' },
  list: { padding: 16, gap: 14, maxWidth: 760, width: '100%', alignSelf: 'center' },
  card: { borderRadius: 20, backgroundColor: 'white', padding: 14, gap: 8 },
  cover: { height: 150, width: '100%', borderRadius: 14 },
  heading: { fontSize: 19, fontWeight: '800', color: '#18221D' },
  link: { fontSize: 16, color: '#0B5D3B', fontWeight: '800', paddingVertical: 8 },
  note: { fontSize: 13, color: '#4F5B54' },
});
