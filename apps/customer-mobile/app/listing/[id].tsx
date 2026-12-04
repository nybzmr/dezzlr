import { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  calculateReservationFee,
  DEFAULT_RESERVATION_FEE_CONFIG,
  formatInr,
  ReservationFeeConfig,
} from '@dezzlr/shared';
import { useMobile } from '../../src/context/MobileContext';
import { t } from '../../src/i18n/translations';
import { ASSET_BASE_URL, mobileFetch, MobileApiError } from '../../src/lib/api';

interface ListingDetail {
  id: string;
  locationId: string;
  title: string;
  description: string;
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
  batchCode: string | null;
  feeRule: ReservationFeeConfig;
  merchant: {
    businessName: string;
    fssaiLicenseNo: string;
    contactPhone: string | null;
  };
  location: {
    name: string;
    addressLine1: string;
    neighborhood: string;
    city: string;
    pickupInstructions: string;
    phone: string | null;
  };
  reviews: Array<{
    id: string;
    rating: number;
    comment: string;
    customerName: string;
  }>;
}

export default function ListingDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { session, locale, locality } = useMobile();
  const [qty, setQty] = useState(1);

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
    onSuccess: (order) => {
      router.replace(`/orders/${order.id}`);
    },
    onError: (err) => {
      Alert.alert(
        'Reservation failed',
        err instanceof MobileApiError ? err.message : 'Unable to lock stock',
      );
    },
  });

  if (isLoading || !item) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#064e3b" />
      </View>
    );
  }

  const foodSubtotalPaise = item.discountedPricePaise * qty;
  const breakdown = calculateReservationFee(
    foodSubtotalPaise,
    item.feeRule ?? DEFAULT_RESERVATION_FEE_CONFIG,
  );
  const imgUri = item.imageUrl.startsWith('/assets/')
    ? `${ASSET_BASE_URL}${item.imageUrl}`
    : item.imageUrl;

  const handleReserve = () => {
    if (!session) {
      router.push('/(tabs)/account');
      return;
    }
    reserveMutation.mutate();
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Image source={{ uri: imgUri }} style={styles.heroImg} resizeMode="cover" />

      <Text style={styles.storeLabel}>
        {item.merchant.businessName} · {item.location.name}
      </Text>
      <Text style={styles.title}>{item.title}</Text>
      <Text style={styles.desc}>{item.description}</Text>

      {/* Quantity Stepper */}
      <View style={styles.qtyCard}>
        <Text style={styles.qtyLabel}>
          Quantity ({item.availableQty} available, max {item.maxPerOrder})
        </Text>
        <View style={styles.stepper}>
          <Pressable
            onPress={() => setQty((q) => Math.max(1, q - 1))}
            style={styles.stepBtn}
          >
            <Text style={styles.stepText}>−</Text>
          </Pressable>
          <Text style={styles.qtyNum}>{qty}</Text>
          <Pressable
            onPress={() =>
              setQty((q) => Math.min(item.availableQty, item.maxPerOrder, q + 1))
            }
            style={styles.stepBtn}
          >
            <Text style={styles.stepText}>+</Text>
          </Pressable>
        </View>
      </View>

      {/* Transparent Reservation-Fee Split Card */}
      <View style={styles.feeCard}>
        <Text style={styles.feeHeading}>Payment Breakdown</Text>
        <View style={styles.feeRow}>
          <Text style={styles.feeLabel}>{t(locale, 'foodPayableAtMerchant')}</Text>
          <Text style={styles.feeVal}>{formatInr(breakdown.foodSubtotalPaise)}</Text>
        </View>
        <View style={styles.feeRow}>
          <Text style={styles.feeLabel}>{t(locale, 'dezzlrReservationFee')}</Text>
          <Text style={styles.feeVal}>{formatInr(breakdown.reservationFeePaise)}</Text>
        </View>
        {breakdown.reservationFeeTaxPaise > 0 ? (
          <View style={styles.feeRow}>
            <Text style={styles.feeLabel}>Applicable Tax on Fee</Text>
            <Text style={styles.feeVal}>
              {formatInr(breakdown.reservationFeeTaxPaise)}
            </Text>
          </View>
        ) : null}
        <View style={styles.divider} />
        <View style={styles.feeRow}>
          <Text style={styles.payNowLabel}>{t(locale, 'payNow')}</Text>
          <Text style={styles.payNowVal}>{formatInr(breakdown.payNowPaise)}</Text>
        </View>
        <View style={styles.feeRow}>
          <Text style={styles.payPickupLabel}>{t(locale, 'payAtPickup')}</Text>
          <Text style={styles.payPickupVal}>
            {formatInr(breakdown.payAtPickupPaise)}
          </Text>
        </View>
        <Text style={styles.disclaimer}>{t(locale, 'feeDisclaimer')}</Text>
      </View>

      {/* Food Safety & Traceability */}
      <View style={styles.safetyCard}>
        <Text style={styles.safetyTitle}>{t(locale, 'foodSafety')}</Text>
        <Text style={styles.safetyText}>
          Allergens: {item.allergens.join(', ')} · Diet: {item.dietaryTags.join(', ')}
        </Text>
        <Text style={styles.safetyText}>
          Prepared: {new Date(item.preparedAt).toLocaleString()}
        </Text>
        <Text style={styles.safetyText}>
          Best before: {new Date(item.bestBefore).toLocaleString()}
        </Text>
        <Text style={styles.safetyText}>Storage: {item.storageInstructions}</Text>
        <Text style={styles.safetyText}>
          Pickup: {item.collectionInstructions}
        </Text>
        {item.batchCode ? (
          <Text style={styles.safetyText}>Batch Ref: {item.batchCode}</Text>
        ) : null}
        <Text style={styles.fssaiText}>
          FSSAI Reg: {item.merchant.fssaiLicenseNo}
        </Text>
      </View>

      {/* Store Location & Contact */}
      <View style={styles.storeCard}>
        <Text style={styles.safetyTitle}>Pickup Location</Text>
        <Text style={styles.safetyText}>
          {item.location.addressLine1}, {item.location.neighborhood},{' '}
          {item.location.city}
        </Text>
        <Text style={styles.safetyText}>
          Slot:{' '}
          {new Date(item.pickupStart).toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
          })}{' '}
          –{' '}
          {new Date(item.pickupEnd).toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
          })}
        </Text>
        {item.merchant.contactPhone ? (
          <Pressable
            onPress={() => void Linking.openURL(`tel:${item.merchant.contactPhone}`)}
          >
            <Text style={styles.phoneLink}>
              Call Store: {item.merchant.contactPhone}
            </Text>
          </Pressable>
        ) : null}
      </View>

      {item.reviews.length > 0 ? (
        <View style={styles.reviewsBox}>
          <Text style={styles.safetyTitle}>Customer Reviews</Text>
          {item.reviews.slice(0, 3).map((rv) => (
            <View key={rv.id} style={styles.reviewItem}>
              <Text style={styles.reviewAuthor}>
                {rv.customerName} · ★ {rv.rating}/5
              </Text>
              <Text style={styles.safetyText}>{rv.comment}</Text>
            </View>
          ))}
        </View>
      ) : null}

      <Pressable
        disabled={reserveMutation.isPending}
        onPress={handleReserve}
        style={styles.reserveBtn}
      >
        <Text style={styles.reserveBtnText}>
          {reserveMutation.isPending
            ? 'Locking Inventory...'
            : session
              ? `${t(locale, 'reserveNow')} · ${t(locale, 'payNow')}: ${formatInr(breakdown.payNowPaise)}`
              : `${t(locale, 'signIn')} to Reserve`}
        </Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  container: { flex: 1, backgroundColor: '#fafaf9' },
  content: { padding: 16, gap: 12, paddingBottom: 36 },
  heroImg: { width: '100%', height: 190, borderRadius: 16, backgroundColor: '#e7e5e4' },
  storeLabel: { fontSize: 12, fontWeight: '800', color: '#047857' },
  title: { fontSize: 20, fontWeight: '800', color: '#1c1917' },
  desc: { fontSize: 14, color: '#57534e', lineHeight: 20 },
  qtyCard: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: '#e7e5e4',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  qtyLabel: { fontSize: 13, fontWeight: '700', color: '#292524', flex: 1 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  stepBtn: {
    width: 34,
    height: 34,
    borderRadius: 8,
    backgroundColor: '#f5f5f4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepText: { fontSize: 18, fontWeight: '800', color: '#1c1917' },
  qtyNum: { fontSize: 16, fontWeight: '800', color: '#1c1917' },
  feeCard: {
    backgroundColor: '#ecfdf5',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: '#a7f3d0',
    gap: 6,
  },
  feeHeading: { fontSize: 14, fontWeight: '800', color: '#064e3b', marginBottom: 4 },
  feeRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  feeLabel: { fontSize: 13, color: '#292524' },
  feeVal: { fontSize: 13, fontWeight: '700', color: '#1c1917' },
  divider: { height: 1, backgroundColor: '#a7f3d0', marginVertical: 4 },
  payNowLabel: { fontSize: 15, fontWeight: '800', color: '#064e3b' },
  payNowVal: { fontSize: 16, fontWeight: '900', color: '#064e3b' },
  payPickupLabel: { fontSize: 14, fontWeight: '700', color: '#92400e' },
  payPickupVal: { fontSize: 15, fontWeight: '800', color: '#92400e' },
  disclaimer: { fontSize: 11, color: '#065f46', marginTop: 6, lineHeight: 16 },
  safetyCard: {
    backgroundColor: '#fffbeb',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#fde68a',
    gap: 4,
  },
  safetyTitle: { fontSize: 13, fontWeight: '800', color: '#1c1917', marginBottom: 2 },
  safetyText: { fontSize: 12, color: '#44403c', lineHeight: 18 },
  fssaiText: { fontSize: 12, fontWeight: '700', color: '#065f46', marginTop: 4 },
  storeCard: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#e7e5e4',
    gap: 4,
  },
  phoneLink: { fontSize: 13, fontWeight: '700', color: '#047857', marginTop: 4 },
  reviewsBox: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#e7e5e4',
    gap: 8,
  },
  reviewItem: { borderTopWidth: 1, borderTopColor: '#f5f5f4', paddingTop: 6 },
  reviewAuthor: { fontSize: 12, fontWeight: '700', color: '#1c1917' },
  reserveBtn: {
    backgroundColor: '#064e3b',
    borderRadius: 14,
    paddingVertical: 15,
    alignItems: 'center',
    marginTop: 4,
  },
  reserveBtnText: { color: '#ffffff', fontSize: 15, fontWeight: '800' },
});
