import crypto from 'node:crypto';
import mysql, { RowDataPacket } from 'mysql2/promise';
import { hashPassword } from '../common/crypto';
import { AppConfig } from '../config/env';
import { pointWkt } from './database.service';

export const SEED_IDS = {
  adminUser: '00000000-0000-4000-8000-000000000001',
  customerUser: '00000000-0000-4000-8000-000000000002',
  customer2User: '00000000-0000-4000-8000-000000000003',

  bakeryOwnerUser: '00000000-0000-4000-8000-000000000010',
  bakeryStaffUser: '00000000-0000-4000-8000-000000000011',
  cafeOwnerUser: '00000000-0000-4000-8000-000000000012',
  kitchenOwnerUser: '00000000-0000-4000-8000-000000000013',
  pendingOwnerUser: '00000000-0000-4000-8000-000000000014',

  bakeryMerchant: '00000000-0000-4000-8000-000000000101',
  cafeMerchant: '00000000-0000-4000-8000-000000000102',
  kitchenMerchant: '00000000-0000-4000-8000-000000000103',
  pendingMerchant: '00000000-0000-4000-8000-000000000104',

  bakeryLocation: '00000000-0000-4000-8000-000000000201',
  bakeryLocationCivilLines: '00000000-0000-4000-8000-000000000202',
  cafeLocation: '00000000-0000-4000-8000-000000000203',
  kitchenLocation: '00000000-0000-4000-8000-000000000204',
  pendingLocation: '00000000-0000-4000-8000-000000000205',

  listingSourdough: '00000000-0000-4000-8000-000000000301',
  listingCroissantBox: '00000000-0000-4000-8000-000000000302',
  listingPastryBag: '00000000-0000-4000-8000-000000000303',
  listingColdBrewMeal: '00000000-0000-4000-8000-000000000304',
  listingThali: '00000000-0000-4000-8000-000000000305',
  listingProduceCrate: '00000000-0000-4000-8000-000000000306',
};

/**
 * Seeds clearly marked synthetic development fixtures for Lakhimpur, Uttar Pradesh.
 * Never executed in production.
 */
