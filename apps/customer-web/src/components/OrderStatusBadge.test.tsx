import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { ORDER_STATUSES } from '@dezzlr/shared';
import { getOrderStatusMeta, OrderStatusBadge } from './OrderStatusBadge';

afterEach(() => {
  cleanup();
});

describe('OrderStatusBadge', () => {
  it('maps all order statuses cleanly in English and Hindi', () => {
    for (const status of ORDER_STATUSES) {
      const enMeta = getOrderStatusMeta(status, 'en');
      const hiMeta = getOrderStatusMeta(status, 'hi');
      expect(enMeta.label).toBeTruthy();
      expect(enMeta.label).not.toBe(status);
      expect(hiMeta.label).toBeTruthy();
      expect(hiMeta.label).not.toBe(status);
      expect(enMeta.badgeClass).toContain('bg-');
    }

    render(<OrderStatusBadge status="NO_SHOW_FORFEITED" locale="en" />);
    const badge = screen.getByText('Missed pickup · Forfeited');
    expect(badge.getAttribute('data-status')).toBe('NO_SHOW_FORFEITED');
    expect(badge.className).toContain('bg-rose-100');

    cleanup();
    render(<OrderStatusBadge status="MERCHANT_CANCELLED" refundBadge="Refunded" locale="en" />);
    expect(screen.getByText('Cancelled by partner')).toBeTruthy();
    expect(screen.getByText('Refunded')).toBeTruthy();
  });

  it('falls back safely for unknown statuses', () => {
    render(<OrderStatusBadge status="UNKNOWN_CUSTOM_STATE" locale="hi" />);
    const badge = screen.getByText('UNKNOWN_CUSTOM_STATE');
    expect(badge.getAttribute('data-status')).toBe('UNKNOWN_CUSTOM_STATE');
  });
});
