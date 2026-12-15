import { calculateOrderTotals, DEFAULT_RESERVATION_FEE_CONFIG } from '@dezzlr/shared';
import { getAppConfig } from '../../src/config/env';
import { PrivateStorageService } from '../../src/common/storage.service';
import { DatabaseService } from '../../src/database/database.service';
import { AdminService } from '../../src/modules/admin/admin.service';
import { AuditService } from '../../src/modules/audit/audit.service';
import { AuthUser } from '../../src/modules/auth/auth.types';
import { DiscoveryService } from '../../src/modules/discovery/discovery.service';
import { MerchantMediaController } from '../../src/modules/merchants/media.controller';
import { MerchantsService } from '../../src/modules/merchants/merchants.service';
import { NotificationsService } from '../../src/modules/notifications/notifications.service';
import { PlatformSettingsService } from '../../src/modules/platform/platform-settings.service';
import { PayoutsService } from '../../src/modules/payouts/payouts.service';
import { RequestWithContext } from '../../src/modules/observability/request-context.middleware';

const merchantUser: AuthUser = {
  id: 'user-merchant-1',
  email: 'bakery@dezzlr.local',
  fullName: 'Meera Gupta',
  role: 'MERCHANT_OWNER',
  merchantId: 'merchant-1',
};

const adminUser: AuthUser = {
  id: 'user-admin-1',
  email: 'admin@dezzlr.local',
  fullName: 'Platform Admin',
  role: 'ADMIN',
  merchantId: null,
};

function makePlatformSettingsMock(): PlatformSettingsService {
  return {
    getSettings: jest.fn().mockResolvedValue({
      ...DEFAULT_RESERVATION_FEE_CONFIG,
      cancellationRefundCutoffMinutes: 30,
      refundFeeOnEarlyCancel: true,
      sellerDecisionHours: 12,
      noShowDefaultOutcome: 'REFUND_CUSTOMER',
      payoutHoldHours: 24,
      maxOpenHoldsPerUser: 1,
      cancellationPolicyText: 'Standard policy',
      noShowPolicyText: 'Standard no-show policy',
      grievanceOfficerName: 'Grievance Desk',
      grievanceOfficerEmail: 'grievance@dezzlr.local',
      grievanceOfficerPhone: '+91-0000000000',
      defaultCity: 'Lakhimpur',
      defaultState: 'Uttar Pradesh',
      defaultLat: 27.9462,
      defaultLng: 80.7794,
      defaultRadiusKm: 8,
      updatedAt: '2026-12-14T10:00:00.000Z',
    }),
  } as unknown as PlatformSettingsService;
}

