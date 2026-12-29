import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { DisputesPage } from '../../apps/admin/src/pages/DisputesPage';
import { MerchantLocaleProvider, translate } from '../../apps/merchant/src/lib/i18n';
import { NoShowsPage } from '../../apps/merchant/src/pages/NoShowsPage';
import { TermsConditionsPage, RefundPolicyPage } from '../../apps/customer-web/src/pages/LegalPages';
import { t as mobileText } from '../../apps/customer-mobile/src/i18n/translations';
import { t as webText } from '../../apps/customer-web/src/lib/translations';

vi.mock('../../apps/customer-web/src/context/AuthCartContext', () => ({ useAuthCart: () => ({}) }));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it.each([TermsConditionsPage, RefundPolicyPage])('states paid-order terms without a config response in %s', Page => {
  render(<MemoryRouter><Page /></MemoryRouter>);
  expect(screen.getByText(/No cancellation after payment/).textContent).toMatch(/including the platform fee/);
  expect(screen.getByText(/Missed pickups are not refunded/)).toBeTruthy();
  expect(screen.getByText(/refund duplicate charges in full/)).toBeTruthy();
});

it.each(['en', 'hi'] as const)('uses the same checkout and dispute copy on web and mobile in %s', locale => {
  for (const key of ['policyLine1', 'policyLine2', 'cancelHold', 'disputeKind_UNSAFE_FOOD'] as const) {
    expect(mobileText(locale, key)).toBe(webText(locale, key));
    expect(webText(locale, key)).not.toBe(key);
  }
  expect(mobileText(locale, 'policyLine1')).toBe(locale === 'en'
    ? 'No cancellation after payment' : 'भुगतान के बाद ऑर्डर रद्द नहीं कर सकते');
});

it('shows a read-only missed pickup and no seller actions', async () => {
  const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ orders: [{
    orderId: 'o', orderNumber: 'DZ-MISSED', locationName: 'Market', noShowAt: '2026-12-16T12:00:00Z',
    settlementOutcome: 'FORFEITED_TO_MERCHANT', amounts: { foodSubtotalPaise: 12000, refundedPaise: 0 },
    items: [{ listingId: 'a', quantity: 2, title: 'Buns' }],
  }] }));
  render(<MerchantLocaleProvider><NoShowsPage /></MerchantLocaleProvider>);
  expect(await screen.findByText(/DZ-MISSED/)).toBeTruthy();
  expect(screen.getByText(/2 × Buns/)).toBeTruthy();
  expect(screen.getAllByRole('button')).toEqual([screen.getByRole('button', { name: 'Refresh' })]);
  expect(fetch.mock.calls[0]?.[0]).toBe('/api/v1/merchant/no-shows');
});

it('offers only a full customer refund or a merchant outcome for unsafe food', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ disputes: [{
    id: 'd', orderNumber: 'DZ-CASE', status: 'OPEN', kind: 'UNSAFE_FOOD', timeline: {},
    createdAt: '2026-12-16T12:00:00Z', orderStatus: 'COLLECTED', foodSubtotalPaise: 15000,
    platformFeePaise: 800, platformFeeTaxPaise: 0, amountChargedPaise: 15800, refundedPaise: 0,
  }] }));
  render(<DisputesPage onMessage={vi.fn()} onError={vi.fn()} />);
  expect(await screen.findByText('Unsafe food')).toBeTruthy();
  expect(screen.queryByText(/refund food only/i)).toBeNull();
  expect(screen.getByRole('button', { name: 'Uphold Merchant' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Refund in full including platform fee' }));
  expect(screen.getByText('Confirm: Refund Full (Food + Platform Fee)')).toBeTruthy();
  expect(screen.getAllByText(/₹158/).length).toBeGreaterThan(1);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Uphold Merchant' })).toBeNull();
});

it('describes the booked pickup window without promising a one-hour duration', () => {
  render(<MemoryRouter><TermsConditionsPage /></MemoryRouter>);
  expect(screen.queryByText(/1-hour pickup window/)).toBeNull();
  expect(screen.getByText(/confirmed pickup window/)).toBeTruthy();
});

it('offers Hindi sign-out confirmations across both customer apps and the partner portal', () => {
  expect(webText('hi', 'signOutTitle')).toBe('Dezzlr से लॉग आउट करें?');
  expect(mobileText('hi', 'signOutTitle')).toBe(webText('hi', 'signOutTitle'));
  expect(translate('hi', 'logoutTitle')).toBe('पार्टनर पोर्टल से साइन आउट करें?');
});

it.each(['en', 'hi'] as const)('explains the fee and single-use pickup code in both apps in %s', locale => {
  expect(webText(locale, 'step1Body')).toMatch(/platform fee|प्लेटफ़ॉर्म शुल्क/);
  expect(webText(locale, 'step2Body')).toMatch(/single-use|एक बार/);
  for (const key of ['step1Body', 'step2Body'] as const) {
    expect(mobileText(locale, key)).toBe(webText(locale, key));
  }
});
