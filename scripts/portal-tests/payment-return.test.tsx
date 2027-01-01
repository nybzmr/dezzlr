import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import PaymentResult from '../../apps/customer-mobile/app/payment-result';

const state = vi.hoisted(() => ({
  ready: true, session: true, params: {} as Record<string, unknown>,
}));
vi.mock('react-native', () => ({ ActivityIndicator: () => <span>Waiting</span> }));
vi.mock('../../apps/customer-mobile/src/context/MobileContext', () => ({ useMobile: () => state }));
vi.mock('expo-router', () => ({
  useLocalSearchParams: () => state.params,
  Redirect: ({ href }: any) => <span>{JSON.stringify(href)}</span>,
}));
afterEach(() => { cleanup(); state.ready = state.session = true; });
const orderId = '12345678-1234-4321-9876-123456789abc';
it.each(['failed', 'success', undefined])('opens the order regardless of the untrusted return status %s', status => {
  state.params = { orderId, status };
  render(<PaymentResult />);
  expect(screen.getByText(/checkoutReturn/).textContent).toBe(JSON.stringify({
    pathname: '/orders/[id]', params: { id: orderId, checkoutReturn: '1' },
  }));
});
it.each([undefined, '../account', [orderId, orderId]])('falls back to Orders on invalid links', id => {
  state.params = { orderId: id };
  render(<PaymentResult />);
  expect(screen.getByText(/tabs.*orders/)).toBeTruthy();
});
it('waits for session restoration and offers sign-in via Orders', () => {
  state.params = { orderId };
  state.ready = state.session = false;
  const { rerender } = render(<PaymentResult />);
  expect(screen.getByText('Waiting')).toBeTruthy();
  state.ready = true;
  rerender(<PaymentResult />);
  expect(screen.getByText(/tabs.*orders/)).toBeTruthy();
});
