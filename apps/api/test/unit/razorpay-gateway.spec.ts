import { getAppConfig } from '../../src/config/env';
import { RazorpayGateway } from '../../src/modules/payments/razorpay.gateway';

describe('RazorpayGateway HTTP & simulated lookups', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  test('createOrder sends payment_capture: 1 and fetchPayment/fetchOrderPayments use Basic Auth in razorpay mode', async () => {
    const cfg = {
      ...getAppConfig(true),
      PAYMENT_PROVIDER: 'razorpay' as const,
      RAZORPAY_KEY_ID: 'rzp_test_123',
      RAZORPAY_KEY_SECRET: 'rzp_secret_123456',
    };
    const gw = new RazorpayGateway(cfg);

    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ id: 'order_rzp_1' }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          id: 'pay_rzp_1',
          order_id: 'order_rzp_1',
          status: 'captured',
          amount: 15800,
          currency: 'INR',
          captured: true,
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          entity: 'collection',
          count: 1,
          items: [
            {
              id: 'pay_rzp_1',
              order_id: 'order_rzp_1',
              status: 'captured',
              amount: 15800,
              currency: 'INR',
              captured: true,
            },
          ],
        }),
      });
    global.fetch = fetchMock as unknown as typeof fetch;

    const orderRes = await gw.createOrder({
      amountPaise: 15800,
      currency: 'INR',
      receipt: 'DZ-1',
      notes: { purpose: 'DEZZLR_ORDER_PREPAY' },
    });
    expect(orderRes).toEqual({
      provider: 'RAZORPAY',
      gatewayOrderId: 'order_rzp_1',
    });

    const expectedAuth = `Basic ${Buffer.from('rzp_test_123:rzp_secret_123456').toString('base64')}`;
    const [createUrl, createInit] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(createUrl).toBe('https://api.razorpay.com/v1/orders');
    expect((createInit.headers as Record<string, string>).Authorization).toBe(expectedAuth);
    expect(JSON.parse(String(createInit.body))).toMatchObject({
      amount: 15800,
      currency: 'INR',
      receipt: 'DZ-1',
      payment_capture: 1,
      notes: { purpose: 'DEZZLR_ORDER_PREPAY' },
    });

    const payment = await gw.fetchPayment('pay_rzp_1');
    expect(payment).toEqual({
      id: 'pay_rzp_1',
      orderId: 'order_rzp_1',
      status: 'captured',
      amountPaise: 15800,
      currency: 'INR',
      captured: true,
    });
    expect(fetchMock.mock.calls[1]?.[0]).toBe('https://api.razorpay.com/v1/payments/pay_rzp_1');

    const payments = await gw.fetchOrderPayments('order_rzp_1');
    expect(payments).toEqual([
      {
        id: 'pay_rzp_1',
        orderId: 'order_rzp_1',
        status: 'captured',
        amountPaise: 15800,
        currency: 'INR',
        captured: true,
      },
    ]);
    expect(fetchMock.mock.calls[2]?.[0]).toBe(
      'https://api.razorpay.com/v1/orders/order_rzp_1/payments',
    );
  });
});
