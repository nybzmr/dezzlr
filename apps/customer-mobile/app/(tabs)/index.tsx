import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import {
  ALLERGENS,
  DIETARY_TYPES,
  DiscoveryStoreSummary,
  formatAllergenLabel,
  formatInr,
  formatListingCategoryLabel,
  includedFees,
  LISTING_CATEGORIES,
} from '@dezzlr/shared';
import { ShopImage } from '../../src/components/ShopImage';
import { TaskScreen } from '../../src/components/TaskScreen';
import { useMobile } from '../../src/context/MobileContext';
import { t } from '../../src/i18n/translations';
import { mobileFetch } from '../../src/lib/api';

const defaults = {
  dietaryType: '',
  category: '',
  excluded: [] as string[],
  price: 0,
  hours: 0,
  radius: 8,
};
const sorts = [
  ['distance', 'Nearest', 'सबसे नज़दीकी'],
  ['rating', 'Top rated', 'उच्च रेटिंग'],
  ['price_asc', 'Lowest price', 'कम कीमत'],
  ['pickup_soonest', 'Soonest pickup', 'जल्द पिकअप'],
] as const;
function Choice({
  active,
  label,
  onPress,
}: {
  active: boolean;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={[s.choice, active && s.selected]}
    >
      <Text style={[s.bold, active && { color: 'white' }]}>{label}</Text>
    </Pressable>
  );
}

