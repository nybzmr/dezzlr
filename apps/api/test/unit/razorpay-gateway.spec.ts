import { getAppConfig } from '../../src/config/env';
import { RazorpayGateway } from '../../src/modules/payments/razorpay.gateway';

describe('RazorpayGateway HTTP & simulated lookups', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  test('createOrder sends manual capture with 12m expiry and capturePayment/fetchPayment/fetchOrderPayments use Basic Auth in razorpay mode', async () => {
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
      payment: {
        capture: 'manual',
        capture_options: {
          automatic_expiry_period: 12,
          manual_expiry_period: 12,
          refund_speed: 'normal',
        },
      },
      notes: { purpose: 'DEZZLR_ORDER_PREPAY' },
    });

    const captured = await gw.capturePayment({
      gatewayPaymentId: 'pay_rzp_1',
      amountPaise: 15800,
      currency: 'INR',
    });
    expect(captured.captured).toBe(true);
    expect(fetchMock.mock.calls[1]?.[0]).toBe('https://api.razorpay.com/v1/payments/pay_rzp_1/capture');

    const payment = await gw.fetchPayment('pay_rzp_1');
    expect(payment).toEqual({
      id: 'pay_rzp_1',
      orderId: 'order_rzp_1',
      status: 'captured',
      amountPaise: 15800,
      currency: 'INR',
      captured: true,
    });
    expect(fetchMock.mock.calls[2]?.[0]).toBe('https://api.razorpay.com/v1/payments/pay_rzp_1');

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
    expect(fetchMock.mock.calls[3]?.[0]).toBe(
      'https://api.razorpay.com/v1/orders/order_rzp_1/payments',
    );
  });

  test.each(['failed', 'unknown', undefined])('does not credit an unconfirmed refund (%s)', async status => {
    const gateway = new RazorpayGateway({ ...getAppConfig(true), PAYMENT_PROVIDER: 'razorpay' });
    global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ id: 'rfnd_test', status }) });
    await expect(gateway.refundPayment({
      gatewayPaymentId: 'pay_test', amountPaise: 100, reason: 'Test', ref: 'refund-test-123',
    })).rejects.toThrow(/refund/i);
  });

  test('refundPayment sends notes.ref and fetchRefunds parses Razorpay refunds in razorpay mode; simulated mode remembers refunds by ref', async () => {
    const prodCfg = {
      ...getAppConfig(true),
      PAYMENT_PROVIDER: 'razorpay' as const,
      RAZORPAY_KEY_ID: 'rzp_test_123',
      RAZORPAY_KEY_SECRET: 'rzp_secret_123456',
    };
    const prodGw = new RazorpayGateway(prodCfg);
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ id: 'rfnd_rzp_1', status: 'processed' }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          entity: 'collection',
          count: 1,
          items: [
            {
              id: 'rfnd_rzp_1',
              payment_id: 'pay_rzp_1',
              amount: 5000,
              status: 'processed',
              notes: { reason: 'Goodwill', ref: 'ref-uuid-1' },
            },
          ],
        }),
      });
    global.fetch = fetchMock as unknown as typeof fetch;

    const rRes = await prodGw.refundPayment({
      gatewayPaymentId: 'pay_rzp_1',
      amountPaise: 5000,
      reason: 'Goodwill',
      ref: 'ref-uuid-1',
    });
    expect(rRes).toEqual({ gatewayRefundId: 'rfnd_rzp_1', status: 'PROCESSED' });
    const [, postInit] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(postInit.headers).toMatchObject({ 'X-Refund-Idempotency': 'ref-uuid-1' });
    expect(JSON.parse(String(postInit.body))).toEqual({
      amount: 5000,
      notes: { reason: 'Goodwill', ref: 'ref-uuid-1' },
    });

    const list = await prodGw.fetchRefunds('pay_rzp_1');
    expect(list).toEqual([
      {
        id: 'rfnd_rzp_1',
        paymentId: 'pay_rzp_1',
        amountPaise: 5000,
        status: 'processed',
        notes: { reason: 'Goodwill', ref: 'ref-uuid-1' },
      },
    ]);

    // Simulated mode remembers refunds by ref for crash-recovery idempotency
    const simGw = new RazorpayGateway({
      ...getAppConfig(true),
      PAYMENT_PROVIDER: 'simulated_razorpay',
    });
    const sim1 = await simGw.refundPayment({
      gatewayPaymentId: 'pay_sim_1',
      amountPaise: 15000,
      reason: 'Cancel',
      ref: 'ref-sim-1',
    });
    const sim2 = await simGw.refundPayment({
      gatewayPaymentId: 'pay_sim_1',
      amountPaise: 15000,
      reason: 'Cancel',
      ref: 'ref-sim-1',
    });
    expect(sim2.gatewayRefundId).toBe(sim1.gatewayRefundId);
    const simList = await simGw.fetchRefunds('pay_sim_1');
    expect(simList).toHaveLength(1);
    expect(simList[0]?.notes.ref).toBe('ref-sim-1');
  });
});
