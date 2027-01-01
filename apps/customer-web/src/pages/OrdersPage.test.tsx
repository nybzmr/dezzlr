import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { OrdersPage } from './OrdersPage';

const mockApiFetch = vi.fn();
const mockUseAuthCart = vi.fn();

vi.mock('../context/AuthCartContext', () => ({
  useAuthCart: () => mockUseAuthCart(),
}));

vi.mock('../lib/api', async () => {
  const actual = await vi.importActual<typeof import('../lib/api')>('../lib/api');
  return {
    ...actual,
    apiFetch: (...args: unknown[]) => mockApiFetch(...args),
  };
});

vi.mock('../components/QrCanvas', () => ({
  QrCanvas: ({ value }: { value: string }) => (
    <div data-testid="qr-canvas" data-value={value} />
  ),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  mockApiFetch.mockReset();
});

function baseOrder(overrides: Record<string, unknown> = {}) {
  const futureStart = new Date(Date.now() + 30 * 60_000).toISOString();
  const futureEnd = new Date(Date.now() + 90 * 60_000).toISOString();
  return {
    id: 'ord-1',
    orderNumber: 'DZ-20261215-FDA3DA',
    businessName: 'Sadar Artisan Bakehouse',
    locationName: 'Civil Lines Outlet',
    addressLine1: 'Near Collectorate Gate',
    neighborhood: 'Civil Lines',
    pickupInstructions: 'Ask cashier at main billing counter',
    status: 'CONFIRMED',
    originStatus: null,
    displayStatus: 'CONFIRMED',
    displayStatusLabel: 'Confirmed',
    refundBadge: null,
    statusSummaryNote: null,
    reservationFeePaymentStatus: 'PAID',
    merchantPaymentStatus: 'UNPAID',
    merchantConfirmedPaymentMethod: null,
    foodSubtotalPaise: 27500,
    platformFeePaise: 0,
    platformFeeTaxPaise: 0,
    totalPayablePaise: 27500,
    amountChargedPaise: 27500,
    refundedPaise: 0,
    payAtPickupPaise: 0,
    reservationFeePaise: 0,
    reservationFeeTaxPaise: 0,
    amountCollectedByDezzlrPaise: 27500,
    dezzlrReceiptNumber: 'DZ-FEE-20261215-49F778',
    cancellationPolicySnapshot: null,
    reservationExpiresAt: new Date(Date.now() + 300_000).toISOString(),
    pickupSlotStart: futureStart,
    pickupSlotEnd: futureEnd,
    confirmedAt: new Date().toISOString(),
    collectedAt: null,
    cancelledAt: null,
    cancellationReason: null,
    noShow: null,
    dispute: null,
    canDispute: false,
    disputeDeadlineAt: null,
    disputeAllowedKinds: [],
    pickupCode: '67DK6L',
    qrToken: 'DZ1.sampletoken.sig',
    hasReview: false,
    createdAt: new Date().toISOString(),
    items: [
      {
        id: 'oi-1',
        title: 'Eggless Pineapple Fresh Cream Cake (500g)',
        dietaryType: 'VEG',
        listingType: 'CAKE',
        portionLabel: 'Whole cake · 500g',
        quantity: 1,
        lineTotalPaise: 27500,
        pickupStart: futureStart,
        pickupEnd: futureEnd,
      },
    ],
    ...overrides,
  };
}

describe('OrdersPage UX', () => {
  it('renders single confirmed order in 2-column desktop split without "Total to pay now" and collapses receipt breakdown', async () => {
    mockUseAuthCart.mockReturnValue({
      session: { user: { id: 'u1', phone: '+919800000002' } },
      locale: 'en',
      publicConfig: null,
      isSimulatedCheckoutAllowed: false,
      refreshProfile: vi.fn(),
    });
    mockApiFetch.mockResolvedValue([
      baseOrder({
        pickupInstructions: 'Show QR at bakery counter; pay food price via UPI/cash',
      }),
    ]);

    const { container } = render(
      <MemoryRouter>
        <OrdersPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('Sadar Artisan Bakehouse')).toBeTruthy();
    });

    const article = container.querySelector('article');
    expect(article?.className).toContain('lg:grid-cols-12');
    expect(screen.getByText(/Paid online · ₹275/)).toBeTruthy();
    expect(screen.queryByText('Total to pay now')).toBeNull();
    expect(screen.queryByText(/pay food price via UPI\/cash/i)).toBeNull();
    expect(screen.getByText(/DZ-20261215-FDA3DA · Valid for this order only/)).toBeTruthy();

    expect(screen.queryByRole('button', { name: /^(cancel( order| reservation)?|release.*hold)$/i })).toBeNull();
    // Receipt & breakdown starts collapsed
    expect(screen.queryByText('DZ-FEE-20261215-49F778')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Receipt & breakdown/i }));
    expect(screen.getByText('DZ-FEE-20261215-49F778')).toBeTruthy();
    expect(screen.getByText('Total paid')).toBeTruthy();
    expect(screen.queryByText('Total to pay now')).toBeNull();
  });

  it('renders compact Past Order cards with accurate refunded/not-charged labels and expandable details', async () => {
    mockUseAuthCart.mockReturnValue({
      session: { user: { id: 'u1', phone: '+919800000002' } },
      locale: 'en',
      publicConfig: null,
      isSimulatedCheckoutAllowed: false,
      refreshProfile: vi.fn(),
    });

    mockApiFetch.mockResolvedValue([
      baseOrder({
        id: 'ord-ref',
        orderNumber: 'DZ-20261214-7F9BBD',
        status: 'REFUNDED',
        displayStatus: 'MERCHANT_CANCELLED',
        refundBadge: 'Refunded',
        reservationFeePaymentStatus: 'REFUNDED',
        foodSubtotalPaise: 14900,
        totalPayablePaise: 14900,
        amountChargedPaise: 14900,
        refundedPaise: 14900,
        pickupCode: null,
        qrToken: null,
        items: [
          {
            id: 'oi-r',
            title: 'Belgian Chocolate Truffle Pastry (2 pcs)',
            dietaryType: 'EGG',
            listingType: 'PASTRY',
            portionLabel: '2 pastry slices (~240g)',
            quantity: 1,
            lineTotalPaise: 14900,
            pickupStart: new Date().toISOString(),
            pickupEnd: new Date().toISOString(),
          },
        ],
      }),
      baseOrder({
        id: 'ord-exp',
        authorizationNotCaptured: true,
        orderNumber: 'DZ-20261214-EXP001',
        status: 'EXPIRED',
        displayStatus: 'EXPIRED',
        reservationFeePaymentStatus: 'UNPAID',
        foodSubtotalPaise: 18000,
        totalPayablePaise: 18000,
        amountChargedPaise: 18000,
        refundedPaise: 0,
        dezzlrReceiptNumber: null,
        pickupCode: null,
        qrToken: null,
      }),
    ]);

    render(
      <MemoryRouter>
        <OrdersPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Past · 2/i })).toBeTruthy();
    });
    fireEvent.click(screen.getByRole('button', { name: /Past · 2/i }));

    expect(screen.getByText(/Refunded:\s*₹149 of ₹149/)).toBeTruthy();
    expect(screen.getByText('Not charged')).toBeTruthy();
    expect(screen.getByText(/did not capture/)).toBeTruthy();
    expect(screen.queryByText('Total to pay now')).toBeNull();
    // Hidden until Details is expanded
    expect(screen.queryByText('DZ-FEE-20261215-49F778')).toBeNull();

    const detailButtons = screen.getAllByRole('button', { name: /^Details$/i });
    fireEvent.click(detailButtons[0]!);
    expect(screen.getByText('Amount paid')).toBeTruthy();
    expect(screen.queryByText('Total to pay now')).toBeNull();
  });

  it('keeps "Total to pay now" on unpaid reservation holds', async () => {
    mockUseAuthCart.mockReturnValue({
      session: { user: { id: 'u1', phone: '+919800000002' } },
      locale: 'en',
      publicConfig: null,
      isSimulatedCheckoutAllowed: false,
      refreshProfile: vi.fn(),
    });
    mockApiFetch.mockResolvedValue([
      baseOrder({
        id: 'ord-hold',
        orderNumber: 'DZ-20261214-4C1D6B',
        status: 'PAYMENT_PENDING',
        displayStatus: 'PAYMENT_PENDING',
        reservationFeePaymentStatus: 'PENDING',
        foodSubtotalPaise: 18000,
        totalPayablePaise: 18000,
        amountChargedPaise: 18000,
        pickupCode: null,
        qrToken: null,
      }),
    ]);

    render(
      <MemoryRouter>
        <OrdersPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('Total to pay now')).toBeTruthy();
    });
    const pay = screen.getByRole('button', { name: /Retry Payment · ₹180/i });
    const notice = screen.getByText('No cancellation after payment');
    expect(notice.compareDocumentPosition(pay) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole('button', { name: /release.*hold/i })).toBeTruthy();
  });
});

