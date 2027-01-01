import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DEFAULT_RESERVATION_FEE_CONFIG } from '@dezzlr/shared';
import Store from '../../apps/customer-mobile/app/stores/[id]';
import OrderDetail from '../../apps/customer-mobile/app/orders/[id]';
import Orders from '../../apps/customer-mobile/app/(tabs)/orders';
import { DietaryBadge } from '../../apps/customer-mobile/src/components/DietaryBadge';
import Help from '../../apps/customer-mobile/app/(tabs)/help';
import Tonight from '../../apps/customer-mobile/app/(tabs)/index';
import Listing from '../../apps/customer-mobile/app/listing/[id]';
import Checkout from '../../apps/customer-mobile/app/checkout';
import { BasketProvider, useBasket } from '../../apps/customer-mobile/src/context/Basket';
const Alert = vi.hoisted(() => ({ alert: vi.fn() }));
import { mobileFetch, MobileApiError } from '../../apps/customer-mobile/src/lib/api';
import { router } from 'expo-router';

vi.mock('react-native', () => ({
  BackHandler: { addEventListener: () => ({ remove: vi.fn() }) }, Platform: { OS: 'android' },
  Alert, ActivityIndicator: () => <div>Loading</div>,
  StyleSheet: { create: (styles: unknown) => styles }, useWindowDimensions: () => ({ width: 360 }),
  View: ({ children, style, accessibilityLabel }: any) => <div aria-label={accessibilityLabel}
    style={accessibilityLabel ? Object.assign({}, ...[style].flat()) : undefined}>{children}</div>, Text: ({ children }: any) => <span>{children}</span>, Image: () => null, Modal: ({ visible, children }: any) => visible && children,
  Pressable: ({ children, onPress, disabled }: any) => <button onClick={onPress} disabled={disabled}>{children}</button>,
  ScrollView: ({ children }: any) => children, RefreshControl: () => null, TextInput: ({ onChangeText, value }: any) => <input value={value} onChange={e => onChangeText(e.target.value)} />,
  KeyboardAvoidingView: ({ children }: any) => children,
  FlatList: ({ data, renderItem, ListEmptyComponent, ListHeaderComponent, ListFooterComponent }: any) =>
    <>{ListHeaderComponent}{data?.length
      ? data.map((item: any) => <div key={item.id ?? item.locationId}>{renderItem({ item })}</div>)
      : ListEmptyComponent}{ListFooterComponent}</>,
}));
vi.mock('expo-router', async () => {
  const React = await import('react');
  return ({
  useFocusEffect: (fn: () => void) => React.useEffect(fn, []),
  router: { push: vi.fn(), replace: vi.fn(), canGoBack: () => true, back: vi.fn() }, Stack: { Screen: () => null },
  useLocalSearchParams: () => ({ id: 'cake' }),
}); });
vi.mock('react-native-svg', () => ({ default: () => null, SvgUri: () => null, Polygon: () => null }));
vi.mock('expo-location', () => ({}));
vi.mock('react-native-qrcode-svg', () => ({ default: () => null }));
vi.mock('expo-web-browser', () => ({}));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 0 }), SafeAreaView: ({ children }: any) => children }));
vi.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
vi.mock('../../apps/customer-mobile/src/components/PhoneVerificationGate', () => ({
  PhoneVerificationGate: () => <div>Verify mobile</div>,
}));
vi.mock('../../apps/customer-mobile/src/context/MobileContext', () => ({
  useMobile: () => ({ session: { user: { id: 'customer' } }, locale: 'en', locality: { lat: 27, lng: 81 },
    refreshUnreadCount: vi.fn(), radiusKm: 8, setRadiusKm: vi.fn(), favorites: [], isFavorited: () => false }),
}));
vi.mock('../../apps/customer-mobile/src/lib/api', () => ({
  ASSET_BASE_URL: 'https://fixture.invalid', mobileFetch: vi.fn(), MobileApiError: class extends Error {},
}));
afterEach(() => { cleanup(); vi.resetAllMocks(); });

function show(page: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><BasketProvider>{page}</BasketProvider></QueryClientProvider>);
}
const item = {
  id: 'cake', title: 'Cake', locationId: 'shop', merchant: { businessName: 'Sweet shop' },
  location: { name: 'Counter', addressLine1: 'Main road', lat: 27, lng: 81 },
  status: 'ACTIVE', availableQty: 3, maxPerOrder: 3, imageUrl: '/api/v1/media/test',
  reviews: [], allergens: [], dietaryTags: [], dietaryType: 'VEG', category: 'CAKE', originalPricePaise: 30000,
  pickupStart: new Date(Date.now() + 3600000).toISOString(), preparedAt: new Date().toISOString(),
  pickupEnd: new Date(Date.now() + 7200000).toISOString(), bestBefore: new Date(Date.now() + 7200000).toISOString(),
  discountedPricePaise: 15000, feeRule: { ...DEFAULT_RESERVATION_FEE_CONFIG, feeMinPaise: 1200 },
};

