import crypto from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import mysql from 'mysql2/promise';
import request from 'supertest';
import { configureApp } from '../../src/app.bootstrap';
import { AppModule } from '../../src/app.module';
import { hashPassword, hmacSha256Hex } from '../../src/common/crypto';
import { getAppConfig } from '../../src/config/env';
import { DatabaseService } from '../../src/database/database.service';
import { runMigrations } from '../../src/database/migrator';
import { JobsWorkerService } from '../../src/modules/jobs/jobs-worker.service';

describe('Dezzlr Marketplace Integration & Concurrency Suite', () => {
  let app: INestApplication;
  let db: DatabaseService;
  let jobsWorker: JobsWorkerService;
  let adminToken: string;
  let config: ReturnType<typeof getAppConfig>;

  const prefix = '/api/v1';

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.DB_NAME = 'dezzlr_test';
    process.env.DB_POOL_SIZE = '40';
    process.env.JOB_WORKER_ENABLED = 'false';
    process.env.RESERVATION_TTL_SECONDS = '300';
    process.env.RESERVATION_EXPIRY_GRACE_SECONDS = '0';

    config = getAppConfig(true);
    await runMigrations(config);

    // Wipe test database cleanly before suite
    const conn = await mysql.createConnection({
      host: config.DB_HOST,
      port: config.DB_PORT,
      user: config.DB_USER,
      password: config.DB_PASSWORD,
      database: config.DB_NAME,
      allowPublicKeyRetrieval: true,
    });
    try {
      await conn.query('SET FOREIGN_KEY_CHECKS = 0');
      const tables = [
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
      ];
      for (const t of tables) {
        await conn.query(`TRUNCATE TABLE ${t}`);
      }
      await conn.query('SET FOREIGN_KEY_CHECKS = 1');

      // Seed test Admin
      await conn.execute(
        `INSERT INTO users (id, email, phone, password_hash, full_name, role, status)
         VALUES (?, 'admin@test.local', '+919900000001', ?, 'Test Admin', 'ADMIN', 'ACTIVE')`,
        [crypto.randomUUID(), hashPassword('AdminTest123!')],
      );
    } finally {
      await conn.end();
    }

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication({ rawBody: true });
    configureApp(app, config);
    await app.init();

    db = app.get(DatabaseService);
    jobsWorker = app.get(JobsWorkerService);

    const adminLogin = await request(app.getHttpServer())
      .post(`${prefix}/auth/login`)
      .send({ email: 'admin@test.local', password: 'AdminTest123!' })
      .expect(200);
    adminToken = adminLogin.body.accessToken;
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  async function registerVerifiedMerchant(tag: string, lat = 12.9784, lng = 77.6408) {
    const regRes = await request(app.getHttpServer())
      .post(`${prefix}/auth/register/merchant`)
      .send({
        email: `merchant-${tag}@test.local`,
        password: 'MerchantPass123!',
        fullName: `Owner ${tag}`,
        phone: '+919800112233',
        businessName: `Bakery ${tag}`,
        businessType: 'BAKERY',
        fssaiLicenseNo: `1122334455${tag.slice(0, 4)}`,
        location: {
          name: `Main Branch ${tag}`,
          addressLine1: '100 Feet Road, Indiranagar',
          neighborhood: 'Indiranagar',
          city: 'Bengaluru',
          postalCode: '560038',
          lat,
          lng,
          pickupInstructions: 'Counter 1',
        },
      })
      .expect(201);

    const token = regRes.body.accessToken as string;
    const merchantId = regRes.body.user.merchantId as string;

    const meRes = await request(app.getHttpServer())
      .get(`${prefix}/merchant/me`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const locationId = meRes.body.locations[0].id as string;

    await request(app.getHttpServer())
      .post(`${prefix}/merchant/documents`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        docType: 'FSSAI_LICENSE',
        documentNumber: '11223344556677',
        fileName: 'fssai.pdf',
        fileUrl: 'https://files.dezzlr.local/fssai.pdf',
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`${prefix}/admin/merchants/${merchantId}/verify`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'VERIFIED', notes: 'KYC checked' })
      .expect(201);

    return { token, merchantId, locationId };
  }

  async function registerCustomer(tag: string) {
    const res = await request(app.getHttpServer())
      .post(`${prefix}/auth/register/customer`)
      .send({
        email: `cust-${tag}@test.local`,
        password: 'CustomerPass123!',
        fullName: `Customer ${tag}`,
        phone: '+919911223344',
      })
      .expect(201);
    return {
      token: res.body.accessToken as string,
      refreshToken: res.body.refreshToken as string,
      userId: res.body.user.id as string,
    };
  }

  async function publishListing(
    merchantToken: string,
    locationId: string,
    overrides: Record<string, unknown> = {},
  ) {
    const now = Date.now();
    const res = await request(app.getHttpServer())
      .post(`${prefix}/merchant/listings`)
      .set('Authorization', `Bearer ${merchantToken}`)
      .send({
        locationId,
        title: 'Sourdough Boule',
        description: 'Freshly baked surplus country sourdough loaf',
        category: 'BAKERY',
        listingType: 'ITEM',
        imageUrl: 'https://images.unsplash.com/photo-1585478259715-876acc5be8eb?w=800',
        originalPricePaise: 30000,
        discountedPricePaise: 14000,
        totalQty: 5,
        maxPerOrder: 3,
        pickupStart: new Date(now - 10 * 60_000).toISOString(),
        pickupEnd: new Date(now + 4 * 3600_000).toISOString(),
        preparedAt: new Date(now - 3600_000).toISOString(),
        bestBefore: new Date(now + 12 * 3600_000).toISOString(),
        allergens: ['GLUTEN'],
        dietaryTags: ['VEG', 'VEGAN'],
        storageInstructions: 'Keep in dry paper bag',
        collectionInstructions: 'Show QR at side window',
        publishImmediately: true,
        ...overrides,
      })
      .expect(201);
    return res.body;
  }

  test('1. End-to-end journey: KYC gate -> publish -> spatial discover -> reserve -> pay -> QR collect -> review', async () => {
    const unverifiedReg = await request(app.getHttpServer())
      .post(`${prefix}/auth/register/merchant`)
      .send({
        email: 'unverified-e2e@test.local',
        password: 'MerchantPass123!',
        fullName: 'Pending Owner',
        phone: '+919800009999',
        businessName: 'Pending Cafe',
        businessType: 'CAFE',
        fssaiLicenseNo: '112200334455',
        location: {
          name: 'Indiranagar Spot',
          addressLine1: '12th Main Indiranagar',
          neighborhood: 'Indiranagar',
          city: 'Bengaluru',
          postalCode: '560038',
          lat: 12.9784,
          lng: 77.6408,
          pickupInstructions: 'Bar counter',
        },
      })
      .expect(201);

    const pendingToken = unverifiedReg.body.accessToken as string;
    const pendingMerchantId = unverifiedReg.body.user.merchantId as string;
    const pendingMe = await request(app.getHttpServer())
      .get(`${prefix}/merchant/me`)
      .set('Authorization', `Bearer ${pendingToken}`)
      .expect(200);
    const pendingLocId = pendingMe.body.locations[0].id as string;

    // Unverified merchant cannot publish ACTIVE listing
    const now = Date.now();
    await request(app.getHttpServer())
      .post(`${prefix}/merchant/listings`)
      .set('Authorization', `Bearer ${pendingToken}`)
      .send({
        locationId: pendingLocId,
        title: 'Blocked Until Verified',
        description: 'Should fail until KYC approved',
        category: 'CAFE',
        imageUrl: 'https://images.unsplash.com/photo-1528735602780-2552fd46c7af?w=800',
        originalPricePaise: 20000,
        discountedPricePaise: 10000,
        totalQty: 5,
        pickupStart: new Date(now - 600_000).toISOString(),
        pickupEnd: new Date(now + 7200_000).toISOString(),
        preparedAt: new Date(now - 1800_000).toISOString(),
        bestBefore: new Date(now + 10800_000).toISOString(),
        allergens: ['DAIRY'],
        dietaryTags: ['VEG'],
        storageInstructions: 'Keep chilled',
        collectionInstructions: 'Ask barista',
        publishImmediately: true,
      })
      .expect(403);

    // Admin verifies merchant
    await request(app.getHttpServer())
      .post(`${prefix}/admin/merchants/${pendingMerchantId}/verify`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'VERIFIED', notes: 'Approved for E2E' })
      .expect(201);

    // Merchant publishes listing now
    const listing = await publishListing(pendingToken, pendingLocId, {
      title: 'E2E Croissant Box',
      totalQty: 5,
      allergens: ['GLUTEN', 'DAIRY'],
    });

    // Customer discovers nearby + allergen filter
    const cust = await registerCustomer('e2e');
    const discOk = await request(app.getHttpServer())
      .get(`${prefix}/discovery/listings?lat=12.9784&lng=77.6408&radiusKm=5&excludeAllergen=PEANUTS`)
      .expect(200);
    expect(discOk.body.items.some((i: any) => i.id === listing.id)).toBe(true);

    const discFilteredOut = await request(app.getHttpServer())
      .get(`${prefix}/discovery/listings?lat=12.9784&lng=77.6408&radiusKm=5&excludeAllergen=GLUTEN`)
      .expect(200);
    expect(discFilteredOut.body.items.some((i: any) => i.id === listing.id)).toBe(false);

    // Customer reserves 2 units
    const resOrder = await request(app.getHttpServer())
      .post(`${prefix}/reservations`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({
        locationId: pendingLocId,
        items: [{ listingId: listing.id, quantity: 2 }],
      })
      .expect(201);
    const orderId = resOrder.body.id as string;
    expect(resOrder.body.status).toBe('RESERVED');

    // Customer initiates & completes HMAC-verified Razorpay checkout
    const initPay = await request(app.getHttpServer())
      .post(`${prefix}/orders/${orderId}/payment/initiate`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({ idempotencyKey: `idem-${orderId}` })
      .expect(201);

    const gwPaymentId = `pay_e2e_${crypto.randomBytes(4).toString('hex')}`;
    const sig = hmacSha256Hex(
      config.RAZORPAY_KEY_SECRET,
      `${initPay.body.gatewayOrderId}|${gwPaymentId}`,
    );

    const verifyPay = await request(app.getHttpServer())
      .post(`${prefix}/orders/${orderId}/payment/verify`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({
        gatewayOrderId: initPay.body.gatewayOrderId,
        gatewayPaymentId: gwPaymentId,
        signature: sig,
      })
      .expect(200);

    expect(verifyPay.body.status).toBe('CONFIRMED');
    expect(verifyPay.body.qrToken).toMatch(/^DZ1\./);
    const qrToken = verifyPay.body.qrToken as string;

    // Merchant scans QR -> order marked COLLECTED
    const scanRes = await request(app.getHttpServer())
      .post(`${prefix}/merchant/qr/verify`)
      .set('Authorization', `Bearer ${pendingToken}`)
      .send({ qrToken })
      .expect(200);
    expect(scanRes.body.status).toBe('COLLECTED');

    // Second scan fails with 409 Conflict
    await request(app.getHttpServer())
      .post(`${prefix}/merchant/qr/verify`)
      .set('Authorization', `Bearer ${pendingToken}`)
      .send({ qrToken })
      .expect(409);

    // Customer submits review
    const reviewRes = await request(app.getHttpServer())
      .post(`${prefix}/reviews`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({ orderId, rating: 5, comment: 'Warm and crisp pastries!' })
      .expect(201);
    expect(reviewRes.body.locationAvgRating).toBe(5);

    // Analytics & inventory check
    const analytics = await request(app.getHttpServer())
      .get(`${prefix}/merchant/analytics`)
      .set('Authorization', `Bearer ${pendingToken}`)
      .expect(200);
    expect(analytics.body.orders.collectedOrders).toBe(1);
    expect(analytics.body.inventory.rescuedUnits).toBe(2);
  });

  test('2. High concurrency reservations: 80 concurrent buyers vs 5 units yields 0 oversell', async () => {
    const merchant = await registerVerifiedMerchant('conc-res');
    const listing = await publishListing(merchant.token, merchant.locationId, {
      title: 'Limited 5-Unit Deal',
      totalQty: 5,
      maxPerOrder: 1,
    });

    // Create 10 distinct customers and fire 80 simultaneous reservation requests
    const customers = await Promise.all(
      Array.from({ length: 10 }, (_, idx) => registerCustomer(`cr-${idx}`)),
    );

    const responses = await Promise.all(
      Array.from({ length: 80 }, (_, idx) =>
        request(app.getHttpServer())
          .post(`${prefix}/reservations`)
          .set('Authorization', `Bearer ${customers[idx % customers.length]!.token}`)
          .send({
            locationId: merchant.locationId,
            items: [{ listingId: listing.id, quantity: 1 }],
          }),
      ),
    );

    const successes = responses.filter((r) => r.status === 201);
    const conflicts = responses.filter((r) => r.status === 409);
    expect(successes.length).toBe(5);
    expect(conflicts.length).toBe(75);

    const [row] = await db.query<any[]>(
      'SELECT available_qty, reserved_qty, collected_qty, status FROM food_listings WHERE id = ?',
      [listing.id],
    );
    expect(Number(row.available_qty)).toBe(0);
    expect(Number(row.reserved_qty)).toBe(5);
    expect(row.status).toBe('SOLD_OUT');
  });

  test('3. High concurrency QR scans: 35 simultaneous scans -> exactly 1 collected, 34 rejected', async () => {
    const merchant = await registerVerifiedMerchant('conc-qr');
    const listing = await publishListing(merchant.token, merchant.locationId, {
      title: 'Single-Use QR Item',
      totalQty: 3,
    });
    const cust = await registerCustomer('cqr');

    const res = await request(app.getHttpServer())
      .post(`${prefix}/reservations`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({
        locationId: merchant.locationId,
        items: [{ listingId: listing.id, quantity: 1 }],
      })
      .expect(201);

    const simPay = await request(app.getHttpServer())
      .post(`${prefix}/orders/${res.body.id}/payment/simulate`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({ outcome: 'success' })
      .expect(200);

    const qrToken = simPay.body.qrToken as string;
    const scanResponses = await Promise.all(
      Array.from({ length: 35 }, () =>
        request(app.getHttpServer())
          .post(`${prefix}/merchant/qr/verify`)
          .set('Authorization', `Bearer ${merchant.token}`)
          .send({ qrToken }),
      ),
    );

    const collected = scanResponses.filter((r) => r.status === 200);
    const alreadyUsed = scanResponses.filter((r) => r.status === 409);
    expect(collected.length).toBe(1);
    expect(alreadyUsed.length).toBe(34);
  });

  test('4. Cross-merchant and location-scoped staff isolation', async () => {
    const m1 = await registerVerifiedMerchant('iso-1');
    const m2 = await registerVerifiedMerchant('iso-2');

    // Add second location to m1 and staff scoped strictly to location 1
    const loc2Res = await request(app.getHttpServer())
      .post(`${prefix}/merchant/locations`)
      .set('Authorization', `Bearer ${m1.token}`)
      .send({
        name: 'Koramangala Branch',
        addressLine1: '80 Feet Road',
        neighborhood: 'Koramangala',
        city: 'Bengaluru',
        postalCode: '560034',
        lat: 12.9352,
        lng: 77.6245,
        pickupInstructions: 'Side desk',
      })
      .expect(201);
    const loc2Id = loc2Res.body.id as string;

    await request(app.getHttpServer())
      .post(`${prefix}/merchant/staff`)
      .set('Authorization', `Bearer ${m1.token}`)
      .send({
        email: 'staff-loc1@test.local',
        password: 'StaffPass123!',
        fullName: 'Loc1 Counter',
        locationId: m1.locationId,
        staffRole: 'COUNTER_STAFF',
      })
      .expect(201);

    const staffLogin = await request(app.getHttpServer())
      .post(`${prefix}/auth/login`)
      .send({ email: 'staff-loc1@test.local', password: 'StaffPass123!' })
      .expect(200);
    const loc1StaffToken = staffLogin.body.accessToken as string;

    const listingLoc2 = await publishListing(m1.token, loc2Id, { title: 'Loc2 Cake', totalQty: 2 });
    const cust = await registerCustomer('iso-c');

    // Rule #2: Cannot combine items across two locations in one order
    const listingLoc1 = await publishListing(m1.token, m1.locationId, { title: 'Loc1 Bread', totalQty: 2 });
    await request(app.getHttpServer())
      .post(`${prefix}/reservations`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({
        locationId: m1.locationId,
        items: [
          { listingId: listingLoc1.id, quantity: 1 },
          { listingId: listingLoc2.id, quantity: 1 },
        ],
      })
      .expect(400);

    const orderLoc2 = await request(app.getHttpServer())
      .post(`${prefix}/reservations`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({
        locationId: loc2Id,
        items: [{ listingId: listingLoc2.id, quantity: 1 }],
      })
      .expect(201);

    const paid = await request(app.getHttpServer())
      .post(`${prefix}/orders/${orderLoc2.body.id}/payment/simulate`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({ outcome: 'success' })
      .expect(200);

    // Merchant 2 cannot scan Merchant 1's QR
    await request(app.getHttpServer())
      .post(`${prefix}/merchant/qr/verify`)
      .set('Authorization', `Bearer ${m2.token}`)
      .send({ qrToken: paid.body.qrToken })
      .expect(403);

    // Location 1 staff cannot scan Location 2's QR
    await request(app.getHttpServer())
      .post(`${prefix}/merchant/qr/verify`)
      .set('Authorization', `Bearer ${loc1StaffToken}`)
      .send({ qrToken: paid.body.qrToken })
      .expect(403);

    // Merchant 1 owner CAN scan Location 2's QR
    await request(app.getHttpServer())
      .post(`${prefix}/merchant/qr/verify`)
      .set('Authorization', `Bearer ${m1.token}`)
      .send({ qrToken: paid.body.qrToken })
      .expect(200);
  });

  test('5. Reservation expiry via SKIP LOCKED worker releases inventory back to ACTIVE', async () => {
    const merchant = await registerVerifiedMerchant('exp');
    const listing = await publishListing(merchant.token, merchant.locationId, {
      title: 'Expiring Hold Tart',
      totalQty: 2,
    });
    const cust = await registerCustomer('exp-c');

    const res = await request(app.getHttpServer())
      .post(`${prefix}/reservations`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({
        locationId: merchant.locationId,
        items: [{ listingId: listing.id, quantity: 2 }],
      })
      .expect(201);

    const [soldOutRow] = await db.query<any[]>(
      'SELECT available_qty, reserved_qty, status FROM food_listings WHERE id = ?',
      [listing.id],
    );
    expect(Number(soldOutRow.available_qty)).toBe(0);
    expect(soldOutRow.status).toBe('SOLD_OUT');

    // Fast-forward DB deadline to simulate 5 minutes elapsing
    await db.execute(
      'UPDATE orders SET reservation_expires_at = DATE_SUB(NOW(3), INTERVAL 5 SECOND) WHERE id = ?',
      [res.body.id],
    );
    await db.execute(
      "UPDATE background_jobs SET run_at = DATE_SUB(NOW(3), INTERVAL 5 SECOND) WHERE dedupe_key = ?",
      [`expire:${res.body.id}`],
    );

    const processed = await jobsWorker.runOnce();
    expect(processed).toBeGreaterThanOrEqual(1);

    const [restoredRow] = await db.query<any[]>(
      'SELECT available_qty, reserved_qty, status FROM food_listings WHERE id = ?',
      [listing.id],
    );
    expect(Number(restoredRow.available_qty)).toBe(2);
    expect(Number(restoredRow.reserved_qty)).toBe(0);
    expect(restoredRow.status).toBe('ACTIVE');

    const [orderRow] = await db.query<any[]>(
      'SELECT status FROM orders WHERE id = ?',
      [res.body.id],
    );
    expect(orderRow.status).toBe('EXPIRED');
  });

  test('6. Duplicate webhooks, invalid webhook signature & delayed capture auto-refund', async () => {
    const merchant = await registerVerifiedMerchant('wh');
    const listing = await publishListing(merchant.token, merchant.locationId, {
      title: 'Webhook Resilience Bag',
      totalQty: 4,
    });
    const cust = await registerCustomer('wh-c');

    // 6a: Duplicate webhook storm
    const res1 = await request(app.getHttpServer())
      .post(`${prefix}/reservations`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({
        locationId: merchant.locationId,
        items: [{ listingId: listing.id, quantity: 1 }],
      })
      .expect(201);

    const init1 = await request(app.getHttpServer())
      .post(`${prefix}/orders/${res1.body.id}/payment/initiate`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({})
      .expect(201);

    const webhookBody = {
      id: `evt_storm_${crypto.randomBytes(4).toString('hex')}`,
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: `pay_storm_${crypto.randomBytes(4).toString('hex')}`,
            order_id: init1.body.gatewayOrderId,
            amount: init1.body.amountPaise,
            currency: 'INR',
          },
        },
      },
    };
    const raw = JSON.stringify(webhookBody);
    const validSig = hmacSha256Hex(config.RAZORPAY_WEBHOOK_SECRET, raw);

    // Invalid signature rejected
    await request(app.getHttpServer())
      .post(`${prefix}/payments/webhooks/razorpay`)
      .set('X-Razorpay-Signature', 'tampered_sig')
      .set('X-Razorpay-Event-Id', webhookBody.id)
      .send(webhookBody)
      .expect(401);

    // 10 concurrent identical webhooks -> 1 processed, 9 deduplicated
    const whResponses = await Promise.all(
      Array.from({ length: 10 }, () =>
        request(app.getHttpServer())
          .post(`${prefix}/payments/webhooks/razorpay`)
          .set('Content-Type', 'application/json')
          .set('X-Razorpay-Signature', validSig)
          .set('X-Razorpay-Event-Id', webhookBody.id)
          .send(raw),
      ),
    );
    expect(whResponses.every((r) => r.status === 200)).toBe(true);
    const nonDupes = whResponses.filter((r) => r.body.deduplicated === false);
    const dupes = whResponses.filter((r) => r.body.deduplicated === true);
    expect(nonDupes.length).toBe(1);
    expect(dupes.length).toBe(9);

    // 6b: Delayed capture arriving AFTER reservation already expired -> AUTO_REFUND without oversell
    const res2 = await request(app.getHttpServer())
      .post(`${prefix}/reservations`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({
        locationId: merchant.locationId,
        items: [{ listingId: listing.id, quantity: 1 }],
      })
      .expect(201);

    const delayedRes = await request(app.getHttpServer())
      .post(`${prefix}/orders/${res2.body.id}/payment/simulate`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({ outcome: 'delayed_after_expiry' })
      .expect(200);
    expect(delayedRes.body.delayedRes.status).toBe('REFUND_REQUIRED');

    await jobsWorker.runOnce();
    const [refundedOrder] = await db.query<any[]>(
      'SELECT status FROM orders WHERE id = ?',
      [res2.body.id],
    );
    expect(refundedOrder.status).toBe('REFUNDED');
  });

  test('7. Refresh token rotation and reuse detection revokes compromised token family', async () => {
    const cust = await registerCustomer('rt');
    const r1 = cust.refreshToken;

    const refreshRes = await request(app.getHttpServer())
      .post(`${prefix}/auth/refresh`)
      .send({ refreshToken: r1 })
      .expect(200);
    const r2 = refreshRes.body.refreshToken as string;
    expect(r2).not.toBe(r1);

    // Replaying revoked R1 triggers family revocation
    await request(app.getHttpServer())
      .post(`${prefix}/auth/refresh`)
      .send({ refreshToken: r1 })
      .expect(401);

    // Even R2 is now revoked!
    await request(app.getHttpServer())
      .post(`${prefix}/auth/refresh`)
      .send({ refreshToken: r2 })
      .expect(401);
  });
});
