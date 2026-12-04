import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import QRCode from 'react-native-qrcode-svg';
import { formatInr } from '@dezzlr/shared';
import { useMobile } from '../../src/context/MobileContext';
import { t } from '../../src/i18n/translations';
import { mobileFetch, MobileApiError } from '../../src/lib/api';

interface OrderDetail {
  id: string;
  orderNumber: string;
  merchantId: string;
  businessName: string;
  fssaiLicenseNo: string | null;
  merchantContactPhone: string | null;
  locationName: string;
  addressLine1: string;
  neighborhood: string;
  city: string;
  locationLat: number;
  locationLng: number;
  pickupInstructions: string;
  status: string;
  reservationFeePaymentStatus: string;
  merchantPaymentStatus: string;
  merchantConfirmedAmountPaise: number | null;
  merchantConfirmedPaymentMethod: string | null;
  foodSubtotalPaise: number;
  payAtPickupPaise: number;
  reservationFeePaise: number;
  reservationFeeTaxPaise: number;
  amountCollectedByDezzlrPaise: number;
  dezzlrReceiptNumber: string | null;
  cancellationPolicySnapshot: string | null;
  reservationExpiresAt: string;
  pickupSlotStart: string | null;
  pickupSlotEnd: string | null;
  pickupCode: string | null;
  qrToken: string | null;
  hasReview: boolean;
  items: Array<{
    id: string;
    listingId: string;
    title: string;
    quantity: number;
    lineTotalPaise: number;
  }>;
}