export default function TonightScreen() {
  const { session, locale, locality, radiusKm, setRadiusKm, isFavorited, toggleFavorite } =
    useMobile();
  const hi = locale === 'hi';
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [sort, setSort] = useState(0);
  const [filters, setFilters] = useState({
    ...defaults,
    radius: radiusKm,
    dietaryType:
      session?.user.dietPreference === 'ALL'
        ? ''
        : (session?.user.dietPreference ?? ('' as string)),
  });
  const [draft, setDraft] = useState(defaults);
  const [modal, setModal] = useState<'sort' | 'filters' | null>(null);
  const [map, setMap] = useState(false);
  const [pin, setPin] = useState('');
  const [updating, setUpdating] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setQ(search.trim()), 280);
    return () => clearTimeout(timer);
  }, [search]);
  const applied = new URLSearchParams();
  if (filters.category) applied.set('category', filters.category);
  if (filters.dietaryType) applied.set('dietaryType', filters.dietaryType);
  if (filters.excluded.length) applied.set('excludeAllergen', filters.excluded.join(','));
  if (filters.price) applied.set('maxTotalPaise', String(filters.price * 100 - 1));
  if (filters.hours) applied.set('pickupWithinHours', String(filters.hours));
  const count =
    [filters.category, filters.dietaryType, filters.price, filters.hours, radiusKm !== 8].filter(
      Boolean,
    ).length + filters.excluded.length;
  const params = new URLSearchParams(applied.toString());
  params.set('lat', String(locality.lat));
  params.set('lng', String(locality.lng));
  params.set('radiusKm', String(radiusKm));
  params.set('limit', '40');
  params.set('sort', sorts[sort]![0]);
  if (q) params.set('q', q);
  const path = '/discovery/stores?' + params;
  const { data, isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: ['mobile-discovery', path],
    queryFn: () => mobileFetch<{ items: DiscoveryStoreSummary[] }>(path, { auth: false }),
  });
  const items = data?.items ?? [];
  const followed = items.filter((i) => isFavorited(i.locationId));
  const selected = items.find((i) => i.locationId === pin) ?? items[0];
  function go(shop: DiscoveryStoreSummary) {
    const filters = new URLSearchParams(applied.toString());
    if (q && shop.matchingItems?.length) filters.set('q', q);
    router.push(`/stores/${shop.locationId}?${filters}`);
  }
  async function follow(id: string) {
    if (!session) return router.push('/(tabs)/account');
    if (updating) return;
    try {
      setUpdating(id);
      await toggleFavorite(id);
    } catch {
      Alert.alert(hi ? 'फिर कोशिश करें' : 'Could not update shop alerts');
    } finally {
      setUpdating('');
    }
  }
  const clear = () => {
    setFilters(defaults);
    setRadiusKm(8);
  };
  const choose = (
    key: 'hours' | 'radius' | 'price',
    values: number[],
    label: (v: number) => string,
  ) => (
    <View style={s.wrap}>
      {values.map((v) => (
        <Choice
          key={v}
          active={draft[key] === v}
          label={label(v)}
          onPress={() => setDraft({ ...draft, [key]: v })}
        />
      ))}
    </View>
  );
  const any = hi ? 'सभी' : 'Any';
  const header = (
    <View style={s.header}>
      <View style={s.hero}>
        <Text style={s.heading}>
          {hi ? 'आपके पास के बेकरी और स्टोर' : 'Nearby Bakeries & Stores'}
        </Text>
        <Text style={s.subtitle}>
          {hi
            ? 'आसपास की बेकरी और कैफ़े से आज के पिकअप चुनें।'
            : 'Explore verified neighborhood bakeries, cafes, and kitchens offering fresh surplus pickup today.'}
        </Text>
        <Pressable style={s.mapSwitch} onPress={() => setMap(!map)}>
          <Ionicons name={map ? 'list' : 'map-outline'} color="#F3C64F" size={17} />
          <Text style={s.white}>
            {map ? (hi ? 'सूची' : 'List view') : hi ? 'नक्शा' : 'Map view'}
          </Text>
        </Pressable>
      </View>
      <View style={s.search}>
        <Ionicons name="search" size={19} color="#647069" />
        <TextInput
          style={s.input}
          placeholderTextColor="#647069"
          maxLength={100}
          value={search}
          onChangeText={setSearch}
          placeholder={hi ? 'आइटम, दुकान या इलाका खोजें' : 'Search items, shops or areas'}
          accessibilityLabel={t(locale, 'searchPlaceholder')}
        />
        {!!search && (
          <Pressable accessibilityLabel="Clear search" onPress={() => setSearch('')}>
            <Ionicons name="close-circle" size={20} color="#647069" />
          </Pressable>
        )}
      </View>
      <View style={s.wrap}>
        <Pressable
          style={[s.choice, !!count && s.selected]}
          onPress={() => {
            setDraft({ ...filters, radius: radiusKm });
            setModal('filters');
          }}
        >
          <Ionicons name="options-outline" size={18} color={count ? 'white' : '#18221D'} />
          <Text style={[s.bold, !!count && { color: 'white' }]}>
            {hi ? 'फ़िल्टर' : 'Filters'}
            {count ? ' · ' + count : ''}
          </Text>
        </Pressable>
        <Pressable style={s.choice} onPress={() => setModal('sort')}>
          <Text style={s.bold}>{sorts[sort]![hi ? 2 : 1]} ▾</Text>
        </Pressable>
        {!!count && (
          <Pressable style={s.choice} onPress={clear}>
            <Text style={s.link}>{hi ? 'हटाएँ' : 'Clear'}</Text>
          </Pressable>
        )}
      </View>
      {followed.length > 0 && (
        <>
          <Text style={s.eyebrow}>{t(locale, 'favouritesHeading')}</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 8 }}
          >
            {followed.map((shop) => (
              <Pressable key={shop.locationId} onPress={() => go(shop)} style={s.choice}>
                <Ionicons name="notifications" size={16} color="#0B5D3B" />
                <Text style={s.bold}>{shop.businessName}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </>
      )}
      {map && selected && <ShopMap stores={items} current={selected} select={setPin} />}
      <Text style={s.eyebrow}>
        {hi ? 'आस-पास की दुकानें' : 'Nearby shops'} · {items.length}
      </Text>
    </View>
  );
  return (
    <View style={s.page}>
      <FlatList
        style={{ flex: 1 }}
        contentContainerStyle={s.content}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={header}
        data={map && selected ? [selected, ...items.filter((i) => i !== selected)] : items}
        keyExtractor={(item) => item.locationId}
        refreshing={isFetching && !isLoading}
        onRefresh={() => void refetch()}
        ListEmptyComponent={
          isLoading ? (
            <ActivityIndicator color="#0B5D3B" />
          ) : (
            <View style={s.empty}>
              <Text style={s.name}>
                {isError
                  ? t(locale, 'offlineRetry')
                  : hi
                    ? 'कोई दुकान नहीं मिली'
                    : 'No matching shops'}
              </Text>
              <Choice
                active
                label={isError ? t(locale, 'retry') : hi ? 'सभी देखें' : 'Reset search and filters'}
                onPress={() => {
                  if (isError) void refetch();
                  else {
                    clear();
                    setSearch('');
                  }
                }}
              />
            </View>
          )
        }
        renderItem={({ item }) => {
          const saved = isFavorited(item.locationId);
          return (
            <View style={s.card}>
              <Pressable accessibilityRole="button" onPress={() => go(item)}>
                <View>
                  <ShopImage
                    path={item.coverImageUrl}
                    style={{ width: '100%', height: 176, backgroundColor: '#EAE4D7' }}
                  />
                  <View style={s.badge}>
                    <Text style={s.white}>
                      {item.activeListingCount}{' '}
                      {hi
                        ? 'उपलब्ध आइटम'
                        : item.activeListingCount === 1
                          ? 'listing available'
                          : 'listings available'}
                    </Text>
                  </View>
                  <View style={s.logo}>
                    {item.logoUrl ? (
                      <ShopImage
                        path={item.logoUrl}
                        style={{ height: 40, width: 40, borderRadius: 13 }}
                      />
                    ) : (
                      <Text style={s.logoText}>{item.businessName.slice(0, 1)}</Text>
                    )}
                  </View>
                </View>
                <View style={s.body}>
                  <View style={s.between}>
                    <Text style={s.eyebrow}>{formatListingCategoryLabel(item.businessType)}</Text>
                    {item.reviewCount > 0 && (
                      <Text style={s.bold}>
                        ★ {item.avgRating.toFixed(1)} ({item.reviewCount})
                      </Text>
                    )}
                  </View>
                  <Text style={s.name}>{item.businessName}</Text>
                  <Text style={s.muted}>
                    <Ionicons name="location-outline" size={14} color="#0B5D3B" />{' '}
                    {item.neighborhood}, {item.city} · {(item.distanceMeters / 1000).toFixed(1)} km
                  </Text>
                  <View style={s.priceRow}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={s.muted}>{hi ? 'शुरुआती मूल्य' : 'Offers starting from'}</Text>
                      <Text style={s.price}>{formatInr(item.startingFromTotalPaise)}</Text>
                      <Text style={s.muted}>
                        {includedFees(
                          locale,
                          item.startingPlatformFeePaise,
                          item.startingPlatformFeeTaxPaise,
                        )}
                      </Text>
                    </View>
                    <Text style={s.link}>{hi ? 'दुकान देखें' : 'View store'} ›</Text>
                  </View>
                </View>
              </Pressable>
              {item.matchingItems?.map(match => (
                <Pressable key={match.id} accessibilityRole="button"
                  onPress={() => router.push(`/listing/${match.id}`)}
                  style={{ padding: 14, borderTopWidth: 1, borderColor: '#E6DFD1' }}>
                  <Text style={s.link}>{match.title} · {formatInr(match.totalPaise)} ›</Text>
                </Pressable>
              ))}
              <Pressable
                disabled={!!updating}
                accessibilityRole="button"
                accessibilityLabel={'Shop alerts ' + item.businessName}
                accessibilityState={{ selected: saved }}
                style={[s.bell, saved && { backgroundColor: '#F3C64F' }]}
                onPress={() => void follow(item.locationId)}
              >
                <Ionicons
                  name={saved ? 'notifications' : 'notifications-outline'}
                  size={19}
                  color="#18221D"
                />
              </Pressable>
            </View>
          );
        }}
      />
      <TaskScreen visible={!!modal} onClose={() => setModal(null)}>
        <View style={s.between}>
          <Text style={s.name}>
            {modal === 'sort' ? (hi ? 'क्रम' : 'Sort stores') : hi ? 'फ़िल्टर' : 'Filters'}
          </Text>
          <Pressable onPress={() => setModal(null)} accessibilityLabel={t(locale, 'close')}>
            <Ionicons name="close" size={26} />
          </Pressable>
        </View>
        {modal === 'sort' ? (
          sorts.map((option, i) => (
            <Choice
              key={option[0]}
              active={sort === i}
              label={option[hi ? 2 : 1]}
              onPress={() => {
                setSort(i);
                setModal(null);
              }}
            />
          ))
        ) : (
          <>
            <Text style={s.eyebrow}>{hi ? 'श्रेणी' : 'Category'}</Text>
            <View style={s.wrap}>
              {['', ...LISTING_CATEGORIES].map((c) => (
                <Choice
                  key={c}
                  label={c ? formatListingCategoryLabel(c) : any}
                  active={draft.category === c}
                  onPress={() => setDraft({ ...draft, category: c })}
                />
              ))}
            </View>
            <Text style={s.eyebrow}>{hi ? 'भोजन का प्रकार' : 'Diet'}</Text>
            <View style={s.wrap}>
              {['', ...DIETARY_TYPES].map((d) => (
                <Choice
                  key={d}
                  label={
                    d
                      ? t(locale, d === 'VEG' ? 'dietVeg' : d === 'EGG' ? 'dietEgg' : 'dietNonVeg')
                      : any
                  }
                  active={draft.dietaryType === d}
                  onPress={() => setDraft({ ...draft, dietaryType: d })}
                />
              ))}
            </View>
            <Text style={s.eyebrow}>{hi ? 'एलर्जी वाले पदार्थ हटाएँ' : 'Exclude allergens'}</Text>
            <View style={s.wrap}>
              {ALLERGENS.filter((a) => a !== 'NONE').map((a) => (
                <Choice
                  key={a}
                  label={formatAllergenLabel(a)}
                  active={draft.excluded.includes(a)}
                  onPress={() =>
                    setDraft({
                      ...draft,
                      excluded: draft.excluded.includes(a)
                        ? draft.excluded.filter((v) => v !== a)
                        : [...draft.excluded, a],
                    })
                  }
                />
              ))}
            </View>
            <Text style={s.eyebrow}>{hi ? 'कुल मूल्य' : 'Total price'}</Text>
            {choose('price', [0, 150, 200, 300, 500], (v) =>
              v ? (hi ? '₹' + v + ' से कम' : 'Under ₹' + v) : any,
            )}
            <Text style={s.eyebrow}>{hi ? 'पिकअप शुरू' : 'Pickup starts'}</Text>
            {choose('hours', [0, 2, 4, 8], (v) =>
              v ? (hi ? 'अगले ' + v + ' घंटे' : 'Next ' + v + ' hours') : any,
            )}
            <Text style={s.eyebrow}>{hi ? 'दूरी' : 'Distance'}</Text>
            {choose('radius', [2, 5, 8, 15, 25], (v) => v + ' km')}
            <View style={s.between}>
              <Choice
                active={false}
                label={hi ? 'हटाएँ' : 'Reset'}
                onPress={() => setDraft(defaults)}
              />
              <Choice
                active
                label={hi ? 'लागू करें' : 'Apply filters'}
                onPress={() => {
                  setFilters(draft);
                  setRadiusKm(draft.radius);
                  setModal(null);
                }}
              />
            </View>
          </>
        )}
      </TaskScreen>
    </View>
  );
}

