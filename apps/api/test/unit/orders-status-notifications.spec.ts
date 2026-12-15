import { getAppConfig } from '../../src/config/env';
import { DatabaseService } from '../../src/database/database.service';
import { AuditService } from '../../src/modules/audit/audit.service';
import { AuthUser } from '../../src/modules/auth/auth.types';
import { MerchantsService } from '../../src/modules/merchants/merchants.service';
import { NotificationsService } from '../../src/modules/notifications/notifications.service';
import { ObservabilityService } from '../../src/modules/observability/observability.service';
import { PayoutsService } from '../../src/modules/payouts/payouts.service';
import { RefundsService } from '../../src/modules/payments/refunds.service';
import { PlatformSettingsService } from '../../src/modules/platform/platform-settings.service';
import { ReservationsService } from '../../src/modules/reservations/reservations.service';

describe('Order status display metadata, merchant filtering & notification dedupe', () => {
  test('NotificationsService deduplicates per-order notifications and forwards notificationId to jobs', async () => {
    const query = jest.fn().mockResolvedValueOnce([[{ id: 'notif-existing-1' }]]);
    const execute = jest.fn().mockResolvedValue({});
    const pool = { query, execute };
    const db = {
      getPool: () => pool,
      query,
      execute,
    } as unknown as DatabaseService;

    const notifications = new NotificationsService(
      db,
      getAppConfig(),
      new ObservabilityService(),
    );

    const dupId = await notifications.create({
      userId: 'cust-1',
      type: 'RESERVATION_EXPIRED',
      title: 'Order DZ-20261214-4C1D6B expired',
      body: 'Online payment was not completed within the 5-minute hold window.',
      metadata: { orderId: 'order-1' },
    });

    expect(dupId).toBe('notif-existing-1');
    expect(execute).not.toHaveBeenCalled();

    await notifications.enqueueNotifyUserJob({
      userId: 'cust-1',
      type: 'RESERVATION_EXPIRED',
      title: 'Order DZ-20261214-4C1D6B expired',
      body: 'Online payment was not completed within the 5-minute hold window.',
      metadata: { orderId: 'order-1' },
      dedupeKey: 'notify:expired:order-1',
      notificationId: 'notif-existing-1',
    });

    const jobArgs = execute.mock.calls[0]?.[1] as unknown[];
    const payload = JSON.parse(String(jobArgs[2]));
    expect(payload.notificationId).toBe('notif-existing-1');

    await notifications.markAllRead('cust-1');
    expect(execute).toHaveBeenLastCalledWith(
      'UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0',
      ['cust-1'],
    );
  });

  test('ReservationsService.listMerchantOrders filters by status origin, search query & IST date range and returns displayStatus', async () => {
    const merchantUser: AuthUser = {
      id: 'owner-1',
      email: 'bakery@dezzlr.local',
      fullName: 'Meera Gupta',
      role: 'MERCHANT_OWNER',
      merchantId: 'merchant-1',
    };

    const query = jest
      .fn()
      .mockResolvedValueOnce([
        {
          id: 'order-mc-1',
          order_number: 'DZ-20261214-7F9BBD',
          customer_id: 'cust-1',
          merchant_id: 'merchant-1',
          business_name: 'Sadar Artisan Bakehouse',
          fssai_license_no: '12724000000001',
          contact_phone: '+919800000010',
          location_phone: '+919800000010',
          location_id: 'loc-1',
          location_name: 'Sadar Bazar Counter',
          address_line1: 'Shop 14',
          neighborhood: 'Sadar Bazar',
          city: 'Lakhimpur',
          pickup_instructions: 'Show QR at counter',
          status: 'REFUNDED',
          origin_status: 'MERCHANT_CANCELLED',
          reservation_fee_payment_status: 'REFUNDED',
          merchant_payment_status: 'UNPAID',
          food_subtotal_paise: 14900,
          subtotal_paise: 14900,
          platform_fee_paise: 700,
          reservation_fee_paise: 700,
          platform_fee_tax_paise: 0,
          reservation_fee_tax_paise: 0,
          total_payable_paise: 15600,
          amount_charged_paise: 15600,
          refunded_paise: 15600,
          currency: 'INR',
          reservation_expires_at: new Date('2026-12-14T15:00:00Z'),
          pickup_slot_start: new Date('2026-12-15T14:30:00Z'),
          pickup_slot_end: new Date('2026-12-15T15:30:00Z'),
          confirmed_at: new Date('2026-12-14T14:56:00Z'),
          collected_at: null,
          cancelled_at: new Date('2026-12-14T14:58:00Z'),
          cancellation_reason: 'Store unable to fulfill surplus reservation',
          created_at: new Date('2026-12-14T14:55:00Z'),
          customer_name: 'Nayaab Zameer',
          customer_phone: '+919999999999',
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 'oi-1',
          order_id: 'order-mc-1',
          listing_id: 'list-1',
          title_snapshot: 'Belgian Chocolate Truffle Pastry (2 pcs)',
          dietary_type: 'EGG',
          listing_type: 'ITEM',
          portion_label: '2 pcs',
          unit_original_price_paise: 42000,
          unit_discounted_price_paise: 14900,
          quantity: 1,
          line_total_paise: 14900,
          pickup_start: new Date('2026-12-15T14:30:00Z'),
          pickup_end: new Date('2026-12-15T15:30:00Z'),
          food_safety_snapshot_json: null,
        },
      ]);

    const db = { query } as unknown as DatabaseService;
    const merchants = {
      resolveMerchantIdForUser: jest.fn().mockResolvedValue('merchant-1'),
      assertStaffCanOperateLocation: jest.fn(),
    } as unknown as MerchantsService;

    const service = new ReservationsService(
      db,
      getAppConfig(),
      merchants,
      {} as NotificationsService,
      {} as PlatformSettingsService,
      {} as AuditService,
      new ObservabilityService(),
      {} as RefundsService,
    );

    const rows = await service.listMerchantOrders(merchantUser, {
      status: 'MERCHANT_CANCELLED,FOOD_SAFETY_BLOCKED',
      q: 'Nayaab',
      fromDate: '2026-12-14',
      toDate: '2026-12-15',
    });

    const [sql, params] = query.mock.calls[0]!;
    expect(sql).toContain('o.created_at >= ?');
    expect(sql).toContain('o.created_at <= ?');
    expect(sql).toContain('o.order_number LIKE ?');
    expect(sql).toContain('EXISTS (SELECT 1 FROM order_events oe');
    expect(params).toContain('%Nayaab%');

    expect(rows).toHaveLength(1);
    expect(rows[0]!.status).toBe('REFUNDED');
    expect(rows[0]!.displayStatus).toBe('MERCHANT_CANCELLED');
    expect(rows[0]!.refundBadge).toBe('Refunded');
  });

  test('PayoutsService.getMerchantPayouts applies status, search & IST date-range filters to lines while keeping lifetime totals', async () => {
    const merchantUser: AuthUser = {
      id: 'owner-1',
      email: 'bakery@dezzlr.local',
      fullName: 'Meera Gupta',
      role: 'MERCHANT_OWNER',
      merchantId: 'merchant-1',
    };

    const execute = jest.fn().mockResolvedValue({ affectedRows: 0 });
    const query = jest
      .fn()
      .mockResolvedValueOnce([]) // ensureElapsedPayablesPromoted check
      .mockResolvedValueOnce([
        { status: 'PAID', total_paise: 45000 },
        { status: 'PENDING_HOLD', total_paise: 19900 },
      ])
      .mockResolvedValueOnce([
        {
          id: 'pay-1',
          order_id: 'ord-1',
          kind: 'PAYABLE',
          amount_paise: 30000,
          status: 'PAID',
          eligible_at: new Date('2026-12-10T14:33:00Z'),
          batch_id: 'batch-1',
          created_at: new Date('2026-12-10T14:30:00Z'),
          order_number: 'DZ-20261202-DEMO',
          order_status: 'COLLECTED',
          settlement_outcome: 'COLLECTED',
          utr: 'UTR-HDFC-123456',
          paid_at: new Date('2026-12-15T04:00:00Z'),
        },
      ])
      .mockResolvedValueOnce([
        {
          verified_at: new Date('2026-12-14T15:03:23Z'),
          account_holder_name: 'Mohammad Ayaz Khan',
          upi_vpa: '6387662960@ptsbi',
          bank_ifsc: null,
          bank_account_last4: null,
          hold_hours: 0,
        },
      ]);

    const db = {
      query,
      execute,
      withTransaction: jest.fn(async (fn: (conn: any) => Promise<any>) =>
        fn({ query, execute }),
      ),
    } as unknown as DatabaseService;
    const merchants = {
      resolveMerchantIdForUser: jest.fn().mockResolvedValue('merchant-1'),
    } as unknown as MerchantsService;

    const service = new PayoutsService(
      db,
      getAppConfig(),
      merchants,
      {} as AuditService,
    );

    const res = await service.getMerchantPayouts(merchantUser, {
      status: 'PAID',
      q: 'HDFC',
      fromDate: '2026-12-10',
      toDate: '2026-12-15',
    });

    const [lineSql, lineParams] = query.mock.calls[2]!;
    expect(lineSql).toContain('mp.status IN (?)');
    expect(lineSql).toContain("COALESCE(pbi.utr, '') LIKE ?");
    expect(lineSql).toContain('mp.created_at >= ?');
    expect(lineSql).toContain('mp.created_at <= ?');
    expect(lineParams).toContain('PAID');
    expect(lineParams).toContain('%HDFC%');

    expect(res.totals.paidPaise).toBe(45000);
    expect(res.totals.pendingHoldPaise).toBe(19900);
    expect(res.lines).toHaveLength(1);
    expect(res.lines[0]!.utr).toBe('UTR-HDFC-123456');
  });
});