export default function OrderDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const queryClient = useQueryClient();
  const { locale } = useMobile();
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [incidentSummary, setIncidentSummary] = useState('');

  const { data: order, isLoading, refetch } = useQuery({
    queryKey: ['order-detail', id],
    queryFn: () => mobileFetch<OrderDetail>(`/orders/${id}`),
    enabled: Boolean(id),
    refetchInterval: (q) =>
      q.state.data &&
      ['FEE_PENDING', 'RESERVED', 'PAYMENT_PENDING', 'CONFIRMED'].includes(
        q.state.data.status,
      )
        ? 10_000
        : false,
  });

  useEffect(() => {
    if (!order?.reservationExpiresAt) return;
    const tick = () => {
      setSecondsLeft(
        Math.max(
          0,
          Math.floor(
            (new Date(order.reservationExpiresAt).getTime() - Date.now()) / 1000,
          ),
        ),
      );
    };
    tick();
    const iv = setInterval(tick, 1000);
    return () => clearInterval(iv);
  }, [order?.reservationExpiresAt]);

  const payMutation = useMutation({
    mutationFn: async () => {
      if (__DEV__) {
        return mobileFetch(`/orders/${id}/payment/simulate`, {
          method: 'POST',
          body: JSON.stringify({ outcome: 'success' }),
        });
      }
      // Production: initiate gateway order for Razorpay native/checkout flow
      return mobileFetch(`/orders/${id}/payment/initiate`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
    },
    onSuccess: () => {
      void refetch();
      void queryClient.invalidateQueries({ queryKey: ['my-orders'] });
    },
    onError: (err) => {
      Alert.alert(
        'Payment error',
        err instanceof MobileApiError ? err.message : 'Unable to process reservation fee',
      );
    },
  });

  const cancelMutation = useMutation({
    mutationFn: () =>
      mobileFetch(`/orders/${id}/cancel`, {
        method: 'POST',
      }),
    onSuccess: () => {
      void refetch();
      void queryClient.invalidateQueries({ queryKey: ['my-orders'] });
    },
    onError: (err) => {
      Alert.alert(
        'Cancellation failed',
        err instanceof MobileApiError ? err.message : 'Cannot cancel reservation',
      );
    },
  });

  const reviewMutation = useMutation({
    mutationFn: () =>
      mobileFetch('/reviews', {
        method: 'POST',
        body: JSON.stringify({ orderId: id, rating, comment }),
      }),
    onSuccess: () => {
      setComment('');
      Alert.alert('Submitted', 'Thank you for reviewing your pickup.');
      void refetch();
    },
    onError: (err) => {
      Alert.alert(
        'Review failed',
        err instanceof MobileApiError ? err.message : 'Could not post review',
      );
    },
  });

  const incidentMutation = useMutation({
    mutationFn: () =>
      mobileFetch('/incidents', {
        method: 'POST',
        body: JSON.stringify({
          orderId: id,
          listingId: order!.items[0]?.listingId,
          merchantId: order!.merchantId,
          severity: 'HIGH',
          summary: incidentSummary,
        }),
      }),
    onSuccess: () => {
      setIncidentSummary('');
      Alert.alert('Reported', 'Food safety report submitted to Dezzlr admin team.');
    },
  });

  if (isLoading || !order) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#064e3b" />
      </View>
    );
  }

  const isUnpaidHold = ['FEE_PENDING', 'RESERVED', 'PAYMENT_PENDING'].includes(
    order.status,
  );
  const mins = Math.floor(secondsLeft / 60);
  const secs = secondsLeft % 60;

  const openMaps = () => {
    const label = encodeURIComponent(`${order.businessName} ${order.locationName}`);
    const url =
      Platform.OS === 'ios'
        ? `maps:0,0?q=${label}@${order.locationLat},${order.locationLng}`
        : `geo:${order.locationLat},${order.locationLng}?q=${order.locationLat},${order.locationLng}(${label})`;
    void Linking.openURL(url);
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={styles.headerCard}>
        <View style={styles.rowBetween}>
          <Text style={styles.orderNum}>{order.orderNumber}</Text>
          <Text style={styles.statusBadge}>{order.status}</Text>
        </View>
        <Text style={styles.storeTitle}>{order.businessName}</Text>
        <Text style={styles.subText}>
          {order.locationName} · {order.addressLine1}, {order.neighborhood}
        </Text>

        <View style={styles.actionLinks}>
          <Pressable onPress={openMaps} style={styles.linkBtn}>
            <Text style={styles.linkBtnText}>Open Directions</Text>
          </Pressable>
          {order.merchantContactPhone ? (
            <Pressable
              onPress={() =>
                void Linking.openURL(`tel:${order.merchantContactPhone}`)
              }
              style={styles.linkBtn}
            >
              <Text style={styles.linkBtnText}>
                Call {order.merchantContactPhone}
              </Text>
            </Pressable>
          ) : null}
        </View>
      </View>

      {/* Financial Split Card */}
      <View style={styles.splitCard}>
        <View style={styles.rowBetween}>
          <Text style={styles.splitLabel}>{t(locale, 'dezzlrReservationFee')}</Text>
          <Text style={styles.splitVal}>
            {formatInr(order.amountCollectedByDezzlrPaise)} (
            {order.reservationFeePaymentStatus})
          </Text>
        </View>
        {order.dezzlrReceiptNumber ? (
          <Text style={styles.receiptText}>
            Dezzlr Receipt: {order.dezzlrReceiptNumber}
          </Text>
        ) : null}
        <View style={styles.divider} />
        <View style={styles.rowBetween}>
          <Text style={styles.pickupPayLabel}>{t(locale, 'payAtPickup')}</Text>
          <Text style={styles.pickupPayVal}>
            {formatInr(order.payAtPickupPaise)}
          </Text>
        </View>
        <Text style={styles.merchantPayStatus}>
          Merchant direct payment status: {order.merchantPaymentStatus}
          {order.merchantConfirmedPaymentMethod
            ? ` (${order.merchantConfirmedPaymentMethod})`
            : ''}
        </Text>
      </View>

      {/* Items */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Reserved Items</Text>
        {order.items.map((item) => (
          <View key={item.id} style={styles.rowBetween}>
            <Text style={styles.itemText}>
              {item.quantity} × {item.title}
            </Text>
            <Text style={styles.itemText}>{formatInr(item.lineTotalPaise)}</Text>
          </View>
        ))}
        <Text style={styles.instr}>
          {t(locale, 'collectionInstructions')}: {order.pickupInstructions}
        </Text>
      </View>

      {/* Unpaid Hold -> Pay Reservation Fee */}
      {isUnpaidHold ? (
        <View style={styles.holdBox}>
          <Text style={styles.holdTimer}>
            Hold expires in {String(mins).padStart(2, '0')}:
            {String(secs).padStart(2, '0')}
          </Text>
          <Pressable
            disabled={payMutation.isPending}
            onPress={() => payMutation.mutate()}
            style={styles.payBtn}
          >
            <Text style={styles.payBtnText}>
              {payMutation.isPending
                ? 'Processing...'
                : `${t(locale, 'payReservationFee')} · ${formatInr(order.amountCollectedByDezzlrPaise)}`}
            </Text>
          </Pressable>
          <Pressable
            disabled={cancelMutation.isPending}
            onPress={() => cancelMutation.mutate()}
            style={styles.cancelLink}
          >
            <Text style={styles.cancelLinkText}>{t(locale, 'cancelHold')}</Text>
          </Pressable>
        </View>
      ) : null}

      {/* Confirmed -> Native SVG QR Ticket */}
      {order.status === 'CONFIRMED' && order.qrToken ? (
        <View style={styles.qrCard}>
          <Text style={styles.qrTitle}>{t(locale, 'pickupTicket')}</Text>
          <View style={styles.qrWrap}>
            <QRCode
              value={order.qrToken}
              size={200}
              color="#064e3b"
              backgroundColor="#ffffff"
            />
          </View>
          <Text style={styles.backupLabel}>{t(locale, 'backupCode')}</Text>
          <Text style={styles.backupCode}>{order.pickupCode}</Text>
          <Text style={styles.payReminder}>
            Pay {formatInr(order.payAtPickupPaise)} directly to merchant (UPI / Cash)
            upon scanning.
          </Text>
          <Pressable
            onPress={() => cancelMutation.mutate()}
            style={styles.cancelLink}
          >
            <Text style={styles.cancelLinkText}>{t(locale, 'cancelHold')}</Text>
          </Pressable>
        </View>
      ) : null}

      {order.cancellationPolicySnapshot ? (
        <View style={styles.policyBox}>
          <Text style={styles.policyTitle}>Cancellation Policy</Text>
          <Text style={styles.policyText}>{order.cancellationPolicySnapshot}</Text>
        </View>
      ) : null}

      {/* Post-Collection Review */}
      {order.status === 'COLLECTED' && !order.hasReview ? (
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Rate Your Pickup</Text>
          <View style={styles.starsRow}>
            {[1, 2, 3, 4, 5].map((n) => (
              <Pressable
                key={n}
                onPress={() => setRating(n)}
                style={[styles.starBtn, rating >= n && styles.starBtnActive]}
              >
                <Text style={styles.starText}>{n}★</Text>
              </Pressable>
            ))}
          </View>
          <TextInput
            value={comment}
            onChangeText={setComment}
            placeholder="Share feedback on food quality and counter pickup..."
            style={styles.input}
            multiline
          />
          <Pressable
            onPress={() => reviewMutation.mutate()}
            style={styles.payBtn}
          >
            <Text style={styles.payBtnText}>Submit Review</Text>
          </Pressable>
        </View>
      ) : null}

      {/* Food Safety Incident Report */}
      {['CONFIRMED', 'COLLECTED'].includes(order.status) ? (
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Report Food Safety Concern</Text>
          <TextInput
            value={incidentSummary}
            onChangeText={setIncidentSummary}
            placeholder="Describe any spoilage, temperature, or allergen mismatch..."
            style={styles.input}
            multiline
          />
          <Pressable
            disabled={incidentSummary.trim().length < 10 || incidentMutation.isPending}
            onPress={() => incidentMutation.mutate()}
            style={styles.incidentBtn}
          >
            <Text style={styles.incidentBtnText}>Escalate Safety Incident</Text>
          </Pressable>
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  container: { flex: 1, backgroundColor: '#f5f5f4' },
  content: { padding: 16, gap: 12, paddingBottom: 40 },
  headerCard: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: '#e7e5e4',
    gap: 6,
  },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  orderNum: { fontSize: 12, fontWeight: '700', color: '#78716c' },
  statusBadge: {
    fontSize: 11,
    fontWeight: '800',
    color: '#064e3b',
    backgroundColor: '#ecfdf5',
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
  },
  storeTitle: { fontSize: 18, fontWeight: '800', color: '#1c1917' },
  subText: { fontSize: 13, color: '#57534e' },
  actionLinks: { flexDirection: 'row', gap: 10, marginTop: 6 },
  linkBtn: {
    backgroundColor: '#ecfdf5',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
  },
  linkBtnText: { color: '#064e3b', fontSize: 12, fontWeight: '700' },
  splitCard: {
    backgroundColor: '#ecfdf5',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: '#a7f3d0',
    gap: 4,
  },
  splitLabel: { fontSize: 13, color: '#064e3b', fontWeight: '700' },
  splitVal: { fontSize: 13, color: '#064e3b', fontWeight: '800' },
  receiptText: { fontSize: 11, color: '#047857', fontWeight: '600' },
  divider: { height: 1, backgroundColor: '#a7f3d0', marginVertical: 4 },
  pickupPayLabel: { fontSize: 14, fontWeight: '800', color: '#92400e' },
  pickupPayVal: { fontSize: 15, fontWeight: '900', color: '#92400e' },
  merchantPayStatus: { fontSize: 11, color: '#44403c', marginTop: 2 },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: '#e7e5e4',
    gap: 8,
  },
  sectionTitle: { fontSize: 14, fontWeight: '800', color: '#1c1917' },
  itemText: { fontSize: 13, color: '#292524', fontWeight: '600' },
  instr: { fontSize: 12, color: '#57534e', marginTop: 4 },
  holdBox: {
    backgroundColor: '#fffbeb',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#fde68a',
    gap: 10,
    alignItems: 'center',
  },
  holdTimer: { fontSize: 15, fontWeight: '800', color: '#92400e' },
  payBtn: {
    width: '100%',
    backgroundColor: '#064e3b',
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
  },
  payBtnText: { color: '#ffffff', fontSize: 14, fontWeight: '800' },
  cancelLink: { paddingVertical: 6 },
  cancelLinkText: { color: '#dc2626', fontSize: 12, fontWeight: '700' },
  qrCard: {
    backgroundColor: '#ffffff',
    borderRadius: 18,
    padding: 18,
    borderWidth: 2,
    borderColor: '#064e3b',
    alignItems: 'center',
    gap: 8,
  },
  qrTitle: { fontSize: 14, fontWeight: '800', color: '#064e3b' },
  qrWrap: { padding: 10, backgroundColor: '#ffffff', borderRadius: 12 },
  backupLabel: { fontSize: 11, color: '#78716c', fontWeight: '700' },
  backupCode: { fontSize: 22, fontWeight: '900', letterSpacing: 4, color: '#064e3b' },
  payReminder: { fontSize: 12, color: '#92400e', textAlign: 'center', fontWeight: '700' },
  policyBox: {
    backgroundColor: '#f5f5f4',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#e7e5e4',
  },
  policyTitle: { fontSize: 11, fontWeight: '800', color: '#44403c' },
  policyText: { fontSize: 11, color: '#57534e', marginTop: 2, lineHeight: 16 },
  starsRow: { flexDirection: 'row', gap: 8 },
  starBtn: { backgroundColor: '#e7e5e4', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
  starBtnActive: { backgroundColor: '#fbbf24' },
  starText: { fontWeight: '800', color: '#1c1917' },
  input: {
    borderWidth: 1,
    borderColor: '#d6d3d1',
    borderRadius: 10,
    padding: 10,
    fontSize: 13,
    minHeight: 60,
    textAlignVertical: 'top',
  },
  incidentBtn: {
    backgroundColor: '#dc2626',
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
  },
  incidentBtnText: { color: '#ffffff', fontWeight: '800', fontSize: 13 },
});
