import { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useMutation, useQuery } from '@tanstack/react-query';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import {
  calculateOrderTotals,
  ProductDetailPayload,
  formatAllergenLabel,
  formatInr,
  formatIstDateTime,
  LISTING_TYPE_LABELS,
  ListingType,
} from '@dezzlr/shared';
import { ShopImage } from '../../src/components/ShopImage';
import { PricingBreakdownCard } from '../../src/components/PricingBreakdownCard';
import { DietaryBadge } from '../../src/components/DietaryBadge';
import { PhoneVerificationGate } from '../../src/components/PhoneVerificationGate';
import { PickupSlotBanner } from '../../src/components/PickupSlotBanner';
import { PolicyNotice } from '../../src/components/PolicyNotice';
import { useMobile } from '../../src/context/MobileContext';
import { t } from '../../src/i18n/translations';
import { MobileApiError, mobileFetch } from '../../src/lib/api';

export default function ListingDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const {
    session,
    locale,
    locality,
    publicConfig,
    isFavorited,
    toggleFavorite,
    refreshProfile,
  } = useMobile();
  const { width } = useWindowDimensions();
  const maxWidth = Math.min(width, 760);

  const [qty, setQty] = useState(1);
  const [phoneGateOpen, setPhoneGateOpen] = useState(false);

  const { data: item, isLoading, refetch } = useQuery({
    queryKey: ['listing-detail', id, locality.lat, locality.lng],
    queryFn: () =>
      mobileFetch<ProductDetailPayload>(
        `/discovery/listings/${id}?lat=${locality.lat}&lng=${locality.lng}`,
        { auth: false },
      ),
    enabled: Boolean(id),
  });

  const reserveMutation = useMutation({
    mutationFn: () =>
      mobileFetch<{ id: string }>('/reservations', {
        method: 'POST',
        body: JSON.stringify({
          locationId: item!.locationId,
          items: [{ listingId: item!.id, quantity: qty }],
        }),
      }),
    onSuccess: (created) => {
      router.replace(`/orders/${created.id}`);
    },
    onError: (err) => {
      if (err instanceof MobileApiError && err.code === 'PHONE_NOT_VERIFIED') {
        setPhoneGateOpen(true);
        return;
      }
      void refetch();
      Alert.alert(
        locale === 'hi' ? 'आरक्षण नहीं हो पाया' : 'Cannot reserve',
        err instanceof MobileApiError ? err.message : 'Unable to lock reservation hold.',
      );
    },
  });

  const hi = locale === 'hi';
  if (!item) {
    return (
      <SafeAreaView style={styles.safe}>
        <Stack.Screen options={{ title: hi ? 'आइटम' : 'Listing' }} />
        {isLoading ? <ActivityIndicator color="#0B5D3B" style={{ marginTop: 40 }} /> : (
          <View style={styles.card}>
            <Text>{hi ? 'आइटम नहीं मिला या कनेक्शन टूट गया।' : 'Item unavailable or connection lost.'}</Text>
            <Pressable accessibilityRole="button" onPress={() => void refetch()} style={styles.ctaBtn}>
              <Text style={styles.ctaBtnText}>{t(locale, 'retry')}</Text>
            </Pressable>
            <Pressable onPress={() => router.replace('/(tabs)')}>
              <Text style={styles.storeName}>{hi ? 'दुकानें देखें' : 'Browse shops'}</Text>
            </Pressable>
          </View>
        )}
      </SafeAreaView>
    );
  }

  const feeRule = item.feeRule;
  const foodSubtotalPaise = item.discountedPricePaise * qty;
  const totals = calculateOrderTotals(foodSubtotalPaise, feeRule);
  const available = item.status === 'ACTIVE' && item.availableQty > 0 &&
    Date.parse(item.pickupEnd) > Date.now() && Date.parse(item.bestBefore) > Date.now();
  const maxSelectable = Math.max(1, Math.min(item.maxPerOrder, item.availableQty));
  const bellActive = isFavorited(item.locationId);

  if (phoneGateOpen) {
    return (
      <SafeAreaView style={styles.safe} edges={['bottom']}>
        <Stack.Screen options={{ title: hi ? 'मोबाइल सत्यापन' : 'Verify mobile' }} />
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16 }}>
          <PhoneVerificationGate
            initialPhone={session?.user.phone}
            locale={locale}
            onCancel={() => setPhoneGateOpen(false)}
            onVerified={async () => {
              await refreshProfile();
              setPhoneGateOpen(false);
              reserveMutation.mutate();
            }}
          />
        </ScrollView>
      </SafeAreaView>
    );
  }

  const openDirections = () => {
    const url = `https://www.google.com/maps/search/?api=1&query=${item.location.lat},${item.location.lng}`;
    void Linking.openURL(url);
  };

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <Stack.Screen
        options={{
          title: item.merchant.businessName,
          headerStyle: { backgroundColor: '#F6F1E7' },
          headerTintColor: '#18221D',
          headerRight: () => (
            <Pressable
              onPress={() => {
                if (!session) {
                  router.push('/(tabs)/account');
                  return;
                }
                void toggleFavorite(item.locationId);
              }}
              style={{ padding: 6 }}
            >
              <Ionicons
                name={bellActive ? 'notifications' : 'notifications-outline'}
                size={22}
                color="#0B5D3B"
              />
            </Pressable>
          ),
        }}
      />

      <ScrollView
        contentContainerStyle={{
          padding: 16,
          gap: 14,
          paddingBottom: 110,
          maxWidth,
          width: '100%',
          alignSelf: 'center',
        }}
      >
        <ShopImage path={item.imageUrl} style={styles.heroImg} />

        {/* Store Header + Dietary Identity */}
        <View style={styles.card}>
          <View style={styles.topMetaRow}>
            <Text style={styles.storeName}>{item.merchant.businessName}</Text>
            <DietaryBadge
              dietaryType={item.dietaryType}
              allergens={item.allergens}
              dietaryTags={item.dietaryTags}
              locale={locale}
            />
          </View>
          <Text style={styles.addressLine}>
            {item.location.name} · {item.location.neighborhood}, {item.location.city}
          </Text>
          {item.merchant.fssaiLicenseNo ? (
            <Text style={styles.fssaiText}>
              FSSAI Lic. No. {item.merchant.fssaiLicenseNo}
            </Text>
          ) : null}
        </View>

        {/* Green Highlight Item Card */}
        <View style={styles.greenHighlight}>
          <View style={{ flex: 1 }}>
            <Text style={styles.highlightType}>
              {LISTING_TYPE_LABELS[item.listingType as ListingType] ?? item.listingType}
            </Text>
            <Text style={styles.highlightTitle}>{item.title}</Text>
            {item.portionLabel ? (
              <Text style={styles.highlightSub}>{item.portionLabel}</Text>
            ) : null}
          </View>
          <View style={{ alignItems: 'flex-end', gap: 4 }}>
            {available && (
              <View style={styles.leftPill}>
                <Text style={styles.leftPillText}>
                  {item.availableQty} {t(locale, 'leftLabel')}
                </Text>
              </View>
            )}
            <Text style={styles.bigPrice}>
              {formatInr(
                calculateOrderTotals(item.discountedPricePaise, feeRule)
                  .totalPayablePaise,
              )}
            </Text>
            <Text style={styles.oldPrice}>
              {formatInr(item.originalPricePaise)} {t(locale, 'worthLabel')}
            </Text>
          </View>
        </View>

        {/* Prominent Pickup Slot */}
        <PickupSlotBanner
          pickupStart={item.pickupStart}
          pickupEnd={item.pickupEnd}
          locale={locale}
          variant="detail"
        />

        {/* Location & Directions */}
        <View style={styles.cardRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.sectionLabel}>{hi ? 'पिकअप काउंटर' : 'Pickup counter'}</Text>
            <Text style={styles.bodyText}>{item.location.addressLine1}</Text>
          </View>
          <Pressable onPress={openDirections} style={styles.directionsBtn}>
            <Text style={styles.directionsBtnText}>{hi ? 'रास्ता देखें' : 'Directions'}</Text>
          </Pressable>
        </View>

        {/* Exact Contents & Allergens */}
        <View style={styles.card}>
          <Text style={styles.sectionLabel}>{t(locale, 'whatYouGetLabel')}</Text>
          <Text style={styles.bodyText}>{item.description}</Text>

          <View style={styles.metaGrid}>
            <Text style={styles.metaLine}>
              <Text style={styles.metaStrong}>Allergens: </Text>
              {item.allergens.length > 0
                ? item.allergens.map((a) => formatAllergenLabel(a)).join(', ')
                : 'None'}
            </Text>
            <Text style={styles.metaLine}>
              <Text style={styles.metaStrong}>Prepared: </Text>
              {formatIstDateTime(item.preparedAt)} ·{' '}
              <Text style={styles.metaStrong}>Best before: </Text>
              {formatIstDateTime(item.bestBefore)}
            </Text>
            <Text style={styles.metaLine}>
              <Text style={styles.metaStrong}>Storage: </Text>
              {item.storageInstructions}
            </Text>
            <Text style={styles.metaLine}>
              <Text style={styles.metaStrong}>{t(locale, 'collectionInstructions')}: </Text>
              {item.collectionInstructions}
            </Text>
          </View>
        </View>

        {/* Quantity + Pricing */}
        <View style={styles.card}>
          <View style={styles.qtyRow}>
            <Text style={styles.sectionLabel}>{hi ? 'मात्रा' : 'Quantity'}</Text>
            <View style={styles.stepper}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={hi ? "मात्रा घटाएँ" : "Decrease quantity"}
                disabled={reserveMutation.isPending || qty <= 1}
                onPress={() => setQty((q) => Math.max(1, q - 1))}
                style={styles.stepBtn}
              >
                <Text style={styles.stepBtnText}>−</Text>
              </Pressable>
              <Text style={styles.qtyVal}>{qty}</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={hi ? "मात्रा बढ़ाएँ" : "Increase quantity"}
                disabled={reserveMutation.isPending || qty >= maxSelectable}
                onPress={() => setQty((q) => Math.min(maxSelectable, q + 1))}
                style={styles.stepBtn}
              >
                <Text style={styles.stepBtnText}>+</Text>
              </Pressable>
            </View>
          </View>

          <PricingBreakdownCard {...totals} locale={locale} />
          <Text style={styles.bodyText}>{t(locale, 'prepaidOnlineSummary')}</Text>

          <PolicyNotice locale={locale} publicConfig={publicConfig} />
        </View>
      </ScrollView>

      {/* Sticky Bottom Book & Pay Bar */}
      <View style={styles.stickyBar}>
        <View style={{ maxWidth, width: '100%', alignSelf: 'center' }}>
          <Pressable
            onPress={() => {
              if (!session) {
                router.push('/(tabs)/account');
                return;
              }
              reserveMutation.mutate();
            }}
            disabled={reserveMutation.isPending || !available || qty > maxSelectable}
            style={styles.ctaBtn}
          >
            <Text style={styles.ctaBtnText}>
              {!available ? (hi ? 'अभी उपलब्ध नहीं है' : 'Currently unavailable')
                : qty > maxSelectable ? (hi ? 'मात्रा कम करें' : 'Reduce quantity')
                : reserveMutation.isPending
                ? t(locale, 'lockingInventory')
                : session
                  ? `${t(locale, 'reserveNow')} · ${formatInr(totals.totalPayablePaise)}`
                  : hi ? 'आरक्षण के लिए साइन इन करें' : 'Sign In to Reserve'}
            </Text>
          </Pressable>
        </View>
      </View>

    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F6F1E7' },
  heroImg: { width: '100%', height: 210, borderRadius: 20 },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#E6DFD1',
    padding: 16,
    gap: 8,
  },
  cardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#E6DFD1',
    padding: 16,
  },
  topMetaRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  storeName: { fontSize: 18, fontWeight: '900', color: '#18221D', flex: 1 },
  addressLine: { fontSize: 12, fontWeight: '600', color: '#5E6B63' },
  fssaiText: { fontSize: 11, color: '#6E7A72' },
  greenHighlight: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#0B5D3B',
    borderRadius: 20,
    padding: 16,
  },
  highlightType: { fontSize: 11, fontWeight: '800', color: '#A7F3D0', textTransform: 'uppercase' },
  highlightTitle: { fontSize: 18, fontWeight: '900', color: '#FFFFFF', marginTop: 2 },
  highlightSub: { fontSize: 12, color: '#D1FAE5', marginTop: 2 },
  leftPill: { backgroundColor: '#F6F1E7', borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 },
  leftPillText: { fontSize: 11, fontWeight: '900', color: '#0B5D3B' },
  bigPrice: { fontSize: 22, fontWeight: '900', color: '#F3C64F' },
  oldPrice: { fontSize: 11, color: '#A7F3D0', textDecorationLine: 'line-through' },
  sectionLabel: { fontSize: 14, fontWeight: '900', color: '#18221D' },
  bodyText: { fontSize: 13, color: '#3D4B43', lineHeight: 19 },
  directionsBtn: {
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: '#0B5D3B',
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  directionsBtnText: { fontSize: 12, fontWeight: '800', color: '#0B5D3B' },
  metaGrid: { gap: 4, borderTopWidth: 1, borderTopColor: '#EFE8DA', paddingTop: 10 },
  metaLine: { fontSize: 12, color: '#4F5B54', lineHeight: 17 },
  metaStrong: { fontWeight: '800', color: '#18221D' },
  qtyRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  stepBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#F6F1E7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepBtnText: { fontSize: 18, fontWeight: '900', color: '#0B5D3B' },
  qtyVal: { fontSize: 16, fontWeight: '900', color: '#18221D' },
  stickyBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#E6DFD1',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  ctaBtn: {
    backgroundColor: '#0B5D3B',
    borderRadius: 16,
    paddingVertical: 14,
    alignItems: 'center',
  },
  ctaBtnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '900' },
});
