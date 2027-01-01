import { bookingNote } from '@dezzlr/shared';
import { useBookingWindow } from '../src/lib/useBookingWindow';
import { useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, router } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { formatAllergenLabel, formatInr, OrderTotalsBreakdown } from '@dezzlr/shared';
import { useMobile } from '../src/context/MobileContext';
import { basketSummary, useBasket } from '../src/context/Basket';
import { ShopImage } from '../src/components/ShopImage';
import { DietaryBadge } from '../src/components/DietaryBadge';
import { PickupSlotBanner } from '../src/components/PickupSlotBanner';
import { PolicyNotice } from '../src/components/PolicyNotice';
import { PricingBreakdownCard } from '../src/components/PricingBreakdownCard';
import { PhoneVerificationGate } from '../src/components/PhoneVerificationGate';
import { MobileApiError, mobileFetch } from '../src/lib/api';

export default function Checkout() {
  const { session, locale, publicConfig, refreshProfile } = useMobile();
  const { lines, update, clear } = useBasket();
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [verify, setVerify] = useState(false);
  const [error, setError] = useState('');
  const hi = locale === 'hi';
  const first = lines[0]?.item;
  const summary = basketSummary(lines);
  const bookingOpen = useBookingWindow(summary?.end ?? NaN);
  if (!summary || !first)
    return (
      <SafeAreaView style={s.page}>
        <Pressable onPress={() => router.replace('/(tabs)')} style={s.primary}>
          <Text style={s.white}>{hi ? 'दुकानें देखें' : 'Basket empty · Browse shops'}</Text>
        </Pressable>
      </SafeAreaView>
    );
  const { start, end, totals } = summary;
  const compatible =
    start < end &&
    bookingOpen &&
    lines.every((l) => Date.parse(l.item.bestBefore) > Date.now());
  const submit = async () => {
    if (lock.current || !compatible) return;
    if (!session) {
      router.replace({ pathname: '/(tabs)/account', params: { returnTo: 'checkout' } });
      return;
    }
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      const order = await mobileFetch<
        OrderTotalsBreakdown & { id: string; pickupSlotStart: string; pickupSlotEnd: string }
      >('/reservations', {
        method: 'POST',
        body: JSON.stringify({
          locationId: first.locationId,
          items: lines.map(({ item, quantity }) => ({ listingId: item.id, quantity })),
        }),
      });
      const changed =
        order.totalPayablePaise !== totals.totalPayablePaise ||
        order.foodSubtotalPaise !== totals.foodSubtotalPaise ||
        order.platformFeePaise !== totals.platformFeePaise ||
        order.platformFeeTaxPaise !== totals.platformFeeTaxPaise ||
        Date.parse(order.pickupSlotStart) !== start ||
        Date.parse(order.pickupSlotEnd) !== end;
      clear();
      void client.invalidateQueries({ queryKey: ['store'] });
      void client.invalidateQueries({ queryKey: ['mobile-discovery'] });
      router.replace(`/orders/${order.id}`);
      if (changed)
        Alert.alert(
          hi ? 'बदलाव जाँचें' : 'Price or pickup changed',
          hi ? 'भुगतान से पहले ऑर्डर जाँचें।' : 'Review the updated order before paying.',
        );
    } catch (e) {
      if (e instanceof MobileApiError && e.code === 'PHONE_NOT_VERIFIED') setVerify(true);
      else
        setError(
          e instanceof MobileApiError
            ? e.message
            : hi
              ? 'फिर कोशिश करने से पहले ऑर्डर देखें।'
              : 'Check Orders before trying again. The reservation may already exist.',
        );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  return (
    <SafeAreaView style={s.page} edges={['bottom']}>
      <Stack.Screen options={{ title: hi ? 'चेकआउट' : 'Checkout' }} />
      <ScrollView
        contentContainerStyle={{ padding: 16, gap: 14 }}
        keyboardShouldPersistTaps="handled"
      >
        {verify ? (
          <PhoneVerificationGate
            smsOtpEnabled={publicConfig?.smsOtpEnabled}
            initialPhone={session?.user.phone}
            locale={locale}
            onCancel={() => setVerify(false)}
            onVerified={async () => {
              await refreshProfile();
              setVerify(false);
              await submit();
            }}
          />
        ) : (
          <>
            <View style={s.row}>
              <Text style={[s.title, { flex: 1 }]}>{hi ? 'आपकी टोकरी' : 'Your basket'}</Text>
              <Pressable
                disabled={busy}
                onPress={() =>
                  Alert.alert(
                    hi ? 'टोकरी खाली करें?' : 'Clear basket?',
                    first.merchant.businessName,
                    [
                      { text: hi ? 'रद्द' : 'Cancel', style: 'cancel' },
                      {
                        text: hi ? 'हटाएँ' : 'Clear',
                        style: 'destructive',
                        onPress: () => {
                          clear();
                          router.back();
                        },
                      },
                    ],
                  )
                }
              >
                <Text style={s.link}>{hi ? 'हटाएँ' : 'Clear all'}</Text>
              </Pressable>
            </View>
            <Text style={s.name}>
              {first.merchant.businessName} · {first.location.name}
            </Text>
            {start < end && <Text style={bookingOpen ? s.name : s.error}>{bookingNote(end, locale)}</Text>}
            {compatible ? (
              <PickupSlotBanner
                locale={locale}
                pickupStart={new Date(start).toISOString()}
                pickupEnd={new Date(end).toISOString()}
                variant="detail"
              />
            ) : bookingOpen ? (
              <Text accessibilityRole="alert" style={s.error}>
                {hi
                  ? 'एक ही पिकअप समय वाले उपलब्ध आइटम चुनें।'
                  : 'Choose available items with an overlapping pickup window.'}
              </Text>
            ) : null}
            {lines.map(({ item, quantity }) => (
              <View style={s.card} key={item.id}>
                <View style={s.row}>
                  <ShopImage
                    path={item.imageUrl}
                    style={{ height: 60, width: 68, borderRadius: 12 }}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={s.name}>{item.title}</Text>
                    {!!item.portionLabel && <Text>{item.portionLabel}</Text>}
                  </View>
                  <Text style={s.name}>{formatInr(item.discountedPricePaise * quantity)}</Text>
                </View>
                <View
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}
                >
                  <DietaryBadge
                    dietaryType={item.dietaryType}
                    allergens={item.allergens}
                    dietaryTags={item.dietaryTags}
                    locale={locale}
                  />
                  {item.allergens.length > 0 && (
                    <Text style={{ color: '#52635C', fontSize: 12, flexShrink: 1 }}>
                      {hi ? 'एलर्जेन' : 'Allergens'} ·{' '}
                      {item.allergens.map((a) => formatAllergenLabel(a)).join(', ')}
                    </Text>
                  )}
                </View>
                <PickupSlotBanner
                  pickupStart={item.pickupStart}
                  pickupEnd={item.pickupEnd}
                  locale={locale}
                />
                <View style={s.row}>
                  <Pressable disabled={busy} onPress={() => update(item.id, 0)}>
                    <Text style={s.link}>{hi ? 'हटाएँ' : 'Remove'}</Text>
                  </Pressable>
                  <View style={s.row}>
                    <Pressable
                      accessibilityLabel={'Decrease ' + item.title}
                      disabled={busy}
                      onPress={() => update(item.id, quantity - 1)}
                    >
                      <Text style={s.step}>−</Text>
                    </Pressable>
                    <Text style={s.name}>{quantity}</Text>
                    <Pressable
                      accessibilityLabel={'Increase ' + item.title}
                      disabled={busy || quantity >= Math.min(item.maxPerOrder, item.availableQty)}
                      onPress={() => update(item.id, quantity + 1)}
                    >
                      <Text style={s.step}>+</Text>
                    </Pressable>
                  </View>
                </View>
              </View>
            ))}
            <Pressable
              disabled={busy}
              onPress={() => router.replace(`/stores/${first.locationId}`)}
            >
              <Text style={s.link}>{hi ? '+ और जोड़ें' : '+ Add more from this shop'}</Text>
            </Pressable>
            <PricingBreakdownCard
              {...totals}
              locale={locale}
              title={hi ? 'भुगतान विवरण' : 'Payment summary'}
            />
            <PolicyNotice locale={locale} publicConfig={publicConfig} />
          </>
        )}
      </ScrollView>
      {error && !verify ? (
        <Text accessibilityRole="alert" style={[s.error, { paddingHorizontal: 16, paddingTop: 8 }]}>
          {error}
        </Text>
      ) : null}
      {!verify && (
        <Pressable
          accessibilityRole="button"
          disabled={!compatible || busy}
          style={[s.primary, (!compatible || busy) && { opacity: 0.5 }]}
          onPress={() => void submit()}
        >
          <Text style={s.white}>
            {!session
              ? hi
                ? 'लॉग इन करें'
                : 'Sign in to continue'
              : busy
                ? hi
                  ? 'कृपया रुकें…'
                  : 'Reserving…'
                : (hi ? 'आरक्षित करें' : 'Reserve & review') +
                  ' · ' +
                  formatInr(totals.totalPayablePaise)}
          </Text>
        </Pressable>
      )}
    </SafeAreaView>
  );
}
const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#F6F1E7' },
  title: { fontSize: 24, fontWeight: '900', color: '#18221D' },
  name: { fontSize: 16, fontWeight: '800', color: '#18221D' },
  card: {
    backgroundColor: 'white',
    gap: 10,
    padding: 14,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#E6DFD1',
  },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  link: { fontWeight: '800', color: '#0B5D3B', paddingVertical: 10 },
  step: {
    fontSize: 20,
    fontWeight: '800',
    color: '#0B5D3B',
    textAlign: 'center',
    padding: 8,
    width: 42,
    backgroundColor: '#F6F1E7',
    borderRadius: 12,
  },
  error: { fontWeight: '700', color: '#A13C25' },
  primary: {
    backgroundColor: '#0B5D3B',
    padding: 16,
    alignItems: 'center',
    margin: 12,
    borderRadius: 16,
  },
  white: { color: 'white', fontWeight: '800', fontSize: 16 },
});
