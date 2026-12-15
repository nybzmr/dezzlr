import { getAppConfig } from '../../src/config/env';
import { DatabaseService } from '../../src/database/database.service';
import { AuditService } from '../../src/modules/audit/audit.service';
import { AuthUser } from '../../src/modules/auth/auth.types';
import { CatalogService } from '../../src/modules/catalog/catalog.service';
import { MerchantsService } from '../../src/modules/merchants/merchants.service';
import { NotificationsService } from '../../src/modules/notifications/notifications.service';
import { PayoutsService } from '../../src/modules/payouts/payouts.service';
import { PrivateStorageService } from '../../src/common/storage.service';

const merchantUser: AuthUser = {
  id: 'user-merchant-1',
  email: 'bakery@dezzlr.local',
  fullName: 'Meera Gupta',
  role: 'MERCHANT_OWNER',
  merchantId: 'merchant-1',
};

describe('Expired stock exclusion & expired listing action locks', () => {
  test('MerchantsService.getAnalytics excludes EXPIRED/WITHDRAWN/past-window stock from live inventory', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce([
        {
          total_orders: 3,
          collected_orders: 2,
          pending_pickup_orders: 1,
          active_holds: 0,
          expired_orders: 0,
          merchant_cancelled_orders: 0,
          refunded_orders: 0,
          no_show_pending_orders: 0,
          no_show_forfeited_orders: 0,
          prepaid_sales_paise: 1500,
          collected_sales_paise: 1000,
          no_show_forfeits_paise: 0,
          refunds_paise: 0,
          platform_fees_paise: 1500,
          direct_food_collected_paise: 30000,
          direct_upi_paise: 30000,
          direct_cash_paise: 0,
          direct_card_other_paise: 0,
          reserved_food_value_paise: 15000,
        },
      ])
      .mockResolvedValueOnce([
        {
          total_listings: 4,
          active_listings: 1,
          total_units_listed: 10,
          available_units: 4,
          reserved_units: 2,
          rescued_units: 12,
        },
      ])
      .mockResolvedValueOnce([]);

    const db = { query } as unknown as DatabaseService;
    const svc = new MerchantsService(
      db,
      { record: jest.fn() } as unknown as AuditService,
      {} as PrivateStorageService,
    );

    const analytics = await svc.getAnalytics(merchantUser);
    const invSql = String(query.mock.calls[1]?.[0] ?? '');
    expect(invSql).toContain("status NOT IN ('EXPIRED', 'WITHDRAWN', 'MODERATED_BLOCKED')");
    expect(invSql).toContain('pickup_end > NOW(3)');
    expect(invSql).toContain('best_before > NOW(3)');
    expect(analytics.inventory.activeListings).toBe(1);
    expect(analytics.inventory.availableUnits).toBe(4);
    expect(analytics.inventory.rescuedUnits).toBe(12);
  });

  test('CatalogService blocks updateListing and changeStatus when listing is EXPIRED or past pickup_end', async () => {
    const expiredRow = {
      id: 'listing-1',
      merchant_id: 'merchant-1',
      location_id: 'loc-1',
      status: 'EXPIRED',
      pickup_end: new Date(Date.now() - 3600_000).toISOString(),
      best_before: new Date(Date.now() + 3600_000).toISOString(),
    };
    const pastWindowRow = {
      id: 'listing-2',
      merchant_id: 'merchant-1',
      location_id: 'loc-1',
      status: 'ACTIVE',
      pickup_end: new Date(Date.now() - 60_000).toISOString(),
      best_before: new Date(Date.now() + 3600_000).toISOString(),
    };

    const connQuery = jest
      .fn()
      .mockResolvedValueOnce([[expiredRow]])
      .mockResolvedValueOnce([[pastWindowRow]]);
    const conn = { query: connQuery, execute: jest.fn() };
    const db = {
      withTransaction: jest.fn((fn: (c: typeof conn) => Promise<unknown>) => fn(conn)),
    } as unknown as DatabaseService;
    const merchants = {
      resolveMerchantIdForUser: jest.fn().mockResolvedValue('merchant-1'),
      assertStaffCanOperateLocation: jest.fn(),
    } as unknown as MerchantsService;

    const svc = new CatalogService(
      db,
      merchants,
      { record: jest.fn() } as unknown as AuditService,
      {} as NotificationsService,
    );

    await expect(
      svc.updateListing(merchantUser, 'listing-1', { totalQty: 12 }),
    ).rejects.toThrow('Expired listings cannot be modified or reopened');

    await expect(
      svc.changeStatus(merchantUser, 'listing-2', 'PAUSED'),
    ).rejects.toThrow('Listing pickup window or best-before time has passed');
  });
});