it('opens a shop first from discovery', async () => {
  vi.mocked(mobileFetch).mockResolvedValue({ items: [{ ...item, businessName: 'Sweet shop', businessType: 'BAKERY',
    activeListingCount: 2, distanceMeters: 50, startingFromTotalPaise: 16200,
    startingPlatformFeePaise: 1200, startingPlatformFeeTaxPaise: 0 }] });
  show(<Tonight />);
  fireEvent.click(await screen.findByText(/Sweet shop/));
  expect(mobileFetch).toHaveBeenCalledWith(expect.stringMatching(/^\/discovery\/stores\?/), { auth: false });
  expect(router.push).toHaveBeenCalledWith(expect.stringContaining('/stores/shop'));
  expect(screen.queryByText('Cake')).toBeNull();
});

it('carries discovery diet, price and pickup filters into the shop', async () => {
  vi.mocked(mobileFetch).mockResolvedValue({ items: [{ ...item, businessName: 'Sweet shop',
    businessType: 'BAKERY', activeListingCount: 1, distanceMeters: 50,
    startingFromTotalPaise: 16200, startingPlatformFeePaise: 1200, startingPlatformFeeTaxPaise: 0 }] });
  show(<Tonight />);
  for (const choice of ['Filters', 'Veg (Eggless)', 'Under ₹200', 'Next 4 hours', 'Apply filters']) {
    fireEvent.click(await screen.findByText(choice));
  }
  fireEvent.click(await screen.findByText('Sweet shop'));
  const url = new URL(vi.mocked(router.push).mock.calls[0]![0] as string, 'https://fixture.invalid');
  expect(url.pathname).toBe('/stores/shop');
  expect(Object.fromEntries(url.searchParams)).toEqual({
    dietaryType: 'VEG', maxTotalPaise: '19999', pickupWithinHours: '4',
  });
});

it('uses the API shop and price, then opens verification for an unverified phone', async () => {
  vi.mocked(mobileFetch).mockResolvedValueOnce(item).mockRejectedValueOnce(
    Object.assign(new MobileApiError(403, 'PHONE_NOT_VERIFIED', 'verify'), { code: 'PHONE_NOT_VERIFIED' }));
  show(<><Listing /><Checkout /></>);
  expect(await screen.findByText('Main road')).toBeTruthy();
  expect(screen.getByText('Platform fee')).toBeTruthy();
  expect(screen.getByText('₹12')).toBeTruthy();
  fireEvent.click(screen.getByText(/Add to basket.*₹162/));
  expect(mobileFetch).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText(/Reserve & review.*₹162/));
  expect(await screen.findByText('Verify mobile')).toBeTruthy();
});

function BasketFixture() {
  const { add } = useBasket();
  const later = new Date(Date.parse(item.pickupEnd) + 3600000).toISOString();
  const options = [item, { ...item, id: 'roll', title: 'Roll', discountedPricePaise: 3000,
    dietaryType: 'EGG', allergens: ['EGGS'] },
    { ...item, id: 'late', title: 'Late', pickupStart: item.pickupEnd, pickupEnd: later, bestBefore: later },
    { ...item, id: 'other', title: 'Other', locationId: 'second' }];
  return <>{options.map(product => <button key={product.id}
    onClick={() => add(product as Parameters<typeof add>[0], 1)}>Add {product.title}</button>)}<Checkout /></>;
}

it('blocks touching windows and asks before replacing the current shop', () => {
  show(<BasketFixture />);
  fireEvent.click(screen.getByText('Add Cake'));
  fireEvent.click(screen.getByText('Add Other'));
  expect(Alert.alert).toHaveBeenCalledWith('Start a new basket?', expect.any(String), expect.any(Array));
  expect(screen.getByText('Cake')).toBeTruthy();
  fireEvent.click(screen.getByText('Add Late'));
  expect(screen.getByText(/overlapping pickup window/)).toBeTruthy();
  fireEvent.click(screen.getByText(/Reserve & review/));
  expect(mobileFetch).not.toHaveBeenCalled();
});

