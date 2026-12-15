import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import { useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import QRCode from 'react-native-qrcode-svg';
import {
  DisputeKind,
  formatDisputeResolutionLabel,
  formatInr,
  formatIstDateTime,
  formatIstTime,
  LISTING_TYPE_LABELS,
  ListingType,
} from '@dezzlr/shared';
import { ConfirmDialog } from '../../src/components/ConfirmDialog';
import { DietaryBadge } from '../../src/components/DietaryBadge';
import { DisputeModal } from '../../src/components/DisputeModal';
import { OrderStatusBadge } from '../../src/components/OrderStatusBadge';
import { PickupSlotBanner } from '../../src/components/PickupSlotBanner';
import { PolicyNotice } from '../../src/components/PolicyNotice';
import { PricingBreakdownCard } from '../../src/components/PricingBreakdownCard';
import { useMobile } from '../../src/context/MobileContext';
import { t, translateDisputeKind } from '../../src/i18n/translations';
import {
  ASSET_BASE_URL,
  InitiatePaymentResponse,
  mobileFetch,
  MobileApiError,
  MobileOrderDetail,
} from '../../src/lib/api';

function formatCountdown(remainingSec: number): string {
  const hours = Math.floor(remainingSec / 3600);
  const mins = Math.floor((remainingSec % 3600) / 60);
  const secs = remainingSec % 60;
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatTimeOnly(iso: string): string {
  return formatIstTime(iso);
}

function formatDateTime(iso: string): string {
  return formatIstDateTime(iso);
}

function getOrderMoney(order: MobileOrderDetail) {
  const foodSubtotalPaise = order.foodSubtotalPaise ?? 0;
  const platformFeePaise =
    order.platformFeePaise ?? order.reservationFeePaise ?? 0;
  const platformFeeTaxPaise =
    order.platformFeeTaxPaise ?? order.reservationFeeTaxPaise ?? 0;
  const totalPayablePaise =
    order.totalPayablePaise ??
    order.amountCollectedByDezzlrPaise ??
    foodSubtotalPaise + platformFeePaise + platformFeeTaxPaise;
  const amountChargedPaise = order.amountChargedPaise ?? totalPayablePaise;
  const refundedPaise = order.refundedPaise ?? order.noShow?.refundedPaise ?? 0;
  const retainedFeePaise =
    order.noShow?.platformFeeRetainedPaise ??
    (refundedPaise > 0 && refundedPaise < amountChargedPaise
      ? amountChargedPaise - refundedPaise
      : 0);

  return {
    foodSubtotalPaise,
    platformFeePaise,
    platformFeeTaxPaise,
    totalPayablePaise,
    amountChargedPaise,
    refundedPaise,
    retainedFeePaise,
  };
}

export default function OrderDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const { locale, publicConfig, isSimulatedCheckoutAllowed } = useMobile();

  const [secondsLeft, setSecondsLeft] = useState(0);
  const [windowSecondsLeft, setWindowSecondsLeft] = useState<number | null>(null);
  const [pollingPayment, setPollingPayment] = useState(false);
  const [paymentNotice, setPaymentNotice] = useState<string | null>(null);
  const [disputeOpen, setDisputeOpen] = useState(false);

  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [incidentSummary, setIncidentSummary] = useState('');

  const mountedRef = useRef(true);
  const cancelPollRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cancelPollRef.current = true;
    };
  }, []);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (disputeOpen) {
        setDisputeOpen(false);
        return true;
      }
      if (pollingPayment) {
        cancelPollRef.current = true;
        setPollingPayment(false);
        void queryClient.invalidateQueries({ queryKey: ['my-orders'] });
      }
      return false;
    });
    return () => sub.remove();
  }, [disputeOpen, pollingPayment, queryClient]);

  const { data: order, isLoading, refetch } = useQuery({
    queryKey: ['order-detail', id],
    queryFn: () => mobileFetch<MobileOrderDetail>(`/orders/${id}`),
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

  const windowEndIso = order?.pickupSlotEnd ?? order?.items[0]?.pickupEnd ?? null;
  useEffect(() => {
    if (!windowEndIso || order?.status !== 'CONFIRMED') {
      setWindowSecondsLeft(null);
      return;
    }
    const tick = () => {
      setWindowSecondsLeft(
        Math.max(
          0,
          Math.floor((new Date(windowEndIso).getTime() - Date.now()) / 1000),
        ),
      );
    };
    tick();
    const iv = setInterval(tick, 1000);
    return () => clearInterval(iv);
  }, [windowEndIso, order?.status]);

  const pollOrderAfterCheckout = async (expiresAtIso: string) => {
    if (!id) return;
    cancelPollRef.current = false;
    setPollingPayment(true);
    const deadlineMs = Date.now() + 90_000;

    try {
      while (
        mountedRef.current &&
        !cancelPollRef.current &&
        Date.now() <= deadlineMs
      ) {
        try {
          const latest = await mobileFetch<MobileOrderDetail>(`/orders/${id}`);
          if (!mountedRef.current || cancelPollRef.current) return;

          queryClient.setQueryData(['order-detail', id], latest);
          void queryClient.invalidateQueries({ queryKey: ['my-orders'] });

          if (latest.status === 'CONFIRMED') {
            setPaymentNotice(null);
            return;
          }
          if (
            latest.status === 'EXPIRED' ||
            !['FEE_PENDING', 'RESERVED', 'PAYMENT_PENDING'].includes(
              latest.status,
            )
          ) {
            if (latest.status === 'EXPIRED') {
              setPaymentNotice(t(locale, 'holdExpiredMessage'));
            }
            return;
          }
        } catch {
          // Keep polling until 90s timeout
        }

        await new Promise((resolve) => setTimeout(resolve, 3000));
      }

      if (mountedRef.current && !cancelPollRef.current) {
        setPaymentNotice(
          `${t(locale, 'paymentNotCompletedUntil')} ${formatTimeOnly(expiresAtIso)}`,
        );
      }
    } finally {
      if (mountedRef.current) {
        setPollingPayment(false);
      }
    }
  };

  const payMutation = useMutation({
    mutationFn: async () => {
      setPaymentNotice(null);
      if (!isSimulatedCheckoutAllowed && order?.reservationExpiresAt) {
        const remainingSec = Math.floor(
          (new Date(order.reservationExpiresAt).getTime() - Date.now()) / 1000,
        );
        if (remainingSec < 15) {
          throw new MobileApiError(
            409,
            'HOLD_EXPIRING_SOON',
            'Less than 15 seconds remain on this hold. Wait for it to release and place a fresh reservation.',
          );
        }
      }
      if (isSimulatedCheckoutAllowed) {
        return mobileFetch(`/orders/${id}/payment/simulate`, {
          method: 'POST',
          body: JSON.stringify({ outcome: 'success' }),
        });
      }

      const init = await mobileFetch<InitiatePaymentResponse>(
        `/orders/${id}/payment/initiate`,
        {
          method: 'POST',
          body: JSON.stringify({}),
        },
      );
      const checkoutUrl = init.checkoutUrl.startsWith('http')
        ? init.checkoutUrl
        : `${ASSET_BASE_URL}${init.checkoutUrl}`;

      const result = await WebBrowser.openAuthSessionAsync(
        checkoutUrl,
        'dezzlr://payment-result',
      );
      const expiresAtIso =
        init.reservationExpiresAt || order?.reservationExpiresAt || '';

      if (result.type === 'cancel' || result.type === 'dismiss') {
        if (expiresAtIso) {
          setPaymentNotice(
            `${t(locale, 'paymentNotCompletedUntil')} ${formatTimeOnly(expiresAtIso)}`,
          );
        }
      }

      await pollOrderAfterCheckout(expiresAtIso);
      return result;
    },
    onSuccess: () => {
      void refetch();
      void queryClient.invalidateQueries({ queryKey: ['my-orders'] });
    },
    onError: (err) => {
      Alert.alert(
        'Payment error',
        err instanceof MobileApiError ? err.message : 'Unable to initiate checkout',
      );
      void refetch();
    },
  });

  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);

  const cancelMutation = useMutation({
    mutationFn: () =>
      mobileFetch(`/orders/${id}/cancel`, {
        method: 'POST',
      }),
    onSuccess: () => {
      cancelPollRef.current = true;
      setPollingPayment(false);
      setPaymentNotice(null);
      setCancelConfirmOpen(false);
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

  const money = getOrderMoney(order);
  const isUnpaidHold = ['FEE_PENDING', 'RESERVED', 'PAYMENT_PENDING'].includes(
    order.status,
  );
  const isLateCancelPending =
    order.status === 'CANCELLED' && order.noShow?.decision === 'PENDING';
  const showRefundBox =
    order.status === 'REFUNDED' ||
    (money.refundedPaise > 0 &&
      ['CANCELLED', 'MERCHANT_CANCELLED', 'FOOD_SAFETY_BLOCKED'].includes(
        order.status,
      ));

  const wasPaid =
    showRefundBox ||
    order.status === 'CONFIRMED' ||
    order.status === 'COLLECTED' ||
    order.status === 'NO_SHOW' ||
    order.status === 'NO_SHOW_FORFEITED' ||
    order.status === 'REFUND_REQUIRED' ||
    order.reservationFeePaymentStatus === 'PAID';

  const openMaps = () => {
    const label = encodeURIComponent(`${order.businessName} ${order.locationName}`);
    const url =
      Platform.OS === 'ios'
        ? `maps:0,0?q=${label}@${order.locationLat},${order.locationLng}`
        : `geo:${order.locationLat},${order.locationLng}?q=${order.locationLat},${order.locationLng}(${label})`;
    void Linking.openURL(url);
  };

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={[
        styles.content,
        { paddingBottom: Math.max(40, insets.bottom + 24) },
      ]}
    >
      <View style={styles.headerCard}>
        <View style={styles.rowBetween}>
          <Text style={styles.orderNum}>
            {order.orderNumber}
            {order.dezzlrReceiptNumber ? ` · ${order.dezzlrReceiptNumber}` : ''}
          </Text>
          <OrderStatusBadge status={order.status} locale={locale} />
        </View>
        <Text style={styles.storeTitle}>{order.businessName}</Text>
        <Text style={styles.subText}>
          {order.locationName} · {order.addressLine1}, {order.neighborhood}
        </Text>

        <View style={{ marginTop: 4 }}>
          <PickupSlotBanner
            pickupStart={order.pickupSlotStart ?? order.items[0]?.pickupStart}
            pickupEnd={order.pickupSlotEnd ?? order.items[0]?.pickupEnd}
            locale={locale}
            variant="detail"
          />
        </View>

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

      {(isUnpaidHold || wasPaid) ? (
        <PricingBreakdownCard
          foodSubtotalPaise={money.foodSubtotalPaise}
          platformFeePaise={money.platformFeePaise}
          platformFeeTaxPaise={money.platformFeeTaxPaise}
          totalPayablePaise={money.totalPayablePaise}
          locale={locale}
          mode={isUnpaidHold ? 'due' : showRefundBox ? 'refunded' : 'paid'}
          title={t(locale, 'paymentBreakdown')}
          footerNote={
            order.status === 'CONFIRMED' || order.status === 'COLLECTED'
              ? t(locale, 'prepaidOnlineSummary')
              : undefined
          }
        />
      ) : null}

      {/* Items */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Reserved Items</Text>
        {order.items.map((item) => (
          <View key={item.id} style={styles.rowBetween}>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={styles.itemText}>
                {item.quantity} × {item.title}
              </Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                {item.dietaryType ? (
                  <DietaryBadge dietaryType={item.dietaryType} locale={locale} compact />
                ) : null}
                {item.listingType ? (
                  <Text style={{ fontSize: 11, fontWeight: '700', color: '#5E6B63' }}>
                    {LISTING_TYPE_LABELS[item.listingType as ListingType] ?? item.listingType}
                  </Text>
                ) : null}
                {item.portionLabel ? (
                  <Text style={{ fontSize: 11, color: '#5E6B63' }}>· {item.portionLabel}</Text>
                ) : null}
              </View>
            </View>
            <Text style={styles.itemText}>{formatInr(item.lineTotalPaise)}</Text>
          </View>
        ))}
        <Text style={styles.instr}>
          {t(locale, 'collectionInstructions')}:{' '}
          {/pay food price via upi\/cash/i.test(order.pickupInstructions || '')
            ? 'Show QR or pickup code at the store counter to collect your prepaid order.'
            : order.pickupInstructions}
        </Text>
      </View>

      {/* Unpaid Hold -> Hosted Checkout */}
      {isUnpaidHold ? (
        <View style={styles.holdBox}>
          <Text style={styles.holdTimer}>
            Hold: {formatCountdown(secondsLeft)}
          </Text>

          <View style={{ width: '100%' }}>
            <PolicyNotice
              locale={locale}
              publicConfig={publicConfig}
              fallbackPolicyText={order.cancellationPolicySnapshot}
            />
          </View>

          {paymentNotice ? (
            <View style={styles.noticeBox}>
              <Text style={styles.noticeText}>{paymentNotice}</Text>
            </View>
          ) : null}

          {pollingPayment ? (
            <View style={styles.pollingRow}>
              <ActivityIndicator size="small" color="#064e3b" />
              <Text style={styles.pollingText}>
                {t(locale, 'checkingPaymentStatus')}
              </Text>
            </View>
          ) : null}

          <Pressable
            disabled={payMutation.isPending || pollingPayment}
            onPress={() => payMutation.mutate()}
            style={[
              styles.payBtn,
              (payMutation.isPending || pollingPayment) && { opacity: 0.6 },
            ]}
          >
            <Text style={styles.payBtnText}>
              {payMutation.isPending || pollingPayment
                ? t(locale, 'processingPayment')
                : `${
                    paymentNotice
                      ? t(locale, 'retryPaymentButton')
                      : t(locale, 'payNowButton')
                  } · ${formatInr(money.totalPayablePaise)}`}
            </Text>
          </Pressable>
          <Pressable
            disabled={cancelMutation.isPending}
            onPress={() => setCancelConfirmOpen(true)}
            style={styles.cancelLink}
          >
            <Text style={styles.cancelLinkText}>{t(locale, 'cancelHold')}</Text>
          </Pressable>
        </View>
      ) : null}

      {/* Confirmed -> Sunlight-Readable High-Contrast QR Ticket */}
      {order.status === 'CONFIRMED' && order.qrToken ? (
        <View style={styles.qrCard}>
          <Text style={styles.qrTitle}>{t(locale, 'pickupTicket')}</Text>
          <Text style={styles.orderNum}>
            {order.orderNumber} · {t(locale, 'validForThisOrderOnly')}
          </Text>
          {windowSecondsLeft !== null && windowEndIso ? (
            <View style={styles.windowBadge}>
              <Text style={styles.windowBadgeText}>
                {windowSecondsLeft > 0
                  ? `${t(locale, 'pickupWindowEndsIn')} ${formatCountdown(windowSecondsLeft)} (${formatTimeOnly(windowEndIso)})`
                  : t(locale, 'pickupWindowEnded')}
              </Text>
            </View>
          ) : null}
          <View style={styles.qrWrap}>
            <QRCode
              value={order.qrToken}
              size={240}
              color="#000000"
              backgroundColor="#ffffff"
              ecl="M"
            />
          </View>
          <Text style={styles.backupLabel}>{t(locale, 'backupCode')}</Text>
          <Text style={styles.backupCode}>{order.pickupCode}</Text>
          <Text style={styles.prepaidBanner}>
            {t(locale, 'prepaidOnlineSummary')}
          </Text>
          <Pressable
            onPress={() => setCancelConfirmOpen(true)}
            style={styles.cancelLink}
          >
            <Text style={styles.cancelLinkText}>{t(locale, 'cancelHold')}</Text>
          </Pressable>
        </View>
      ) : null}

      {/* NO_SHOW / Late Cancel Pending */}
      {order.status === 'NO_SHOW' || isLateCancelPending ? (
        <View style={styles.noShowPendingCard}>
          <Text style={styles.noShowPendingTitle}>
            {order.status === 'NO_SHOW'
              ? t(locale, 'noShowPendingTitle')
              : t(locale, 'lateCancelPendingTitle')}
          </Text>
          {order.noShow?.deadlineAt ? (
            <Text style={styles.noShowDeadline}>
              {t(locale, 'noShowDeadlineLabel')}:{' '}
              {formatDateTime(order.noShow.deadlineAt)}
            </Text>
          ) : null}
          <Text style={styles.noShowNote}>{t(locale, 'noShowPendingNote')}</Text>
        </View>
      ) : null}

      {/* NO_SHOW_FORFEITED */}
      {order.status === 'NO_SHOW_FORFEITED' ? (
        <View style={styles.forfeitedCard}>
          <Text style={styles.forfeitedTitle}>
            {t(locale, 'noShowForfeitedTitle')}
          </Text>
          <Text style={styles.forfeitedNote}>
            {t(locale, 'noShowForfeitedDetail')}
          </Text>
          {money.retainedFeePaise > 0 ? (
            <Text style={styles.forfeitedFee}>
              {t(locale, 'platformFeeRetained')} (
              {formatInr(money.retainedFeePaise)})
            </Text>
          ) : null}
        </View>
      ) : null}

      {/* REFUND_REQUIRED / REFUNDED */}
      {order.status === 'REFUND_REQUIRED' ? (
        <View style={styles.refundCard}>
          <Text style={styles.refundTitle}>
            {t(locale, 'refundProcessingMessage')}
          </Text>
          {money.retainedFeePaise > 0 ? (
            <Text style={styles.refundSub}>
              {t(locale, 'platformFeeRetained')} (
              {formatInr(money.retainedFeePaise)})
            </Text>
          ) : null}
        </View>
      ) : null}

      {showRefundBox ? (
        <View style={styles.refundCard}>
          <Text style={styles.refundTitle}>
            {t(locale, 'refundedLabel')}: {formatInr(money.refundedPaise)} (
            {t(locale, 'ofPaidLabel')} {formatInr(money.amountChargedPaise)})
          </Text>
          {money.retainedFeePaise > 0 ? (
            <Text style={styles.refundSub}>
              {t(locale, 'platformFeeRetained')} (
              {formatInr(money.retainedFeePaise)})
            </Text>
          ) : null}
        </View>
      ) : null}

      {/* Existing Dispute */}
      {order.dispute ? (
        <View style={styles.card}>
          <View style={styles.rowBetween}>
            <Text style={styles.sectionTitle}>
              {t(locale, 'disputeExistingTitle')}
            </Text>
            <Text style={styles.disputeStatusPill}>
              {t(locale, `disputeStatus_${order.dispute.status}`)}
            </Text>
          </View>
          <Text style={styles.disputeKind}>
            {translateDisputeKind(locale, order.dispute.kind as DisputeKind)}
          </Text>
          <Text style={styles.subText}>{order.dispute.description}</Text>
          {order.dispute.resolution ? (
            <Text style={styles.disputeRes}>
              {t(locale, 'disputeResolutionLabel')}:{' '}
              {formatDisputeResolutionLabel(order.dispute.resolution)}
              {order.dispute.adminNote ? ` · ${order.dispute.adminNote}` : ''}
            </Text>
          ) : null}
        </View>
      ) : null}

      {/* Report a problem button (ONLY when canDispute is true) */}
      {order.canDispute ? (
        <Pressable
          onPress={() => setDisputeOpen(true)}
          style={styles.disputeBtn}
        >
          <Text style={styles.disputeBtnText}>{t(locale, 'reportProblem')}</Text>
        </Pressable>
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
            disabled={
              incidentSummary.trim().length < 10 || incidentMutation.isPending
            }
            onPress={() => incidentMutation.mutate()}
            style={styles.incidentBtn}
          >
            <Text style={styles.incidentBtnText}>Escalate Safety Incident</Text>
          </Pressable>
        </View>
      ) : null}

      <DisputeModal
        visible={disputeOpen}
        order={order}
        locale={locale}
        onClose={() => setDisputeOpen(false)}
        onSubmitted={async () => {
          setDisputeOpen(false);
          Alert.alert(t(locale, 'disputeExistingTitle'), t(locale, 'disputeSubmitted'));
          await refetch();
          void queryClient.invalidateQueries({ queryKey: ['my-orders'] });
        }}
      />

      <ConfirmDialog
        visible={cancelConfirmOpen}
        title={
          order.status === 'CONFIRMED'
            ? 'Cancel reservation?'
            : 'Release reservation hold?'
        }
        message={
          order.status === 'CONFIRMED'
            ? `Cancel order ${order.orderNumber} from ${order.businessName}?`
            : `Release unpaid hold ${order.orderNumber}?`
        }
        confirmLabel={t(locale, 'cancelOrder')}
        cancelLabel={t(locale, 'cancel')}
        tone="danger"
        busy={cancelMutation.isPending}
        onConfirm={() => cancelMutation.mutate()}
        onCancel={() => setCancelConfirmOpen(false)}
      />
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
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  orderNum: { fontSize: 12, fontWeight: '700', color: '#78716c', flex: 1 },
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
  noticeBox: {
    width: '100%',
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fecaca',
    borderRadius: 10,
    padding: 10,
  },
  noticeText: { color: '#991b1b', fontSize: 12, fontWeight: '700' },
  pollingRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pollingText: { fontSize: 12, fontWeight: '700', color: '#064e3b' },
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
    borderRadius: 20,
    padding: 20,
    borderWidth: 3,
    borderColor: '#000000',
    alignItems: 'center',
    gap: 10,
  },
  qrTitle: {
    fontSize: 15,
    fontWeight: '900',
    color: '#000000',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  windowBadge: {
    backgroundColor: '#ecfdf5',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: '#064e3b',
  },
  windowBadgeText: { fontSize: 12, fontWeight: '800', color: '#064e3b' },
  qrWrap: {
    padding: 16,
    backgroundColor: '#ffffff',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#e7e5e4',
  },
  backupLabel: { fontSize: 12, color: '#44403c', fontWeight: '700' },
  backupCode: {
    fontSize: 28,
    fontWeight: '900',
    letterSpacing: 5,
    color: '#000000',
  },
  prepaidBanner: {
    fontSize: 13,
    color: '#064e3b',
    textAlign: 'center',
    fontWeight: '800',
  },
  noShowPendingCard: {
    backgroundColor: '#fff7ed',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#fed7aa',
    gap: 4,
  },
  noShowPendingTitle: { fontSize: 14, fontWeight: '800', color: '#9a3412' },
  noShowDeadline: { fontSize: 12, fontWeight: '700', color: '#7c2d12' },
  noShowNote: { fontSize: 12, color: '#9a3412', lineHeight: 17 },
  forfeitedCard: {
    backgroundColor: '#fff1f2',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#fecdd3',
    gap: 4,
  },
  forfeitedTitle: { fontSize: 14, fontWeight: '800', color: '#9f1239' },
  forfeitedNote: { fontSize: 12, color: '#881337', lineHeight: 17 },
  forfeitedFee: { fontSize: 12, fontWeight: '700', color: '#9f1239', marginTop: 2 },
  refundCard: {
    backgroundColor: '#f0f9ff',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#bae6fd',
    gap: 4,
  },
  refundTitle: { fontSize: 14, fontWeight: '800', color: '#075985' },
  refundSub: { fontSize: 12, fontWeight: '700', color: '#0369a1' },
  disputeStatusPill: {
    fontSize: 11,
    fontWeight: '800',
    color: '#064e3b',
    backgroundColor: '#ecfdf5',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  disputeKind: { fontSize: 12, fontWeight: '700', color: '#44403c' },
  disputeRes: { fontSize: 12, fontWeight: '700', color: '#064e3b' },
  disputeBtn: {
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#f59e0b',
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
  },
  disputeBtnText: { fontSize: 14, fontWeight: '800', color: '#78350f' },
  starsRow: { flexDirection: 'row', gap: 8 },
  starBtn: {
    backgroundColor: '#e7e5e4',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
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
