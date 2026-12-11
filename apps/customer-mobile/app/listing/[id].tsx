import { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  Modal,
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
  DEFAULT_RESERVATION_FEE_CONFIG,
  DietaryType,
  formatInr,
  LISTING_TYPE_LABELS,
  ListingType,
} from '@dezzlr/shared';
import { DietaryBadge } from '../../src/components/DietaryBadge';
import { PhoneVerificationGate } from '../../src/components/PhoneVerificationGate';
import { PickupSlotBanner } from '../../src/components/PickupSlotBanner';
import { PolicyNotice } from '../../src/components/PolicyNotice';
import { PricingBreakdownCard } from '../../src/components/PricingBreakdownCard';
import { useMobile } from '../../src/context/MobileContext';
import { t } from '../../src/i18n/translations';
import { ASSET_BASE_URL, MobileApiError, mobileFetch } from '../../src/lib/api';

interface ListingDetail {
  id: string;
  locationId: string;
  businessName: string;
  locationName: string;
  addressLine1: string;
  neighborhood: string;
  city: string;
  lat: number;
  lng: number;
  fssaiLicenseNo: string | null;
  title: string;
  description: string;
  listingType: ListingType;
  dietaryType?: DietaryType;
  portionLabel?: string | null;
  imageUrl: string;
  originalPricePaise: number;
  discountedPricePaise: number;
  availableQty: number;
  maxPerOrder: number;
  pickupStart: string;
  pickupEnd: string;
  preparedAt: string;
  bestBefore: string;
  allergens: string[];
  dietaryTags: string[];
  storageInstructions: string;
  collectionInstructions: string;
}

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

  const { data: item, isLoading } = useQuery({
    queryKey: ['listing-detail', id],
    queryFn: () =>
      mobileFetch<ListingDetail>(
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
      if (err instanceof MobileApiError && err.code === 'PHONE_VERIFICATION_REQUIRED') {
        setPhoneGateOpen(true);
        return;
      }
      Alert.alert(
        'Cannot Reserve',
        err instanceof MobileApiError ? err.message : 'Unable to lock reservation hold.',
      );
    },
  });

  if (isLoading || !item) {
    return (
      <SafeAreaView style={styles.safe}>
        <Stack.Screen options={{ title: 'Listing' }} />
        <ActivityIndicator color="#0B5D3B" style={{ marginTop: 40 }} />
      </SafeAreaView>
    );
  }

  const feeRule = publicConfig?.feeRule ?? DEFAULT_RESERVATION_FEE_CONFIG;
  const foodSubtotalPaise = item.discountedPricePaise * qty;
  const totals = calculateOrderTotals(foodSubtotalPaise, feeRule);
  const imgSrc = item.imageUrl.startsWith('/assets/')
    ? `${ASSET_BASE_URL}${item.imageUrl}`
    : item.imageUrl;
  const maxSelectable = Math.max(1, Math.min(item.maxPerOrder, item.availableQty));
  const bellActive = isFavorited(item.locationId);

  const openDirections = () => {
    const url = `https://www.google.com/maps/search/?api=1&query=${item.lat},${item.lng}`;
    void Linking.openURL(url);
  };

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <Stack.Screen
        options={{
          title: item.businessName,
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
        <Image source={{ uri: imgSrc }} style={styles.heroImg} />

        {/* Store Header + Dietary Identity */}
        <View style={styles.card}>
          <View style={styles.topMetaRow}>
            <Text style={styles.storeName}>{item.businessName}</Text>
            <DietaryBadge
              dietaryType={item.dietaryType}
              allergens={item.allergens}
              dietaryTags={item.dietaryTags}
              locale={locale}
            />
          </View>
          <Text style={styles.addressLine}>
            {item.locationName} · {item.neighborhood}, {item.city}
          </Text>
          {item.fssaiLicenseNo ? (
            <Text style={styles.fssaiText}>
              FSSAI Lic. No. {item.fssaiLicenseNo}
            </Text>
          ) : null}
        </View>

        {/* Green Highlight Item Card */}
        <View style={styles.greenHighlight}>
          <View style={{ flex: 1 }}>
            <Text style={styles.highlightType}>
              {LISTING_TYPE_LABELS[item.listingType] ?? item.listingType}
            </Text>
            <Text style={styles.highlightTitle}>{item.title}</Text>
            {item.portionLabel ? (
              <Text style={styles.highlightSub}>{item.portionLabel}</Text>
            ) : null}
          </View>
          <View style={{ alignItems: 'flex-end', gap: 4 }}>
            <View style={styles.leftPill}>
              <Text style={styles.leftPillText}>
                {item.availableQty} {t(locale, 'leftLabel')}
              </Text>
            </View>
            <Text style={styles.bigPrice}>
              {formatInr(item.discountedPricePaise)}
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
            <Text style={styles.sectionLabel}>Pickup counter</Text>
            <Text style={styles.bodyText}>{item.addressLine1}</Text>
          </View>
          <Pressable onPress={openDirections} style={styles.directionsBtn}>
            <Text style={styles.directionsBtnText}>Directions</Text>
          </Pressable>
        </View>

        {/* Exact Contents & Allergens */}
        <View style={styles.card}>
          <Text style={styles.sectionLabel}>{t(locale, 'whatYouGetLabel')}</Text>
          <Text style={styles.bodyText}>{item.description}</Text>

          <View style={styles.metaGrid}>
            <Text style={styles.metaLine}>
              <Text style={styles.metaStrong}>Allergens: </Text>
              {item.allergens.join(', ')}
            </Text>
            <Text style={styles.metaLine}>
              <Text style={styles.metaStrong}>Prepared: </Text>
              {new Date(item.preparedAt).toLocaleString()} ·{' '}
              <Text style={styles.metaStrong}>Best before: </Text>
              {new Date(item.bestBefore).toLocaleString()}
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
            <Text style={styles.sectionLabel}>Quantity</Text>
            <View style={styles.stepper}>
              <Pressable
                onPress={() => setQty((q) => Math.max(1, q - 1))}
                style={styles.stepBtn}
              >
                <Text style={styles.stepBtnText}>−</Text>
              </Pressable>
              <Text style={styles.qtyVal}>{qty}</Text>
              <Pressable
                onPress={() => setQty((q) => Math.min(maxSelectable, q + 1))}
                style={styles.stepBtn}
              >
                <Text style={styles.stepBtnText}>+</Text>
              </Pressable>
            </View>
          </View>

          <PricingBreakdownCard
            foodSubtotalPaise={totals.foodSubtotalPaise}
            platformFeePaise={totals.platformFeePaise}
            platformFeeTaxPaise={totals.platformFeeTaxPaise}
            totalPayablePaise={totals.totalPayablePaise}
            locale={locale}
            footerNote={t(locale, 'prepaidOnlineSummary')}
          />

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
            disabled={reserveMutation.isPending || item.availableQty < 1}
            style={styles.ctaBtn}
          >
            <Text style={styles.ctaBtnText}>
              {reserveMutation.isPending
                ? t(locale, 'lockingInventory')
                : session
                  ? `${t(locale, 'reserveNow')} · ${formatInr(totals.totalPayablePaise)}`
                  : 'Sign In to Reserve'}
            </Text>
          </Pressable>
        </View>
      </View>

      <Modal
        visible={phoneGateOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setPhoneGateOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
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
          </View>
        </View>
      </Modal>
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
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 16 },
  modalSheet: { backgroundColor: '#FFFFFF', borderRadius: 20, padding: 16 },
});