it('submits one multi-item hold and routes changed totals to review without payment', async () => {
  vi.mocked(mobileFetch).mockResolvedValueOnce({ id: 'held', totalPayablePaise: 21000 });
  show(<BasketFixture />);
  for (const title of ['Cake', 'Roll', 'Roll']) fireEvent.click(screen.getByText('Add ' + title));
  expect(screen.getByText('Contains Egg')).toBeTruthy();
  expect(screen.getByText(/Allergens.*Egg/i)).toBeTruthy();
  const reserve = screen.getByText(/Reserve & review/);
  fireEvent.click(reserve);
  fireEvent.click(reserve);
  await screen.findByText(/Basket empty/);
  expect(mobileFetch).toHaveBeenCalledTimes(1);
  expect(mobileFetch).toHaveBeenCalledWith('/reservations', {
    method: 'POST', body: JSON.stringify({ locationId: 'shop',
      items: [{ listingId: 'cake', quantity: 1 }, { listingId: 'roll', quantity: 2 }] }),
  });
  expect(router.replace).toHaveBeenCalledWith('/orders/held');
  expect(Alert.alert).toHaveBeenCalledWith('Price or pickup changed', expect.any(String));
});

it('offers a retry after a failed listing read', async () => {
  vi.mocked(mobileFetch).mockRejectedValueOnce(new Error()).mockResolvedValueOnce(item);
  show(<Listing />);
  fireEvent.click(await screen.findByText('Retry'));
  expect(await screen.findByText('Cake')).toBeTruthy();
});

it('prevents reserving a paused listing with remaining stock', async () => {
  vi.mocked(mobileFetch).mockResolvedValue({ ...item, status: 'PAUSED' });
  show(<Listing />);
  expect(await screen.findByText(/unavailable/i)).toBeTruthy();
  expect(screen.queryByText(/Add to basket/)).toBeNull();
});

it('distinguishes order fetch failures from an empty account', async () => {
  vi.mocked(mobileFetch).mockRejectedValueOnce(new Error());
  show(<Orders />);
  expect(await screen.findByText('Retry')).toBeTruthy();
  expect(screen.queryByText('No orders yet')).toBeNull();
});

it('opens a priced listing from the shop catalogue', async () => {
  vi.mocked(mobileFetch).mockResolvedValue({ store: item.merchant, location: item.location, otherLocations: [], reviews: [], listings: [{ ...item, estimatedPlatformFeePaise: 1200,
    estimatedPlatformFeeTaxPaise: 0, estimatedTotalPayablePaise: 16200 }] });
  show(<Store />);
  fireEvent.click(await screen.findByText('Cake'));
  expect(screen.getByText(/Includes platform fee ₹12/)).toBeTruthy();
  expect(router.push).toHaveBeenCalledWith('/listing/cake');
});

it('offers a retry instead of spinning indefinitely on failed ticket lookup', async () => {
  vi.mocked(mobileFetch).mockRejectedValueOnce(new Error());
  show(<OrderDetail />);
  expect(await screen.findByText('Retry')).toBeTruthy();
  expect(screen.queryByText('Loading')).toBeNull();
});

it('allows cancellation while waiting for a mobile OTP and sending to a corrected number', async () => {
  const { PhoneVerificationGate } = await vi.importActual<typeof import('../../apps/customer-mobile/src/components/PhoneVerificationGate')>(
    '../../apps/customer-mobile/src/components/PhoneVerificationGate',
  );
  const cancel = vi.fn();
  vi.mocked(mobileFetch).mockResolvedValue({ phone: '9999900000' });
  show(<PhoneVerificationGate locale="hi" initialPhone="9999900000" onVerified={vi.fn()} onCancel={cancel} />);
  fireEvent.click(screen.getByText('OTP भेजें'));
  await screen.findByText('नंबर बदलें');
  fireEvent.click(screen.getByText('रद्द करें'));
  expect(cancel).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByText('नंबर बदलें'));
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '9999900001' } });
  fireEvent.click(screen.getByText('OTP भेजें'));
  expect(mobileFetch).toHaveBeenLastCalledWith('/auth/phone/request-otp',
    expect.objectContaining({ body: JSON.stringify({ phone: '9999900001' }) }));
});

it('has a Hindi entry for each mobile translation key', async () => {
  const { TRANSLATIONS } = await import('../../apps/customer-mobile/src/i18n/translations');
  expect(Object.keys(TRANSLATIONS.en).filter(key => !TRANSLATIONS.hi[key]?.trim())).toEqual([]);
});

it('does not advertise remaining stock for paused listings on mobile', async () => {
  vi.mocked(mobileFetch).mockResolvedValue({ ...item, status: 'PAUSED' });
  show(<Listing />);
  await screen.findByText('Cake');
  expect(screen.queryByText('3 left')).toBeNull();
  expect(screen.queryByText(/Book before/)).toBeNull();
  expect((screen.getByRole('button', {name: '+'}) as HTMLButtonElement).disabled).toBe(true);
});