export async function runSeed(config: AppConfig): Promise<void> {
  if (config.NODE_ENV === 'production') {
    throw new Error('Development demo fixtures must NOT be seeded into production.');
  }

  const conn = await mysql.createConnection({
    host: config.DB_HOST,
    port: config.DB_PORT,
    user: config.DB_USER,
    password: config.DB_PASSWORD,
    database: config.DB_NAME,
    timezone: 'Z',
    allowPublicKeyRetrieval: true,
  });

  try {
    await conn.query("SET time_zone = '+00:00'");
    const [existing] = await conn.query<RowDataPacket[]>(
      'SELECT COUNT(*) AS cnt FROM users',
    );
    if (Number(existing[0]?.cnt ?? 0) > 0) {
      console.log('Database already seeded; skipping seed insert.');
      return;
    }

    await conn.beginTransaction();

    const adminHash = hashPassword('AdminPass123!');
    const customerHash = hashPassword('CustomerPass123!');
    const merchantHash = hashPassword('MerchantPass123!');

    const users: Array<[string, string, string, string, string, string]> = [
      [SEED_IDS.adminUser, 'admin@dezzlr.local', '+919800000001', adminHash, 'Aarav Admin', 'ADMIN'],
      [SEED_IDS.customerUser, 'customer@dezzlr.local', '+919800000002', customerHash, 'Diya Verma', 'CUSTOMER'],
      [SEED_IDS.customer2User, 'rahul@dezzlr.local', '+919800000003', customerHash, 'Rahul Mishra', 'CUSTOMER'],
      [SEED_IDS.bakeryOwnerUser, 'bakery@dezzlr.local', '+919800000010', merchantHash, 'Meera Gupta', 'MERCHANT_OWNER'],
      [SEED_IDS.bakeryStaffUser, 'staff@dezzlr.local', '+919800000011', merchantHash, 'Karthik Counter', 'MERCHANT_STAFF'],
      [SEED_IDS.cafeOwnerUser, 'cafe@dezzlr.local', '+919800000012', merchantHash, 'Rohan Srivastava', 'MERCHANT_OWNER'],
      [SEED_IDS.kitchenOwnerUser, 'kitchen@dezzlr.local', '+919800000013', merchantHash, 'Ananya Tiwari', 'MERCHANT_OWNER'],
      [SEED_IDS.pendingOwnerUser, 'pending@dezzlr.local', '+919800000014', merchantHash, 'Vikram Singh', 'MERCHANT_OWNER'],
    ];

    for (const [id, email, phone, passwordHash, fullName, role] of users) {
      await conn.execute(
        `INSERT INTO users (id, email, phone, verified_phone, phone_verified_at, password_hash, full_name, role, status, preferred_locale)
         VALUES (?, ?, ?, ?, NOW(3), ?, ?, ?, 'ACTIVE', 'en')`,
        [id, email, phone, phone, passwordHash, fullName, role],
      );
    }

    const now = new Date();
    const verifiedAt = new Date(now.getTime() - 7 * 86400_000);
    const fssaiValidUntil = '2028-12-31';

    await conn.execute(
      `INSERT INTO merchants
        (id, owner_user_id, business_name, legal_name, business_type, fssai_license_no, fssai_valid_until, fssai_status, gst_no, contact_phone, verification_status, verification_notes, verified_by_admin_id, verified_at, commission_bps, is_demo_fixture)
       VALUES
        (?, ?, '[DEMO] Sadar Artisan Bakehouse', 'Demo Bakehouse Lakhimpur', 'BAKERY', '12724000000001', ?, 'VERIFIED', NULL, '+919800000010', 'VERIFIED', 'Demo fixture FSSAI verified', ?, ?, 0, 1),
        (?, ?, '[DEMO] Civil Lines Brew & Bites', 'Demo Cafe Lakhimpur', 'CAFE', '12724000000002', ?, 'VERIFIED', NULL, '+919800000012', 'VERIFIED', 'Demo fixture FSSAI verified', ?, ?, 0, 1),
        (?, ?, '[DEMO] Station Road Homestyle Kitchen', 'Demo Kitchen Lakhimpur', 'RESTAURANT', '12724000000003', ?, 'VERIFIED', NULL, '+919800000013', 'VERIFIED', 'Demo fixture FSSAI verified', ?, ?, 0, 1),
        (?, ?, '[DEMO] Gola Road Fresh Basket', 'Demo Grocer Lakhimpur', 'GROCERY', '12724000000004', ?, 'PENDING', NULL, '+919800000014', 'PENDING', 'Awaiting FSSAI document review', NULL, NULL, 0, 1)`,
      [
        SEED_IDS.bakeryMerchant, SEED_IDS.bakeryOwnerUser, fssaiValidUntil, SEED_IDS.adminUser, verifiedAt,
        SEED_IDS.cafeMerchant, SEED_IDS.cafeOwnerUser, fssaiValidUntil, SEED_IDS.adminUser, verifiedAt,
        SEED_IDS.kitchenMerchant, SEED_IDS.kitchenOwnerUser, fssaiValidUntil, SEED_IDS.adminUser, verifiedAt,
        SEED_IDS.pendingMerchant, SEED_IDS.pendingOwnerUser, fssaiValidUntil,
      ],
    );

    await conn.execute(
      `INSERT INTO merchant_documents
        (id, merchant_id, doc_type, document_number, file_name, storage_key, mime_type, file_size_bytes, file_url, status, reviewed_by_admin_id, reviewed_at, notes)
       VALUES
        (?, ?, 'FSSAI_LICENSE', '12724000000001', 'demo-bakehouse-fssai.pdf', NULL, 'application/pdf', NULL, NULL, 'APPROVED', ?, ?, 'Demo fixture approved'),
        (?, ?, 'FSSAI_LICENSE', '12724000000002', 'demo-cafe-fssai.pdf', NULL, 'application/pdf', NULL, NULL, 'APPROVED', ?, ?, 'Demo fixture approved'),
        (?, ?, 'FSSAI_LICENSE', '12724000000003', 'demo-kitchen-fssai.pdf', NULL, 'application/pdf', NULL, NULL, 'APPROVED', ?, ?, 'Demo fixture approved'),
        (?, ?, 'FSSAI_LICENSE', '12724000000004', 'demo-grocer-fssai.pdf', NULL, 'application/pdf', NULL, NULL, 'PENDING', NULL, NULL, NULL)`,
      [
        crypto.randomUUID(), SEED_IDS.bakeryMerchant, SEED_IDS.adminUser, verifiedAt,
        crypto.randomUUID(), SEED_IDS.cafeMerchant, SEED_IDS.adminUser, verifiedAt,
        crypto.randomUUID(), SEED_IDS.kitchenMerchant, SEED_IDS.adminUser, verifiedAt,
        crypto.randomUUID(), SEED_IDS.pendingMerchant,
      ],
    );

    // Lakhimpur, Uttar Pradesh demo pickup locations
    const locations = [
      [SEED_IDS.bakeryLocation, SEED_IDS.bakeryMerchant, 'Sadar Bazar Counter', 'Shop 14, Sadar Bazar Main Market', 'Sadar Bazar', 'Lakhimpur', '262701', 27.9462, 80.7787, pointWkt(80.7787, 27.9462), '+919800000010', 'Show QR at bakery counter; pay food price via UPI/cash', 4.85, 42],
      [SEED_IDS.bakeryLocationCivilLines, SEED_IDS.bakeryMerchant, 'Civil Lines Outlet', 'Near Collectorate Gate, Civil Lines', 'Civil Lines', 'Lakhimpur', '262701', 27.9518, 80.7731, pointWkt(80.7731, 27.9518), '+919800000010', 'Ask cashier at main billing counter', 4.70, 28],
      [SEED_IDS.cafeLocation, SEED_IDS.cafeMerchant, 'Station Road Cafe', '22, Station Road Opp. Railway Crossing', 'Station Road', 'Lakhimpur', '262701', 27.9421, 80.7854, pointWkt(80.7854, 27.9421), '+919800000012', 'Pickup at espresso counter; UPI QR accepted', 4.60, 19],
      [SEED_IDS.kitchenLocation, SEED_IDS.kitchenMerchant, 'LRP Chauraha Kitchen', 'Plot 8, Near LRP Chauraha', 'LRP Chauraha', 'Lakhimpur', '262701', 27.9345, 80.7892, pointWkt(80.7892, 27.9345), '+919800000013', 'Show QR at pickup window B', 4.90, 51],
      [SEED_IDS.pendingLocation, SEED_IDS.pendingMerchant, 'Gola Road Store', '9, Gola Road Mandi Stretch', 'Gola Road', 'Lakhimpur', '262701', 27.9574, 80.7689, pointWkt(80.7689, 27.9574), '+919800000014', 'Chilled produce counter', 0.0, 0],
    ];

    for (const loc of locations) {
      await conn.execute(
        `INSERT INTO merchant_locations
          (id, merchant_id, name, address_line1, neighborhood, city, postal_code, lat, lng, location, phone, pickup_instructions, is_active, avg_rating, review_count)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ST_GeomFromText(?, 4326, 'axis-order=long-lat'), ?, ?, 1, ?, ?)`,
        loc,
      );
    }

    await conn.execute(
      `INSERT INTO merchant_staff (id, merchant_id, location_id, user_id, staff_role, is_active)
       VALUES
        (?, ?, NULL, ?, 'MANAGER', 1),
        (?, ?, ?, ?, 'COUNTER_STAFF', 1)`,
      [
        crypto.randomUUID(), SEED_IDS.bakeryMerchant, SEED_IDS.bakeryOwnerUser,
        crypto.randomUUID(), SEED_IDS.bakeryMerchant, SEED_IDS.bakeryLocation, SEED_IDS.bakeryStaffUser,
      ],
    );

    const pickupStart = new Date(now.getTime() - 15 * 60_000);
    const pickupEnd = new Date(now.getTime() + 6 * 3600_000);
    const preparedAt = new Date(now.getTime() - 2 * 3600_000);
    const bestBefore = new Date(now.getTime() + 18 * 3600_000);

    const listings = [
      [
        SEED_IDS.listingSourdough,
        SEED_IDS.bakeryMerchant,
        SEED_IDS.bakeryLocation,
        'Fresh Whole-Wheat Loaf & Garlic Buns',
        'Oven-fresh evening batch of whole-wheat bread loaf and 2 herb garlic buns.',
        'BAKERY',
        'ITEM',
        '/assets/food-bakery.svg',
        26000,
        15000, // ₹150 -> ₹8 reservation fee
        12,
        10,
        0,
        2,
        4,
        pickupStart,
        pickupEnd,
        preparedAt,
        bestBefore,
        JSON.stringify(['GLUTEN', 'DAIRY']),
        JSON.stringify(['VEG']),
        'Store in breathable paper bag; warm 3 mins before serving.',
        'Pay ₹150 via UPI or cash directly at Sadar Bazar counter.',
        'BATCH-LMP-BK-01',
      ],
      [
        SEED_IDS.listingCroissantBox,
        SEED_IDS.bakeryMerchant,
        SEED_IDS.bakeryLocation,
        'Butter Patties & Cream Roll Box (4 pcs)',
        'Crispy flaky baked patties and fresh vanilla cream rolls from afternoon batch.',
        'BAKERY',
        'ITEM',
        '/assets/food-bakery.svg',
        34000,
        18000,
        8,
        8,
        0,
        0,
        3,
        pickupStart,
        pickupEnd,
        preparedAt,
        bestBefore,
        JSON.stringify(['GLUTEN', 'DAIRY']),
        JSON.stringify(['VEG']),
        'Keep in cool dry container; consume same evening.',
        'Show QR code at Sadar Bazar pastry counter.',
        'BATCH-LMP-BK-02',
      ],
      [
        SEED_IDS.listingPastryBag,
        SEED_IDS.bakeryMerchant,
        SEED_IDS.bakeryLocationCivilLines,
        'Evening Cake & Muffin Surplus Box (4 pcs)',
        'Assorted fresh sponge slices, choco-chip muffins, and tea cakes.',
        'DESSERTS',
        'SURPRISE_BAG',
        '/assets/food-desserts.svg',
        42000,
        20000, // ₹200 -> ₹10 reservation fee
        6,
        6,
        0,
        0,
        2,
        pickupStart,
        pickupEnd,
        preparedAt,
        bestBefore,
        JSON.stringify(['GLUTEN', 'DAIRY', 'EGGS']),
        JSON.stringify(['VEG']),
        'Consume within 12 hours or refrigerate airtight.',
        'Ask cashier at Civil Lines main desk.',
        'BATCH-LMP-DS-01',
      ],
      [
        SEED_IDS.listingColdBrewMeal,
        SEED_IDS.cafeMerchant,
        SEED_IDS.cafeLocation,
        'Grilled Paneer Panini + Iced Coffee Combo',
        'Freshly grilled spiced paneer panini sandwich paired with chilled house coffee.',
        'CAFE',
        'ITEM',
        '/assets/food-cafe.svg',
        32000,
        16000,
        10,
        10,
        0,
        0,
        3,
        pickupStart,
        pickupEnd,
        preparedAt,
        bestBefore,
        JSON.stringify(['GLUTEN', 'DAIRY']),
        JSON.stringify(['VEG']),
        'Refrigerate coffee if not consumed immediately; enjoy panini warm.',
        'Pickup at Station Road espresso counter.',
        'BATCH-LMP-CF-01',
      ],
      [
        SEED_IDS.listingThali,
        SEED_IDS.kitchenMerchant,
        SEED_IDS.kitchenLocation,
        'Homestyle North Indian Veg Thali Box',
        'Dal tadka, seasonal paneer sabzi, jeera rice, 4 tawa rotis, and boondi raita packed hot.',
        'MEALS',
        'ITEM',
        '/assets/food-meals.svg',
        24000,
        12000,
        15,
        15,
        0,
        0,
        4,
        pickupStart,
        pickupEnd,
        preparedAt,
        bestBefore,
        JSON.stringify(['DAIRY', 'GLUTEN']),
        JSON.stringify(['VEG']),
        'Consume within 3 hours or refrigerate and reheat above 75°C.',
        'Show QR at LRP Chauraha kitchen window B.',
        'BATCH-LMP-ML-01',
      ],
      [
        SEED_IDS.listingProduceCrate,
        SEED_IDS.kitchenMerchant,
        SEED_IDS.kitchenLocation,
        'Fresh Chopped Salad & Greens Pack (500g)',
        'Excess kitchen prep of crisp cucumber, lettuce, tomatoes, and coriander.',
        'GROCERIES',
        'ITEM',
        '/assets/food-groceries.svg',
        16000,
        8000, // ₹80 -> ₹5 min reservation fee
        8,
        8,
        0,
        0,
        3,
        pickupStart,
        pickupEnd,
        preparedAt,
        bestBefore,
        JSON.stringify(['NONE']),
        JSON.stringify(['VEG', 'VEGAN', 'GLUTEN_FREE', 'DAIRY_FREE']),
        'Keep refrigerated at 2-4°C; rinse before use.',
        'Show QR at LRP Chauraha kitchen window B.',
        'BATCH-LMP-GR-01',
      ],
    ];

    for (const l of listings) {
      await conn.execute(
        `INSERT INTO food_listings
          (id, merchant_id, location_id, title, description, category, listing_type, image_url,
           original_price_paise, discounted_price_paise, total_qty, available_qty, reserved_qty, collected_qty,
           max_per_order, pickup_start, pickup_end, prepared_at, best_before,
           allergens_json, dietary_tags_json, storage_instructions, collection_instructions, batch_code, status, is_demo_fixture)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', 1)`,
        l,
      );
    }

    // Historical collected reservation with separated Dezzlr fee vs offline merchant food payment
    const sampleOrderId = '00000000-0000-4000-8000-000000000901';
    const sampleCollectedAt = new Date(now.getTime() - 2 * 86400_000);
    await conn.execute(
      `INSERT INTO orders
        (id, order_number, customer_id, merchant_id, location_id,
         status, reservation_fee_payment_status, merchant_payment_status,
         merchant_confirmed_amount_paise, merchant_confirmed_payment_method, merchant_payment_confirmed_at, merchant_payment_confirmed_by, food_handed_over_at,
         dezzlr_receipt_number,
         subtotal_paise, food_subtotal_paise, reservation_fee_paise, reservation_fee_tax_paise, platform_fee_paise, merchant_payout_paise, total_paise,
         reservation_expires_at, confirmed_at, collected_at, collected_by_user_id, pickup_code)
       VALUES (?, 'DZ-20261202-DEMO', ?, ?, ?, 'COLLECTED', 'PAID', 'CONFIRMED_BY_MERCHANT', 30000, 'UPI', ?, ?, ?, 'DZ-FEE-20261202-DEMO', 30000, 30000, 1500, 0, 1500, 0, 1500, ?, ?, ?, ?, 'DEMO99')`,
      [
        sampleOrderId,
        SEED_IDS.customer2User,
        SEED_IDS.bakeryMerchant,
        SEED_IDS.bakeryLocation,
        sampleCollectedAt,
        SEED_IDS.bakeryStaffUser,
        sampleCollectedAt,
        sampleCollectedAt,
        sampleCollectedAt,
        sampleCollectedAt,
        SEED_IDS.bakeryStaffUser,
      ],
    );

    await conn.execute(
      `INSERT INTO order_items
        (id, order_id, listing_id, title_snapshot, unit_original_price_paise, unit_discounted_price_paise, quantity, line_total_paise, food_safety_snapshot_json)
       VALUES (?, ?, ?, 'Fresh Whole-Wheat Loaf & Garlic Buns', 26000, 15000, 2, 30000, ?)`,
      [
        crypto.randomUUID(),
        sampleOrderId,
        SEED_IDS.listingSourdough,
        JSON.stringify({ allergens: ['GLUTEN', 'DAIRY'], dietaryTags: ['VEG'], batchCode: 'BATCH-LMP-BK-01' }),
      ],
    );

    await conn.execute(
      `INSERT INTO reviews (id, order_id, customer_id, merchant_id, location_id, rating, comment)
       VALUES (?, ?, ?, ?, ?, 5, 'Paid ₹15 reservation fee online and ₹300 by UPI at the Sadar Bazar counter. Bread was warm!')`,
      [
        crypto.randomUUID(),
        sampleOrderId,
        SEED_IDS.customer2User,
        SEED_IDS.bakeryMerchant,
        SEED_IDS.bakeryLocation,
      ],
    );

    await conn.execute(
      `INSERT INTO audit_logs (id, actor_user_id, actor_role, action, entity_type, entity_id, after_json, request_id)
       VALUES
        (?, ?, 'ADMIN', 'MERCHANT_VERIFICATION_VERIFIED', 'merchant', ?, ?, 'seed-init'),
        (?, ?, 'MERCHANT_OWNER', 'LISTING_CREATED', 'food_listing', ?, ?, 'seed-init')`,
      [
        crypto.randomUUID(),
        SEED_IDS.adminUser,
        SEED_IDS.bakeryMerchant,
        JSON.stringify({ verificationStatus: 'VERIFIED', city: 'Lakhimpur', isDemoFixture: true }),
        crypto.randomUUID(),
        SEED_IDS.bakeryOwnerUser,
        SEED_IDS.listingSourdough,
        JSON.stringify({ title: 'Fresh Whole-Wheat Loaf & Garlic Buns', status: 'ACTIVE', totalQty: 12 }),
      ],
    );

    await conn.commit();
    console.log('Lakhimpur development fixture seed inserted successfully.');
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    await conn.end();
  }
}
