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
  bakeryLocationKoramangala: '00000000-0000-4000-8000-000000000202',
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

export async function runSeed(config: AppConfig): Promise<void> {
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

    const users = [
      [SEED_IDS.adminUser, 'admin@dezzlr.local', '+919800000001', adminHash, 'Aarav Admin', 'ADMIN'],
      [SEED_IDS.customerUser, 'customer@dezzlr.local', '+919800000002', customerHash, 'Diya Sharma', 'CUSTOMER'],
      [SEED_IDS.customer2User, 'rahul@dezzlr.local', '+919800000003', customerHash, 'Rahul Nair', 'CUSTOMER'],
      [SEED_IDS.bakeryOwnerUser, 'bakery@dezzlr.local', '+919800000010', merchantHash, 'Meera Krishnan', 'MERCHANT_OWNER'],
      [SEED_IDS.bakeryStaffUser, 'staff@dezzlr.local', '+919800000011', merchantHash, 'Karthik Counter', 'MERCHANT_STAFF'],
      [SEED_IDS.cafeOwnerUser, 'cafe@dezzlr.local', '+919800000012', merchantHash, 'Rohan Verma', 'MERCHANT_OWNER'],
      [SEED_IDS.kitchenOwnerUser, 'kitchen@dezzlr.local', '+919800000013', merchantHash, 'Ananya Rao', 'MERCHANT_OWNER'],
      [SEED_IDS.pendingOwnerUser, 'pending@dezzlr.local', '+919800000014', merchantHash, 'Vikram Shetty', 'MERCHANT_OWNER'],
    ];

    for (const u of users) {
      await conn.execute(
        `INSERT INTO users (id, email, phone, password_hash, full_name, role, status)
         VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE')`,
        u,
      );
    }

    const now = new Date();
    const verifiedAt = new Date(now.getTime() - 7 * 86400_000);

    // Merchants (Indiranagar Bakery, Koramangala Cafe, MG Road Kitchen, Pending HSR Grocer)
    await conn.execute(
      `INSERT INTO merchants
        (id, owner_user_id, business_name, legal_name, business_type, fssai_license_no, gst_no, verification_status, verification_notes, verified_by_admin_id, verified_at, commission_bps, payout_account_masked)
       VALUES
        (?, ?, 'Brik Oven Artisan Bakehouse', 'Brik Oven Hospitality Pvt Ltd', 'BAKERY', '11223344556677', '29AABCU9603R1ZM', 'VERIFIED', 'FSSAI and hygiene inspection verified', ?, ?, 1500, 'HDFC •••• 4821'),
        (?, ?, 'Third Wave Roastery & Kitchen', 'Third Wave Coffee Roasters Pvt Ltd', 'CAFE', '11223344558899', '29AABCT4412R1Z1', 'VERIFIED', 'Verified multi-store partner', ?, ?, 1500, 'ICICI •••• 9104'),
        (?, ?, 'Namma Millet Bowls & Thali', 'Namma Kitchen LLP', 'RESTAURANT', '11223344559900', '29AABCN1209R1Z8', 'VERIFIED', 'FSSAI verified', ?, ?, 1500, 'AXIS •••• 3319'),
        (?, ?, 'GreenBasket Organic Fresh', 'GreenBasket Retail Pvt Ltd', 'GROCERY', '11223344550011', '29AABCG8812R1Z3', 'PENDING', 'Awaiting FSSAI document review', NULL, NULL, 1500, 'SBI •••• 7710')`,
      [
        SEED_IDS.bakeryMerchant, SEED_IDS.bakeryOwnerUser, SEED_IDS.adminUser, verifiedAt,
        SEED_IDS.cafeMerchant, SEED_IDS.cafeOwnerUser, SEED_IDS.adminUser, verifiedAt,
        SEED_IDS.kitchenMerchant, SEED_IDS.kitchenOwnerUser, SEED_IDS.adminUser, verifiedAt,
        SEED_IDS.pendingMerchant, SEED_IDS.pendingOwnerUser,
      ],
    );

    // KYC Documents
    await conn.execute(
      `INSERT INTO merchant_documents
        (id, merchant_id, doc_type, document_number, file_name, file_url, status, reviewed_by_admin_id, reviewed_at, notes)
       VALUES
        (?, ?, 'FSSAI_LICENSE', '11223344556677', 'brik-oven-fssai.pdf', 'https://files.dezzlr.local/docs/brik-oven-fssai.pdf', 'APPROVED', ?, ?, 'Valid through 2028'),
        (?, ?, 'FSSAI_LICENSE', '11223344558899', 'third-wave-fssai.pdf', 'https://files.dezzlr.local/docs/third-wave-fssai.pdf', 'APPROVED', ?, ?, 'Valid'),
        (?, ?, 'FSSAI_LICENSE', '11223344559900', 'namma-kitchen-fssai.pdf', 'https://files.dezzlr.local/docs/namma-kitchen-fssai.pdf', 'APPROVED', ?, ?, 'Valid'),
        (?, ?, 'FSSAI_LICENSE', '11223344550011', 'greenbasket-fssai.pdf', 'https://files.dezzlr.local/docs/greenbasket-fssai.pdf', 'PENDING', NULL, NULL, NULL)`,
      [
        crypto.randomUUID(), SEED_IDS.bakeryMerchant, SEED_IDS.adminUser, verifiedAt,
        crypto.randomUUID(), SEED_IDS.cafeMerchant, SEED_IDS.adminUser, verifiedAt,
        crypto.randomUUID(), SEED_IDS.kitchenMerchant, SEED_IDS.adminUser, verifiedAt,
        crypto.randomUUID(), SEED_IDS.pendingMerchant,
      ],
    );

    // Locations in Bengaluru (around MG Road / Indiranagar / Koramangala / HSR)
    const locations = [
      [SEED_IDS.bakeryLocation, SEED_IDS.bakeryMerchant, 'Indiranagar 100ft Rd', '782, 100 Feet Road, HAL 2nd Stage', 'Indiranagar', 'Bengaluru', '560038', 12.9784, 77.6408, pointWkt(77.6408, 12.9784), '+918041230001', 'Pickup at side pastry window near bread racks', 4.85, 42],
      [SEED_IDS.bakeryLocationKoramangala, SEED_IDS.bakeryMerchant, 'Koramangala 4th Block', '312, 80 Feet Road, 4th Block', 'Koramangala', 'Bengaluru', '560034', 12.9352, 77.6245, pointWkt(77.6245, 12.9352), '+918041230002', 'Ask cashier at main counter for Dezzlr pickup', 4.70, 28],
      [SEED_IDS.cafeLocation, SEED_IDS.cafeMerchant, 'Church Street Flagship', '45, Church Street, Shanthala Nagar', 'MG Road', 'Bengaluru', '560001', 12.9756, 77.6045, pointWkt(77.6045, 12.9756), '+918041230003', 'Pickup shelf next to espresso bar', 4.60, 19],
      [SEED_IDS.kitchenLocation, SEED_IDS.kitchenMerchant, 'Ulsoor Lake Kitchen', '19, Kensington Road, Ulsoor', 'Ulsoor', 'Bengaluru', '560008', 12.9817, 77.6203, pointWkt(77.6203, 12.9817), '+918041230004', 'Show QR code at dispatch hatch B', 4.90, 51],
      [SEED_IDS.pendingLocation, SEED_IDS.pendingMerchant, 'HSR Sector 2 Store', '21, 27th Main Road, Sector 2', 'HSR Layout', 'Bengaluru', '560102', 12.9121, 77.6446, pointWkt(77.6446, 12.9121), '+918041230005', 'Pickup from chilled produce counter', 0.0, 0],
    ];

    for (const loc of locations) {
      await conn.execute(
        `INSERT INTO merchant_locations
          (id, merchant_id, name, address_line1, neighborhood, city, postal_code, lat, lng, location, phone, pickup_instructions, is_active, avg_rating, review_count)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ST_GeomFromText(?, 4326, 'axis-order=long-lat'), ?, ?, 1, ?, ?)`,
        loc,
      );
    }

    // Staff assignments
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
    const pickupEnd = new Date(now.getTime() + 5 * 3600_000);
    const preparedAt = new Date(now.getTime() - 2 * 3600_000);
    const bestBefore = new Date(now.getTime() + 18 * 3600_000);

    const listings = [
      [
        SEED_IDS.listingSourdough,
        SEED_IDS.bakeryMerchant,
        SEED_IDS.bakeryLocation,
        'Artisan Country Sourdough Loaf (700g)',
        'Naturally leavened 24-hour fermented sourdough loaf baked this morning. Crisp blistered crust, chewy open crumb.',
        'BAKERY',
        'ITEM',
        '/assets/food-bakery.svg',
        32000,
        14900,
        12,
        10,
        0,
        2,
        4,
        pickupStart,
        pickupEnd,
        preparedAt,
        bestBefore,
        JSON.stringify(['GLUTEN']),
        JSON.stringify(['VEG', 'VEGAN', 'DAIRY_FREE']),
        'Store in breathable paper bag at room temperature for 24h, or slice and freeze up to 3 weeks.',
        'Collect at Indiranagar side pastry window. Please carry a reusable tote bag.',
      ],
      [
        SEED_IDS.listingCroissantBox,
        SEED_IDS.bakeryMerchant,
        SEED_IDS.bakeryLocation,
        'Butter Croissant & Pain au Chocolat Duo',
        'Two flaky laminated French viennoiserie pastries baked with cultured Normandy-style butter.',
        'BAKERY',
        'ITEM',
        '/assets/food-bakery.svg',
        44000,
        19900,
        8,
        8,
        0,
        0,
        3,
        pickupStart,
        pickupEnd,
        preparedAt,
        bestBefore,
        JSON.stringify(['GLUTEN', 'DAIRY', 'EGGS']),
        JSON.stringify(['VEG']),
        'Keep at ambient cool temperature; warm in oven or air fryer at 170°C for 3 minutes before serving.',
        'Show QR code at Indiranagar pastry counter.',
      ],
      [
        SEED_IDS.listingPastryBag,
        SEED_IDS.bakeryMerchant,
        SEED_IDS.bakeryLocationKoramangala,
        'Evening Viennoiserie Surplus Box (4 pcs)',
        'Assorted surplus focaccia, cinnamon brioche, and tarts selected fresh at closing time.',
        'DESSERTS',
        'SURPRISE_BAG',
        '/assets/food-desserts.svg',
        65000,
        24900,
        6,
        6,
        0,
        0,
        2,
        pickupStart,
        pickupEnd,
        preparedAt,
        bestBefore,
        JSON.stringify(['GLUTEN', 'DAIRY', 'TREE_NUTS']),
        JSON.stringify(['VEG']),
        'Consume within 12 hours or refrigerate airtight.',
        'Ask cashier at Koramangala 4th Block main desk.',
      ],
      [
        SEED_IDS.listingColdBrewMeal,
        SEED_IDS.cafeMerchant,
        SEED_IDS.cafeLocation,
        'Pesto Focaccia Sandwich + Cold Brew Bottle',
        'Fresh basil pesto, roasted bell pepper & mozzarella focaccia paired with 250ml single-origin Chikmagalur cold brew.',
        'CAFE',
        'ITEM',
        '/assets/food-cafe.svg',
        48000,
        21500,
        10,
        10,
        0,
        0,
        3,
        pickupStart,
        pickupEnd,
        preparedAt,
        bestBefore,
        JSON.stringify(['GLUTEN', 'DAIRY', 'TREE_NUTS']),
        JSON.stringify(['VEG']),
        'Refrigerate below 5°C; toast sandwich lightly before eating.',
        'Pickup shelf next to espresso bar at Church Street Flagship.',
      ],
      [
        SEED_IDS.listingThali,
        SEED_IDS.kitchenMerchant,
        SEED_IDS.kitchenLocation,
        'Homestyle Millet Veg Meal Box',
        'Foxtail millet pulao, dal tadka, seasonal sabzi, phulka rotis, and cucumber raita packed hot.',
        'MEALS',
        'ITEM',
        '/assets/food-meals.svg',
        29000,
        12900,
        15,
        15,
        0,
        0,
        4,
        pickupStart,
        pickupEnd,
        preparedAt,
        bestBefore,
        JSON.stringify(['DAIRY']),
        JSON.stringify(['VEG']),
        'Consume within 3 hours or refrigerate and reheat thoroughly above 75°C.',
        'Show pickup QR at Ulsoor Kitchen dispatch hatch B.',
      ],
      [
        SEED_IDS.listingProduceCrate,
        SEED_IDS.kitchenMerchant,
        SEED_IDS.kitchenLocation,
        'Organic Salad Greens & Herb Pack (500g)',
        'Excess kitchen prep of washed hydroponic lettuce, baby spinach, cherry tomatoes, and fresh basil.',
        'GROCERIES',
        'ITEM',
        '/assets/food-groceries.svg',
        25000,
        9900,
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
        'Keep chilled in refrigerator crisper at 2-4°C; rinse before use.',
        'Show pickup QR at Ulsoor Kitchen dispatch hatch B.',
      ],
    ];

    for (const l of listings) {
      await conn.execute(
        `INSERT INTO food_listings
          (id, merchant_id, location_id, title, description, category, listing_type, image_url,
           original_price_paise, discounted_price_paise, total_qty, available_qty, reserved_qty, collected_qty,
           max_per_order, pickup_start, pickup_end, prepared_at, best_before,
           allergens_json, dietary_tags_json, storage_instructions, collection_instructions, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE')`,
        l,
      );
    }

    // Historical collected order + review for realistic analytics & ratings
    const sampleOrderId = '00000000-0000-4000-8000-000000000901';
    const sampleCollectedAt = new Date(now.getTime() - 2 * 86400_000);
    await conn.execute(
      `INSERT INTO orders
        (id, order_number, customer_id, merchant_id, location_id, status, subtotal_paise, platform_fee_paise, merchant_payout_paise, total_paise,
         reservation_expires_at, confirmed_at, collected_at, collected_by_user_id, pickup_code)
       VALUES (?, 'DZ-20261202-SEED', ?, ?, ?, 'COLLECTED', 29800, 4470, 25330, 29800, ?, ?, ?, ?, 'SEED99')`,
      [
        sampleOrderId,
        SEED_IDS.customer2User,
        SEED_IDS.bakeryMerchant,
        SEED_IDS.bakeryLocation,
        sampleCollectedAt,
        sampleCollectedAt,
        sampleCollectedAt,
        SEED_IDS.bakeryStaffUser,
      ],
    );

    await conn.execute(
      `INSERT INTO order_items
        (id, order_id, listing_id, title_snapshot, unit_original_price_paise, unit_discounted_price_paise, quantity, line_total_paise, food_safety_snapshot_json)
       VALUES (?, ?, ?, 'Artisan Country Sourdough Loaf (700g)', 32000, 14900, 2, 29800, ?)`,
      [
        crypto.randomUUID(),
        sampleOrderId,
        SEED_IDS.listingSourdough,
        JSON.stringify({ allergens: ['GLUTEN'], dietaryTags: ['VEG', 'VEGAN', 'DAIRY_FREE'] }),
      ],
    );

    await conn.execute(
      `INSERT INTO reviews (id, order_id, customer_id, merchant_id, location_id, rating, comment)
       VALUES (?, ?, ?, ?, ?, 5, 'Loaves were still fragrant and crusty at 7 PM pickup. Zero queue!')`,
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
        JSON.stringify({ verificationStatus: 'VERIFIED', notes: 'FSSAI and hygiene inspection verified' }),
        crypto.randomUUID(),
        SEED_IDS.bakeryOwnerUser,
        SEED_IDS.listingSourdough,
        JSON.stringify({ title: 'Artisan Country Sourdough Loaf (700g)', status: 'ACTIVE', totalQty: 12 }),
      ],
    );

    await conn.commit();
    console.log('Seed data inserted successfully.');
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    await conn.end();
  }
}
