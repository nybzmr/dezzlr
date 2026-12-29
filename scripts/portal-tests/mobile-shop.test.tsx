import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DEFAULT_RESERVATION_FEE_CONFIG } from '@dezzlr/shared';
import Store from '../../apps/customer-mobile/app/stores/[id]';
import OrderDetail from '../../apps/customer-mobile/app/orders/[id]';
import Orders from '../../apps/customer-mobile/app/(tabs)/orders';
import Tonight from '../../apps/customer-mobile/app/(tabs)/index';
import Listing from '../../apps/customer-mobile/app/listing/[id]';
import { mobileFetch, MobileApiError } from '../../apps/customer-mobile/src/lib/api';
import { router } from 'expo-router';

vi.mock('react-native', () => ({
  BackHandler: { addEventListener: () => ({ remove: vi.fn() }) }, Platform: { OS: 'android' },
  Alert: { alert: vi.fn() }, ActivityIndicator: () => <div>Loading</div>,
  StyleSheet: { create: (styles: unknown) => styles }, useWindowDimensions: () => ({ width: 360 }),
  View: ({ children }: any) => <div>{children}</div>, Text: ({ children }: any) => <span>{children}</span>, Image: () => null, Modal: ({ visible, children }: any) => visible && children,
  Pressable: ({ children, onPress, disabled }: any) => <button onClick={onPress} disabled={disabled}>{children}</button>,
  ScrollView: ({ children }: any) => children, RefreshControl: () => null, TextInput: ({ onChangeText, value }: any) => <input value={value} onChange={e => onChangeText(e.target.value)} />,
  FlatList: ({ data, renderItem, ListEmptyComponent }: any) => data?.length
    ? data.map((item: any) => <div key={item.id ?? item.locationId}>{renderItem({ item })}</div>) : ListEmptyComponent,
}));
vi.mock('expo-router', async () => {
  const React = await import('react');
  return ({
  useFocusEffect: (fn: () => void) => React.useEffect(fn, []),
  router: { push: vi.fn(), replace: vi.fn() }, Stack: { Screen: () => null },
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
    radiusKm: 5, favorites: [], isFavorited: () => false }),
}));
vi.mock('../../apps/customer-mobile/src/lib/api', () => ({
  ASSET_BASE_URL: 'https://fixture.invalid', mobileFetch: vi.fn(), MobileApiError: class extends Error {},
}));
afterEach(() => { cleanup(); vi.resetAllMocks(); });

function show(page: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}>{page}</QueryClientProvider>);
}
const item = {
  id: 'cake', title: 'Cake', locationId: 'shop', merchant: { businessName: 'Sweet shop' },
  location: { name: 'Counter', addressLine1: 'Main road', lat: 27, lng: 81 },
  status: 'ACTIVE', availableQty: 3, maxPerOrder: 3, imageUrl: '/api/v1/media/test',
  allergens: [], dietaryTags: [], dietaryType: 'VEG', originalPricePaise: 30000,
  pickupStart: new Date(Date.now() + 3600000).toISOString(), preparedAt: new Date().toISOString(),
  pickupEnd: new Date(Date.now() + 7200000).toISOString(), bestBefore: new Date(Date.now() + 7200000).toISOString(),
  discountedPricePaise: 15000, feeRule: { ...DEFAULT_RESERVATION_FEE_CONFIG, feeMinPaise: 1200 },
};

it('opens a shop first from discovery', async () => {
  vi.mocked(mobileFetch).mockResolvedValue({ items: [{ ...item, businessName: 'Sweet shop',
    activeListingCount: 2, distanceMeters: 50, startingFromTotalPaise: 16200,
    startingPlatformFeePaise: 1200, startingPlatformFeeTaxPaise: 0 }] });
  show(<Tonight />);
  fireEvent.click(await screen.findByText(/Sweet shop/));
  expect(mobileFetch).toHaveBeenCalledWith(expect.stringMatching(/^\/discovery\/stores\?/), { auth: false });
  expect(router.push).toHaveBeenCalledWith(expect.stringContaining('/stores/shop'));
  expect(screen.queryByText('Cake')).toBeNull();
});

it('uses the API shop and price, then opens verification for an unverified phone', async () => {
  vi.mocked(mobileFetch).mockResolvedValueOnce(item).mockRejectedValueOnce(
    Object.assign(new MobileApiError(403, 'PHONE_NOT_VERIFIED', 'verify'), { code: 'PHONE_NOT_VERIFIED' }));
  show(<Listing />);
  expect(await screen.findByText('Main road')).toBeTruthy();
  expect(screen.getByText('Platform fee')).toBeTruthy();
  expect(screen.getByText('₹12')).toBeTruthy();
  fireEvent.click(screen.getByText(/Reserve.*₹162/));
  expect(await screen.findByText('Verify mobile')).toBeTruthy();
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
  expect(screen.queryByText(/Reserve & Pay/)).toBeNull();
});

it('distinguishes order fetch failures from an empty account', async () => {
  vi.mocked(mobileFetch).mockRejectedValueOnce(new Error());
  show(<Orders />);
  expect(await screen.findByText('Retry')).toBeTruthy();
  expect(screen.queryByText('No orders yet')).toBeNull();
});

it('opens a priced listing from the shop catalogue', async () => {
  vi.mocked(mobileFetch).mockResolvedValue({ store: item.merchant, location: item.location, listings: [{ ...item, estimatedPlatformFeePaise: 1200,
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
});
