import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { DEFAULT_RESERVATION_FEE_CONFIG } from '@dezzlr/shared';
import { ProductDetailPage } from '../../apps/customer-web/src/pages/ProductDetailPage';
import { CheckoutPage } from '../../apps/customer-web/src/pages/CheckoutPage';
import { apiFetch } from '../../apps/customer-web/src/lib/api';

const feeRule = { ...DEFAULT_RESERVATION_FEE_CONFIG, taxMode: 'GST_EXCLUSIVE', taxRateBps: 1800 };
const pickupStart = new Date(Date.now() + 3600000).toISOString();
const pickupEnd = new Date(Date.now() + 7200000).toISOString();
const item = {
  id: 'box', listingId: 'box', title: 'Lunch box', availableQty: 4, maxPerOrder: 3,
  quantity: 1, pickupStart, pickupEnd, unitDiscountedPaise: 15000,
};
const basket = {
  locale: 'en', coords: { lat: 27, lng: 81 }, publicConfig: { feeRule },
  cart: { locationId: 'shop', items: [item] }, session: { user: {} }, clearCart: vi.fn(),
};
vi.mock('../../apps/customer-web/src/context/AuthCartContext', () => ({ useAuthCart: () => basket }));
vi.mock('../../apps/customer-web/src/lib/api', () => ({ apiFetch: vi.fn(), ApiError: Error }));
afterEach(() => { cleanup(); vi.resetAllMocks(); });

it('quotes the fee and tax again when the quantity changes on the listing', async () => {
  vi.mocked(apiFetch).mockResolvedValue({
    ...item, merchant: { businessName: 'Bakery' }, location: { distanceMeters: 100 },
    reviews: [], allergens: [], dietaryTags: [], category: 'BAKERY', dietaryType: 'VEG',
    status: 'ACTIVE', feeRule, bestBefore: pickupEnd, preparedAt: pickupStart,
    discountedPricePaise: 15000, originalPricePaise: 25000,
  });
  render(<MemoryRouter initialEntries={['/box']}><Routes>
    <Route path="/:id" element={<ProductDetailPage />} />
  </Routes></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button', { name: 'Increase quantity' }));
  expect(screen.getByText(/platform fee ₹15/i)).toBeTruthy();
  expect(screen.getByText(/tax ₹2.70/i)).toBeTruthy();
  expect(screen.getByText('₹317.70')).toBeTruthy();
});

function Orders() {
  return <div>Orders{useLocation().search}</div>;
}

it.each([false, true, 'slot'] as const)('opens automatic payment only for the reviewed price and slot (changed = %s)', async changed => {
  vi.mocked(apiFetch).mockResolvedValue({
    id: 'hold', foodSubtotalPaise: 15000, platformFeePaise: changed === true ? 900 : 800,
    platformFeeTaxPaise: 144, totalPayablePaise: changed === true ? 16044 : 15944,
    pickupSlotStart: changed === 'slot' ? pickupEnd : pickupStart, pickupSlotEnd: pickupEnd,
  });
  render(<MemoryRouter><Routes>
    <Route path="/" element={<CheckoutPage />} />
    <Route path="/orders" element={<Orders />} />
  </Routes></MemoryRouter>);
  fireEvent.click(screen.getByRole('button', { name: /Confirm & Pay/ }));
  await waitFor(() => expect(screen.getByText(/^Orders/).textContent?.includes('autopay=1')).toBe(!changed));
});

it('flags incompatible pickup times before attempting a reservation', () => {
  basket.cart.items.push({ ...item, listingId: 'other', pickupStart: pickupEnd });
  try {
    render(<MemoryRouter><CheckoutPage /></MemoryRouter>);
    expect(screen.getByRole('alert').textContent).toMatch(/overlap/);
    expect((screen.getByRole('button', { name: /Confirm & Pay/ }) as HTMLButtonElement).disabled).toBe(true);
  } finally { basket.cart.items.pop(); }
});

it.each([
  ['en', 'PAUSED', 4, 'Currently unavailable'],
  ['hi', 'PAUSED', 4, 'अभी उपलब्ध नहीं है'],
  ['hi', 'ACTIVE', 0, 'बिक गया'],
] as const)('explains unavailable stock in %s (%s, %i)', async (locale, status, availableQty, label) => {
  basket.locale = locale;
  try {
    vi.mocked(apiFetch).mockResolvedValue({
      ...item, merchant: { businessName: 'Bakery' }, location: { distanceMeters: 100 },
      reviews: [], allergens: [], dietaryTags: [], category: 'BAKERY', dietaryType: 'VEG',
      status, availableQty, feeRule, bestBefore: pickupEnd, preparedAt: pickupStart,
      discountedPricePaise: 15000, originalPricePaise: 25000,
    });
    render(<MemoryRouter initialEntries={['/box']}><Routes>
      <Route path="/:id" element={<ProductDetailPage />} />
    </Routes></MemoryRouter>);
    expect(await screen.findByText(label)).toBeTruthy();
    expect(screen.queryByText(/4 available/)).toBeNull();
    expect(screen.queryByRole('button', { name: /Add to Basket|टोकरी में डालें/ })).toBeNull();
  } finally { basket.locale = 'en'; }
});

it('keeps the Hindi quantity controls and clear-basket confirmation in Hindi', () => {
  basket.locale = 'hi';
  try {
    render(<MemoryRouter><CheckoutPage /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'टोकरी खाली करें' }));
    fireEvent.click(screen.getByRole('button', { name: 'सामान रखें' }));
    expect(basket.clearCart).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Lunch box की मात्रा बढ़ाएँ' })).toBeTruthy();
  } finally { basket.locale = 'en'; }
});

it('blocks booking near closing time even with an overlapping basket', () => {
  basket.cart.items.push({ ...item, listingId: 'soon', pickupStart: new Date(Date.now() - 60000).toISOString(),
    pickupEnd: new Date(Date.now() + 540000).toISOString() });
  basket.cart.items[0]!.pickupStart = new Date(Date.now() - 60000).toISOString();
  try {
    render(<MemoryRouter><CheckoutPage /></MemoryRouter>);
    expect(screen.getByText(/Booking closed/)).toBeTruthy();
    expect((screen.getByRole('button', { name: /Confirm & Pay/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(apiFetch).not.toHaveBeenCalled();
  } finally {
    basket.cart.items.pop();
    item.pickupStart = pickupStart;
  }
});