describe('PayoutsService hold release, admin lines, and batch item kind', () => {
  test('createPayableInTx marks ELIGIBLE immediately when payoutHoldHours is 0', async () => {
    const query = jest.fn().mockResolvedValueOnce([
      [{ refunded_paise: 0, food_subtotal_paise: 15000, subtotal_paise: 15000, dispute_status: 'NONE' }],
    ]);
    const execute = jest.fn().mockResolvedValue([{ affectedRows: 1 }]);
    const svc = new PayoutsService(
      {} as DatabaseService,
      getAppConfig(true),
      {} as MerchantsService,
      { record: jest.fn() } as unknown as AuditService,
    );

    const res = await svc.createPayableInTx(
      { query, execute } as never,
      {
        orderId: 'order-1',
        merchantId: 'merchant-1',
        amountPaise: 15000,
        refundedPaise: 0,
        payoutHoldHours: 0,
        now: new Date('2026-12-14T10:00:00.000Z'),
      },
    );

    expect(res?.status).toBe('ELIGIBLE');
  });

  test('listAdminPayableLines returns all statuses including PENDING_HOLD with eligibleAt', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce([]) // ensureElapsedPayablesPromoted check
      .mockResolvedValueOnce([
        { status: 'PENDING_HOLD', row_count: 1, total_paise: 20000 },
        { status: 'ELIGIBLE', row_count: 1, total_paise: 30000 },
      ])
      .mockResolvedValueOnce([
        {
          id: 'pay-2',
          order_id: 'ord-2',
          order_number: 'DZ-20261214-02',
          merchant_id: 'm-1',
          business_name: 'Sadar Artisan Bakehouse',
          kind: 'PAYABLE',
          amount_paise: 30000,
          status: 'ELIGIBLE',
          eligible_at: '2026-12-14T09:00:00.000Z',
          order_status: 'COLLECTED',
          settlement_outcome: 'COLLECTED',
          dispute_status: 'NONE',
          account_verified_at: '2026-12-10T00:00:00.000Z',
          batch_id: null,
          utr: null,
          paid_at: null,
          created_at: '2026-12-13T09:00:00.000Z',
        },
        {
          id: 'pay-1',
          order_id: 'ord-1',
          order_number: 'DZ-20261214-01',
          merchant_id: 'm-1',
          business_name: 'Sadar Artisan Bakehouse',
          kind: 'PAYABLE',
          amount_paise: 20000,
          status: 'PENDING_HOLD',
          eligible_at: '2026-12-15T10:00:00.000Z',
          order_status: 'COLLECTED',
          settlement_outcome: 'COLLECTED',
          dispute_status: 'NONE',
          account_verified_at: '2026-12-10T00:00:00.000Z',
          batch_id: null,
          utr: null,
          paid_at: null,
          created_at: '2026-12-14T10:00:00.000Z',
        },
      ]);

    const svc = new PayoutsService(
      { query } as unknown as DatabaseService,
      getAppConfig(true),
      {} as MerchantsService,
      { record: jest.fn() } as unknown as AuditService,
    );

    const res = await svc.listAdminPayableLines();
    expect(res.totals.totalCount).toBe(2);
    expect(res.totals.pendingHoldPaise).toBe(20000);
    expect(res.totals.eligiblePaise).toBe(30000);
    expect(res.lines).toHaveLength(2);
    expect(res.lines[1]?.status).toBe('PENDING_HOLD');
    expect(res.lines[1]?.eligibleAt).toBe('2026-12-15T10:00:00.000Z');
  });

  test('getPayoutBatch includes kind on included payables', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce([
        {
          id: 'batch-1',
          status: 'DRAFT',
          total_paise: 25000,
          merchant_count: 1,
          notes: null,
          created_by_email: 'admin@dezzlr.local',
          created_at: '2026-12-14T10:00:00.000Z',
          paid_at: null,
        },
      ])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        {
          id: 'pay-adj',
          order_id: 'ord-adj',
          order_number: 'DZ-20261214-03',
          kind: 'ADJUSTMENT',
          merchant_id: 'm-1',
          amount_paise: -5000,
          status: 'BATCHED',
          eligible_at: '2026-12-14T10:00:00.000Z',
        },
      ]);

    const svc = new PayoutsService(
      { query } as unknown as DatabaseService,
      getAppConfig(true),
      {} as MerchantsService,
      { record: jest.fn() } as unknown as AuditService,
    );

    const batch = await svc.getPayoutBatch('batch-1');
    expect(batch.payables[0]?.kind).toBe('ADJUSTMENT');
  });
});