function showUnpaid(simulated: boolean) {
  mockUseAuthCart.mockReturnValue({
    session: { user: { id: 'u1' } }, locale: 'en', publicConfig: null,
    isSimulatedCheckoutAllowed: simulated, refreshProfile: vi.fn(),
  });
  const pending = baseOrder({ status: 'PAYMENT_PENDING', displayStatus: 'PAYMENT_PENDING',
    qrToken: null, pickupCode: null, reservationFeePaymentStatus: 'PENDING' });
  mockApiFetch.mockResolvedValueOnce([pending]).mockResolvedValueOnce({
    provider: simulated ? 'SIMULATED_RAZORPAY' : 'RAZORPAY',
    reservationExpiresAt: pending.reservationExpiresAt, payNowPaise: 27500,
  });
  render(<MemoryRouter initialEntries={['/orders?highlight=ord-1&autopay=1']}><OrdersPage /></MemoryRouter>);
  return pending;
}

it('keeps a simulated bank decline retryable without contacting live checkout', async () => {
  const pending = showUnpaid(true);
  mockApiFetch.mockResolvedValueOnce({ outcome: 'failure' }).mockResolvedValueOnce([pending]);
  const select = await screen.findByRole('combobox');
  fireEvent.change(select, { target: { value: 'failure' } });
  fireEvent.click(screen.getByRole('button', { name: 'Confirm payment' }));
  expect(await screen.findByText(/Payment failed.*retry/i)).toBeTruthy();
  expect(screen.queryByText('Unpaid hold released.')).toBeNull();
  expect(document.querySelector('script[src*="razorpay"]')).toBeNull();
});

