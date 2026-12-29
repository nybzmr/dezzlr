import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import assert from 'node:assert/strict';

export async function seed(db) {
  // Same admission code with explicit capacity for all 20 shops and 2,515 sales.
  await db.query("UPDATE platform_settings SET max_order_value_paise=1000000,max_daily_orders=5000,max_active_shops=20 WHERE id='default'");
  const users = Array.from({ length: 5020 }, (_, i) => [
    randomUUID(),
    `user${i}@bench.invalid`,
    '+9191' + String(i).padStart(8, '0'),
    new Date(),
    'disabled',
    'Shopper ' + i,
    i < 20 ? 'MERCHANT_OWNER' : 'CUSTOMER',
  ]);
  await db.query(
    'INSERT INTO users (id,email,phone,phone_verified_at,password_hash,full_name,role) VALUES ?',
    [users],
  );
  await db.query('UPDATE users SET verified_phone=phone');
  await db.query("INSERT INTO consent_events (user_id,purpose,version,granted) SELECT id,'PRIVACY_NOTICE','pilot-1',1 FROM users WHERE role='CUSTOMER'");
  const tokens = users.map(([sub, email, , , , fullName, role]) =>
    jwt.sign(
      { sub, email, fullName, role, type: 'access' },
      process.env.BENCH_ACCESS,
      { expiresIn: '1h' },
    ),
  );
  const listings = [];
  const foods = [
    ['BAKERY', 'BREAD_BUN', 'Garlic rolls', 'bakery'],
    ['MEALS', 'MEAL', 'Paneer thali', 'meals'],
    ['CAFE', 'CAFE_COMBO', 'Sandwich and coffee', 'cafe'],
    ['GROCERIES', 'GROCERY_PACK', 'Seasonal basket', 'groceries'],
  ];
  for (let i = 0; i < 20; i++) {
    const mid = randomUUID(),
      locationId = randomUUID();
    const lat = 27.93 + 0.008 * (i % 5),
      lng = 80.76 + 0.01 * Math.floor(i / 5);
    const name =
      ['Sadar', 'Civil Lines', 'Gola Road', 'Station Road', 'Kutchery'][i % 5] +
      ' ' +
      foods[i % 4][2];
    await db.execute(
      `INSERT INTO merchants
      (id,owner_user_id,business_name,business_type,fssai_license_no,fssai_valid_until,fssai_status,verification_status,commission_bps)
      VALUES (?,?,?,?,?,CURDATE()+INTERVAL 1 YEAR,'VERIFIED','VERIFIED',0)`,
      [
        mid,
        users[i][0],
        name,
        ['BAKERY', 'RESTAURANT', 'CAFE', 'GROCERY'][i % 4],
        String(12724000000000 + i),
      ],
    );
    await db.execute(
      `INSERT INTO merchant_locations
      (id,merchant_id,name,address_line1,neighborhood,city,postal_code,lat,lng,location,pickup_instructions,avg_rating,review_count)
      VALUES (?,?,?,?,'Market','Lakhimpur','262701',?,?,ST_GeomFromText(?,4326,'axis-order=long-lat'),'Front counter',?,?)`,
      [
        locationId,
        mid,
        name,
        i + ' Market Road',
        lat,
        lng,
        `POINT(${lng} ${lat})`,
        3.5 + (i % 8) / 5,
        10 + i,
      ],
    );
    for (let j = 0; j < 15; j++) {
      const [category, type, title, image] = foods[(i + Number(j > 11)) % 4];
      const product = randomUUID(),
        listingId = randomUUID(),
        price = 5000 + 1000 * j;
      const stock = j === 0 ? (i === 0 ? 5 : 25) : 10 + (j % 9);
      await db.execute(
        `INSERT INTO products
        (id,merchant_id,title,description,category,listing_type,image_url,allergens_json,dietary_tags_json,storage_instructions,collection_instructions)
        VALUES (?,?,?,'Evening surplus pack',?,?,?,JSON_ARRAY('GLUTEN'),JSON_ARRAY(),'Keep cool','Bring a bag')`,
        [
          product,
          mid,
          title + ' pack ' + j,
          category,
          type,
          '/assets/food-' + image + '.svg',
        ],
      );
      await db.execute(
        `INSERT INTO food_listings
        (id,merchant_id,product_id,location_id,title,description,category,listing_type,image_url,original_price_paise,
        discounted_price_paise,total_qty,available_qty,pickup_start,pickup_end,prepared_at,best_before,
        allergens_json,dietary_tags_json,storage_instructions,collection_instructions)
        SELECT ?,merchant_id,id,?,title,description,category,listing_type,image_url,?,?,?,?,
        NOW()-INTERVAL 10 MINUTE,NOW()+INTERVAL ? MINUTE,NOW()-INTERVAL 30 MINUTE,NOW()+INTERVAL 5 HOUR,
        allergens_json,dietary_tags_json,storage_instructions,collection_instructions FROM products WHERE id=?`,
        [
          listingId,
          locationId,
          price * 2,
          price,
          stock,
          stock,
          120 + j,
          product,
        ],
      );
      listings.push({ listingId, locationId, owner: tokens[i], stock, price });
    }
  }
  const [[counts]] =
    await db.query(`SELECT (SELECT COUNT(*) FROM merchants) shops,
    (SELECT COUNT(*) FROM users WHERE role='CUSTOMER') customers,COUNT(*) listings FROM food_listings`);
  assert.deepEqual(counts, { shops: 20, customers: 5000, listings: 300 });
  return { customers: tokens.slice(20), listings };
}
