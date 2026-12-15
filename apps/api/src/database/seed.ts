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
  listingEgglessCake: '00000000-0000-4000-8000-000000000307',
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
      const referralCode = `DZ${id.slice(-6).toUpperCase()}`;
      await conn.execute(
        `INSERT INTO users (id, email, email_verified_at, phone, verified_phone, phone_verified_at, password_hash, full_name, role, status, preferred_locale, diet_preference, preferred_city, preferred_locality_id, notifications_enabled, referral_code)
         VALUES (?, ?, NOW(3), ?, ?, NOW(3), ?, ?, ?, 'ACTIVE', 'en', 'ALL', 'Lakhimpur', 'lakhimpur-sadar', 1, ?)`,
        [id, email, phone, phone, passwordHash, fullName, role, referralCode],
      );
    }

    const now = new Date();
    const verifiedAt = new Date(now.getTime() - 7 * 86400_000);
    const fssaiValidUntil = '2028-12-31';

    await conn.execute(
      `INSERT INTO merchants
        (id, owner_user_id, business_name, legal_name, business_type, public_description, cover_image_url, opening_hours_text, public_contact_phone, fssai_license_no, fssai_valid_until, fssai_status, gst_no, contact_phone, verification_status, verification_notes, verified_by_admin_id, verified_at, commission_bps, is_demo_fixture)
       VALUES
        (?, ?, 'Sadar Artisan Bakehouse', 'Sadar Artisan Bakehouse', 'BAKERY', 'Neighbourhood bakery crafting sourdough loaves, eggless cream cakes, and fresh pastries daily.', '/assets/food-bakery.svg', 'Daily evening pickup · 5:00 pm – 10:00 pm IST', '+919800000010', '12724000000001', ?, 'VERIFIED', NULL, '+919800000010', 'VERIFIED', 'FSSAI license verified', ?, ?, 0, 1),
        (?, ?, 'Civil Lines Brew & Bites', 'Civil Lines Brew & Bites', 'CAFE', 'Specialty brew counter serving grilled paninis, cold coffee, and evening cafe combos.', '/assets/food-cafe.svg', 'Daily evening pickup · 5:00 pm – 10:00 pm IST', '+919800000012', '12724000000002', ?, 'VERIFIED', NULL, '+919800000012', 'VERIFIED', 'FSSAI license verified', ?, ?, 0, 1),
        (?, ?, 'Station Road Homestyle Kitchen', 'Station Road Homestyle Kitchen', 'RESTAURANT', 'Warm North Indian thalis and fresh seasonal produce packs cooked cleanly each day.', '/assets/food-meals.svg', 'Daily evening pickup · 5:00 pm – 10:00 pm IST', '+919800000013', '12724000000003', ?, 'VERIFIED', NULL, '+919800000013', 'VERIFIED', 'FSSAI license verified', ?, ?, 0, 1),
        (?, ?, 'Gola Road Fresh Basket', 'Gola Road Fresh Basket', 'GROCERY', 'Chilled fresh vegetables, fruits, and daily essentials.', '/assets/food-groceries.svg', 'Daily evening pickup · 5:00 pm – 9:30 pm IST', '+919800000014', '12724000000004', ?, 'PENDING', NULL, '+919800000014', 'PENDING', 'Awaiting FSSAI document review', NULL, NULL, 0, 1)`,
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
        (?, ?, 'FSSAI_LICENSE', '12724000000001', 'bakehouse-fssai.pdf', NULL, 'application/pdf', NULL, NULL, 'APPROVED', ?, ?, 'FSSAI license approved'),
        (?, ?, 'FSSAI_LICENSE', '12724000000002', 'cafe-fssai.pdf', NULL, 'application/pdf', NULL, NULL, 'APPROVED', ?, ?, 'FSSAI license approved'),
        (?, ?, 'FSSAI_LICENSE', '12724000000003', 'kitchen-fssai.pdf', NULL, 'application/pdf', NULL, NULL, 'APPROVED', ?, ?, 'FSSAI license approved'),
        (?, ?, 'FSSAI_LICENSE', '12724000000004', 'grocer-fssai.pdf', NULL, 'application/pdf', NULL, NULL, 'PENDING', NULL, NULL, NULL)`,
      [
        crypto.randomUUID(), SEED_IDS.bakeryMerchant, SEED_IDS.adminUser, verifiedAt,
        crypto.randomUUID(), SEED_IDS.cafeMerchant, SEED_IDS.adminUser, verifiedAt,
        crypto.randomUUID(), SEED_IDS.kitchenMerchant, SEED_IDS.adminUser, verifiedAt,
        crypto.randomUUID(), SEED_IDS.pendingMerchant,
      ],
    );

    // Lakhimpur, Uttar Pradesh pickup locations
    const locations = [
      [SEED_IDS.bakeryLocation, SEED_IDS.bakeryMerchant, 'Sadar Bazar Counter', 'Shop 14, Sadar Bazar Main Market', 'Sadar Bazar', 'Lakhimpur', '262701', 27.9462, 80.7787, pointWkt(80.7787, 27.9462), '+919800000010', 'Show QR code at bakery counter to collect your prepaid order', 4.85, 42],
      [SEED_IDS.bakeryLocationCivilLines, SEED_IDS.bakeryMerchant, 'Civil Lines Outlet', 'Near Collectorate Gate, Civil Lines', 'Civil Lines', 'Lakhimpur', '262701', 27.9518, 80.7731, pointWkt(80.7731, 27.9518), '+919800000010', 'Ask cashier at main billing counter', 4.70, 28],
      [SEED_IDS.cafeLocation, SEED_IDS.cafeMerchant, 'Station Road Cafe', '22, Station Road Opp. Railway Crossing', 'Station Road', 'Lakhimpur', '262701', 27.9421, 80.7854, pointWkt(80.7854, 27.9421), '+919800000012', 'Pickup at espresso counter with your order QR', 4.60, 19],
      [SEED_IDS.kitchenLocation, SEED_IDS.kitchenMerchant, 'LRP Chauraha Kitchen', 'Plot 8, Near LRP Chauraha', 'LRP Chauraha', 'Lakhimpur', '262701', 27.9345, 80.7892, pointWkt(80.7892, 27.9345), '+919800000013', 'Show QR at pickup window B', 4.90, 51],
      [SEED_IDS.pendingLocation, SEED_IDS.pendingMerchant, 'Gola Road Store', '9, Gola Road Mandi Stretch', 'Gola Road', 'Lakhimpur', '262701', 27.9574, 80.7689, pointWkt(80.7689, 27.9574), '+919800000014', 'Chilled produce counter', 0.0, 0],
    ];

    const defaultSlotsJson = JSON.stringify(['17:00', '18:00', '19:00', '20:00', '20:45', '21:00']);
    for (const loc of locations) {
      await conn.execute(
        `INSERT INTO merchant_locations
          (id, merchant_id, name, address_line1, neighborhood, city, postal_code, lat, lng, location, phone, pickup_instructions, pickup_slots_json, is_active, avg_rating, review_count)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ST_GeomFromText(?, 4326, 'axis-order=long-lat'), ?, ?, ?, 1, ?, ?)`,
        [...loc.slice(0, 12), defaultSlotsJson, ...loc.slice(12)],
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

    const pickupStart = new Date(now.getTime() + 10 * 60_000);
    const pickupEnd = new Date(pickupStart.getTime() + 3_600_000);
    const preparedAt = new Date(now.getTime() - 2 * 3600_000);
    const bestBefore = new Date(now.getTime() + 18 * 3600_000);

    const listings: Array<Array<string | number | Date | null>> = [
      [
        SEED_IDS.listingSourdough,
        SEED_IDS.bakeryMerchant,
        SEED_IDS.bakeryLocation,
        'Fresh Whole-Wheat Loaf & Garlic Buns',
        'Oven-fresh evening batch: 1 whole-wheat bread loaf and 2 herb garlic buns.',
        'BAKERY',
        'BREAD_BUN',
        '/assets/food-bakery.svg',
        26000,
        15000, // ₹150 food + ₹8 fee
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
        'VEG',
        'Store in breathable paper bag; warm 3 mins before serving.',
        'Show QR code at Sadar Bazar counter.',
        'BATCH-LMP-BK-01',
        '1 loaf + 2 buns (~550g)',
      ],
      [
        SEED_IDS.listingCroissantBox,
        SEED_IDS.bakeryMerchant,
        SEED_IDS.bakeryLocation,
        'Butter Patties & Vanilla Cream Rolls (4 pcs)',
        '2 flaky baked paneer patties and 2 fresh vanilla cream rolls from afternoon batch.',
        'BAKERY',
        'SAVOURY_SNACK',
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
        'VEG',
        'Keep in cool dry container; consume same evening.',
        'Show QR code at Sadar Bazar pastry counter.',
        'BATCH-LMP-BK-02',
        'Box of 4 pcs (~320g)',
      ],
      [
        SEED_IDS.listingPastryBag,
        SEED_IDS.bakeryMerchant,
        SEED_IDS.bakeryLocationCivilLines,
        'Belgian Chocolate Truffle Pastry (2 pcs)',
        'Two rich dark chocolate sponge & ganache truffle pastry slices baked with fresh farm eggs.',
        'DESSERTS',
        'PASTRY',
        '/assets/food-desserts.svg',
        42000,
        19900,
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
        JSON.stringify(['EGG']),
        'EGG',
        'Keep refrigerated at 4°C; best consumed within 12 hours.',
        'Show pickup QR at Civil Lines dessert counter.',
        'BATCH-LMP-DS-01',
        '2 pastry slices (~240g)',
      ],
      [
        SEED_IDS.listingEgglessCake,
        SEED_IDS.bakeryMerchant,
        SEED_IDS.bakeryLocationCivilLines,
        'Eggless Pineapple Fresh Cream Cake (500g)',
        'Whole 500g pure eggless vanilla sponge layered with pineapple compote and whipped cream.',
        'DESSERTS',
        'CAKE',
        '/assets/food-desserts.svg',
        55000,
        27500,
        4,
        4,
        0,
        0,
        2,
        pickupStart,
        pickupEnd,
        preparedAt,
        bestBefore,
        JSON.stringify(['GLUTEN', 'DAIRY']),
        JSON.stringify(['VEG']),
        'VEG',
        'Refrigerate immediately at 2–5°C; consume within 24 hours.',
        'Show pickup QR at Civil Lines main cake counter.',
        'BATCH-LMP-DS-02',
        'Whole cake · 500g',
      ],
      [
        SEED_IDS.listingColdBrewMeal,
        SEED_IDS.cafeMerchant,
        SEED_IDS.cafeLocation,
        'Smoked Chicken Herb Panini + Iced Coffee',
        'Freshly grilled herb-roasted chicken & cheese panini paired with chilled house coffee.',
        'CAFE',
        'CAFE_COMBO',
        '/assets/food-cafe.svg',
        36000,
        17900,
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
        JSON.stringify(['NON_VEG']),
        'NON_VEG',
        'Refrigerate coffee if not consumed immediately; enjoy panini warm.',
        'Pickup at Station Road espresso counter.',
        'BATCH-LMP-CF-01',
        '1 panini + 300ml coffee',
      ],
      [
        SEED_IDS.listingThali,
        SEED_IDS.kitchenMerchant,
        SEED_IDS.kitchenLocation,
        'Homestyle North Indian Veg Thali Box',
        'Dal tadka, seasonal paneer sabzi, jeera rice, 4 tawa rotis, and boondi raita packed hot.',
        'MEALS',
        'MEAL',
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
        'VEG',
        'Consume within 3 hours or refrigerate and reheat above 75°C.',
        'Show QR at LRP Chauraha kitchen window B.',
        'BATCH-LMP-ML-01',
        '1 full meal thali (~650g)',
      ],
      [
        SEED_IDS.listingProduceCrate,
        SEED_IDS.kitchenMerchant,
        SEED_IDS.kitchenLocation,
        'Fresh Chopped Salad & Greens Pack (500g)',
        'Crisp cucumber, lettuce, tomatoes, and coriander prepped fresh today.',
        'GROCERIES',
        'GROCERY_PACK',
        '/assets/food-groceries.svg',
        16000,
        8000, // ₹80 -> ₹5 min fee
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
        'VEG',
        'Keep refrigerated at 2-4°C; rinse before use.',
        'Show QR at LRP Chauraha kitchen window B.',
        'BATCH-LMP-GR-01',
        '500g chilled pack',
      ],
    ];

    for (let idx = 0; idx < listings.length; idx++) {
      const l = listings[idx]!;
      const productId = `00000000-0000-4000-8000-00000000040${idx + 1}`;
      await conn.execute(
        `INSERT INTO products
          (id, merchant_id, title, description, category, listing_type, dietary_type,
           portion_label, image_url, allergens_json, dietary_tags_json,
           storage_instructions, collection_instructions, is_demo_fixture)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
        [
          productId,
          l[1] ?? null, // merchant_id
          l[3] ?? null, // title
          l[4] ?? null, // description
          l[5] ?? null, // category
          l[6] ?? null, // listing_type
          l[21] ?? null, // dietary_type
          l[25] ?? null, // portion_label
          l[7] ?? null, // image_url
          l[19] ?? null, // allergens_json
          l[20] ?? null, // dietary_tags_json
          l[22] ?? null, // storage_instructions
          l[23] ?? null, // collection_instructions
        ],
      );
      await conn.execute(
        `INSERT INTO food_listings
          (id, merchant_id, product_id, location_id, title, description, category, listing_type, image_url,
           original_price_paise, discounted_price_paise, total_qty, available_qty, reserved_qty, collected_qty,
           max_per_order, pickup_start, pickup_end, prepared_at, best_before,
           allergens_json, dietary_tags_json, dietary_type, storage_instructions, collection_instructions, batch_code, portion_label, status, is_demo_fixture)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', 1)`,
        [l[0] ?? null, l[1] ?? null, productId, ...l.slice(2)],
      );
    }

    await conn.execute(
      `INSERT INTO user_favorites (id, user_id, location_id)
       VALUES (?, ?, ?), (?, ?, ?)`,
      [
        crypto.randomUUID(),
        SEED_IDS.customerUser,
        SEED_IDS.bakeryLocation,
        crypto.randomUUID(),
        SEED_IDS.customerUser,
        SEED_IDS.bakeryLocationCivilLines,
      ],
    );

    // Historical collected prepay reservations for order history & payout reconciliation
    const sampleOrderId = '00000000-0000-4000-8000-000000000901';
    const sampleOrder2Id = '00000000-0000-4000-8000-000000000902';
    const sampleCollectedAt = new Date(now.getTime() - 2 * 86400_000);
    const sampleEligibleAt = new Date(sampleCollectedAt.getTime() + 24 * 3600_000);
    const sampleSlotStart = new Date(sampleCollectedAt.getTime() - 3600_000);
    const sampleSlotEnd = new Date(sampleCollectedAt.getTime() + 3600_000);
    await conn.execute(
      `INSERT INTO orders
        (id, order_number, customer_id, merchant_id, location_id,
         status, reservation_fee_payment_status, merchant_payment_status,
         food_handed_over_at, settlement_outcome, dezzlr_receipt_number,
         subtotal_paise, food_subtotal_paise, reservation_fee_paise, reservation_fee_tax_paise, platform_fee_paise, merchant_payout_paise, total_paise, amount_charged_paise,
         reservation_expires_at, pickup_slot_start, pickup_slot_end, confirmed_at, collected_at, collected_by_user_id, pickup_code)
       VALUES
        (?, 'DZ-20261202-01', ?, ?, ?, 'COLLECTED', 'PAID', 'UNPAID', ?, 'COLLECTED', 'DZ-FEE-20261202-01', 30000, 30000, 1500, 0, 1500, 30000, 31500, 31500, ?, ?, ?, ?, ?, ?, 'PK2601'),
        (?, 'DZ-20261209-DIYA', ?, ?, ?, 'COLLECTED', 'PAID', 'UNPAID', ?, 'COLLECTED', 'DZ-FEE-20261209-DIYA', 15000, 15000, 800, 0, 800, 15000, 15800, 15800, ?, ?, ?, ?, ?, ?, 'DIYA01')`,
      [
        sampleOrderId,
        SEED_IDS.customer2User,
        SEED_IDS.bakeryMerchant,
        SEED_IDS.bakeryLocation,
        sampleCollectedAt,
        sampleCollectedAt,
        sampleSlotStart,
        sampleSlotEnd,
        sampleCollectedAt,
        sampleCollectedAt,
        SEED_IDS.bakeryStaffUser,

        sampleOrder2Id,
        SEED_IDS.customerUser,
        SEED_IDS.bakeryMerchant,
        SEED_IDS.bakeryLocation,
        sampleCollectedAt,
        sampleCollectedAt,
        sampleSlotStart,
        sampleSlotEnd,
        sampleCollectedAt,
        sampleCollectedAt,
        SEED_IDS.bakeryStaffUser,
      ],
    );

    await conn.execute(
      `INSERT INTO payment_attempts
        (id, order_id, provider, idempotency_key, gateway_order_id, gateway_payment_id, amount_paise, currency, status)
       VALUES
        (?, ?, 'SIMULATED_RAZORPAY', 'seed-idem-0901', 'seed-gw-order-0901', 'seed-gw-pay-0901', 31500, 'INR', 'CAPTURED'),
        (?, ?, 'SIMULATED_RAZORPAY', 'seed-idem-0902', 'seed-gw-order-0902', 'seed-gw-pay-0902', 15800, 'INR', 'CAPTURED')`,
      [
        crypto.randomUUID(),
        sampleOrderId,
        crypto.randomUUID(),
        sampleOrder2Id,
      ],
    );

    await conn.execute(
      `INSERT INTO merchant_payables
        (id, order_id, kind, merchant_id, amount_paise, status, eligible_at)
       VALUES
        (?, ?, 'PAYABLE', ?, 30000, 'ELIGIBLE', ?),
        (?, ?, 'PAYABLE', ?, 15000, 'ELIGIBLE', ?)`,
      [
        crypto.randomUUID(),
        sampleOrderId,
        SEED_IDS.bakeryMerchant,
        sampleEligibleAt,
        crypto.randomUUID(),
        sampleOrder2Id,
        SEED_IDS.bakeryMerchant,
        sampleEligibleAt,
      ],
    );

    await conn.execute(
      `INSERT INTO order_items
        (id, order_id, listing_id, title_snapshot, unit_original_price_paise, unit_discounted_price_paise, quantity, line_total_paise, food_safety_snapshot_json)
       VALUES
        (?, ?, ?, 'Fresh Whole-Wheat Loaf & Garlic Buns', 26000, 15000, 2, 30000, ?),
        (?, ?, ?, 'Fresh Whole-Wheat Loaf & Garlic Buns', 26000, 15000, 1, 15000, ?)`,
      [
        crypto.randomUUID(),
        sampleOrderId,
        SEED_IDS.listingSourdough,
        JSON.stringify({ allergens: ['GLUTEN', 'DAIRY'], dietaryTags: ['VEG'], dietaryType: 'VEG', batchCode: 'BATCH-LMP-BK-01', imageUrl: '/assets/food-bakery.svg' }),
        crypto.randomUUID(),
        sampleOrder2Id,
        SEED_IDS.listingSourdough,
        JSON.stringify({ allergens: ['GLUTEN', 'DAIRY'], dietaryTags: ['VEG'], dietaryType: 'VEG', batchCode: 'BATCH-LMP-BK-01', imageUrl: '/assets/food-bakery.svg' }),
      ],
    );

    await conn.execute(
      `INSERT INTO reviews (id, order_id, customer_id, merchant_id, location_id, rating, comment)
       VALUES (?, ?, ?, ?, ?, 5, 'Paid ₹315 online and picked up warm bread at the Sadar Bazar counter!')`,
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