it('explains sold-out stock without advertising a booking deadline', async () => {
  vi.mocked(mobileFetch).mockResolvedValue({ ...item, availableQty: 0 });
  show(<Listing />);
  const button = await screen.findByRole('button', {name: 'Sold out'});
  expect((button as HTMLButtonElement).disabled).toBe(true);
  expect(screen.queryByText(/Book before/)).toBeNull();
});

it('links directly to a matching item and keeps the search when opening its shop', async () => {
  vi.mocked(mobileFetch).mockImplementation(async path => ({ items: [{
    ...item, businessName: 'Sweet shop', businessType: 'BAKERY', activeListingCount: 1,
    distanceMeters: 50, startingFromTotalPaise: 16200, startingPlatformFeePaise: 1200,
    startingPlatformFeeTaxPaise: 0, matchingItems: path.includes('q=cake')
      ? [{id: 'cake', title: 'Chocolate cake', totalPaise: 16200}] : [],
  }] }));
  show(<Tonight />);
  fireEvent.change(await screen.findByRole('textbox'), { target: { value: 'cake' } });
  fireEvent.click(await screen.findByText(/Chocolate cake/));
  expect(router.push).toHaveBeenCalledWith('/listing/cake');
  fireEvent.click(screen.getByText('Sweet shop'));
  expect(router.push).toHaveBeenCalledWith('/stores/shop?q=cake');
});

it('keeps tickets reachable while paging updates and marking individual alerts read', async () => {
  const alerts = Array.from({length: 12}, (_, i) => ({ id: String(i), title: 'Alert ' + i,
    body: 'Ready at the counter', isRead: false, createdAt: new Date().toISOString() }));
  vi.mocked(mobileFetch).mockImplementation(async path => path === '/notifications' ? alerts :
    path === '/support/tickets/my' ? [{ id: 't', subject: 'Check payment', status: 'OPEN' }] : []);
  show(<Help />);
  expect(await screen.findByText('Check payment')).toBeTruthy();
  expect(screen.getAllByText('Mark as read')).toHaveLength(3);
  expect(screen.queryByText('Alert 3')).toBeNull();
  fireEvent.click(screen.getByText('Next'));
  expect(screen.getByText('Alert 3')).toBeTruthy();
  fireEvent.click(screen.getAllByText('Mark as read')[0]!);
  expect(mobileFetch).toHaveBeenCalledWith('/notifications/3/read', expect.objectContaining({ method: 'PATCH' }));
});

it.each([['VEG', 'Veg'], ['EGG', 'Egg'], ['NON_VEG', 'Non-Veg']])(
  'sizes the %s badge to its content in a vertical item card', (dietaryType, label) => {
    render(<DietaryBadge dietaryType={dietaryType} compact />);
    const badge = screen.getByLabelText(label!);
    expect(badge.style.alignSelf).toBe('flex-start');
    expect(badge.style.maxWidth).toBe('100%');
    expect(badge.textContent).toBe(label);
  },
);

it('disables adding items in the last ten minutes of pickup', async () => {
  vi.mocked(mobileFetch).mockResolvedValue({ ...item, pickupStart: new Date(Date.now() - 60000).toISOString(),
    pickupEnd: new Date(Date.now() + 540000).toISOString() });
  show(<Listing />);
  expect(await screen.findByText(/Booking closed/)).toBeTruthy();
  expect((screen.getByRole('button', {name: 'Unavailable'}) as HTMLButtonElement).disabled).toBe(true);
});

it('routes legacy notification URLs to the visible Help tab before navigation', async () => {
  const { redirectSystemPath } = await import('../../apps/customer-mobile/app/+native-intent');
  for (const initial of [true, false]) {
    for (const prefix of ['dezzlr:///', 'dezzlr://', '/', '']) {
      expect(redirectSystemPath({ path: prefix + 'inbox?from=alerts', initial }))
        .toBe(prefix + 'help?from=alerts');
    }
    for (const path of ['dezzlr:///orders/inbox', 'dezzlr:///payment-result?orderId=inbox', '/inboxes']) {
      expect(redirectSystemPath({ path, initial })).toBe(path);
    }
  }
});

it('renders Help for internal inbox navigation', async () => {
  const { default: Inbox } = await import('../../apps/customer-mobile/app/(tabs)/inbox');
  expect(Inbox).toBe(Help);
  vi.mocked(mobileFetch).mockResolvedValue([]);
  show(<Inbox />);
  expect(await screen.findByText(/Open a Support Ticket/i)).toBeTruthy();
  expect(router.replace).not.toHaveBeenCalled();
});
