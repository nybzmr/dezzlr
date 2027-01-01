import { getAppConfig } from '../../src/config/env';
import { DatabaseService } from '../../src/database/database.service';
import { AuditService } from '../../src/modules/audit/audit.service';
import { AuthUser } from '../../src/modules/auth/auth.types';
import { MerchantsService } from '../../src/modules/merchants/merchants.service';
import { NotificationsService } from '../../src/modules/notifications/notifications.service';
import { ObservabilityService } from '../../src/modules/observability/observability.service';
import { signCheckoutToken } from '../../src/modules/payments/checkout-token.util';
import { PaymentGateway } from '../../src/modules/payments/payment-gateway.interface';
import { PaymentsService } from '../../src/modules/payments/payments.service';
import { RefundsService } from '../../src/modules/payments/refunds.service';
import { PayoutsService } from '../../src/modules/payouts/payouts.service';
import { PlatformSettingsService } from '../../src/modules/platform/platform-settings.service';
import { QrCollectionService } from '../../src/modules/qr-collection/qr-collection.service';
import { signQrToken } from '../../src/modules/qr-collection/qr-token.util';
import { ReservationsService } from '../../src/modules/reservations/reservations.service';

describe('Hold-window Razorpay alignment, late authorization handling, and 1-order QR enforcement', () => {
  test('getHostedCheckoutPage passes remaining hold timeout and redirects when <15s remain', async () => {
    const cfg = getAppConfig(true);
    const soonExpires = new Date(Date.now() + 180_000);
    const almostExpired = new Date(Date.now() + 8_000);
    const attemptId = '11111111-1111-4111-8111-111111111111';
    const customerId = '22222222-2222-4222-8222-222222222222';
    const token = signCheckoutToken(
      { attemptId, customerId },
      cfg.CHECKOUT_TOKEN_SECRET,
    );

    const query = jest
      .fn()
      .mockResolvedValueOnce([
        {
          attempt_id: attemptId,
          order_id: 'ord-1',
          gateway_order_id: 'order_rzp_1',
          amount_paise: 14900,
          currency: 'INR',
          customer_id: customerId,
          order_number: 'DZ-20261215-ABC123',
          order_status: 'PAYMENT_PENDING',
          pickup_slot_end: new Date(Date.now() + 3600_000),
          reservation_expires_at: soonExpires,
          verified_phone: '+919800000002',
        },
      ])
      .mockResolvedValueOnce([
        {
          attempt_id: attemptId,
          order_id: 'ord-1',
          gateway_order_id: 'order_rzp_1',
          amount_paise: 14900,
          currency: 'INR',
          customer_id: customerId,
          order_number: 'DZ-20261215-ABC123',
          order_status: 'PAYMENT_PENDING',
          pickup_slot_end: new Date(Date.now() + 3600_000),
          reservation_expires_at: almostExpired,
          verified_phone: '+919800000002',
        },
      ]);

    const svc = new PaymentsService(
      { query } as unknown as DatabaseService,
      cfg,
      {} as PaymentGateway,
      {} as ReservationsService,
      {} as RefundsService,
      {} as NotificationsService,
      {} as AuditService,
      new ObservabilityService(),
    );

    const page = await svc.getHostedCheckoutPage(attemptId, token, 'test-nonce');
    expect(page.html).toBeTruthy();
    expect(page.html).toContain('timeout: cfg.timeout');
    expect(page.html).toMatch(/"timeout":16[0-9]|"timeout":17[0-9]/);

    const expiring = await svc.getHostedCheckoutPage(attemptId, token, 'test-nonce');
    expect(expiring.redirectUrl).toBe('dezzlr://payment-result?orderId=ord-1');
  });

  test('settleGatewayPayment skips capture on sold-out EXPIRED order when authorized only (zero commission)', async () => {
    const cfg = getAppConfig(true);
    const connQuery = jest
      .fn()
      // prepareOrderForSettlementInTx
      .mockResolvedValueOnce([[{ id: 'att-1', order_id: 'ord-1' }]])
      .mockResolvedValueOnce([
        [
          {
            id: 'ord-1',
            order_number: 'DZ-20261215-EXP1',
            customer_id: 'cust-1',
            merchant_id: 'merch-1',
            location_id: 'loc-1',
            status: 'EXPIRED',
            pickup_slot_end: new Date(Date.now() + 3600_000),
            currency: 'INR',
            owner_user_id: 'owner-1',
            total_paise: 14900,
          },
        ],
      ])
      .mockResolvedValueOnce([
        [
          {
            id: 'att-1',
            order_id: 'ord-1',
            gateway_order_id: 'order_rzp_exp',
            amount_paise: 14900,
            currency: 'INR',
            status: 'CREATED',
          },
        ],
      ])
      .mockResolvedValueOnce([[{ expired_holds_24h_count: 1 }]])
      .mockResolvedValueOnce([[{ listing_id: 'lst-1', quantity: 1 }]])
      .mockResolvedValueOnce([
        [
          {
            id: 'lst-1',
            status: 'SOLD_OUT',
            archived_at: null,
            available_qty: 0,
            pickup_end: new Date(Date.now() + 3600_000),
            best_before: new Date(Date.now() + 7200_000),
          },
        ],
      ])
      // recordUncapturedAuthorizationInTx
      .mockResolvedValueOnce([
        [
          {
            id: 'ord-1',
            order_number: 'DZ-20261215-EXP1',
            customer_id: 'cust-1',
            status: 'EXPIRED',
          },
        ],
      ])
      .mockResolvedValueOnce([
        [{ id: 'att-1', status: 'CREATED', gateway_payment_id: null }],
      ]);

    const connExecute = jest.fn().mockResolvedValue([{ affectedRows: 1 }]);
    const conn = { query: connQuery, execute: connExecute };
    const db = {
      withTransaction: jest.fn((fn: (c: typeof conn) => Promise<unknown>) => fn(conn)),
    } as unknown as DatabaseService;

    const gateway = {
      providerName: 'RAZORPAY',
      capturePayment: jest.fn(),
    } as unknown as PaymentGateway;

    const notifications = {
      create: jest.fn().mockResolvedValue('notif-1'),
      enqueueNotifyUserJob: jest.fn().mockResolvedValue(undefined),
    } as unknown as NotificationsService;

    const svc = new PaymentsService(
      db,
      cfg,
      gateway,
      {} as ReservationsService,
      {} as RefundsService,
      notifications,
      { record: jest.fn() } as unknown as AuditService,
      new ObservabilityService(),
    );

    const res = await svc.settleGatewayPayment({
      gatewayOrderId: 'order_rzp_exp',
      gatewayPaymentId: 'pay_auth_late_1',
      alreadyCaptured: false,
      capturedAmountPaise: 14900,
      capturedCurrency: 'INR',
      actorType: 'WEBHOOK',
      actorId: null,
      rawPayload: { event: 'payment.authorized' },
    });

    expect(gateway.capturePayment).not.toHaveBeenCalled();
    expect(res).toMatchObject({
      orderId: 'ord-1',
      status: 'EXPIRED',
      uncapturedAutoRelease: true,
    });
    expect(notifications.create).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'PAYMENT_AUTO_RELEASED',
        body: expect.not.stringMatching(/5-minute|12 minutes/),
        userId: 'cust-1',
      }),
      conn,
    );
  });

  test('settleGatewayPayment reclaims available stock on EXPIRED order, captures payment, and generates unique pickup code', async () => {
    const cfg = getAppConfig(true);
    const futurePickupEnd = new Date(Date.now() + 3600_000);
    const futureBestBefore = new Date(Date.now() + 7200_000);

    const connQuery = jest
      .fn()
      // prepareOrderForSettlementInTx
      .mockResolvedValueOnce([[{ id: 'att-2', order_id: 'ord-2' }]])
      .mockResolvedValueOnce([
        [
          {
            id: 'ord-2',
            order_number: 'DZ-20261215-REC1',
            customer_id: 'cust-1',
            merchant_id: 'merch-1',
            location_id: 'loc-1',
            status: 'EXPIRED',
            pickup_slot_end: futurePickupEnd,
            currency: 'INR',
            owner_user_id: 'owner-1',
            total_paise: 14900,
          },
        ],
      ])
      .mockResolvedValueOnce([
        [
          {
            id: 'att-2',
            order_id: 'ord-2',
            gateway_order_id: 'order_rzp_rec',
            amount_paise: 14900,
            currency: 'INR',
            status: 'CREATED',
          },
        ],
      ])
      .mockResolvedValueOnce([[{ expired_holds_24h_count: 1 }]])
      .mockResolvedValueOnce([[{ listing_id: 'lst-1', quantity: 1 }]])
      .mockResolvedValueOnce([
        [
          {
            id: 'lst-1',
            status: 'ACTIVE',
            archived_at: null,
            available_qty: 2,
            pickup_end: futurePickupEnd,
            best_before: futureBestBefore,
          },
        ],
      ])
      // confirmCapturedPaymentInTx
      .mockResolvedValueOnce([[{ id: 'att-2', order_id: 'ord-2' }]])
      .mockResolvedValueOnce([
        [
          {
            id: 'ord-2',
            order_number: 'DZ-20261215-REC1',
            customer_id: 'cust-1',
            merchant_id: 'merch-1',
            location_id: 'loc-1',
            status: 'PAYMENT_PENDING',
            currency: 'INR',
            pickup_slot_end: futurePickupEnd,
            owner_user_id: 'owner-1',
            total_paise: 14900,
          },
        ],
      ])
      .mockResolvedValueOnce([
        [
          {
            id: 'att-2',
            order_id: 'ord-2',
            gateway_order_id: 'order_rzp_rec',
            amount_paise: 14900,
            currency: 'INR',
            status: 'CREATED',
          },
        ],
      ])
      // A new transaction rechecks the reclaimed reservation after external capture.
      .mockResolvedValueOnce([[{ expired_holds_24h_count: 0 }]])
      .mockResolvedValueOnce([[{ listing_id: 'lst-1', quantity: 1 }]])
      .mockResolvedValueOnce([[{
        id: 'lst-1', status: 'ACTIVE', reserved_qty: 1, available_qty: 1,
        pickup_end: futurePickupEnd, best_before: futureBestBefore, archived_at: null,
      }]])
      // generateUniquePickupCodeInTx: first collides, second is free
      .mockResolvedValueOnce([[{ id: 'other-order' }]])
      .mockResolvedValueOnce([[]]);

    const connExecute = jest.fn().mockResolvedValue([{ affectedRows: 1 }]);
    const conn = { query: connQuery, execute: connExecute };
    const db = {
      withTransaction: jest.fn((fn: (c: typeof conn) => Promise<unknown>) => fn(conn)),
    } as unknown as DatabaseService;

    const gateway = {
      providerName: 'RAZORPAY',
      capturePayment: jest.fn().mockResolvedValue({
        id: 'pay_auth_late_2',
        orderId: 'order_rzp_rec',
        status: 'captured',
        amountPaise: 14900,
        currency: 'INR',
        captured: true,
      }),
    } as unknown as PaymentGateway;

    const notifications = {
      create: jest.fn().mockResolvedValue('notif-2'),
      enqueueNotifyUserJob: jest.fn().mockResolvedValue(undefined),
    } as unknown as NotificationsService;

    const svc = new PaymentsService(
      db,
      cfg,
      gateway,
      {} as ReservationsService,
      {} as RefundsService,
      notifications,
      { record: jest.fn() } as unknown as AuditService,
      new ObservabilityService(),
    );

    const res = await svc.settleGatewayPayment({
      gatewayOrderId: 'order_rzp_rec',
      gatewayPaymentId: 'pay_auth_late_2',
      alreadyCaptured: false,
      capturedAmountPaise: 14900,
      capturedCurrency: 'INR',
      actorType: 'WEBHOOK',
      actorId: null,
      rawPayload: { event: 'payment.authorized' },
    });

    expect(gateway.capturePayment).toHaveBeenCalledWith({
      gatewayPaymentId: 'pay_auth_late_2',
      amountPaise: 14900,
      currency: 'INR',
    });
    expect(res).toMatchObject({
      orderId: 'ord-2',
      status: 'CONFIRMED',
    });
  });

  test('QrCollectionService rejects QR tokens whose order/location/customer claims do not match the DB order', async () => {
    const cfg = getAppConfig(true);
    const merchantUser: AuthUser = {
      id: 'owner-1',
      email: 'bakery@dezzlr.local',
      fullName: 'Meera Gupta',
      role: 'MERCHANT_OWNER',
      merchantId: '22222222-2222-4222-8222-222222222222',
    };

    const token = signQrToken(
      {
        v: 1,
        oid: '11111111-1111-4111-8111-111111111111',
        mid: '22222222-2222-4222-8222-222222222222',
        lid: '33333333-3333-4333-8333-333333333333',
        uid: '44444444-4444-4444-8444-444444444444',
        nonce: 'a'.repeat(32),
        exp: Math.floor(Date.now() / 1000) + 3600,
      },
      cfg.QR_SIGNING_SECRET,
    );

    const query = jest.fn().mockResolvedValueOnce([
      {
        id: '11111111-1111-4111-8111-111111111111',
        merchant_id: '22222222-2222-4222-8222-222222222222',
        location_id: '33333333-3333-4333-8333-333333333333',
        customer_id: '99999999-9999-4999-8999-999999999999', // different customer
        qr_nonce: 'a'.repeat(32),
        qr_token_hash: 'ignored',
        status: 'CONFIRMED',
      },
    ]);

    const getSettings = jest.fn().mockResolvedValue({});
    const svc = new QrCollectionService(
      { query } as unknown as DatabaseService,
      cfg,
      {
        resolveMerchantIdForUser: jest.fn().mockResolvedValue('22222222-2222-4222-8222-222222222222'),
        assertStaffCanOperateLocation: jest.fn().mockResolvedValue(undefined),
      } as unknown as MerchantsService,
      {} as NotificationsService,
      {} as PayoutsService,
      { getSettings } as unknown as PlatformSettingsService,
      {} as AuditService,
      new ObservabilityService(),
    );

    await expect(svc.inspectQr(merchantUser, { qrToken: token })).rejects.toThrow(
      'QR credential does not match active reservation token',
    );
    expect(getSettings).not.toHaveBeenCalled();
  });
});