describe('Storefront discovery, media dedup, merchant requests & payout visibility', () => {
  test('DiscoveryService.searchStores groups active listings by location with all-inclusive starting price', async () => {
    const query = jest.fn().mockResolvedValueOnce([
      {
        listing_id: 'l-1',
        category: 'BAKERY',
        dietary_type: 'EGG',
        discounted_price_paise: 19900,
        original_price_paise: 35000,
        available_qty: 4,
        pickup_start: '2026-12-15T15:15:00.000Z',
        pickup_end: '2026-12-15T16:15:00.000Z',
        image_url: '/api/v1/media/m1',
        merchant_id: 'merchant-1',
        business_name: 'Sadar Artisan Bakehouse',
        business_type: 'BAKERY',
        public_description: 'Small-batch sourdough and pastries',
        logo_url: '/api/v1/media/logo-1',
        cover_image_url: '/api/v1/media/cover-1',
        opening_hours_text: '8:00 am – 10:00 pm IST',
        location_id: 'loc-1',
        location_name: 'Sadar Bazar Counter',
        address_line1: 'Shop 14, Sadar Bazar',
        neighborhood: 'Sadar Bazar',
        city: 'Lakhimpur',
        pickup_slots_json: JSON.stringify(['20:45']),
        lat: 27.9462,
        lng: 80.7794,
        avg_rating: 4.8,
        review_count: 42,
        distance_meters: 240,
      },
      {
        listing_id: 'l-2',
        category: 'DESSERTS',
        dietary_type: 'VEG',
        discounted_price_paise: 15000,
        original_price_paise: 26000,
        available_qty: 6,
        pickup_start: '2026-12-15T14:30:00.000Z',
        pickup_end: '2026-12-15T15:30:00.000Z',
        image_url: '/api/v1/media/m2',
        merchant_id: 'merchant-1',
        business_name: 'Sadar Artisan Bakehouse',
        business_type: 'BAKERY',
        public_description: 'Small-batch sourdough and pastries',
        logo_url: '/api/v1/media/logo-1',
        cover_image_url: '/api/v1/media/cover-1',
        opening_hours_text: '8:00 am – 10:00 pm IST',
        location_id: 'loc-1',
        location_name: 'Sadar Bazar Counter',
        address_line1: 'Shop 14, Sadar Bazar',
        neighborhood: 'Sadar Bazar',
        city: 'Lakhimpur',
        pickup_slots_json: JSON.stringify(['20:45']),
        lat: 27.9462,
        lng: 80.7794,
        avg_rating: 4.8,
        review_count: 42,
        distance_meters: 240,
      },
    ]);

    const svc = new DiscoveryService(
      { query } as unknown as DatabaseService,
      getAppConfig(),
      makePlatformSettingsMock(),
    );

    const res = await svc.searchStores({ sort: 'distance', limit: 30, offset: 0 });
    expect(res.totalCount).toBe(1);
    const store = res.items[0]!;
    expect(store.activeListingCount).toBe(2);
    expect(store.totalAvailableUnits).toBe(10);
    expect(store.categories).toEqual(['BAKERY', 'DESSERTS']);
    expect(store.pickupSlots).toEqual(['20:45']);
    const expectedTotals = calculateOrderTotals(15000, DEFAULT_RESERVATION_FEE_CONFIG);
    expect(store.startingFromTotalPaise).toBe(expectedTotals.totalPayablePaise);
    expect(JSON.stringify(store)).not.toMatch(/gst|fssai|upiVpa|bankIfsc|staff/i);
  });

  test('DiscoveryService.getStorefrontDetail exposes only public storefront fields and active listings', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce([
        {
          id: 'loc-1',
          merchant_id: 'merchant-1',
          name: 'Sadar Bazar Counter',
          address_line1: 'Shop 14, Sadar Bazar',
          neighborhood: 'Sadar Bazar',
          city: 'Lakhimpur',
          postal_code: '262701',
          pickup_instructions: 'Ask at pastry counter',
          pickup_slots_json: JSON.stringify(['20:00', '20:45']),
          lat: 27.9462,
          lng: 80.7794,
          avg_rating: 4.9,
          review_count: 15,
          distance_meters: 310,
          business_name: 'Sadar Artisan Bakehouse',
          business_type: 'BAKERY',
          public_description: 'Artisanal breads and evening pastries',
          logo_url: '/api/v1/media/logo-1',
          cover_image_url: '/api/v1/media/cover-1',
          opening_hours_text: '8:00 am – 10:00 pm IST',
          public_contact_phone: '+919800000010',
          contact_phone: '+919800000010',
          fssai_license_no: '12724000000001',
          fssai_valid_until: '2028-12-31',
          verified_at: '2026-01-10T00:00:00.000Z',
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 'l-1',
          merchant_id: 'merchant-1',
          product_id: 'prod-1',
          location_id: 'loc-1',
          title: 'Black Forest Pastries',
          description: 'Two fresh slices',
          category: 'BAKERY',
          listing_type: 'SURPLUS_ITEM',
          dietary_type: 'EGG',
          portion_label: 'Box of 2',
          image_url: '/api/v1/media/p-1',
          original_price_paise: 35000,
          discounted_price_paise: 19900,
          available_qty: 5,
          reserved_qty: 1,
          collected_qty: 2,
          max_per_order: 2,
          pickup_start: '2026-12-15T15:15:00.000Z',
          pickup_end: '2026-12-15T16:15:00.000Z',
          allergens_json: JSON.stringify(['GLUTEN', 'EGGS']),
          dietary_tags_json: JSON.stringify(['EGG']),
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 'loc-1',
          name: 'Sadar Bazar Counter',
          neighborhood: 'Sadar Bazar',
          city: 'Lakhimpur',
          distance_meters: 310,
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 'rev-1',
          rating: 5,
          comment: 'Very fresh pastries!',
          created_at: '2026-12-14T18:00:00.000Z',
          customer_name: 'Aarav',
        },
      ]);

    const svc = new DiscoveryService(
      { query } as unknown as DatabaseService,
      getAppConfig(),
      makePlatformSettingsMock(),
    );

    const detail = await svc.getStorefrontDetail('loc-1', {
      sort: 'distance',
      limit: 30,
      offset: 0,
    });
    expect(detail.store.businessName).toBe('Sadar Artisan Bakehouse');
    expect(detail.location.pickupSlots).toEqual(['20:00', '20:45']);
    expect(detail.listings).toHaveLength(1);
    const expectedTotal = calculateOrderTotals(19900, DEFAULT_RESERVATION_FEE_CONFIG);
    expect(detail.listings[0]!.estimatedTotalPayablePaise).toBe(expectedTotal.totalPayablePaise);
    expect(JSON.stringify(detail)).not.toMatch(/gst_no|upi_vpa|bank_ifsc|kycDocuments|staff/i);
  });

  test('MerchantMediaController.uploadImage deduplicates identical SHA-256 uploads per merchant', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        {
          id: 'media-existing-1',
          purpose: 'PRODUCT_IMAGE',
          original_filename: 'black-forest.jpg',
          mime_type: 'image/jpeg',
          file_size_bytes: 1234,
          public_url: '/api/v1/media/media-existing-1',
          created_at: '2026-12-14T10:00:00.000Z',
        },
      ]);
    const execute = jest.fn().mockResolvedValueOnce({ affectedRows: 1 });
    const savePublicImage = jest.fn().mockResolvedValue({
      sha256Hex: 'abc123deadbeef',
      storageKey: 'merchant-1-abc123deadbeef.jpg',
      mimeType: 'image/jpeg',
      fileSizeBytes: 1234,
    });

    const controller = new MerchantMediaController(
      { query, execute } as unknown as DatabaseService,
      { resolveMerchantIdForUser: jest.fn().mockResolvedValue('merchant-1') } as unknown as MerchantsService,
      { savePublicImage } as unknown as PrivateStorageService,
      { record: jest.fn().mockResolvedValue(undefined) } as unknown as AuditService,
    );

    const file = {
      originalname: 'black-forest.jpg',
      mimetype: 'image/jpeg',
      buffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
    };
    const req = { ip: '127.0.0.1', requestId: 'req-1' } as RequestWithContext;

    const first = await controller.uploadImage(merchantUser, { purpose: 'PRODUCT_IMAGE' }, file, req);
    expect(first.deduplicated).toBe(false);
    expect(first.url).toMatch(/^\/api\/v1\/media\//);
    expect(execute).toHaveBeenCalledTimes(1);

    const second = await controller.uploadImage(merchantUser, { purpose: 'PRODUCT_IMAGE' }, file, req);
    expect(second.deduplicated).toBe(true);
    expect(second.id).toBe('media-existing-1');
    expect(second.url).toBe('/api/v1/media/media-existing-1');
    expect(execute).toHaveBeenCalledTimes(1);
  });

  test('MerchantsService.submitProfileRequest queues approval for verified stores and applies directly for unverified stores', async () => {
    const connQueryVerified = jest.fn().mockResolvedValueOnce([
      [
        {
          id: 'merchant-1',
          verification_status: 'VERIFIED',
          logo_url: null,
          cover_image_url: null,
          opening_hours_text: null,
          public_contact_phone: null,
        },
      ],
    ]);
    const connExecuteVerified = jest.fn().mockResolvedValue({ affectedRows: 1 });

    const verifiedSvc = new MerchantsService(
      {
        withTransaction: async (fn: (conn: unknown) => Promise<unknown>) =>
          fn({ query: connQueryVerified, execute: connExecuteVerified }),
      } as unknown as DatabaseService,
      { record: jest.fn().mockResolvedValue(undefined) } as unknown as AuditService,
      {} as PrivateStorageService,
    );

    const verifiedRes = await verifiedSvc.submitProfileRequest(merchantUser, {
      businessName: 'Sadar Bakehouse & Patisserie',
      publicDescription: 'Fresh breads every evening',
    });
    expect(verifiedRes.requiresApproval).toBe(true);
    expect(verifiedRes.status).toBe('PENDING');
    const verifiedSql = connExecuteVerified.mock.calls.map((c) => String(c[0])).join('\n');
    expect(verifiedSql).not.toMatch(/UPDATE merchants\s+SET/i);

    const connQueryDraft = jest.fn().mockResolvedValueOnce([
      [
        {
          id: 'merchant-1',
          verification_status: 'PENDING',
          logo_url: null,
          cover_image_url: null,
          opening_hours_text: null,
          public_contact_phone: null,
        },
      ],
    ]);
    const connExecuteDraft = jest.fn().mockResolvedValue({ affectedRows: 1 });
    const draftSvc = new MerchantsService(
      {
        withTransaction: async (fn: (conn: unknown) => Promise<unknown>) =>
          fn({ query: connQueryDraft, execute: connExecuteDraft }),
      } as unknown as DatabaseService,
      { record: jest.fn().mockResolvedValue(undefined) } as unknown as AuditService,
      {} as PrivateStorageService,
    );

    const draftRes = await draftSvc.submitProfileRequest(merchantUser, {
      businessName: 'New Bakery Draft',
    });
    expect(draftRes.requiresApproval).toBe(false);
    expect(draftRes.status).toBe('APPROVED');
    const draftSql = connExecuteDraft.mock.calls.map((c) => String(c[0])).join('\n');
    expect(draftSql).toMatch(/UPDATE merchants/i);
  });

  test('MerchantsService.updateStaffMember blocks self-deactivation and updates staff fields otherwise', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce([{ id: 'staff-self', user_id: merchantUser.id, staff_role: 'MANAGER', location_id: null, is_active: 1 }])
      .mockResolvedValueOnce([{ id: 'staff-other', user_id: 'user-counter-1', staff_role: 'COUNTER_STAFF', location_id: 'loc-1', is_active: 1 }])
      .mockResolvedValueOnce([{ id: 'loc-2', merchant_id: 'merchant-1' }]);
    const execute = jest.fn().mockResolvedValue({ affectedRows: 1 });

    const svc = new MerchantsService(
      { query, execute } as unknown as DatabaseService,
      { record: jest.fn().mockResolvedValue(undefined) } as unknown as AuditService,
      {} as PrivateStorageService,
    );

    await expect(
      svc.updateStaffMember(merchantUser, 'staff-self', { isActive: false }),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'CANNOT_DEACTIVATE_SELF' }),
    });

    const updated = await svc.updateStaffMember(merchantUser, 'staff-other', {
      staffRole: 'MANAGER',
      locationId: 'loc-2',
      isActive: false,
    });
    expect(updated).toEqual({
      id: 'staff-other',
      staffRole: 'MANAGER',
      locationId: 'loc-2',
      isActive: false,
    });
  });

  test('MerchantsService.updateLocation normalizes, deduplicates, and sorts pickupSlots', async () => {
    const query = jest.fn().mockResolvedValueOnce([
      {
        id: 'loc-1',
        merchant_id: 'merchant-1',
        name: 'Main Counter',
        address_line1: 'Shop 14',
        neighborhood: 'Sadar',
        city: 'Lakhimpur',
        postal_code: '262701',
        lat: 27.9462,
        lng: 80.7794,
        phone: '+919800000010',
        pickup_instructions: 'Show QR at counter',
        pickup_slots_json: JSON.stringify(['20:00']),
        is_active: 1,
      },
    ]);
    const execute = jest.fn().mockResolvedValue({ affectedRows: 1 });

    const svc = new MerchantsService(
      { query, execute } as unknown as DatabaseService,
      { record: jest.fn().mockResolvedValue(undefined) } as unknown as AuditService,
      {} as PrivateStorageService,
    );

    const out = await svc.updateLocation(merchantUser, 'loc-1', {
      pickupSlots: ['21:00', '20:45', '20:45', '18:00'],
    });
    expect(out.pickupSlots).toEqual(['18:00', '20:45', '21:00']);
  });

  test('AdminService.reviewProfileRequest applies merchant updates on APPROVE and rejects without mutating merchant on REJECT', async () => {
    const reqRow = {
      id: 'pr-1',
      merchant_id: 'merchant-1',
      owner_user_id: 'user-merchant-1',
      status: 'PENDING',
      business_name: 'Sadar Bakehouse Approved',
      public_description: 'Fresh evening pastries',
      logo_url: '/api/v1/media/logo-2',
      cover_image_url: null,
      opening_hours_text: '9:00 am – 10:00 pm IST',
      public_contact_phone: '+919800000011',
    };

    const approveExec = jest.fn().mockResolvedValue({ affectedRows: 1 });
    const notifications = { create: jest.fn().mockResolvedValue(undefined) } as unknown as NotificationsService;
    const audit = { record: jest.fn().mockResolvedValue(undefined) } as unknown as AuditService;

    const approveSvc = new AdminService(
      {
        withTransaction: async (fn: (conn: unknown) => Promise<unknown>) =>
          fn({ query: jest.fn().mockResolvedValueOnce([[reqRow]]), execute: approveExec }),
      } as unknown as DatabaseService,
      audit,
      notifications,
      {} as PrivateStorageService,
    );

    const approved = await approveSvc.reviewProfileRequest(adminUser, 'pr-1', {
      action: 'APPROVE',
      notes: 'Looks great',
    });
    expect(approved.status).toBe('APPROVED');
    expect(approveExec.mock.calls.map((c) => String(c[0])).join('\n')).toMatch(/UPDATE merchants/i);

    const rejectExec = jest.fn().mockResolvedValue({ affectedRows: 1 });
    const rejectSvc = new AdminService(
      {
        withTransaction: async (fn: (conn: unknown) => Promise<unknown>) =>
          fn({ query: jest.fn().mockResolvedValueOnce([[reqRow]]), execute: rejectExec }),
      } as unknown as DatabaseService,
      audit,
      notifications,
      {} as PrivateStorageService,
    );

    const rejected = await rejectSvc.reviewProfileRequest(adminUser, 'pr-1', {
      action: 'REJECT',
      notes: 'Logo unclear',
    });
    expect(rejected.status).toBe('REJECTED');
    expect(rejectExec.mock.calls.map((c) => String(c[0])).join('\n')).not.toMatch(/UPDATE merchants/i);
  });

  test('PayoutsService.listAdminPayableLines includes holdHours and masks UPI/bank destinations', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce([]) // ensureElapsedPayablesPromoted
      .mockResolvedValueOnce([{ status: 'PENDING_HOLD', row_count: 2, total_paise: 39800 }])
      .mockResolvedValueOnce([
        {
          id: 'pay-1',
          order_id: 'ord-1',
          order_number: 'DZ-20261214-0001',
          merchant_id: 'merchant-1',
          business_name: 'Sadar Bakehouse',
          kind: 'PAYABLE',
          amount_paise: 19900,
          status: 'PENDING_HOLD',
          hold_hours: 24,
          eligible_at: '2026-12-15T14:53:05.000Z',
          order_status: 'COLLECTED',
          settlement_outcome: 'COLLECTED',
          dispute_status: 'NONE',
          payout_account_id: 'pa-1',
          account_holder_name: 'Mohammad Ayaz Khan',
          upi_vpa: '6387662960@ptsbi',
          bank_ifsc: null,
          bank_account_last4: null,
          account_verified_at: '2026-12-14T15:03:23.000Z',
          batch_id: null,
          utr: null,
          paid_at: null,
          created_at: '2026-12-14T14:53:05.000Z',
        },
        {
          id: 'pay-2',
          order_id: 'ord-2',
          order_number: 'DZ-20261214-0002',
          merchant_id: 'merchant-2',
          business_name: 'Awadh Kitchen',
          kind: 'PAYABLE',
          amount_paise: 19900,
          status: 'ELIGIBLE',
          hold_hours: 24,
          eligible_at: '2026-12-14T12:00:00.000Z',
          order_status: 'COLLECTED',
          settlement_outcome: 'COLLECTED',
          dispute_status: 'NONE',
          payout_account_id: 'pa-2',
          account_holder_name: 'Awadh Foods',
          upi_vpa: null,
          bank_ifsc: 'HDFC0000123',
          bank_account_last4: '4321',
          account_verified_at: '2026-12-14T10:00:00.000Z',
          batch_id: null,
          utr: null,
          paid_at: null,
          created_at: '2026-12-13T12:00:00.000Z',
        },
      ]);

    const svc = new PayoutsService(
      { query } as unknown as DatabaseService,
      getAppConfig(),
      { resolveMerchantIdForUser: jest.fn() } as unknown as MerchantsService,
      { record: jest.fn() } as unknown as AuditService,
    );

    const out = await svc.listAdminPayableLines();
    expect(out.lines).toHaveLength(2);
    expect(out.lines[0]!.holdHours).toBe(24);
    expect(out.lines[0]!.payoutMethod).toBe('UPI');
    expect(out.lines[0]!.destinationMasked).toBe('UPI · 63****60@ptsbi');
    expect(out.lines[0]!.destinationMasked).not.toContain('6387662960');
    expect(out.lines[1]!.payoutMethod).toBe('BANK');
    expect(out.lines[1]!.destinationMasked).toBe('HDFC0000123 / ****4321');
  });
});
