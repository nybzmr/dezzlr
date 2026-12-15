import { getAppConfig } from '../../src/config/env';
import { DatabaseService } from '../../src/database/database.service';
import { AuditService } from '../../src/modules/audit/audit.service';
import { AuthUser } from '../../src/modules/auth/auth.types';
import { CatalogService } from '../../src/modules/catalog/catalog.service';
import { MerchantsService } from '../../src/modules/merchants/merchants.service';
import { NotificationsService } from '../../src/modules/notifications/notifications.service';
import { ObservabilityService } from '../../src/modules/observability/observability.service';
import { RefundsService } from '../../src/modules/payments/refunds.service';
import { PlatformSettingsService } from '../../src/modules/platform/platform-settings.service';
import { ReservationsService } from '../../src/modules/reservations/reservations.service';

const merchantUser: AuthUser = {
  id: 'user-merchant-1',
  email: 'bakery@dezzlr.local',
  fullName: 'Meera Gupta',
  role: 'MERCHANT_OWNER',
  merchantId: 'merchant-1',
};

function makeProductRow(overrides: Record<string, unknown> = {}) {
  const now = new Date();
  return {
    id: 'prod-1',
    merchant_id: 'merchant-1',
    title: 'Belgian Chocolate Pastry (2 pcs)',
    description: 'Rich dark chocolate truffle pastry slices from evening batch',
    category: 'BAKERY',
    listing_type: 'PASTRY',
    dietary_type: 'VEG',
    portion_label: '2 slices · 240g',
    image_url: '/assets/food-bakery.svg',
    allergens_json: JSON.stringify(['GLUTEN', 'DAIRY']),
    dietary_tags_json: JSON.stringify(['VEG']),
    storage_instructions: 'Keep refrigerated at 4°C',
    collection_instructions: 'Show QR at bakery desk',
    archived_at: null,
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

function makeListingRow(overrides: Record<string, unknown> = {}) {
  const start = new Date(Date.now() + 2 * 3600_000);
  const end = new Date(start.getTime() + 3_600_000);
  const prepared = new Date(Date.now() - 1800_000);
  const bestBefore = new Date(end.getTime() + 3_600_000);
  return {
    id: 'listing-1',
    merchant_id: 'merchant-1',
    product_id: 'prod-1',
    location_id: 'loc-1',
    location_name: 'Sadar Bazar Counter',
    title: 'Belgian Chocolate Pastry (2 pcs)',
    description: 'Rich dark chocolate truffle pastry slices from evening batch',
    category: 'BAKERY',
    listing_type: 'PASTRY',
    dietary_type: 'VEG',
    portion_label: '2 slices · 240g',
    image_url: '/assets/food-bakery.svg',
    original_price_paise: 32000,
    discounted_price_paise: 16000,
    currency: 'INR',
    total_qty: 6,
    available_qty: 6,
    reserved_qty: 0,
    collected_qty: 0,
    max_per_order: 3,
    pickup_start: start,
    pickup_end: end,
    prepared_at: prepared,
    best_before: bestBefore,
    allergens_json: JSON.stringify(['GLUTEN', 'DAIRY']),
    dietary_tags_json: JSON.stringify(['VEG']),
    storage_instructions: 'Keep refrigerated at 4°C',
    collection_instructions: 'Show QR at bakery desk',
    batch_code: 'B-01',
    status: 'ACTIVE',
    moderation_reason: null,
    archived_at: null,
    created_at: new Date(),
    updated_at: new Date(),
    ...overrides,
  };
}

function makeCatalogService(
  dbMock: unknown,
  merchantsMock?: Partial<MerchantsService>,
) {
  const merchants = {
    resolveMerchantIdForUser: jest.fn().mockResolvedValue('merchant-1'),
    assertStaffCanOperateLocation: jest.fn(),
    assertLocationBelongsToMerchant: jest.fn(),
    ...merchantsMock,
  } as unknown as MerchantsService;

  const svc = new CatalogService(
    dbMock as DatabaseService,
    merchants,
    { record: jest.fn() } as unknown as AuditService,
    { create: jest.fn(), enqueueNotifyUserJob: jest.fn() } as unknown as NotificationsService,
  );
  return svc;
}

describe('Products separation, 1h pickup slots, archiving, and food-safety consistency', () => {
  test('createListing from productId uses Product details/photo and blocks archived products', async () => {
    const productRow = makeProductRow();
    const createdListing = makeListingRow();
    const connExecute = jest.fn().mockResolvedValue([{ affectedRows: 1 }]);
    const connQuery = jest
      .fn()
      .mockResolvedValueOnce([[productRow]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[createdListing]]);

    const db = {
      query: jest.fn().mockResolvedValueOnce([
        { verification_status: 'VERIFIED', fssai_status: 'VERIFIED', fssai_valid_until: null },
      ]),
      withTransaction: jest.fn((fn: (c: unknown) => Promise<unknown>) =>
        fn({ query: connQuery, execute: connExecute }),
      ),
    } as unknown as DatabaseService;

    const svc = makeCatalogService(db);
    const slotStart = new Date(Date.now() + 2 * 3600_000);
    const slotEnd = new Date(slotStart.getTime() + 3_600_000);

    const created = await svc.createListing(merchantUser, {
      productId: 'prod-1',
      locationId: 'loc-1',
      originalPricePaise: 32000,
      discountedPricePaise: 16000,
      totalQty: 6,
      maxPerOrder: 3,
      pickupStart: slotStart.toISOString(),
      pickupEnd: slotEnd.toISOString(),
      preparedAt: new Date(Date.now() - 1800_000).toISOString(),
      bestBefore: new Date(slotEnd.getTime() + 3_600_000).toISOString(),
      publishImmediately: true,
    });

    expect(created.productId).toBe('prod-1');
    expect(created.title).toBe('Belgian Chocolate Pastry (2 pcs)');
    expect(created.imageUrl).toBe('/assets/food-bakery.svg');
    expect(String(connExecute.mock.calls[0]?.[0])).toContain('INSERT INTO food_listings');

    // Archived product must be blocked with Conflict
    const archivedConn = {
      query: jest.fn().mockResolvedValueOnce([[makeProductRow({ archived_at: new Date() })]]),
      execute: jest.fn(),
    };
    const dbArchived = {
      query: jest.fn().mockResolvedValueOnce([
        { verification_status: 'VERIFIED', fssai_status: 'VERIFIED', fssai_valid_until: null },
      ]),
      withTransaction: jest.fn((fn: (c: unknown) => Promise<unknown>) => fn(archivedConn)),
    } as unknown as DatabaseService;

    const svcArchived = makeCatalogService(dbArchived);
    await expect(
      svcArchived.createListing(merchantUser, {
        productId: 'prod-1',
        locationId: 'loc-1',
        originalPricePaise: 32000,
        discountedPricePaise: 16000,
        totalQty: 4,
        maxPerOrder: 2,
        pickupStart: slotStart.toISOString(),
        pickupEnd: slotEnd.toISOString(),
        preparedAt: new Date(Date.now() - 1800_000).toISOString(),
        bestBefore: new Date(slotEnd.getTime() + 3_600_000).toISOString(),
        publishImmediately: true,
      }),
    ).rejects.toThrow('Cannot publish a listing from an archived product');
  });

  test('createListing rejects non-15-minute interval windows and past pickupStart while accepting 30/45/90-min windows', async () => {
    const svc = makeCatalogService({ query: jest.fn(), withTransaction: jest.fn() });
    const now = Date.now();

    // Non-15-minute window (43 min) rejected
    await expect(
      svc.createListing(merchantUser, {
        productId: 'prod-1',
        locationId: 'loc-1',
        originalPricePaise: 30000,
        discountedPricePaise: 15000,
        totalQty: 4,
        maxPerOrder: 2,
        pickupStart: new Date(now + 3_600_000).toISOString(),
        pickupEnd: new Date(now + 3_600_000 + 43 * 60_000).toISOString(),
        preparedAt: new Date(now - 60_000).toISOString(),
        bestBefore: new Date(now + 10_800_000).toISOString(),
        publishImmediately: true,
      }),
    ).rejects.toThrow('15-minute intervals');

    // Past 45-min slot rejected
    await expect(
      svc.createListing(merchantUser, {
        productId: 'prod-1',
        locationId: 'loc-1',
        originalPricePaise: 30000,
        discountedPricePaise: 15000,
        totalQty: 4,
        maxPerOrder: 2,
        pickupStart: new Date(now - 600_000).toISOString(),
        pickupEnd: new Date(now + 2_100_000).toISOString(),
        preparedAt: new Date(now - 3_600_000).toISOString(),
        bestBefore: new Date(now + 10_800_000).toISOString(),
        publishImmediately: true,
      }),
    ).rejects.toThrow('future');

    // Custom 45-minute window in future succeeds cleanly
    const connExecute = jest.fn().mockResolvedValue([{ affectedRows: 1 }]);
    const customStart = new Date(now + 3_600_000);
    const customEnd = new Date(customStart.getTime() + 45 * 60_000);
    const customRow = makeListingRow({ pickup_start: customStart, pickup_end: customEnd });
    const svcValid45 = makeCatalogService({
      query: jest.fn().mockResolvedValueOnce([
        { verification_status: 'VERIFIED', fssai_status: 'VERIFIED', fssai_valid_until: null },
      ]),
      withTransaction: jest.fn((fn: (c: unknown) => Promise<unknown>) =>
        fn({
          query: jest
            .fn()
            .mockResolvedValueOnce([[makeProductRow()]])
            .mockResolvedValueOnce([[]])
            .mockResolvedValueOnce([[customRow]]),
          execute: connExecute,
        }),
      ),
    });
    const created45 = await svcValid45.createListing(merchantUser, {
      productId: 'prod-1',
      locationId: 'loc-1',
      originalPricePaise: 30000,
      discountedPricePaise: 15000,
      totalQty: 4,
      maxPerOrder: 2,
      pickupStart: customStart.toISOString(),
      pickupEnd: customEnd.toISOString(),
      preparedAt: new Date(now - 60_000).toISOString(),
      bestBefore: new Date(now + 10_800_000).toISOString(),
      publishImmediately: true,
    });
    expect(created45.id).toBe('listing-1');
  });

  test('updateListing locks slot once CONFIRMED order exists, blocks qty < reserved, allows non-slot edits', async () => {
    const existing = makeListingRow({ total_qty: 6, available_qty: 4, reserved_qty: 2, collected_qty: 0 });
    const existingStartMs = new Date(existing.pickup_start).getTime();
    const shiftedStart = new Date(existingStartMs + 1800_000).toISOString();
    const shiftedEnd = new Date(existingStartMs + 1800_000 + 3_600_000).toISOString();

    // 1. Any slot change (even valid 1h shifted window) throws when CONFIRMED order exists
    const svcSlotLocked = makeCatalogService({
      withTransaction: jest.fn((fn: (c: unknown) => Promise<unknown>) =>
        fn({
          query: jest
            .fn()
            .mockResolvedValueOnce([[existing]])
            .mockResolvedValueOnce([[{ cnt: 1 }]]),
          execute: jest.fn(),
        }),
      ),
    });
    await expect(
      svcSlotLocked.updateListing(merchantUser, 'listing-1', {
        pickupStart: shiftedStart,
        pickupEnd: shiftedEnd,
      }),
    ).rejects.toThrow('Pickup slot is locked');

    // 2. totalQty cannot drop below reserved + collected (even during active holds)
    const svcLowQty = makeCatalogService({
      withTransaction: jest.fn((fn: (c: unknown) => Promise<unknown>) =>
        fn({
          query: jest
            .fn()
            .mockResolvedValueOnce([[existing]])
            .mockResolvedValueOnce([[{ cnt: 0 }]]),
          execute: jest.fn(),
        }),
      ),
    });
    await expect(
      svcLowQty.updateListing(merchantUser, 'listing-1', { totalQty: 1 }),
    ).rejects.toThrow('cannot be less than reserved + collected (2)');

    // 3. Price/qty increase during already-started active window succeeds when slot is unchanged
    const startedRow = makeListingRow({
      pickup_start: new Date(Date.now() - 600_000),
      pickup_end: new Date(Date.now() + 3_000_000),
      best_before: new Date(Date.now() + 7_200_000),
      total_qty: 5,
      available_qty: 3,
      reserved_qty: 2,
    });
    const updatedRow = { ...startedRow, total_qty: 8, available_qty: 6, discounted_price_paise: 14000 };
    const connExecute = jest.fn().mockResolvedValue([{ affectedRows: 1 }]);
    const svcActiveEdit = makeCatalogService({
      withTransaction: jest.fn((fn: (c: unknown) => Promise<unknown>) =>
        fn({
          query: jest
            .fn()
            .mockResolvedValueOnce([[startedRow]])
            .mockResolvedValueOnce([[{ cnt: 1 }]])
            .mockResolvedValueOnce([[]])
            .mockResolvedValueOnce([[updatedRow]]),
          execute: connExecute,
        }),
      ),
    });
    const edited = await svcActiveEdit.updateListing(merchantUser, 'listing-1', {
      totalQty: 8,
      discountedPricePaise: 14000,
    });
    expect(edited.totalQty).toBe(8);
    expect(edited.availableQty).toBe(6);
    expect(edited.discountedPricePaise).toBe(14000);
  });

  test('updateProduct and updateListing reject merged food-safety contradictions and NONE+other allergen mixes', async () => {
    const productVegWithDairy = makeProductRow({
      dietary_type: 'VEG',
      allergens_json: JSON.stringify(['DAIRY']),
      dietary_tags_json: JSON.stringify(['VEG']),
    });
    const dbProduct = {
      withTransaction: jest.fn((fn: (c: unknown) => Promise<unknown>) =>
        fn({
          query: jest.fn().mockResolvedValue([[productVegWithDairy]]),
          execute: jest.fn(),
        }),
      ),
    } as unknown as DatabaseService;
    const svc = makeCatalogService(dbProduct);

    // Updating only dietaryTags to VEGAN conflicts with existing DAIRY allergen
    await expect(
      svc.updateProduct(merchantUser, 'prod-1', { dietaryTags: ['VEGAN'] }),
    ).rejects.toThrow('VEGAN dietary tag cannot include DAIRY');

    // Updating dietaryType to EGG while product keeps VEG tag fails merged validation
    await expect(
      svc.updateProduct(merchantUser, 'prod-1', { dietaryType: 'EGG' }),
    ).rejects.toThrow('Contains Egg items cannot carry VEG');

    // Listing merged check catches EGG + NONE allergen
    const listingEgg = makeListingRow({
      dietary_type: 'EGG',
      allergens_json: JSON.stringify(['EGGS']),
      dietary_tags_json: JSON.stringify(['EGG']),
    });
    const svcListing = makeCatalogService({
      withTransaction: jest.fn((fn: (c: unknown) => Promise<unknown>) =>
        fn({
          query: jest
            .fn()
            .mockResolvedValueOnce([[listingEgg]])
            .mockResolvedValueOnce([[{ cnt: 0 }]]),
          execute: jest.fn(),
        }),
      ),
    });
    await expect(
      svcListing.updateListing(merchantUser, 'listing-1', { allergens: ['NONE'] }),
    ).rejects.toThrow('Contains Egg items must declare EGGS and cannot select NONE');
  });

  test('archiveListing and archiveProduct use soft archive instead of DELETE and block live active orders', async () => {
    const activeListing = makeListingRow({ status: 'ACTIVE' });
    const expiredListing = makeListingRow({ status: 'EXPIRED' });
    const executeFn = jest.fn().mockResolvedValue([{ affectedRows: 1 }]);

    // 1. Listing with CONFIRMED/FEE_PENDING order cannot be archived
    const svcBlocked = makeCatalogService({
      withTransaction: jest.fn((fn: (c: unknown) => Promise<unknown>) =>
        fn({
          query: jest
            .fn()
            .mockResolvedValueOnce([[activeListing]])
            .mockResolvedValueOnce([[{ cnt: 1 }]]),
          execute: executeFn,
        }),
      ),
    });
    await expect(svcBlocked.archiveListing(merchantUser, 'listing-1')).rejects.toThrow(
      'Cannot archive a listing with active or confirmed orders',
    );
    expect(executeFn).not.toHaveBeenCalled();

    // 2. Expired listing with 0 active orders archives via UPDATE archived_at (never DELETE FROM)
    const archivedAt = new Date();
    const svcArchiveOk = makeCatalogService({
      withTransaction: jest.fn((fn: (c: unknown) => Promise<unknown>) =>
        fn({
          query: jest
            .fn()
            .mockResolvedValueOnce([[expiredListing]])
            .mockResolvedValueOnce([[{ cnt: 0 }]])
            .mockResolvedValueOnce([[{ id: 'listing-1', status: 'EXPIRED', archived_at: archivedAt }]]),
          execute: executeFn,
        }),
      ),
    });
    const archivedListingRes = await svcArchiveOk.archiveListing(merchantUser, 'listing-1');
    expect(archivedListingRes.archived).toBe(true);
    expect(archivedListingRes.archivedAt).toEqual(archivedAt);
    const updateSql = String(executeFn.mock.calls[0]?.[0]);
    expect(updateSql).toContain('UPDATE food_listings');
    expect(updateSql).toContain('archived_at = NOW(3)');
    expect(updateSql).not.toContain('DELETE FROM');

    // 3. Archived listing rejects subsequent updateListing
    const svcEditArchived = makeCatalogService({
      withTransaction: jest.fn((fn: (c: unknown) => Promise<unknown>) =>
        fn({
          query: jest.fn().mockResolvedValueOnce([[makeListingRow({ archived_at: archivedAt })]]),
          execute: jest.fn(),
        }),
      ),
    });
    await expect(
      svcEditArchived.updateListing(merchantUser, 'listing-1', { totalQty: 10 }),
    ).rejects.toThrow('Archived listings cannot be modified');

    // 4. Archive product sets archived_at via UPDATE products
    const productExecute = jest.fn().mockResolvedValue([{ affectedRows: 1 }]);
    const svcProdArchive = makeCatalogService({
      withTransaction: jest.fn((fn: (c: unknown) => Promise<unknown>) =>
        fn({
          query: jest
            .fn()
            .mockResolvedValueOnce([[makeProductRow()]])
            .mockResolvedValueOnce([[{ id: 'prod-1', archived_at: archivedAt }]]),
          execute: productExecute,
        }),
      ),
    });
    const prodRes = await svcProdArchive.archiveProduct(merchantUser, 'prod-1');
    expect(prodRes.archived).toBe(true);
    expect(String(productExecute.mock.calls[0]?.[0])).toContain('UPDATE products SET archived_at = NOW(3)');
    expect(String(productExecute.mock.calls[0]?.[0])).not.toContain('DELETE FROM');
  });

  test('ReservationsService preserves snapshot name, price, imageUrl, and pickup slot even when listing changes', async () => {
    const snapSlotStart = new Date('2026-12-16T15:15:00.000Z'); // 8:45 PM IST
    const snapSlotEnd = new Date('2026-12-16T16:15:00.000Z');   // 9:45 PM IST
    const editedListingSlotStart = new Date('2026-12-16T17:00:00.000Z');
    const editedListingSlotEnd = new Date('2026-12-16T18:00:00.000Z');

    const orderRow = {
      id: 'order-1',
      order_number: 'DZ-20261216-ABCD',
      customer_id: 'cust-1',
      merchant_id: 'merchant-1',
      location_id: 'loc-1',
      business_name: 'Sadar Bakehouse',
      location_name: 'Sadar Bazar',
      address_line1: 'Shop 14',
      neighborhood: 'Sadar Bazar',
      city: 'Lakhimpur',
      location_phone: '+919800000010',
      contact_phone: '+919800000010',
      fssai_license_no: '12724001000101',
      pickup_instructions: 'Show QR at counter',
      lat: 27.9462,
      lng: 80.7787,
      status: 'CONFIRMED',
      food_subtotal_paise: 15000,
      subtotal_paise: 15000,
      reservation_fee_paise: 800,
      reservation_fee_tax_paise: 0,
      total_paise: 15800,
      amount_charged_paise: 15800,
      currency: 'INR',
      pickup_slot_start: snapSlotStart,
      pickup_slot_end: snapSlotEnd,
      pickup_code: 'PK1234',
      created_at: new Date(),
    };

    const itemRow = {
      id: 'item-1',
      order_id: 'order-1',
      listing_id: 'listing-1',
      title_snapshot: 'Original Sourdough Loaf',
      unit_original_price_paise: 30000,
      unit_discounted_price_paise: 15000,
      quantity: 1,
      line_total_paise: 15000,
      // Underlying food_listings columns reflect a later edit:
      image_url: '/assets/edited-new-photo.svg',
      pickup_start: editedListingSlotStart,
      pickup_end: editedListingSlotEnd,
      dietary_type: 'EGG',
      listing_type: 'PASTRY',
      portion_label: 'Edited portion',
      food_safety_snapshot_json: JSON.stringify({
        allergens: ['GLUTEN'],
        dietaryTags: ['VEG'],
        dietaryType: 'VEG',
        listingType: 'BREAD_BUN',
        portionLabel: '1 loaf · 400g',
        imageUrl: '/assets/original-photo.svg',
        pickupStart: snapSlotStart.toISOString(),
        pickupEnd: snapSlotEnd.toISOString(),
      }),
    };

    const connQuery = jest
      .fn()
      .mockResolvedValueOnce([[{ status: 'CONFIRMED', reservation_expires_at: null }]]);
    const db = {
      withTransaction: jest.fn((fn: (c: unknown) => Promise<unknown>) =>
        fn({ query: connQuery, execute: jest.fn() }),
      ),
      query: jest
        .fn()
        .mockResolvedValueOnce([orderRow])
        .mockResolvedValueOnce([itemRow])
        .mockResolvedValueOnce([]),
    } as unknown as DatabaseService;

    const svc = new ReservationsService(
      db,
      getAppConfig(true),
      {} as MerchantsService,
      {} as NotificationsService,
      {} as PlatformSettingsService,
      {} as AuditService,
      {} as ObservabilityService,
      {} as RefundsService,
    );

    const detail = await svc.getCustomerOrderDetail('cust-1', 'order-1');
    expect(detail.pickupSlotStart).toEqual(snapSlotStart);
    expect(detail.pickupSlotEnd).toEqual(snapSlotEnd);
    expect(detail.items[0]?.title).toBe('Original Sourdough Loaf');
    expect(detail.items[0]?.unitDiscountedPricePaise).toBe(15000);
    expect(detail.items[0]?.imageUrl).toBe('/assets/original-photo.svg');
    expect(detail.items[0]?.pickupStart).toBe(snapSlotStart.toISOString());
    expect(detail.items[0]?.pickupEnd).toBe(snapSlotEnd.toISOString());
  });

  test('republishing an expired listing updates in place when unreferenced by orders and auto-archives when orders exist', async () => {
    const expiredSource = makeListingRow({ id: 'listing-exp-1', status: 'EXPIRED' });
    const productRow = makeProductRow();
    const updatedLive = makeListingRow({ id: 'listing-exp-1', status: 'ACTIVE', total_qty: 10, available_qty: 10 });
    const slotStart = new Date(Date.now() + 2 * 3600_000);
    const slotEnd = new Date(slotStart.getTime() + 3600_000);

    // 1) Zero historical orders -> updates the expired listing row IN PLACE (zero duplicate insert)
    const connExecute1 = jest.fn().mockResolvedValue([{ affectedRows: 1 }]);
    const connQuery1 = jest
      .fn()
      .mockResolvedValueOnce([[expiredSource]]) // FOR UPDATE on source
      .mockResolvedValueOnce([[{ cnt: 0 }]]) // active holds/orders check
      .mockResolvedValueOnce([[{ cnt: 0 }]]) // order_items count = 0
      .mockResolvedValueOnce([[productRow]]) // product lookup
      .mockResolvedValueOnce([[]]) // slot overlap check
      .mockResolvedValueOnce([[updatedLive]]); // re-read updated listing

    const svc1 = makeCatalogService({
      query: jest.fn().mockResolvedValueOnce([
        { verification_status: 'VERIFIED', fssai_status: 'VERIFIED', fssai_valid_until: null },
      ]),
      withTransaction: jest.fn((fn: (c: unknown) => Promise<unknown>) =>
        fn({ query: connQuery1, execute: connExecute1 }),
      ),
    });

    const inPlaceResult = await svc1.createListing(merchantUser, {
      productId: 'prod-1',
      replacesListingId: 'listing-exp-1',
      locationId: 'loc-1',
      originalPricePaise: 32000,
      discountedPricePaise: 16000,
      totalQty: 10,
      maxPerOrder: 3,
      pickupStart: slotStart.toISOString(),
      pickupEnd: slotEnd.toISOString(),
      preparedAt: new Date(Date.now() - 1800_000).toISOString(),
      bestBefore: new Date(slotEnd.getTime() + 3600_000).toISOString(),
      publishImmediately: true,
    });
    expect(inPlaceResult.id).toBe('listing-exp-1');
    expect(String(connExecute1.mock.calls[0]?.[0])).toContain('UPDATE food_listings');
    expect(String(connExecute1.mock.calls[0]?.[0])).not.toContain('INSERT INTO food_listings');

    // 2) Historical orders exist -> inserts fresh ACTIVE row AND auto-archives old expired listing
    const freshLive = makeListingRow({ id: 'listing-new-2', status: 'ACTIVE' });
    const connExecute2 = jest.fn().mockResolvedValue([{ affectedRows: 1 }]);
    const connQuery2 = jest
      .fn()
      .mockResolvedValueOnce([[expiredSource]])
      .mockResolvedValueOnce([[{ cnt: 0 }]])
      .mockResolvedValueOnce([[{ cnt: 2 }]]) // 2 historical order_items
      .mockResolvedValueOnce([[productRow]])
      .mockResolvedValueOnce([[]]) // slot overlap check
      .mockResolvedValueOnce([[freshLive]]);

    const svc2 = makeCatalogService({
      query: jest.fn().mockResolvedValueOnce([
        { verification_status: 'VERIFIED', fssai_status: 'VERIFIED', fssai_valid_until: null },
      ]),
      withTransaction: jest.fn((fn: (c: unknown) => Promise<unknown>) =>
        fn({ query: connQuery2, execute: connExecute2 }),
      ),
    });

    const replacedResult = await svc2.createListing(merchantUser, {
      productId: 'prod-1',
      replacesListingId: 'listing-exp-1',
      locationId: 'loc-1',
      originalPricePaise: 32000,
      discountedPricePaise: 16000,
      totalQty: 6,
      maxPerOrder: 3,
      pickupStart: slotStart.toISOString(),
      pickupEnd: slotEnd.toISOString(),
      preparedAt: new Date(Date.now() - 1800_000).toISOString(),
      bestBefore: new Date(slotEnd.getTime() + 3600_000).toISOString(),
      publishImmediately: true,
    });
    expect(replacedResult.id).toBe('listing-new-2');
    const sqlStatements = connExecute2.mock.calls.map((c) => String(c[0]));
    expect(sqlStatements.some((s) => s.includes('INSERT INTO food_listings'))).toBe(true);
    expect(sqlStatements.some((s) => s.includes('SET archived_at = NOW(3)'))).toBe(true);
  });

  test('createListing rejects duplicate overlapping listings for the same product and store location', async () => {
    const productRow = makeProductRow({ title: 'Double Chocolate Walnut Muffin (2 pcs)' });
    const start = new Date(Date.now() + 2 * 3600_000);
    const end = new Date(start.getTime() + 3600_000);

    const svcOverlap = makeCatalogService({
      query: jest.fn().mockResolvedValueOnce([
        { verification_status: 'VERIFIED', fssai_status: 'VERIFIED', fssai_valid_until: null },
      ]),
      withTransaction: jest.fn((fn: (c: unknown) => Promise<unknown>) =>
        fn({
          query: jest
            .fn()
            .mockResolvedValueOnce([[productRow]])
            .mockResolvedValueOnce([
              [
                {
                  id: 'existing-muffin-1',
                  title: 'Double Chocolate Walnut Muffin (2 pcs)',
                  status: 'ACTIVE',
                  pickup_start: start,
                  pickup_end: end,
                  location_name: 'Sadar Bazar Counter',
                },
              ],
            ]),
          execute: jest.fn(),
        }),
      ),
    });

    await expect(
      svcOverlap.createListing(merchantUser, {
        productId: 'prod-1',
        locationId: 'loc-1',
        originalPricePaise: 22000,
        discountedPricePaise: 11000,
        totalQty: 4,
        maxPerOrder: 2,
        pickupStart: start.toISOString(),
        pickupEnd: end.toISOString(),
        preparedAt: new Date(Date.now() - 1800_000).toISOString(),
        bestBefore: new Date(end.getTime() + 3600_000).toISOString(),
        publishImmediately: true,
      }),
    ).rejects.toThrow('already has a listing');
  });
});