it('does not announce a pickup ticket when verification queues a refund', async () => {
  let callback: ((response: unknown) => void) | undefined;
  vi.stubGlobal('Razorpay', class {
    constructor(options: { handler: (response: unknown) => void }) { callback = options.handler; }
    open() {}
  });
  try {
    const pending = showUnpaid(false);
    await waitFor(() => expect(callback).toBeTruthy());
    mockApiFetch.mockResolvedValueOnce({ status: 'REFUND_REQUIRED' })
      .mockResolvedValueOnce([{ ...pending, status: 'REFUND_REQUIRED', displayStatus: 'REFUND_REQUIRED' }]);
    callback?.({});
    await waitFor(() => expect(mockApiFetch).toHaveBeenCalledTimes(4));
    expect(screen.queryByText(/Payment confirmed!/)).toBeNull();
    expect(screen.getAllByText(/refund/i).length).toBeGreaterThan(0);
  } finally { vi.unstubAllGlobals(); }
});

it('does not report an empty order history when the connection fails', async () => {
  mockUseAuthCart.mockReturnValue({ session: { user: {} }, locale: 'en' });
  mockApiFetch.mockRejectedValueOnce(new Error());
  render(<MemoryRouter><OrdersPage /></MemoryRouter>);
  expect(await screen.findByRole('alert')).toBeTruthy();
  expect(screen.queryByText(/No active orders|No orders yet/)).toBeNull();
});

it('rechecks the order after checkout closes even if the webhook confirmed first', async () => {
  mockUseAuthCart.mockReturnValue({ session: { user: { id: 'buyer' } }, locale: 'en' });
  mockApiFetch.mockResolvedValueOnce([baseOrder({ status: 'PAYMENT_PENDING', qrToken: null })])
    .mockResolvedValueOnce({ provider: 'RAZORPAY', amountPaise: 27500, currency: 'INR' })
    .mockResolvedValueOnce(baseOrder());
  window.Razorpay = class {
    constructor(private options: any) {}
    open() { this.options.modal.ondismiss(); }
  };
  try {
    render(<MemoryRouter><OrdersPage /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: /retry payment/i }));
    expect(await screen.findByText(/Payment confirmed!/)).toBeTruthy();
    expect(screen.queryByText(/Payment is unconfirmed/)).toBeNull();
  } finally {
    delete window.Razorpay;
  }
});