function ShopMap({
  stores,
  current,
  select,
}: {
  stores: DiscoveryStoreSummary[];
  current: DiscoveryStoreSummary;
  select: (id: string) => void;
}) {
  const { locality, locale } = useMobile();
  const pts = [locality, ...stores];
  function position(p: { lat: number; lng: number }) {
    function scale(axis: 'lat' | 'lng') {
      const values = pts.map((v) => v[axis]),
        min = Math.min(...values) - 0.003,
        max = Math.max(...values) + 0.003;
      return 10 + (80 * (p[axis] - min)) / (max - min);
    }
    return { left: `${scale('lng')}%`, top: `${100 - scale('lat')}%` } as const;
  }
  return (
    <View style={{ gap: 10 }}>
      <View style={s.map}>
        {[20, 40, 60, 80].map((n) => (
          <View
            key={n}
            style={{
              position: 'absolute',
              top: n * 2.4,
              left: 0,
              right: 0,
              borderTopWidth: 1,
              borderColor: '#D2E4D7',
            }}
          />
        ))}
        <View style={[s.dot, position(locality)]} />
        {stores.map((shop) => (
          <Pressable
            accessibilityLabel={shop.businessName}
            key={shop.locationId}
            onPress={() => select(shop.locationId)}
            style={[
              s.pin,
              position(shop),
              current === shop && { backgroundColor: '#F3C64F', zIndex: 1 },
            ]}
          >
            <Text style={[s.white, current === shop && { color: '#18221D' }]}>
              {formatInr(shop.startingFromTotalPaise)}
            </Text>
          </Pressable>
        ))}
      </View>
      <View style={s.between}>
        <Text style={[s.bold, { flex: 1 }]}>{current.businessName}</Text>
        <Pressable
          onPress={() =>
            void Linking.openURL(
              `https://www.google.com/maps/search/?api=1&query=${current.lat},${current.lng}`,
            )
          }
        >
          <Text style={s.link}>{locale === 'hi' ? 'रास्ता देखें' : 'Directions'} ↗</Text>
        </Pressable>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#F6F1E7' },
  content: {
    padding: 16,
    paddingTop: 12,
    paddingBottom: 32,
    gap: 16,
    maxWidth: 740,
    width: '100%',
    alignSelf: 'center',
  },
  header: { gap: 12 },
  hero: { padding: 17, gap: 7, borderRadius: 24, backgroundColor: '#0B5D3B' },
  heading: { color: 'white', fontSize: 21, fontWeight: '900', letterSpacing: -0.45 },
  subtitle: { fontSize: 13, lineHeight: 19, color: '#D1FAE5' },
  mapSwitch: {
    alignSelf: 'flex-start',
    backgroundColor: '#ffffff24',
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 22,
    gap: 7,
    paddingHorizontal: 15,
    paddingVertical: 11,
    marginTop: 5,
  },
  search: {
    paddingHorizontal: 14,
    gap: 10,
    alignItems: 'center',
    flexDirection: 'row',
    backgroundColor: 'white',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#DFD7C8',
  },
  input: { flex: 1, minHeight: 48, fontSize: 16, color: '#18221D' },
  wrap: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  choice: {
    borderWidth: 1,
    borderColor: '#DFD7C8',
    backgroundColor: 'white',
    borderRadius: 16,
    minHeight: 44,
    paddingVertical: 10,
    paddingHorizontal: 14,
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  selected: { backgroundColor: '#0B5D3B', borderColor: '#0B5D3B' },
  bold: { color: '#18221D', fontWeight: '800', fontSize: 13 },
  link: { color: '#0B5D3B', fontWeight: '800', fontSize: 14 },
  empty: { gap: 15, alignItems: 'center', paddingVertical: 32 },
  eyebrow: {
    fontSize: 11,
    letterSpacing: 0.8,
    fontWeight: '900',
    color: '#0B5D3B',
    textTransform: 'uppercase',
  },
  white: { color: 'white', fontSize: 12, fontWeight: '800' },
  name: { fontWeight: '900', fontSize: 18, color: '#18221D' },
  card: {
    backgroundColor: 'white',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#E6DFD1',
    overflow: 'hidden',
  },
  badge: {
    position: 'absolute',
    top: 12,
    left: 12,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 18,
    backgroundColor: '#0B5D3B',
  },
  bell: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 40,
    height: 40,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'white',
  },
  logo: {
    position: 'absolute',
    bottom: -16,
    left: 16,
    width: 46,
    height: 46,
    borderRadius: 15,
    borderWidth: 2,
    borderColor: 'white',
    backgroundColor: '#F6F1E7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoText: { fontSize: 17, fontWeight: '900', color: '#0B5D3B' },
  body: { padding: 16, paddingTop: 26, gap: 6 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  muted: { fontSize: 12, color: '#5E6B63' },
  price: { color: '#0B5D3B', fontSize: 22, fontWeight: '900' },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: 1,
    borderColor: '#EFEAE0',
    paddingTop: 12,
    marginTop: 8,
    gap: 10,
  },
  map: { height: 240, borderRadius: 22, overflow: 'hidden', backgroundColor: '#E2EFE4' },
  dot: {
    position: 'absolute',
    height: 16,
    width: 16,
    margin: -8,
    backgroundColor: '#2766C6',
    borderColor: 'white',
    borderWidth: 3,
    borderRadius: 8,
  },
  pin: {
    position: 'absolute',
    marginLeft: -24,
    marginTop: -14,
    backgroundColor: '#0B5D3B',
    borderRadius: 20,
    padding: 8,
  },
});
