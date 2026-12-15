import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { CheckoutPage } from './CheckoutPage';

const mockUpdateCartQty = vi.fn();
const mockClearCart = vi.fn();

const mockUseAuthCart = vi.fn();

vi.mock('../context/AuthCartContext', () => ({
  useAuthCart: () => mockUseAuthCart(),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('CheckoutPage', () => {
  it('renders full pastry names without thumbnails or text truncation and supports quantity controls', () => {
    const longTitle = 'Belgian Dark Chocolate Truffle Pastry Box';
    mockUseAuthCart.mockReturnValue({
      session: null,
      locale: 'en',
      publicConfig: null,
      refreshProfile: vi.fn(),
      updateCartQty: mockUpdateCartQty,
      clearCart: mockClearCart,
      cart: {
        locationId: 'loc-1',
        locationName: 'Sadar Bazar Counter',
        businessName: 'Sadar Artisan Bakehouse',
        items: [
          {
            listingId: 'lst-1',
            title: longTitle,
            imageUrl: '/assets/food-bakery.svg',
            portionLabel: '2 pastry slices (~240g)',
            pickupStart: '2026-12-16T14:30:00.000Z',
            pickupEnd: '2026-12-16T15:30:00.000Z',
            unitDiscountedPaise: 14900,
            unitOriginalPaise: 30000,
            maxPerOrder: 3,
            availableQty: 5,
            quantity: 1,
          },
        ],
      },
    });

    const { container } = render(
      <MemoryRouter>
        <CheckoutPage />
      </MemoryRouter>,
    );

    const itemLink = screen.getByRole('link', { name: longTitle });
    expect(itemLink).toBeTruthy();
    expect(itemLink.className).not.toContain('truncate');
    expect(itemLink.className).toContain('break-words');

    expect(container.querySelectorAll('img')).toHaveLength(0);
    expect(screen.getByText('2 pastry slices (~240g)')).toBeTruthy();
    expect(screen.getByText('Sadar Artisan Bakehouse · Sadar Bazar Counter')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: `Add one ${longTitle}` }));
    expect(mockUpdateCartQty).toHaveBeenCalledWith('lst-1', 2);

    fireEvent.click(screen.getByRole('button', { name: `Remove one ${longTitle}` }));
    expect(mockUpdateCartQty).toHaveBeenCalledWith('lst-1', 0);
  });

  it('renders empty basket state when cart is empty', () => {
    mockUseAuthCart.mockReturnValue({
      session: null,
      locale: 'en',
      publicConfig: null,
      refreshProfile: vi.fn(),
      updateCartQty: mockUpdateCartQty,
      clearCart: mockClearCart,
      cart: null,
    });

    render(
      <MemoryRouter>
        <CheckoutPage />
      </MemoryRouter>,
    );

    expect(screen.getByText('Your basket is empty')).toBeTruthy();
  });
});
