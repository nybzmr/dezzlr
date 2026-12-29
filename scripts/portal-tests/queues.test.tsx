import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { DisputesPage } from '../../apps/admin/src/pages/DisputesPage';
import { ProfileRequestsPage } from '../../apps/admin/src/pages/ProfileRequestsPage';
import { ScannerOrdersPage } from '../../apps/merchant/src/pages/ScannerOrdersPage';
import { MerchantLocaleProvider } from '../../apps/merchant/src/lib/i18n';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it.each([['disputes', DisputesPage], ['profile requests', ProfileRequestsPage]] as const)('distinguishes a failed admin queue from an empty one in %s', async (_, Page) => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));
  render(<Page onMessage={vi.fn()} onError={vi.fn()} />);
  expect(await screen.findByRole('alert')).toBeTruthy();
  expect(screen.queryByText(/No disputes match|No storefront profile requests/)).toBeNull();
});

it('offers a retry without reporting zero bookings to counter staff after network failure', async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));
  render(<MerchantLocaleProvider><ScannerOrdersPage /></MerchantLocaleProvider>);
  expect(await screen.findByRole('button', { name: 'Retry' })).toBeTruthy();
  expect(screen.queryByText(/No store bookings/)).toBeNull();
});

import { MemoryRouter } from 'react-router-dom';
import { ListingsPage } from '../../apps/merchant/src/pages/ListingsPage';
import { ListingEditorPage } from '../../apps/merchant/src/pages/ListingEditorPage';
import { DiscoverPage } from '../../apps/customer-web/src/pages/DiscoverPage';
vi.mock('../../apps/customer-web/src/context/AuthCartContext', () => ({
  useAuthCart: () => ({ locale: 'en', coords: { lat: 27, lng: 81 }, favorites: [], radiusKm: 8, isFavorited: () => false }),
}));

it('separates a failed inventory request from an empty merchant inventory', async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));
  render(<MemoryRouter><ListingsPage locations={[]} /></MemoryRouter>);
  expect(await screen.findByRole('alert')).toBeTruthy();
  expect(screen.queryByText('No active or upcoming listings')).toBeNull();
});

it('offers recovery instead of a blank batch when relisting fails to load', async () => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async url => {
    if (String(url).includes('/merchant/listings')) throw new Error('offline');
    return Response.json([]);
  });
  render(<MemoryRouter initialEntries={['/listings/new?reuseListingId=old']}>
    <ListingEditorPage locations={[]} verificationStatus="VERIFIED" />
  </MemoryRouter>);
  expect(await screen.findByRole('button', { name: 'Retry' })).toBeTruthy();
  expect(screen.queryByText('Schedule New Batch')).toBeNull();
});

it('explains variable pickup duration when scheduling', async () => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json([]));
  render(<MemoryRouter><ListingEditorPage locations={[]} verificationStatus="VERIFIED" /></MemoryRouter>);
  expect(await screen.findByText(/15 minutes to 12 hours/)).toBeTruthy();
  expect(screen.queryByText(/1-hour store pickup/)).toBeNull();
});

it('shows an error without a false empty feed and keeps the shop and alerts independent', async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(
    Response.json({ items: [{ locationId: 'shop', businessName: 'Corner bakery', distanceMeters: 100,
      activeListingCount: 1, startingFromTotalPaise: 15800, startingPlatformFeePaise: 800, startingPlatformFeeTaxPaise: 0 }] }));
  render(<MemoryRouter><DiscoverPage /></MemoryRouter>);
  const error = await screen.findByRole('alert');
  expect(screen.queryByText(/No stores matching/)).toBeNull();
  fireEvent.click(error.querySelector('button')!);
  expect(await screen.findByText(/Includes platform fee ₹8/)).toBeTruthy();
  expect(screen.getByRole('button', { name: /notify me/i }).closest('a')).toBeNull();
  expect(screen.getByRole('link', { name: /Corner bakery/ }).getAttribute('href')).toBe('/stores/shop');
});
