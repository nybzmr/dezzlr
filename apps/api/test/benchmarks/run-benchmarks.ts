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
    'refresh_tokens',
    'refunds',
    'reviews',
    'support_tickets',
    'users',
  ]) {
    await conn.query(`TRUNCATE TABLE ${t}`);
  }
  await conn.query('SET FOREIGN_KEY_CHECKS = 1');

  // Seed 25 merchants, 50 locations, and 500 active listings around Bengaluru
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
      `INSERT INTO users (id, email, phone, password_hash, full_name, role, status)
       VALUES (?, ?, '+919900000000', ?, ?, 'MERCHANT_OWNER', 'ACTIVE')`,
      [uid, email, pw, `Bench Owner ${m}`],
    );
    await conn.execute(
      `INSERT INTO merchants (id, owner_user_id, business_name, business_type, fssai_license_no, verification_status, commission_bps)
       VALUES (?, ?, ?, 'BAKERY', ?, 'VERIFIED', 1500)`,
      [mid, uid, `Bench Bakery ${m}`, `11223344${m}`],
    );
    merchantIds.push(mid);

    for (let l = 0; l < 2; l++) {
      const lid = crypto.randomUUID();
      const lat = 12.92 + ((m * 2 + l) % 10) * 0.012;
      const lng = 77.58 + Math.floor((m * 2 + l) / 10) * 0.015;
      await conn.execute(
        `INSERT INTO merchant_locations
          (id, merchant_id, name, address_line1, neighborhood, city, postal_code, lat, lng, location, pickup_instructions, is_active)
         VALUES (?, ?, ?, '100ft Rd', 'Indiranagar', 'Bengaluru', '560038', ?, ?, ST_GeomFromText(?, 4326, 'axis-order=long-lat'), 'Counter', 1)`,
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
         allergens_json, dietary_tags_json, storage_instructions, collection_instructions, status)
       VALUES (?, ?, ?, ?, 'Fresh surplus batch', 'BAKERY', 'ITEM', 'https://images.unsplash.com/photo-1585478259715-876acc5be8eb?w=800',
               30000, 14900, ?, ?, 0, 0, 5, ?, ?, ?, ?, '["GLUTEN"]', '["VEG"]', 'Cool dry place', 'Counter 1', 'ACTIVE')`,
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
    `EXPLAIN SELECT fl.id, ST_Distance_Sphere(ml.location, ST_GeomFromText('POINT(77.62 12.97)', 4326, 'axis-order=long-lat')) AS d
     FROM food_listings fl
     JOIN merchants m ON m.id = fl.merchant_id
     JOIN merchant_locations ml ON ml.id = fl.location_id
     WHERE m.verification_status = 'VERIFIED'
       AND ml.is_active = 1
       AND fl.status = 'ACTIVE'
       AND fl.available_qty > 0
       AND fl.pickup_end > NOW(3)
       AND MBRContains(ST_GeomFromText('POLYGON((77.57 12.92, 77.67 12.92, 77.67 13.02, 77.57 13.02, 77.57 12.92))', 4326, 'axis-order=long-lat'), ml.location)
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

  // Warmup
  await fetch(`${baseUrl}/discovery/listings?lat=12.97&lng=77.62&radiusKm=8&sort=distance`);

  // 1. Discovery benchmark: 100 requests (concurrency 10)
  const discLatencies: number[] = [];
  const discStart = performance.now();
  for (let batch = 0; batch < 10; batch++) {
    await Promise.all(
      Array.from({ length: 10 }, async () => {
        const t0 = performance.now();
        const r = await fetch(
          `${baseUrl}/discovery/listings?lat=12.97&lng=77.62&radiusKm=8&sort=distance`,
        );
        if (r.status !== 200) throw new Error(`Discovery failed ${r.status}`);
        await r.json();
        discLatencies.push(performance.now() - t0);
      }),
    );
  }
  const discTotalMs = performance.now() - discStart;
  discLatencies.sort((a, b) => a - b);

  // Register 20 customers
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

  // 2. Reservation storm: 200 concurrent reservations for 20 units (across 2 waves of 100 within macOS backlog)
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

  // Pay first succeeded order & storm 50 QR scans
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
      const r = await fetch(`${baseUrl}/merchant/qr/verify`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ownerBody.accessToken}`,
        },
        body: JSON.stringify({ qrToken: payBody.qrToken }),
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
  const qrOther = qrResults.filter((x) => x.status !== 200 && x.status !== 409);
  if (qrOther.length > 0) {
    console.error('Unexpected QR status sample:', qrOther[0]);
  }

  console.log(
    JSON.stringify(
      {
        dataset: { merchants: 25, locations: 50, listings: 500 },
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
