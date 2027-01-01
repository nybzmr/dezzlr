import { createContext, PropsWithChildren, useContext, useEffect, useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import {
  calculateOrderTotals,
  formatInr,
  includedFees,
  ProductDetailPayload,
} from '@dezzlr/shared';
import { useMobile } from './MobileContext';

type Line = { item: ProductDetailPayload; quantity: number };
type Basket = {
  lines: Line[];
  add: (item: ProductDetailPayload, quantity: number) => void;
  update: (id: string, quantity: number) => void;
  clear: () => void;
};
const Context = createContext<Basket | null>(null);
export function useBasket() {
  const context = useContext(Context);
  if (!context) throw new Error('Missing basket provider');
  return context;
}

export function basketSummary(lines: Line[]) {
  if (!lines.length) return null;
  const start = Math.max(...lines.map(({ item }) => Date.parse(item.pickupStart)));
  const end = Math.min(...lines.map(({ item }) => Date.parse(item.pickupEnd)));
  const subtotal = lines.reduce(
    (sum, line) => sum + line.quantity * line.item.discountedPricePaise,
    0,
  );
  const count = lines.reduce((sum, line) => sum + line.quantity, 0);
  return { start, end, count, totals: calculateOrderTotals(subtotal, lines[0]!.item.feeRule) };
}

export function BasketProvider({ children }: PropsWithChildren) {
  const { session, locale } = useMobile();
  const [lines, setLines] = useState<Line[]>([]);
  const owner = useRef(session?.user.id);
  useEffect(() => {
    if (owner.current && owner.current !== session?.user.id) setLines([]);
    owner.current = session?.user.id;
  }, [session?.user.id]);
  const hi = locale === 'hi';
  const update = (id: string, quantity: number) =>
    setLines((prev) =>
      prev
        .map((line) =>
          line.item.id === id
            ? {
                ...line,
                quantity: Math.min(quantity, line.item.availableQty, line.item.maxPerOrder),
              }
            : line,
        )
        .filter((line) => line.quantity > 0),
    );
  const add = (item: ProductDetailPayload, quantity: number) => {
    const other = lines[0]?.item;
    if (other && other.locationId !== item.locationId) {
      Alert.alert(
        hi ? 'टोकरी बदलें?' : 'Start a new basket?',
        hi
          ? 'एक बार में एक ही दुकान से पिकअप करें।'
          : 'Your basket is from ' +
              other.merchant.businessName +
              '. Pick up from one shop per order.',
        [
          { text: hi ? 'वापस' : 'Keep basket', style: 'cancel' },
          {
            text: hi ? 'बदलें' : 'Replace basket',
            onPress: () => {
              setLines([{ item, quantity }]);
              if (router.canGoBack()) router.back();
              else router.replace('/checkout');
            },
          },
        ],
      );
      return;
    }
    const next = (lines.find((l) => l.item.id === item.id)?.quantity ?? 0) + quantity;
    if (next > Math.min(item.maxPerOrder, item.availableQty)) {
      Alert.alert(
        hi ? 'मात्रा सीमा पूरी हुई' : 'Quantity limit reached',
        hi ? 'टोकरी में मात्रा बदलें।' : 'Adjust the quantity in your basket.',
      );
      return;
    }
    setLines([...lines.filter((l) => l.item.id !== item.id), { item, quantity: next }]);
    if (router.canGoBack()) router.back();
    else router.replace('/checkout');
  };
  return (
    <Context.Provider value={{ lines, add, update, clear: () => setLines([]) }}>
      {children}
    </Context.Provider>
  );
}

export function BasketBar() {
  const { lines } = useBasket();
  const { locale } = useMobile();
  const summary = basketSummary(lines);
  if (!summary) return null;
  const { totals, count } = summary;
  const hi = locale === 'hi';
  return (
    <Pressable accessibilityRole="button" style={s.bar} onPress={() => router.push('/checkout')}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={s.total}>
          {count} {hi ? 'आइटम' : count === 1 ? 'item' : 'items'} ·{' '}
          {formatInr(totals.totalPayablePaise)}
        </Text>
        <Text style={s.note}>
          {includedFees(locale, totals.platformFeePaise, totals.platformFeeTaxPaise)}
        </Text>
        <Text numberOfLines={1} style={s.note}>
          {lines[0]?.item.merchant.businessName}
        </Text>
      </View>
      <Text style={s.cta}>{hi ? 'चेकआउट' : 'Checkout'} →</Text>
    </Pressable>
  );
}
const s = StyleSheet.create({
  bar: {
    backgroundColor: '#0B5D3B',
    borderRadius: 18,
    marginHorizontal: 14,
    marginVertical: 6,
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    gap: 8,
  },
  total: { color: 'white', fontWeight: '900', fontSize: 14 },
  note: { color: '#dcfce7', fontSize: 11 },
  cta: {
    backgroundColor: '#F3C64F',
    color: '#18221D',
    padding: 12,
    borderRadius: 12,
    fontWeight: '800',
  },
});
