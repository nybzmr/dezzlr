import crypto from 'node:crypto';
import mysql from 'mysql2/promise';
import { Test } from '@nestjs/testing';
import { configureApp } from '../../src/app.bootstrap';
import { AppModule } from '../../src/app.module';
import { hashPassword } from '../../src/common/crypto';
import { getAppConfig } from '../../src/config/env';
import { pointWkt } from '../../src/database/database.service';
import { runMigrations } from '../../src/database/migrator';

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(
    sorted.length - 1,
    Math.floor((p / 100) * sorted.length),
  );
  return Number(sorted[idx]!.toFixed(2));
}

async function main() {
  process.env.NODE_ENV = 'test';
  process.env.DB_NAME = 'dezzlr_test';
  process.env.DB_POOL_SIZE = '40';
  process.env.JOB_WORKER_ENABLED = 'false';

  const config = getAppConfig(true);
  await runMigrations(config);

  const conn = await mysql.createConnection({
    host: config.DB_HOST,
    port: config.DB_PORT,
    user: config.DB_USER,
    password: config.DB_PASSWORD,
    database: config.DB_NAME,
    allowPublicKeyRetrieval: true,
    timezone: 'Z',
  });

  await conn.query("SET time_zone = '+00:00'");
  await conn.query('SET FOREIGN_KEY_CHECKS = 0');
  for (const t of [
    'audit_logs',
    'background_jobs',
    'food_listings',
    'food_safety_incidents',
    'merchant_documents',
    'merchant_locations',
    'merchant_settlements',
    'merchant_staff',
    'merchants',
    'notifications',
    'order_events',
    'order_items',
    'orders',
    'payment_attempts',
    'payment_webhook_events',
    'email_verification_otps',
    'password_reset_otps',
    'password_reset_tokens',
    'phone_verification_otps',
    'push_tokens',
    'refresh_tokens',
    'refunds',
    'reviews',
    'support_tickets',
    'user_favorites',
    'users',
  ]) {
    await conn.query(`TRUNCATE TABLE ${t}`);
  }
  await conn.execute(
    `UPDATE platform_settings
     SET fee_percent_bps = 500, fee_min_paise = 500, fee_max_paise = 1500, tax_mode = 'UNCONFIGURED_PENDING_CA_REVIEW', tax_rate_bps = 0
     WHERE id = 'default'`,
  );
  await conn.query('SET FOREIGN_KEY_CHECKS = 1');

  // Seed 25 merchants, 50 locations, and 500 active listings around Lakhimpur, UP (27.9462, 80.7787)
  const pw = hashPassword('BenchPass123!');
  const now = new Date();
  const pickupStart = new Date(now.getTime() - 600_000);
  const pickupEnd = new Date(now.getTime() + 6 * 3600_000);
  const bestBefore = new Date(now.getTime() + 18 * 3600_000);

  const locationIds: string[] = [];
  const merchantIds: string[] = [];
  let firstOwnerEmail = '';

  for (let m = 0; m < 25; m++) {
    const uid = crypto.randomUUID();
    const mid = crypto.randomUUID();
    const email = `bench-m-${m}@test.local`;
    if (m === 0) firstOwnerEmail = email;
    await conn.execute(
      `INSERT INTO users (id, email, phone, phone_verified_at, password_hash, full_name, role, status)
       VALUES (?, ?, '+919900000000', NOW(3), ?, ?, 'MERCHANT_OWNER', 'ACTIVE')`,
      [uid, email, pw, `Bench Owner ${m}`],
    );
    await conn.execute(
      `INSERT INTO merchants (id, owner_user_id, business_name, business_type, fssai_license_no, fssai_valid_until, fssai_status, verification_status, commission_bps, is_demo_fixture)
       VALUES (?, ?, ?, 'BAKERY', ?, '2028-12-31', 'VERIFIED', 'VERIFIED', 0, 1)`,
      [mid, uid, `Bench Bakery ${m}`, `127240000${m}`],
    );
    merchantIds.push(mid);

    for (let l = 0; l < 2; l++) {
      const lid = crypto.randomUUID();
      const lat = 27.91 + ((m * 2 + l) % 10) * 0.008;
      const lng = 80.74 + Math.floor((m * 2 + l) / 10) * 0.01;
      await conn.execute(
        `INSERT INTO merchant_locations
          (id, merchant_id, name, address_line1, neighborhood, city, postal_code, lat, lng, location, pickup_instructions, is_active)
         VALUES (?, ?, ?, 'Station Road', 'Sadar Bazar', 'Lakhimpur', '262701', ?, ?, ST_GeomFromText(?, 4326, 'axis-order=long-lat'), 'Counter', 1)`,
        [lid, mid, `Branch ${m}-${l}`, lat, lng, pointWkt(lng, lat)],
      );
      locationIds.push(lid);
    }
  }

  let targetListingId = '';
  const targetLocationId = locationIds[0]!;
  for (let i = 0; i < 500; i++) {
    const lid = locationIds[i % locationIds.length]!;
    const mid = merchantIds[Math.floor((i % locationIds.length) / 2)]!;
    const flId = crypto.randomUUID();
    if (i === 0) {
      targetListingId = flId;
    }
    const totalQty = i === 0 ? 20 : 15;
    await conn.execute(
      `INSERT INTO food_listings
        (id, merchant_id, location_id, title, description, category, listing_type, image_url,
         original_price_paise, discounted_price_paise, total_qty, available_qty, reserved_qty, collected_qty,
         max_per_order, pickup_start, pickup_end, prepared_at, best_before,
         allergens_json, dietary_tags_json, storage_instructions, collection_instructions, status, is_demo_fixture)
       VALUES (?, ?, ?, ?, 'Fresh surplus batch', 'BAKERY', 'ITEM', '/assets/food-bakery.svg',
               30000, 15000, ?, ?, 0, 0, 5, ?, ?, ?, ?, '["GLUTEN"]', '["VEG"]', 'Cool dry place', 'Counter 1', 'ACTIVE', 1)`,
      [
        flId,
        mid,
        lid,
        `Surplus Loaf #${i}`,
        totalQty,
        totalQty,
        pickupStart,
        pickupEnd,
        pickupStart,
        bestBefore,
      ],
    );
  }

  const [explainRows] = await conn.query<any[]>(
    `EXPLAIN SELECT fl.id, ST_Distance_Sphere(ml.location, ST_GeomFromText('POINT(80.7787 27.9462)', 4326, 'axis-order=long-lat')) AS d
     FROM food_listings fl
     JOIN merchants m ON m.id = fl.merchant_id
     JOIN merchant_locations ml ON ml.id = fl.location_id
     WHERE m.verification_status = 'VERIFIED'
       AND ml.is_active = 1
       AND fl.status = 'ACTIVE'
       AND fl.available_qty > 0
       AND fl.pickup_end > NOW(3)
       AND MBRContains(ST_GeomFromText('POLYGON((80.72 27.90, 80.83 27.90, 80.83 27.99, 80.72 27.99, 80.72 27.90))', 4326, 'axis-order=long-lat'), ml.location)
     ORDER BY d ASC
     LIMIT 30`,
  );

  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  const app = moduleRef.createNestApplication({ rawBody: true });
  configureApp(app, config);
  await app.listen(0, '127.0.0.1');
  const address = app.getHttpServer().address() as { port: number };
  const baseUrl = `http://127.0.0.1:${address.port}/api/v1`;

  await fetch(
    `${baseUrl}/discovery/listings?lat=27.9462&lng=80.7787&radiusKm=8&sort=distance`,
  );

  const discLatencies: number[] = [];
  const discStart = performance.now();
  for (let batch = 0; batch < 10; batch++) {
    await Promise.all(
      Array.from({ length: 10 }, async () => {
        const t0 = performance.now();
        const r = await fetch(
          `${baseUrl}/discovery/listings?lat=27.9462&lng=80.7787&radiusKm=8&sort=distance`,
        );
        if (r.status !== 200) throw new Error(`Discovery failed ${r.status}`);
        await r.json();
        discLatencies.push(performance.now() - t0);
      }),
    );
  }
  const discTotalMs = performance.now() - discStart;
  discLatencies.sort((a, b) => a - b);

  const custTokens: string[] = [];
  for (let c = 0; c < 20; c++) {
    const r = await fetch(`${baseUrl}/auth/register/customer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: `bench-c-${c}@test.local`,
        password: 'CustomerPass123!',
        fullName: `Bench Customer ${c}`,
      }),
    });
    const body = (await r.json()) as { accessToken: string };
    custTokens.push(body.accessToken);
  }

  const resLatencies: number[] = [];
  const resStart = performance.now();
  const resResults: Array<{ status: number; body: any }> = [];
  for (let wave = 0; wave < 2; wave++) {
    const waveResults = await Promise.all(
      Array.from({ length: 100 }, async (_, idx) => {
        const globalIdx = wave * 100 + idx;
        const t0 = performance.now();
        const r = await fetch(`${baseUrl}/reservations`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${custTokens[globalIdx % custTokens.length]}`,
          },
          body: JSON.stringify({
            locationId: targetLocationId,
            items: [{ listingId: targetListingId, quantity: 1 }],
          }),
        });
        const body = await r.json();
        resLatencies.push(performance.now() - t0);
        return { status: r.status, body };
      }),
    );
    resResults.push(...waveResults);
  }
  const resTotalMs = performance.now() - resStart;
  resLatencies.sort((a, b) => a - b);

  const succeededOrders = resResults.filter((r) => r.status === 201);
  const conflictedOrders = resResults.filter((r) => r.status === 409);

  const firstOrderId = succeededOrders[0]!.body.id as string;
  const firstCustIdx = resResults.findIndex((r) => r.status === 201);
  const payResp = await fetch(`${baseUrl}/orders/${firstOrderId}/payment/simulate`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${custTokens[firstCustIdx % custTokens.length]}`,
    },
    body: JSON.stringify({ outcome: 'success' }),
  });
  const payBody = (await payResp.json()) as { qrToken?: string; message?: string };
  if (payResp.status !== 200 || !payBody.qrToken) {
    throw new Error(`payResp failed ${payResp.status}: ${JSON.stringify(payBody)}`);
  }

  const ownerResp = await fetch(`${baseUrl}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: firstOwnerEmail, password: 'BenchPass123!' }),
  });
  const ownerBody = (await ownerResp.json()) as { accessToken?: string };
  if (ownerResp.status !== 200 || !ownerBody.accessToken) {
    throw new Error(`ownerResp failed ${ownerResp.status}: ${JSON.stringify(ownerBody)}`);
  }

  const qrLatencies: number[] = [];
  const qrStart = performance.now();
  const qrResults = await Promise.all(
    Array.from({ length: 50 }, async () => {
      const t0 = performance.now();
      const r = await fetch(`${baseUrl}/merchant/qr/collect`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ownerBody.accessToken}`,
        },
        body: JSON.stringify({
          qrToken: payBody.qrToken,
          offlinePaymentMethod: 'UPI',
          confirmedAmountPaise: 15000,
          paymentReceivedConfirmed: true,
          foodHandedOverConfirmed: true,
        }),
      });
      const b = await r.json();
      qrLatencies.push(performance.now() - t0);
      return { status: r.status, body: b };
    }),
  );
  const qrTotalMs = performance.now() - qrStart;
  qrLatencies.sort((a, b) => a - b);

  const qrCollected = qrResults.filter((x) => x.status === 200).length;
  const qrConflicts = qrResults.filter((x) => x.status === 409).length;

  console.log(
    JSON.stringify(
      {
        dataset: { city: 'Lakhimpur', merchants: 25, locations: 50, listings: 500 },
        discovery: {
          requests: discLatencies.length,
          totalMs: Number(discTotalMs.toFixed(1)),
          rps: Number(((discLatencies.length * 1000) / discTotalMs).toFixed(1)),
          p50Ms: percentile(discLatencies, 50),
          p95Ms: percentile(discLatencies, 95),
          p99Ms: percentile(discLatencies, 99),
        },
        reservationStorm: {
          requests: 200,
          availableStock: 20,
          succeeded: succeededOrders.length,
          conflicts: conflictedOrders.length,
          totalMs: Number(resTotalMs.toFixed(1)),
          p50Ms: percentile(resLatencies, 50),
          p95Ms: percentile(resLatencies, 95),
          p99Ms: percentile(resLatencies, 99),
        },
        qrStorm: {
          requests: 50,
          collected: qrCollected,
          conflicts: qrConflicts,
          totalMs: Number(qrTotalMs.toFixed(1)),
          p50Ms: percentile(qrLatencies, 50),
          p95Ms: percentile(qrLatencies, 95),
          p99Ms: percentile(qrLatencies, 99),
        },
        explainPlan: explainRows,
      },
      null,
      2,
    ),
  );

  await app.close();
  await conn.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
