import { Secret, TOTP } from 'otpauth';
import { ReservationsService } from '../../src/modules/reservations/reservations.service';
import { PaymentsService } from '../../src/modules/payments/payments.service';
import { METHOD_METADATA } from '@nestjs/common/constants';
import { ModulesContainer, Reflector } from '@nestjs/core';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host';
import { JwtAuthGuard } from '../../src/modules/auth/auth.guard';
import { PUBLIC_KEY, ROLES_KEY } from '../../src/modules/auth/auth.decorators';
import { NotificationsService } from '../../src/modules/notifications/notifications.service';
import { Msg91Provider } from '../../src/common/sms/msg91-sms.provider';
import { ObservabilityService } from '../../src/modules/observability/observability.service';
import { QrCollectionService } from '../../src/modules/qr-collection/qr-collection.service';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { INestApplication, Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import mysql from 'mysql2/promise';
import request from 'supertest';
import { configureApp } from '../../src/app.bootstrap';
import { AppModule } from '../../src/app.module';
import {
  decryptField,
  encryptField,
  hashPassword,
  hashPhoneOtp,
  hmacSha256Hex,
  sha256Hex,
} from '../../src/common/crypto';
import { SMS_PROVIDER, SmsProvider } from '../../src/common/sms/sms-provider.interface';
import { getAppConfig } from '../../src/config/env';
import { APP_CONFIG, DatabaseService } from '../../src/database/database.service';
import { runMigrations } from '../../src/database/migrator';
import { JobsWorkerService } from '../../src/modules/jobs/jobs-worker.service';
import { NoShowService } from '../../src/modules/no-show/no-show.service';
import {
  PAYMENT_GATEWAY,
  PaymentGateway,
} from '../../src/modules/payments/payment-gateway.interface';
import { PayoutsService } from '../../src/modules/payouts/payouts.service';
import { RefundsService } from '../../src/modules/payments/refunds.service';
import { signCheckoutToken } from '../../src/modules/payments/checkout-token.util';

describe('Dezzlr Reservation-Fee Marketplace Integration & Concurrency Suite', () => {
  let app: INestApplication;
  let db: DatabaseService;
  let jobsWorker: JobsWorkerService;
  let noShowService: NoShowService;
  let payoutsService: PayoutsService;
  let refundsService: RefundsService;
  let paymentGateway: PaymentGateway;
  let adminToken: string;
  let config: ReturnType<typeof getAppConfig>;
  let uploadTmpDir: string;

  const prefix = '/api/v1';

  beforeAll(async () => {
    uploadTmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'dezzlr-it-uploads-'));
    process.env.NODE_ENV = 'test';
    process.env.DB_NAME = 'dezzlr_test';
    process.env.DB_POOL_SIZE = '40';
    process.env.JOB_WORKER_ENABLED = 'false';
    process.env.PAYMENT_PROVIDER = 'simulated_razorpay';
    process.env.GOOGLE_AUTH_MODE = 'simulated';
    process.env.RESERVATION_TTL_SECONDS = '300';
    process.env.RESERVATION_EXPIRY_GRACE_SECONDS = '0';
    process.env.PRIVATE_UPLOAD_DIR = uploadTmpDir;

    config = getAppConfig(true);
    await runMigrations(config);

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
        'pilot_daily_usage', 'pickup_attempt_budget', 'consent_events',
        'audit_logs',
        'background_jobs',
        'food_listings',
        'food_safety_incidents',
        'media_assets',
        'merchant_documents',
        'merchant_locations',
        'merchant_payables',
        'merchant_payout_accounts',
        'merchant_profile_requests',
        'merchant_settlements',
        'merchant_staff',
        'merchants',
        'notifications',
        'order_disputes',
        'order_events',
        'order_items',
        'orders',
        'duplicate_payment_refunds',
        'payment_attempts',
        'payment_webhook_events',
        'products',
        'email_verification_otps',
        'password_reset_otps',
        'password_reset_tokens',
        'payout_batch_items',
        'payout_batches',
        'phone_verification_otps',
        'sms_daily_usage',
        'push_tokens',
        'refresh_tokens',
        'refunds',
        'reviews',
        'support_tickets',
        'user_favorites',
        'users',
      ];
      for (const t of tables) {
        await conn.query(`TRUNCATE TABLE ${t}`);
      }
      // This suite creates hundreds of unrelated shops and reservations in one schema.
      // Assert the production defaults first, then exercise the same gates at fixture scale.
      const [limits] = await conn.query<mysql.RowDataPacket[]>("SELECT max_order_value_paise,max_daily_orders,max_active_shops FROM platform_settings WHERE id='default'");
      expect(limits[0]).toMatchObject({max_order_value_paise:30000,max_daily_orders:15,max_active_shops:5});
      await conn.execute("UPDATE platform_settings SET max_order_value_paise=2147483647,max_daily_orders=10000,max_active_shops=1000 WHERE id='default'");
      // Restore default Lakhimpur / 5% [₹5..₹15] fee config cleanly
      await conn.execute(
        `UPDATE platform_settings
         SET fee_percent_bps = 500,
             fee_min_paise = 500,
             fee_max_paise = 1500,
             tax_mode = 'UNCONFIGURED_PENDING_CA_REVIEW',
             tax_rate_bps = 0,
             payout_hold_hours = 24,
             max_open_holds_per_user = 1,
             last_hold_reset_at = NOW(3),
             last_noshow_recompute_at = NOW(3)
         WHERE id = 'default'`,
      );
      await conn.query('SET FOREIGN_KEY_CHECKS = 1');

      await conn.execute(
        `INSERT INTO users (id, email, phone, phone_verified_at, password_hash, full_name, role, status)
         VALUES (?, 'admin@test.local', '+919900000001', NOW(3), ?, 'Test Admin', 'ADMIN', 'ACTIVE')`,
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
    noShowService = app.get(NoShowService);
    payoutsService = app.get(PayoutsService);
    refundsService = app.get(RefundsService);
    paymentGateway = app.get<PaymentGateway>(PAYMENT_GATEWAY);

    const adminLogin = await request(app.getHttpServer())
      .post(`${prefix}/auth/login`)
      .send({ email: 'admin@test.local', password: 'AdminTest123!' })
      .expect(200);
    adminToken = adminLogin.body.accessToken;
  });

  it('binds admin sessions to a single factor and rejects concurrent code reuse', async () => {
    const cfg = app.get<typeof config>(APP_CONFIG);
    const secret = new Secret({size:20});
    const [admin] = await db.query<any[]>("SELECT id,email FROM users WHERE role='ADMIN' LIMIT 1");
    const password = crypto.randomBytes(24).toString('hex');
    const [previous] = await db.query<any[]>('SELECT password_hash FROM users WHERE id=?',[admin.id]);
    await db.execute('UPDATE users SET password_hash=? WHERE id=?',[hashPassword(password),admin.id]);
    const login = (authenticatorCode?: string) => request(app.getHttpServer())
      .post(prefix+'/auth/login').send({email:admin.email,password,authenticatorCode});
    const old = await login().expect(200);
    const saved = { ADMIN_TOTP_USER_ID:cfg.ADMIN_TOTP_USER_ID, ADMIN_TOTP_SECRET:cfg.ADMIN_TOTP_SECRET };
    try {
      cfg.ADMIN_TOTP_SECRET = secret.base32;
      cfg.ADMIN_TOTP_USER_ID = crypto.randomUUID();
      const code = new TOTP({secret}).generate();
      await login(code).expect(401);
      cfg.ADMIN_TOTP_USER_ID = admin.id;
      await login().expect(401);
      const replies = await Promise.all([login(code),login(code)]);
      expect(replies.map(r=>r.status).sort()).toEqual([200,401]);
      const me = (token:string) => request(app.getHttpServer()).get(prefix+'/auth/me')
        .set('Authorization','Bearer '+token);
      await me(old.body.accessToken).expect(401);
      await me(replies.find(r=>r.status===200)!.body.accessToken).expect(200);
      await request(app.getHttpServer()).post(prefix+'/auth/refresh')
        .send({refreshToken:old.body.refreshToken}).expect(401);
    } finally {
      Object.assign(cfg,saved);
      await db.execute('UPDATE users SET password_hash=? WHERE id=?',[previous.password_hash,admin.id]);
    }
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
    if (uploadTmpDir) {
      await fs.rm(uploadTmpDir, { recursive: true, force: true });
    }
  });

  it('keeps unmatched request identifiers and query values out of HTTP diagnostics', async () => {
    const logs = jest.spyOn(app.get(ObservabilityService), 'log');
    try {
      const response = await request(app.getHttpServer()).get(`${prefix}/unknown-private-id?token=private-value`)
        .set('x-request-id', 'private-header').expect(404);
      expect(response.body).toMatchObject({ path: 'unmatched', requestId: response.headers['x-request-id'] });
      expect(logs).toHaveBeenCalledWith('info', 'http_request', expect.objectContaining({
        requestId: response.headers['x-request-id'], statusCode: 404, path: 'unmatched',
      }));
      expect(JSON.stringify([response.body, logs.mock.calls])).not.toContain('private-');
    } finally {
      logs.mockRestore();
    }
  });

  it('uses the configured browser origins for CORS and auth writes, preserving native JSON', async () => {
    const origin = config.CORS_ORIGINS.split(',')[0]!.trim();
    const route = `${prefix}/auth/logout`;
    await request(app.getHttpServer()).options(route)
      .set('Origin', origin).set('Access-Control-Request-Method', 'POST')
      .expect('access-control-allow-origin', origin)
      .expect('access-control-allow-credentials', 'true').expect(204);
    await request(app.getHttpServer()).post(route)
      .set('Origin', origin).send({}).expect(200);
    await request(app.getHttpServer()).post(route)
      .set('X-Client-Platform', 'mobile').send({}).expect(200);
    for (const source of ['null', 'https://unlisted.example']) {
      const result = await request(app.getHttpServer()).post(route)
        .set('Origin', source).send({}).expect(403);
      expect(result.headers['access-control-allow-origin']).toBeUndefined();
      expect(result.headers['set-cookie']).toBeUndefined();
    }
    await request(app.getHttpServer()).post(route).type('form').send({}).expect(403);
  });

  it('validates partial refund paise as safe integers before order lookup', async () => {
    const response = await request(app.getHttpServer())
      .post(`${prefix}/orders/${crypto.randomUUID()}/refund`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Rounding check', kind: 'PARTIAL', amountPaise: Number.MAX_SAFE_INTEGER + 1 })
      .expect(400);
    expect(response.body.code).toBe('VALIDATION_ERROR');
    expect(response.body.details.fieldErrors.amountPaise).toBeDefined();
  });

  async function registerVerifiedMerchant(
    tag: string,
    lat = 27.9462,
    lng = 80.7787,
  ) {
    const regRes = await request(app.getHttpServer())
      .post(`${prefix}/auth/register/merchant`)
      .send({
        email: `merchant-${tag}@test.local`,
        password: 'MerchantPass123!',
        fullName: `Owner ${tag}`,
        phone: '+919800112233',
        businessName: `Bakery ${tag}`,
        businessType: 'BAKERY',
        fssaiLicenseNo: `1272400000${tag.slice(0, 4)}`,
        fssaiValidUntil: '2028-12-31',
        location: {
          name: `Sadar Bazar Branch ${tag}`,
          addressLine1: 'Station Road, Sadar Bazar',
          neighborhood: 'Sadar Bazar',
          city: 'Lakhimpur',
          postalCode: '262701',
          lat,
          lng,
          pickupInstructions: 'Counter 1 — pay food amount directly',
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

    // Upload private KYC PDF via multipart endpoint
    const uploadRes = await request(app.getHttpServer())
      .post(`${prefix}/merchant/documents/upload`)
      .set('Authorization', `Bearer ${token}`)
      .field('docType', 'FSSAI_LICENSE')
      .field('documentNumber', `FSSAI-${tag}`)
      .attach('file', Buffer.from('%PDF-1.7\n%dezzlr-kyc\n', 'utf8'), {
        filename: 'fssai-cert.pdf',
        contentType: 'application/pdf',
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`${prefix}/admin/merchants/${merchantId}/verify`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        status: 'VERIFIED',
        notes: 'FSSAI verified',
        fssaiValidUntil: '2028-12-31',
      })
      .expect(201);

    return {
      token,
      merchantId,
      locationId,
      docId: uploadRes.body.id as string,
      owner: { ...regRes.body.user, merchantId },
    };
  }

  let customerPhoneSeq = 1;

  async function registerCustomer(
    tag: string,
    options?: { verifyPhone?: boolean; phone?: string },
  ) {
    const phone =
      options?.phone ?? `+9191${String(customerPhoneSeq++).padStart(8, '0')}`;
    const res = await request(app.getHttpServer())
      .post(`${prefix}/auth/register/customer`)
      .send({
        noticeVersion:'pilot-1',
        email: `cust-${tag}@test.local`,
        password: 'CustomerPass123!',
        fullName: `Customer ${tag}`,
        phone,
      })
      .expect(201);
    const token = res.body.accessToken as string;

    if (options?.verifyPhone !== false) {
      const otpReq = await request(app.getHttpServer())
        .post(`${prefix}/auth/phone/request-otp`)
        .set('Authorization', `Bearer ${token}`)
        .send({ phone })
        .expect(201);
      await request(app.getHttpServer())
        .post(`${prefix}/auth/phone/verify-otp`)
        .set('Authorization', `Bearer ${token}`)
        .send({ phone, otp: otpReq.body.devOtpPreview })
        .expect(200);
    }

    return {
      token,
      refreshToken: res.body.refreshToken as string,
      userId: res.body.user.id as string,
      phone,
    };
  }

  function futurePickupWindow() {
    const now = Date.now();
    return {
      pickupStart: new Date(now + 2 * 3600_000).toISOString(),
      pickupEnd: new Date(now + 3 * 3600_000).toISOString(),
    };
  }

  it('limits password guesses across case variants on the same account', async () => {
    const tag = crypto.randomUUID().slice(0,8);
    const customer = await registerCustomer(tag, {verifyPhone:false});
    const email = 'cust-'+tag+'@test.local';
    const attempt = (address:string) => request(app.getHttpServer()).post(prefix+'/auth/login')
      .send({email:address,password:'invalid-attempt'});
    for (let i=0; i<5; i++) await attempt(i%2 ? email : email.toUpperCase()).expect(401);
    await attempt(email).expect(429);
    await attempt('other@example.invalid').expect(401);
    await db.execute("UPDATE audit_logs SET created_at=UTC_TIMESTAMP()-INTERVAL 6 MINUTE WHERE entity_type='LOGIN' AND entity_id=?", [customer.userId]);
    await attempt(email).expect(401);
  });

  it('keeps the one-hour fixture exact across a clock tick', () => {
    const now = Date.now();
    const clock = jest.spyOn(Date, 'now').mockReturnValueOnce(now).mockReturnValue(now + 1);
    try {
      const slot = futurePickupWindow();
      expect(Date.parse(slot.pickupEnd) - Date.parse(slot.pickupStart)).toBe(3600_000);
    } finally {
      clock.mockRestore();
    }
  });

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
        title: 'Sadar Sourdough Boule',
        description: 'Freshly baked surplus country sourdough loaf',
        category: 'BAKERY',
        listingType: 'ITEM',
        imageUrl: '/assets/food-bakery.svg',
        originalPricePaise: 30000,
        discountedPricePaise: 15000, // ₹150 food price -> ₹8 reservation fee!
        totalQty: 5,
        maxPerOrder: 3,
        pickupStart: new Date(now + 120_000).toISOString(),
        pickupEnd: new Date(now + 3_720_000).toISOString(),
        preparedAt: new Date(now - 3600_000).toISOString(),
        bestBefore: new Date(now + 12 * 3600_000).toISOString(),
        allergens: ['GLUTEN'],
        dietaryTags: ['VEG', 'VEGAN'],
        storageInstructions: 'Keep in dry paper bag',
        collectionInstructions: 'Show QR at side window and pay food balance via UPI/cash',
        batchCode: 'BATCH-LMP-01',
        publishImmediately: true,
        ...overrides,
      })
      .expect(201);
    return res.body;
  }

  test('1. KYC gate, Lakhimpur discovery, full prepayment, two-step QR pickup and review', async () => {
    const unverifiedReg = await request(app.getHttpServer())
      .post(`${prefix}/auth/register/merchant`)
      .send({
        email: 'unverified-e2e@test.local',
        password: 'MerchantPass123!',
        fullName: 'Pending Owner',
        phone: '+919800009999',
        businessName: 'Pending Civil Lines Cafe',
        businessType: 'CAFE',
        fssaiLicenseNo: '12724009990001',
        fssaiValidUntil: '2028-12-31',
        location: {
          name: 'Civil Lines Spot',
          addressLine1: 'Hospital Road, Civil Lines',
          neighborhood: 'Civil Lines',
          city: 'Lakhimpur',
          postalCode: '262701',
          lat: 27.951,
          lng: 80.7815,
          pickupInstructions: 'Counter desk',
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

    // Legacy arbitrary public URL KYC submission must be rejected
    await request(app.getHttpServer())
      .post(`${prefix}/merchant/documents`)
      .set('Authorization', `Bearer ${pendingToken}`)
      .send({
        docType: 'FSSAI_LICENSE',
        documentNumber: '123456',
        fileName: 'evil.pdf',
        fileUrl: 'https://evil.example/evil.pdf',
      })
      .expect(400);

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
        imageUrl: '/assets/food-cafe.svg',
        originalPricePaise: 20000,
        discountedPricePaise: 10000,
        totalQty: 5,
        pickupStart: new Date(now + 120_000).toISOString(),
        pickupEnd: new Date(now + 3_720_000).toISOString(),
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
      .send({
        status: 'VERIFIED',
        notes: 'Approved for Lakhimpur E2E',
        fssaiValidUntil: '2028-12-31',
      })
      .expect(201);

    // Publish ₹150 listing -> reservation fee should be ₹8 (800 paise)
    const listing = await publishListing(pendingToken, pendingLocId, {
      title: 'E2E Croissant Box',
      discountedPricePaise: 15000,
      totalQty: 5,
      allergens: ['GLUTEN', 'DAIRY'],
      dietaryTags: ['VEG'],
    });

    // Customer discovers in Lakhimpur (using default coords & radius) + allergen exclusion
    const cust = await registerCustomer('e2e');
    const discOk = await request(app.getHttpServer())
      .get(`${prefix}/discovery/listings?excludeAllergen=PEANUTS`)
      .expect(200);
    const found = discOk.body.items.find((i: any) => i.id === listing.id);
    expect(found).toBeDefined();
    expect(found.estimatedReservationFeePaise).toBe(800);
    expect(found.estimatedPayAtPickupPaise).toBe(15000);

    const discFilteredOut = await request(app.getHttpServer())
      .get(`${prefix}/discovery/listings?excludeAllergen=GLUTEN`)
      .expect(200);
    expect(discFilteredOut.body.items.some((i: any) => i.id === listing.id)).toBe(false);

    // Reserve 1 unit (₹150 food price -> ₹8 platform fee = 800 paise -> ₹158 total = 15800 paise)
    const resOrder = await request(app.getHttpServer())
      .post(`${prefix}/reservations`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({
        locationId: pendingLocId,
        items: [{ listingId: listing.id, quantity: 1 }],
      })
      .expect(201);

    const orderId = resOrder.body.id as string;
    expect(resOrder.body.status).toBe('FEE_PENDING');
    expect(resOrder.body.foodSubtotalPaise).toBe(15000);
    expect(resOrder.body.platformFeePaise).toBe(800);
    expect(resOrder.body.platformFeeTaxPaise).toBe(0);
    expect(resOrder.body.totalPayablePaise).toBe(15800);
    expect(resOrder.body.amountChargedPaise).toBe(15800);
    expect(resOrder.body.refundedPaise).toBe(0);
    expect(resOrder.body.payAtPickupPaise).toBe(0);
    expect(resOrder.body.reservationFeePaise).toBe(800);
    expect(resOrder.body.amountCollectedByDezzlrPaise).toBe(15800);

    // Payment gateway charges full prepaid total ₹158 (15800 paise = food + platform fee + tax)
    const initPay = await request(app.getHttpServer())
      .post(`${prefix}/orders/${orderId}/payment/initiate`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({ idempotencyKey: `idem-${orderId}` })
      .expect(201);
    expect(initPay.body.amountPaise).toBe(15800);
    expect(initPay.body.payNowPaise).toBe(15800);
    expect(initPay.body.payAtPickupPaise).toBe(0);

    // Idempotent re-initiation returns the exact same attempt & amount
    const initPayReplay = await request(app.getHttpServer())
      .post(`${prefix}/orders/${orderId}/payment/initiate`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({ idempotencyKey: `idem-${orderId}` })
      .expect(201);
    expect(initPayReplay.body.attemptId).toBe(initPay.body.attemptId);
    expect(initPayReplay.body.amountPaise).toBe(15800);

    const gwPaymentId = `pay_e2e_${crypto.randomBytes(4).toString('hex')}`;
    const sig = hmacSha256Hex(
      config.RAZORPAY_KEY_SECRET,
      `${initPay.body.gatewayOrderId}|${gwPaymentId}`,
    );

    // Simulate gateway-side capture before client calls /payment/verify
    await db.execute(
      `UPDATE payment_attempts
       SET gateway_payment_id = ?, raw_response_json = ?
       WHERE id = ?`,
      [
        gwPaymentId,
        JSON.stringify({
          simulatedGateway: {
            id: gwPaymentId,
            orderId: initPay.body.gatewayOrderId,
            status: 'captured',
            amountPaise: initPay.body.amountPaise,
            currency: 'INR',
            captured: true,
          },
        }),
        initPay.body.attemptId,
      ],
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
    expect(verifyPay.body.payNowPaise).toBe(15800);
    expect(verifyPay.body.payAtPickupPaise).toBe(0);
    expect(verifyPay.body.dezzlrReceiptNumber).toMatch(/^DZ-FEE-/);
    expect(verifyPay.body.qrToken).toMatch(/^DZ1\./);
    const qrToken = verifyPay.body.qrToken as string;

    const orderReload = await request(app.getHttpServer())
      .get(`${prefix}/orders/${orderId}`)
      .set('Authorization', `Bearer ${cust.token}`)
      .expect(200);
    expect(orderReload.body.foodSubtotalPaise).toBe(15000);
    expect(orderReload.body.platformFeePaise).toBe(800);
    expect(orderReload.body.platformFeeTaxPaise).toBe(0);
    expect(orderReload.body.totalPayablePaise).toBe(15800);
    expect(orderReload.body.amountChargedPaise).toBe(15800);
    expect(orderReload.body.refundedPaise).toBe(0);
    expect(orderReload.body.payAtPickupPaise).toBe(0);

    const notifs = await db.query<any[]>(
      'SELECT user_id, body FROM notifications WHERE metadata_json LIKE ? ORDER BY created_at ASC',
      [`%${orderId}%`],
    );
    const custNotif = notifs.find((n) => n.user_id === cust.userId);
    expect(custNotif?.body).toContain('Paid Rs 158.');
    expect(custNotif?.body).toContain('No cancellation after payment. Missed pickups are not refunded.');
    expect(custNotif?.body).not.toContain('pay ₹');

    // Step 1: Merchant inspects QR -> sees prepaid handover details (no counter food payable)
    const inspectRes = await request(app.getHttpServer())
      .post(`${prefix}/merchant/qr/inspect`)
      .set('Authorization', `Bearer ${pendingToken}`)
      .send({ qrToken })
      .expect(200);
    expect(inspectRes.body.prepaid).toBe(true);
    expect(inspectRes.body.paymentStatusLabel).toBe('Prepaid, hand over');
    expect(inspectRes.body.foodPayableAtMerchantPaise).toBeUndefined();
    expect(inspectRes.body.foodSubtotalPaise).toBe(15000);
    expect(inspectRes.body.amountChargedPaise).toBe(15800);
    expect(inspectRes.body.reservationFeePaidPaise).toBe(800);

    // Step 2: Merchant collection MUST fail without explicit food handover confirmation
    await request(app.getHttpServer())
      .post(`${prefix}/merchant/qr/collect`)
      .set('Authorization', `Bearer ${pendingToken}`)
      .send({ qrToken })
      .expect(400);

    // Merchant confirms prepaid handover -> COLLECTED
    const collectRes = await request(app.getHttpServer())
      .post(`${prefix}/merchant/qr/collect`)
      .set('Authorization', `Bearer ${pendingToken}`)
      .send({
        qrToken,
        foodHandedOverConfirmed: true,
      })
      .expect(200);
    expect(collectRes.body.status).toBe('COLLECTED');
    expect(collectRes.body.settlementOutcome).toBe('COLLECTED');
    expect(collectRes.body.paymentStatusLabel).toBe('Prepaid, hand over');

    // Second QR collection fails with 409 Conflict
    await request(app.getHttpServer())
      .post(`${prefix}/merchant/qr/collect`)
      .set('Authorization', `Bearer ${pendingToken}`)
      .send({
        qrToken,
        foodHandedOverConfirmed: true,
      })
      .expect(409);

    // Customer submits review
    const reviewRes = await request(app.getHttpServer())
      .post(`${prefix}/reviews`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({ orderId, rating: 5, comment: 'Warm pastries and smooth prepaid QR pickup!' })
      .expect(201);
    expect(reviewRes.body.locationAvgRating).toBe(5);

    // Merchant analytics reflects collected food value (no offline payment split recorded)
    const analytics = await request(app.getHttpServer())
      .get(`${prefix}/merchant/analytics`)
      .set('Authorization', `Bearer ${pendingToken}`)
      .expect(200);
    expect(analytics.body.businessModel).toBe('RESERVATION_FEE_MARKETPLACE');
    expect(analytics.body.directFoodCollection.merchantReportedCollectedPaise).toBe(15000);
    expect(analytics.body.directFoodCollection.upiConfirmedPaise).toBe(0);
    expect(analytics.body.inventory.rescuedUnits).toBe(1);

    // Legacy food-order settlements/generate endpoint removed in Phase 6; /merchant/settlements aliases /merchant/payouts
    await request(app.getHttpServer())
      .post(`${prefix}/admin/settlements/generate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(404);

    const legacyMerchantSettlements = await request(app.getHttpServer())
      .get(`${prefix}/merchant/settlements`)
      .set('Authorization', `Bearer ${pendingToken}`)
      .expect(200);
    expect(legacyMerchantSettlements.body.deprecatedAliasFor).toBe('/api/v1/merchant/payouts');
    expect(legacyMerchantSettlements.body.totals.pendingHold).toBe(15000);
    expect(legacyMerchantSettlements.body.lines.length).toBe(1);

    const [settlementCountRow] = await db.query<any[]>(
      'SELECT COUNT(*) AS cnt FROM merchant_settlements',
    );
    expect(Number(settlementCountRow.cnt)).toBe(0);
  });

  test('order number collision retries without consuming a second unit', async () => {
    const shop = await registerVerifiedMerchant('number-retry');
    const listing = await publishListing(shop.token, shop.locationId, { totalQty: 3 });
    const reserve = (token: string) => request(app.getHttpServer())
      .post(`${prefix}/reservations`)
      .set('Authorization', `Bearer ${token}`)
      .send({ locationId: shop.locationId, items: [{ listingId: listing.id, quantity: 1 }] });
    const first = await reserve((await registerCustomer('number-a')).token).expect(201);
    const second = await registerCustomer('number-b');
    const suffix = Buffer.from(first.body.orderNumber.split('-').pop(), 'hex');
    const random = jest.spyOn(crypto, 'randomBytes').mockImplementationOnce(() => suffix);
    try {
      const result = await reserve(second.token).expect(201);
      expect(result.body.orderNumber).not.toBe(first.body.orderNumber);
      expect(random).toHaveBeenCalledWith(3);
      expect(await db.query('SELECT reserved_qty FROM food_listings WHERE id = ?', [listing.id]))
        .toEqual([{ reserved_qty: 2 }]);
    } finally {
      random.mockRestore();
    }
  });

  test('2. High concurrency reservations: 80 concurrent buyers vs 5 units yields 0 oversell', async () => {
    const merchant = await registerVerifiedMerchant('conc-res');
    const listing = await publishListing(merchant.token, merchant.locationId, {
      title: 'Limited 5-Unit Deal',
      totalQty: 5,
      maxPerOrder: 1,
    });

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

  test('3. High concurrency QR scans: 35 simultaneous collects -> 1 collected, 34 rejected', async () => {
    const merchant = await registerVerifiedMerchant('conc-qr');
    const listing = await publishListing(merchant.token, merchant.locationId, {
      title: 'Single-Use QR Item',
      discountedPricePaise: 20000, // ₹200 -> ₹10 fee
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
    expect(res.body.reservationFeePaise).toBe(1000);

    const simPay = await request(app.getHttpServer())
      .post(`${prefix}/orders/${res.body.id}/payment/simulate`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({ outcome: 'success' })
      .expect(200);

    const qrToken = simPay.body.qrToken as string;
    const scanResponses = await Promise.all(
      Array.from({ length: 35 }, () =>
        request(app.getHttpServer())
          .post(`${prefix}/merchant/qr/collect`)
          .set('Authorization', `Bearer ${merchant.token}`)
          .send({
            qrToken,
            foodHandedOverConfirmed: true,
          }),
      ),
    );

    expect(scanResponses.filter((r) => r.status === 200).length).toBe(1);
    expect(scanResponses.filter((r) => r.status === 409).length).toBe(34);
    expect(await db.query('SELECT available_qty, reserved_qty, collected_qty FROM food_listings WHERE id = ?', [listing.id]))
      .toEqual([{ available_qty: 2, reserved_qty: 0, collected_qty: 1 }]);
    expect(await db.query('SELECT amount_paise FROM merchant_payables WHERE order_id = ?', [res.body.id]))
      .toEqual([{ amount_paise: 20000 }]);
  });

  test('4. Cross-merchant, location-scoped staff, and private KYC document isolation', async () => {
    const m1 = await registerVerifiedMerchant('iso-1');
    const m2 = await registerVerifiedMerchant('iso-2');

    // Merchant 2 MUST NOT download Merchant 1's private KYC document
    await request(app.getHttpServer())
      .get(`${prefix}/merchant/documents/${m1.docId}/file`)
      .set('Authorization', `Bearer ${m2.token}`)
      .expect(404);

    // Owner and Admin CAN download Merchant 1's private KYC PDF
    const ownDoc = await request(app.getHttpServer())
      .get(`${prefix}/merchant/documents/${m1.docId}/file`)
      .set('Authorization', `Bearer ${m1.token}`)
      .expect(200);
    expect(ownDoc.headers['content-type']).toContain('application/pdf');

    const adminDoc = await request(app.getHttpServer())
      .get(`${prefix}/admin/documents/${m1.docId}/file`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    for (const doc of [ownDoc, adminDoc]) {
      expect(doc.headers['content-disposition']).toMatch(/^attachment/);
      expect(doc.headers['cache-control']).toBe('private, no-store');
      expect(doc.headers['x-content-type-options']).toBe('nosniff');
      expect(doc.headers['cross-origin-resource-policy']).toBe('same-origin');
    }

    // Add second Lakhimpur location to m1 and staff scoped strictly to location 1
    const loc2Res = await request(app.getHttpServer())
      .post(`${prefix}/merchant/locations`)
      .set('Authorization', `Bearer ${m1.token}`)
      .send({
        name: 'Gola Gokaran Nath Road Branch',
        addressLine1: 'Gola Road',
        neighborhood: 'LRP Crossing',
        city: 'Lakhimpur',
        postalCode: '262701',
        lat: 27.9438,
        lng: 80.7642,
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

    const listingLoc2 = await publishListing(m1.token, loc2Id, {
      title: 'Loc2 Cake',
      totalQty: 2,
    });
    const cust = await registerCustomer('iso-c');

    // Cannot combine items across two locations in one reservation
    const listingLoc1 = await publishListing(m1.token, m1.locationId, {
      title: 'Loc1 Bread',
      totalQty: 2,
    });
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

    // Merchant 2 cannot inspect or collect Merchant 1's QR
    await request(app.getHttpServer())
      .post(`${prefix}/merchant/qr/collect`)
      .set('Authorization', `Bearer ${m2.token}`)
      .send({
        qrToken: paid.body.qrToken,
        foodHandedOverConfirmed: true,
      })
      .expect(403);

    // Location 1 staff cannot collect Location 2's QR
    await request(app.getHttpServer())
      .post(`${prefix}/merchant/qr/collect`)
      .set('Authorization', `Bearer ${loc1StaffToken}`)
      .send({
        qrToken: paid.body.qrToken,
        foodHandedOverConfirmed: true,
      })
      .expect(403);

    // Merchant 1 owner CAN collect Location 2's QR
    await request(app.getHttpServer())
      .post(`${prefix}/merchant/qr/collect`)
      .set('Authorization', `Bearer ${m1.token}`)
      .send({
        qrToken: paid.body.qrToken,
        foodHandedOverConfirmed: true,
      })
      .expect(200);
  });

  test('5. Reservation expiry, payment failure release, customer cancellation & merchant unsafe-food refund flows', async () => {
    const merchant = await registerVerifiedMerchant('cancel');
    const listing = await publishListing(merchant.token, merchant.locationId, {
      title: 'Refund & Expiry Tart',
      originalPricePaise: 60000,
      discountedPricePaise: 30000, // ₹300 -> capped at ₹15 fee (1500 paise)
      totalQty: 4,
      ...futurePickupWindow(),
      bestBefore: new Date(Date.now() + 10 * 3600_000).toISOString(),
    });
    const cust = await registerCustomer('cancel-c');

    // 5a: Payment failure leaves stock held for retry until TTL expiry; subsequent capture confirms
    const failOrder = await request(app.getHttpServer())
      .post(`${prefix}/reservations`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({
        locationId: merchant.locationId,
        items: [{ listingId: listing.id, quantity: 1 }],
      })
      .expect(201);
    expect(failOrder.body.reservationFeePaise).toBe(1500);

    await request(app.getHttpServer())
      .post(`${prefix}/orders/${failOrder.body.id}/payment/simulate`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({ outcome: 'failure' })
      .expect(200);

    const [afterFail] = await db.query<any[]>(
      'SELECT available_qty, reserved_qty FROM food_listings WHERE id = ?',
      [listing.id],
    );
    expect(Number(afterFail.available_qty)).toBe(3);
    expect(Number(afterFail.reserved_qty)).toBe(1);

    const [failedOrderRow] = await db.query<any[]>(
      'SELECT status FROM orders WHERE id = ?',
      [failOrder.body.id],
    );
    expect(failedOrderRow.status).toBe('PAYMENT_PENDING');

    const [failedAttemptRow] = await db.query<any[]>(
      'SELECT status, failure_code, failure_reason FROM payment_attempts WHERE order_id = ?',
      [failOrder.body.id],
    );
    expect(failedAttemptRow.status).toBe('CREATED');
    expect(failedAttemptRow.failure_code).toBe('BAD_REQUEST_ERROR');
    expect(failedAttemptRow.failure_reason).toContain('Simulated bank decline');

    const failNotifs = await db.query<any[]>(
      "SELECT body FROM notifications WHERE user_id = ? AND type = 'PAYMENT_FAILED' ORDER BY created_at DESC LIMIT 1",
      [cust.userId],
    );
    expect(failNotifs[0]?.body).toContain('payment failed, you can retry before');

    // Retrying capture on the same held order confirms it cleanly
    const retryPass = await request(app.getHttpServer())
      .post(`${prefix}/orders/${failOrder.body.id}/payment/simulate`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({ outcome: 'success' })
      .expect(200);
    expect(retryPass.body.status).toBe('CONFIRMED');

    // 5b: Expiry worker releases unpaid hold
    const expOrder = await request(app.getHttpServer())
      .post(`${prefix}/reservations`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({
        locationId: merchant.locationId,
        items: [{ listingId: listing.id, quantity: 2 }],
      })
      .expect(201);

    await db.execute(
      'UPDATE orders SET reservation_expires_at = DATE_SUB(NOW(3), INTERVAL 5 SECOND) WHERE id = ?',
      [expOrder.body.id],
    );
    await db.execute(
      'UPDATE background_jobs SET run_at = DATE_SUB(NOW(3), INTERVAL 5 SECOND) WHERE dedupe_key = ?',
      [`expire:${expOrder.body.id}`],
    );

    await jobsWorker.runOnce();
    const [expOrderRow] = await db.query<any[]>(
      'SELECT status FROM orders WHERE id = ?',
      [expOrder.body.id],
    );
    expect(expOrderRow.status).toBe('EXPIRED');

    // A paid order stays confirmed. Only the merchant can cancel and refund it.
    const custCancelOrder = await request(app.getHttpServer())
      .post(`${prefix}/reservations`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({
        locationId: merchant.locationId,
        items: [{ listingId: listing.id, quantity: 1 }],
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`${prefix}/orders/${custCancelOrder.body.id}/payment/simulate`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({ outcome: 'success' })
      .expect(200);

    const cancelRes = await request(app.getHttpServer())
      .post(`${prefix}/orders/${custCancelOrder.body.id}/cancel`)
      .set('Authorization', `Bearer ${cust.token}`)
      .expect(409);
    expect(cancelRes.body.code).toBe('PAID_ORDER_CANNOT_CANCEL');
    expect(await db.query('SELECT status FROM orders WHERE id = ?', [custCancelOrder.body.id]))
      .toEqual([{ status: 'CONFIRMED' }]);
    expect(await db.query('SELECT id FROM refunds WHERE order_id = ?', [custCancelOrder.body.id])).toHaveLength(0);
    await request(app.getHttpServer()).post(`${prefix}/merchant/orders/${custCancelOrder.body.id}/cancel`)
      .set('Authorization', `Bearer ${merchant.token}`).send({ reason: 'Cannot fulfil order' }).expect(201);

    await jobsWorker.runOnce();
    const [cancelledRefunded] = await db.query<any[]>(
      'SELECT status, reservation_fee_payment_status, amount_charged_paise, refunded_paise FROM orders WHERE id = ?',
      [custCancelOrder.body.id],
    );
    expect(cancelledRefunded.status).toBe('REFUNDED');
    expect(cancelledRefunded.reservation_fee_payment_status).toBe('REFUNDED');
    expect(cancelledRefunded.refunded_paise).toBe(cancelledRefunded.amount_charged_paise);
    // 5d: Merchant stops collection for unsafeFood -> refunds fee, blocks listing, logs incident
    const unsafeOrder = await request(app.getHttpServer())
      .post(`${prefix}/reservations`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({
        locationId: merchant.locationId,
        items: [{ listingId: listing.id, quantity: 1 }],
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`${prefix}/orders/${unsafeOrder.body.id}/payment/simulate`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({ outcome: 'success' })
      .expect(200);

    const unsafeRes = await request(app.getHttpServer())
      .post(`${prefix}/merchant/orders/${unsafeOrder.body.id}/cancel`)
      .set('Authorization', `Bearer ${merchant.token}`)
      .send({
        reason: 'Warm tray found out of cold holding temperature',
        unsafeFood: true,
      })
      .expect(201);
    expect(unsafeRes.body.status).toBe('REFUND_REQUIRED');
    expect(unsafeRes.body.refundQueued).toBe(true);
    const [safetyEvent] = await db.query<any[]>(
      "SELECT to_status FROM order_events WHERE order_id = ? AND to_status = 'FOOD_SAFETY_BLOCKED'",
      [unsafeOrder.body.id],
    );
    expect(safetyEvent?.to_status).toBe('FOOD_SAFETY_BLOCKED');

    const [blockedListing] = await db.query<any[]>(
      'SELECT status FROM food_listings WHERE id = ?',
      [listing.id],
    );
    expect(blockedListing.status).toBe('MODERATED_BLOCKED');

    await jobsWorker.runOnce();
    const [unsafeRefunded] = await db.query<any[]>(
      'SELECT status FROM orders WHERE id = ?',
      [unsafeOrder.body.id],
    );
    expect(unsafeRefunded.status).toBe('REFUNDED');
  });

  test('6. Duplicate webhooks, delayed capture auto-refund & unsupported job type dead-lettering', async () => {
    const merchant = await registerVerifiedMerchant('wh');
    const listing = await publishListing(merchant.token, merchant.locationId, {
      title: 'Webhook Resilience Bag',
      totalQty: 4,
    });
    const cust = await registerCustomer('wh-c');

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

    await request(app.getHttpServer())
      .post(`${prefix}/payments/webhooks/razorpay`)
      .set('X-Razorpay-Signature', 'tampered_sig')
      .set('X-Razorpay-Event-Id', webhookBody.id)
      .send(webhookBody)
      .expect(401);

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
    for (const response of whResponses) {
      expect(response.body).not.toHaveProperty('pickupCode');
      expect(response.body).not.toHaveProperty('qrToken');
    }
    expect(whResponses.filter((r) => r.body.deduplicated === false).length).toBe(1);
    expect(whResponses.filter((r) => r.body.deduplicated === true).length).toBe(9);

    expect(await db.query('SELECT processing_status FROM payment_webhook_events WHERE provider_event_id = ?', [webhookBody.id]))
      .toEqual([{ processing_status: 'PROCESSED' }]);
    expect(await db.query('SELECT status, gateway_payment_id FROM payment_attempts WHERE order_id = ?', [res1.body.id]))
      .toEqual([{ status: 'CAPTURED', gateway_payment_id: webhookBody.payload.payment.entity.id }]);
    expect(await db.query('SELECT id FROM duplicate_payment_refunds WHERE order_id = ?', [res1.body.id]))
      .toEqual([]);

    // Delayed capture arriving AFTER reservation already expired:
    // (a) When stock is still available -> re-claims stock and confirms order (minimising refunds & commission loss)
    const resReclaim = await request(app.getHttpServer())
      .post(`${prefix}/reservations`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({
        locationId: merchant.locationId,
        items: [{ listingId: listing.id, quantity: 1 }],
      })
      .expect(201);

    const reclaimedRes = await request(app.getHttpServer())
      .post(`${prefix}/orders/${resReclaim.body.id}/payment/simulate`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({ outcome: 'delayed_after_expiry' })
      .expect(200);
    expect(reclaimedRes.body.delayedRes.status).toBe('CONFIRMED');
    expect(reclaimedRes.body.delayedRes.pickupCode).toBeTruthy();

    // (b) When stock sold out after expiry -> queues full AUTO_REFUND
    const soldOutListing = await publishListing(merchant.token, merchant.locationId, {
      title: 'Single Unit Sold-Out Tart',
      totalQty: 1,
    });
    const res2 = await request(app.getHttpServer())
      .post(`${prefix}/reservations`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({
        locationId: merchant.locationId,
        items: [{ listingId: soldOutListing.id, quantity: 1 }],
      })
      .expect(201);

    const init2 = await request(app.getHttpServer())
      .post(`${prefix}/orders/${res2.body.id}/payment/initiate`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({})
      .expect(201);

    await db.execute(
      'UPDATE orders SET reservation_expires_at = DATE_SUB(NOW(3), INTERVAL 2 MINUTE) WHERE id = ?',
      [res2.body.id],
    );
    await db.execute(
      'UPDATE background_jobs SET run_at = DATE_SUB(NOW(3), INTERVAL 5 SECOND) WHERE dedupe_key = ?',
      [`expire:${res2.body.id}`],
    );
    await jobsWorker.runOnce(); // expires res2 and returns 1 unit to pool

    // Another customer claims the last unit before the delayed webhook arrives
    const custOther = await registerCustomer('wh-other');
    await request(app.getHttpServer())
      .post(`${prefix}/reservations`)
      .set('Authorization', `Bearer ${custOther.token}`)
      .send({
        locationId: merchant.locationId,
        items: [{ listingId: soldOutListing.id, quantity: 1 }],
      })
      .expect(201);

    const lateWh = {
      id: `evt_late_soldout_${crypto.randomBytes(4).toString('hex')}`,
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: `pay_late_soldout_${crypto.randomBytes(4).toString('hex')}`,
            order_id: init2.body.gatewayOrderId,
            amount: init2.body.amountPaise,
            currency: 'INR',
          },
        },
      },
    };
    const lateRaw = JSON.stringify(lateWh);
    const lateSig = hmacSha256Hex(config.RAZORPAY_WEBHOOK_SECRET, lateRaw);
    const lateRes = await request(app.getHttpServer())
      .post(`${prefix}/payments/webhooks/razorpay`)
      .set('Content-Type', 'application/json')
      .set('X-Razorpay-Signature', lateSig)
      .set('X-Razorpay-Event-Id', lateWh.id)
      .send(lateRaw)
      .expect(200);
    expect(lateRes.body.status).toBe('REFUND_REQUIRED');

    await jobsWorker.runOnce();
    const [refundedOrder] = await db.query<any[]>(
      'SELECT status FROM orders WHERE id = ?',
      [res2.body.id],
    );
    expect(refundedOrder.status).toBe('REFUNDED');

    // Unsupported job type MUST fail & dead-letter (never silently succeed)
    const badJobId = crypto.randomUUID();
    await db.execute(
      `INSERT INTO background_jobs (id, job_type, payload_json, status, attempts, max_attempts, run_at)
       VALUES (?, 'NOTIFY_USER', '{}', 'PENDING', 0, 1, NOW(3))`,
      [badJobId],
    );
    await expect(
      jobsWorker.executeJob('NON_EXISTENT_JOB', {}),
    ).rejects.toThrow(/Unsupported job type/);

    await jobsWorker.runOnce();
    const [deadRow] = await db.query<any[]>(
      'SELECT status, last_error FROM background_jobs WHERE id = ?',
      [badJobId],
    );
    expect(deadRow.status).toBe('DEAD_LETTER');
    expect(String(deadRow.last_error)).toContain('incomplete');
  });

  test('7. Admin fee config snapshot isolation, phone OTP verification, refresh token rotation & rate limiting', async () => {
    const merchant = await registerVerifiedMerchant('cfg');
    const listing = await publishListing(merchant.token, merchant.locationId, {
      title: 'Dynamic Fee Snapshot Bag',
      discountedPricePaise: 20000, // ₹200
      totalQty: 5,
    });
    const cust = await registerCustomer('cfg-c', { verifyPhone: false });
    const cust2 = await registerCustomer('cfg-c2');

    // Phone OTP verification
    const otpReq = await request(app.getHttpServer())
      .post(`${prefix}/auth/phone/request-otp`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({ phone: '+919876543210' })
      .expect(201);
    expect(otpReq.body.devOtpPreview).toMatch(/^\d{6}$/);

    const otpVerify = await request(app.getHttpServer())
      .post(`${prefix}/auth/phone/verify-otp`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({ phone: '+919876543210', otp: otpReq.body.devOtpPreview })
      .expect(200);
    expect(otpVerify.body.phoneVerified).toBe(true);

    // Reservation 1 under 5% -> ₹200 food + ₹10 fee = ₹210 (21000 paise)
    const order1 = await request(app.getHttpServer())
      .post(`${prefix}/reservations`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({
        locationId: merchant.locationId,
        items: [{ listingId: listing.id, quantity: 1 }],
      })
      .expect(201);
    expect(order1.body.reservationFeePaise).toBe(1000);
    expect(order1.body.platformFeePaise).toBe(1000);
    expect(order1.body.totalPayablePaise).toBe(21000);
    expect(order1.body.amountChargedPaise).toBe(21000);
    expect(order1.body.payAtPickupPaise).toBe(0);

    // Admin updates fee to 10% (1000 bps) min ₹10 max ₹25
    await request(app.getHttpServer())
      .patch(`${prefix}/admin/settings`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ feePercentBps: 1000, feeMinPaise: 1000, feeMaxPaise: 2500 })
      .expect(200);

    // Reservation 2 (second customer so order1 stays FEE_PENDING) gets new fee ₹20 (total 22000); Reservation 1 keeps snapshot ₹10 (total 21000)
    const order2 = await request(app.getHttpServer())
      .post(`${prefix}/reservations`)
      .set('Authorization', `Bearer ${cust2.token}`)
      .send({
        locationId: merchant.locationId,
        items: [{ listingId: listing.id, quantity: 1 }],
      })
      .expect(201);
    expect(order2.body.reservationFeePaise).toBe(2000);
    expect(order2.body.platformFeePaise).toBe(2000);
    expect(order2.body.totalPayablePaise).toBe(22000);
    expect(order2.body.amountChargedPaise).toBe(22000);

    const order1Reload = await request(app.getHttpServer())
      .get(`${prefix}/orders/${order1.body.id}`)
      .set('Authorization', `Bearer ${cust.token}`)
      .expect(200);
    expect(order1Reload.body.reservationFeePaise).toBe(1000);
    expect(order1Reload.body.platformFeePaise).toBe(1000);
    expect(order1Reload.body.totalPayablePaise).toBe(21000);
    expect(order1Reload.body.amountChargedPaise).toBe(21000);

    const order1Pay = await request(app.getHttpServer())
      .post(`${prefix}/orders/${order1.body.id}/payment/initiate`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({})
      .expect(201);
    expect(order1Pay.body.amountPaise).toBe(21000);

    // Restore default fee settings before subsequent checks
    await request(app.getHttpServer())
      .patch(`${prefix}/admin/settings`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ feePercentBps: 500, feeMinPaise: 500, feeMaxPaise: 1500 })
      .expect(200);

    // Refresh token rotation + reuse revocation
    const r1 = cust.refreshToken;
    const refreshRes = await request(app.getHttpServer())
      .post(`${prefix}/auth/refresh`)
      .send({ refreshToken: r1 })
      .expect(200);
    const r2 = refreshRes.body.refreshToken as string;
    expect(r2).not.toBe(r1);

    await request(app.getHttpServer())
      .post(`${prefix}/auth/refresh`)
      .send({ refreshToken: r1 })
      .expect(401);
    await request(app.getHttpServer())
      .post(`${prefix}/auth/refresh`)
      .send({ refreshToken: r2 })
      .expect(401);

    // Rate limiting enforcement check (with explicit test header)
    let hit429 = false;
    for (let i = 0; i < config.RATE_LIMIT_AUTH_PER_MIN + 2; i++) {
      const rlRes = await request(app.getHttpServer())
        .post(`${prefix}/auth/login`)
        .set('x-enforce-rate-limit', 'true')
        .send({ email: 'nonexistent@test.local', password: 'bad' });
      if (rlRes.status === 429) {
        hit429 = true;
        break;
      }
    }
    expect(hit429).toBe(true);
  });

  test('8. 2-item prepay order charges exact food + fee, persists DB columns, and sends prepaid notifications', async () => {
    const merchant = await registerVerifiedMerchant('two-item');
    const itemA = await publishListing(merchant.token, merchant.locationId, {
      title: 'Two-Item Loaf',
      originalPricePaise: 20000,
      discountedPricePaise: 10000, // ₹100
      totalQty: 5,
    });
    const itemB = await publishListing(merchant.token, merchant.locationId, {
      title: 'Two-Item Bun',
      originalPricePaise: 12000,
      discountedPricePaise: 5000, // ₹50
      totalQty: 5,
    });
    const cust = await registerCustomer('two-item-c');

    // Food subtotal = 10000 + 5000 = 15000; 5% fee rounded nearest rupee = 800; total = 15800
    const res = await request(app.getHttpServer())
      .post(`${prefix}/reservations`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({
        locationId: merchant.locationId,
        items: [
          { listingId: itemA.id, quantity: 1 },
          { listingId: itemB.id, quantity: 1 },
        ],
      })
      .expect(201);

    expect(res.body.foodSubtotalPaise).toBe(15000);
    expect(res.body.platformFeePaise).toBe(800);
    expect(res.body.platformFeeTaxPaise).toBe(0);
    expect(res.body.totalPayablePaise).toBe(15800);
    expect(res.body.amountChargedPaise).toBe(15800);
    expect(res.body.refundedPaise).toBe(0);
    expect(res.body.payAtPickupPaise).toBe(0);

    const init1 = await request(app.getHttpServer())
      .post(`${prefix}/orders/${res.body.id}/payment/initiate`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({ idempotencyKey: `two-item-key-${res.body.id}` })
      .expect(201);
    expect(init1.body.amountPaise).toBe(15800);
    expect(init1.body.payAtPickupPaise).toBe(0);

    // Re-initiation with different idempotencyKey still returns same open attempt & amount
    const init2 = await request(app.getHttpServer())
      .post(`${prefix}/orders/${res.body.id}/payment/initiate`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({ idempotencyKey: `two-item-key-other-${res.body.id}` })
      .expect(201);
    expect(init2.body.attemptId).toBe(init1.body.attemptId);
    expect(init2.body.amountPaise).toBe(15800);

    const sim = await request(app.getHttpServer())
      .post(`${prefix}/orders/${res.body.id}/payment/simulate`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({ outcome: 'success' })
      .expect(200);
    expect(sim.body.status).toBe('CONFIRMED');
    expect(sim.body.payNowPaise).toBe(15800);
    expect(sim.body.payAtPickupPaise).toBe(0);

    const [orderRow] = await db.query<any[]>(
      'SELECT total_paise, amount_charged_paise, platform_fee_paise, merchant_payout_paise, food_subtotal_paise, reservation_fee_paise, reservation_fee_tax_paise FROM orders WHERE id = ?',
      [res.body.id],
    );
    expect(Number(orderRow.food_subtotal_paise)).toBe(15000);
    expect(Number(orderRow.reservation_fee_paise)).toBe(800);
    expect(Number(orderRow.reservation_fee_tax_paise)).toBe(0);
    expect(Number(orderRow.platform_fee_paise)).toBe(800);
    expect(Number(orderRow.merchant_payout_paise)).toBe(15000);
    expect(Number(orderRow.total_paise)).toBe(15800);
    expect(Number(orderRow.amount_charged_paise)).toBe(15800);

    const notifRows = await db.query<any[]>(
      'SELECT user_id, body FROM notifications WHERE metadata_json LIKE ? ORDER BY created_at ASC',
      [`%${res.body.id}%`],
    );
    const merchNotif = notifRows.find((n) => n.user_id !== cust.userId);
    expect(merchNotif?.body).toContain('New prepaid order. Hand over against code ');
  });

  test('9. Payment hardening: amount mismatch audit, lost-webhook reconciliation, sweep job & late capture on terminal orders', async () => {
    const merchant = await registerVerifiedMerchant('p3-hard');
    const listing = await publishListing(merchant.token, merchant.locationId, {
      title: 'Hardening Croissant Pack',
      discountedPricePaise: 15000, // ₹150 + ₹8 fee = 15800 paise
      totalQty: 6,
    });
    const custMismatch = await registerCustomer('p3-cust-mismatch');
    const cust = await registerCustomer('p3-cust');

    // 9a: Webhook amount mismatch -> recorded FAILED, returns 200, writes PAYMENT_AMOUNT_MISMATCH audit, leaves order PAYMENT_PENDING
    const resMismatch = await request(app.getHttpServer())
      .post(`${prefix}/reservations`)
      .set('Authorization', `Bearer ${custMismatch.token}`)
      .send({
        locationId: merchant.locationId,
        items: [{ listingId: listing.id, quantity: 1 }],
      })
      .expect(201);

    const initMismatch = await request(app.getHttpServer())
      .post(`${prefix}/orders/${resMismatch.body.id}/payment/initiate`)
      .set('Authorization', `Bearer ${custMismatch.token}`)
      .send({})
      .expect(201);

    // Check 2 RECONCILE_PAYMENT jobs were scheduled (attempt+2m and TTL+1m)
    const scheduledReconciles = await db.query<any[]>(
      "SELECT dedupe_key FROM background_jobs WHERE job_type = 'RECONCILE_PAYMENT' AND dedupe_key LIKE ?",
      [`reconcile:${initMismatch.body.attemptId}:%`],
    );
    expect(scheduledReconciles.map((r) => r.dedupe_key).sort()).toEqual([
      `reconcile:${initMismatch.body.attemptId}:2m`,
      `reconcile:${initMismatch.body.attemptId}:ttl`,
    ]);

    const mismatchWebhook = {
      id: `evt_mismatch_${crypto.randomBytes(4).toString('hex')}`,
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: `pay_mismatch_${crypto.randomBytes(4).toString('hex')}`,
            order_id: initMismatch.body.gatewayOrderId,
            amount: 100, // tampered: 100 paise instead of 15800
            currency: 'INR',
          },
        },
      },
    };
    const mismatchRaw = JSON.stringify(mismatchWebhook);
    const mismatchSig = hmacSha256Hex(config.RAZORPAY_WEBHOOK_SECRET, mismatchRaw);

    const mismatchRes = await request(app.getHttpServer())
      .post(`${prefix}/payments/webhooks/razorpay`)
      .set('Content-Type', 'application/json')
      .set('X-Razorpay-Signature', mismatchSig)
      .set('X-Razorpay-Event-Id', mismatchWebhook.id)
      .send(mismatchRaw)
      .expect(200);
    expect(mismatchRes.body.status).toBe('FAILED');
    expect(mismatchRes.body.code).toBe('PAYMENT_AMOUNT_MISMATCH');

    const [mismatchWhRow] = await db.query<any[]>(
      'SELECT processing_status FROM payment_webhook_events WHERE provider_event_id = ?',
      [mismatchWebhook.id],
    );
    expect(mismatchWhRow.processing_status).toBe('FAILED');

    const [mismatchAuditRow] = await db.query<any[]>(
      "SELECT action, after_json FROM audit_logs WHERE entity_id = ? AND action = 'PAYMENT_AMOUNT_MISMATCH' LIMIT 1",
      [resMismatch.body.id],
    );
    expect(mismatchAuditRow?.action).toBe('PAYMENT_AMOUNT_MISMATCH');

    const [mismatchOrderRow] = await db.query<any[]>(
      'SELECT status FROM orders WHERE id = ?',
      [resMismatch.body.id],
    );
    expect(mismatchOrderRow.status).toBe('PAYMENT_PENDING');

    // Customer verify-checkout mismatch -> 409 PAYMENT_AMOUNT_MISMATCH
    const badVerifyPayId = `pay_bad_verify_${crypto.randomBytes(4).toString('hex')}`;
    await db.execute(
      `UPDATE payment_attempts
       SET gateway_payment_id = ?, raw_response_json = ?
       WHERE id = ?`,
      [
        badVerifyPayId,
        JSON.stringify({
          simulatedGateway: {
            id: badVerifyPayId,
            orderId: initMismatch.body.gatewayOrderId,
            status: 'captured',
            amountPaise: 500,
            currency: 'INR',
            captured: true,
          },
        }),
        initMismatch.body.attemptId,
      ],
    );
    const badVerifySig = hmacSha256Hex(
      config.RAZORPAY_KEY_SECRET,
      `${initMismatch.body.gatewayOrderId}|${badVerifyPayId}`,
    );
    const badVerifyRes = await request(app.getHttpServer())
      .post(`${prefix}/orders/${resMismatch.body.id}/payment/verify`)
      .set('Authorization', `Bearer ${custMismatch.token}`)
      .send({
        gatewayOrderId: initMismatch.body.gatewayOrderId,
        gatewayPaymentId: badVerifyPayId,
        signature: badVerifySig,
      })
      .expect(409);
    expect(badVerifyRes.body.code).toBe('PAYMENT_AMOUNT_MISMATCH');

    // 9b: Lost webhook: payment captured at gateway, no webhook delivered -> RECONCILE_GATEWAY sweep confirms order
    const resLost = await request(app.getHttpServer())
      .post(`${prefix}/reservations`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({
        locationId: merchant.locationId,
        items: [{ listingId: listing.id, quantity: 1 }],
      })
      .expect(201);

    const initLost = await request(app.getHttpServer())
      .post(`${prefix}/orders/${resLost.body.id}/payment/initiate`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({})
      .expect(201);

    const lostPayId = `pay_lost_sweep_${crypto.randomBytes(4).toString('hex')}`;
    await db.execute(
      `UPDATE payment_attempts
       SET gateway_payment_id = ?,
           raw_response_json = ?,
           created_at = DATE_SUB(NOW(3), INTERVAL 4 MINUTE)
       WHERE id = ?`,
      [
        lostPayId,
        JSON.stringify({
          simulatedGateway: {
            id: lostPayId,
            orderId: initLost.body.gatewayOrderId,
            status: 'captured',
            amountPaise: initLost.body.amountPaise,
            currency: 'INR',
            captured: true,
          },
        }),
        initLost.body.attemptId,
      ],
    );

    await jobsWorker.ensureReconcileGatewayJobScheduled();
    await jobsWorker.runOnce();

    const [lostOrderAfter] = await db.query<any[]>(
      'SELECT status, pickup_code FROM orders WHERE id = ?',
      [resLost.body.id],
    );
    expect(lostOrderAfter.status).toBe('CONFIRMED');
    expect(lostOrderAfter.pickup_code).toBeTruthy();

    const [lostAttemptAfter] = await db.query<any[]>(
      'SELECT status, captured_at FROM payment_attempts WHERE id = ?',
      [initLost.body.attemptId],
    );
    expect(lostAttemptAfter.status).toBe('CAPTURED');
    expect(lostAttemptAfter.captured_at).not.toBeNull();

    // Sweep job rescheduled itself for +5 minutes with dedupe_key 'reconcile-gateway'
    const [nextSweep] = await db.query<any[]>(
      "SELECT status, dedupe_key FROM background_jobs WHERE job_type = 'RECONCILE_GATEWAY' AND status = 'PENDING'",
    );
    expect(nextSweep?.dedupe_key).toBe('reconcile-gateway');

    // 9c: Lost webhook after expiry when remaining stock sold out -> reconcile creates full refund
    const soldOutReconcileListing = await publishListing(
      merchant.token,
      merchant.locationId,
      {
        title: 'Sold-Out Reconcile Pack',
        discountedPricePaise: 15000, // ₹150 + ₹8 fee = 15800 paise
        totalQty: 1,
      },
    );
    const resLostExp = await request(app.getHttpServer())
      .post(`${prefix}/reservations`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({
        locationId: merchant.locationId,
        items: [{ listingId: soldOutReconcileListing.id, quantity: 1 }],
      })
      .expect(201);

    const initLostExp = await request(app.getHttpServer())
      .post(`${prefix}/orders/${resLostExp.body.id}/payment/initiate`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({})
      .expect(201);

    await db.execute(
      'UPDATE orders SET reservation_expires_at = DATE_SUB(NOW(3), INTERVAL 2 MINUTE) WHERE id = ?',
      [resLostExp.body.id],
    );
    await db.execute(
      'UPDATE background_jobs SET run_at = DATE_SUB(NOW(3), INTERVAL 5 SECOND) WHERE dedupe_key = ?',
      [`expire:${resLostExp.body.id}`],
    );
    await jobsWorker.runOnce(); // expires resLostExp and returns 1 unit

    // Another customer reserves the last unit before delayed capture reconciles
    const custOtherReconcile = await registerCustomer('p3-cust-other');
    await request(app.getHttpServer())
      .post(`${prefix}/reservations`)
      .set('Authorization', `Bearer ${custOtherReconcile.token}`)
      .send({
        locationId: merchant.locationId,
        items: [{ listingId: soldOutReconcileListing.id, quantity: 1 }],
      })
      .expect(201);

    const lostExpPayId = `pay_lost_exp_${crypto.randomBytes(4).toString('hex')}`;
    await db.execute(
      `UPDATE payment_attempts
       SET gateway_payment_id = ?, raw_response_json = ?
       WHERE id = ?`,
      [
        lostExpPayId,
        JSON.stringify({
          simulatedGateway: {
            id: lostExpPayId,
            orderId: initLostExp.body.gatewayOrderId,
            status: 'captured',
            amountPaise: initLostExp.body.amountPaise,
            currency: 'INR',
            captured: true,
          },
        }),
        initLostExp.body.attemptId,
      ],
    );

    await db.execute(
      'UPDATE background_jobs SET run_at = DATE_SUB(NOW(3), INTERVAL 5 SECOND) WHERE dedupe_key = ?',
      [`reconcile:${initLostExp.body.attemptId}:ttl`],
    );

    await jobsWorker.runOnce();
    const [expRefundReq] = await db.query<any[]>(
      'SELECT status FROM orders WHERE id = ?',
      [resLostExp.body.id],
    );
    expect(expRefundReq.status).toBe('REFUND_REQUIRED');

    const [expRefundRow] = await db.query<any[]>(
      'SELECT amount_paise, kind, status FROM refunds WHERE order_id = ?',
      [resLostExp.body.id],
    );
    expect(Number(expRefundRow.amount_paise)).toBe(15800);
    expect(expRefundRow.kind).toBe('FULL');

    await jobsWorker.runOnce();
    const [expRefunded] = await db.query<any[]>(
      'SELECT status FROM orders WHERE id = ?',
      [resLostExp.body.id],
    );
    expect(expRefunded.status).toBe('REFUNDED');

    // 9d: Late capture on terminal status (NO_SHOW_FORFEITED) keeps order status unchanged and queues refund
    const resTerminal = await request(app.getHttpServer())
      .post(`${prefix}/reservations`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({
        locationId: merchant.locationId,
        items: [{ listingId: listing.id, quantity: 1 }],
      })
      .expect(201);

    const initTerminal = await request(app.getHttpServer())
      .post(`${prefix}/orders/${resTerminal.body.id}/payment/initiate`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({})
      .expect(201);

    await db.execute(
      "UPDATE orders SET status = 'NO_SHOW_FORFEITED' WHERE id = ?",
      [resTerminal.body.id],
    );

    const termWh = {
      id: `evt_term_${crypto.randomBytes(4).toString('hex')}`,
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: `pay_term_${crypto.randomBytes(4).toString('hex')}`,
            order_id: initTerminal.body.gatewayOrderId,
            amount: initTerminal.body.amountPaise,
            currency: 'INR',
          },
        },
      },
    };
    const termRaw = JSON.stringify(termWh);
    const termSig = hmacSha256Hex(config.RAZORPAY_WEBHOOK_SECRET, termRaw);
    const termRes = await request(app.getHttpServer())
      .post(`${prefix}/payments/webhooks/razorpay`)
      .set('Content-Type', 'application/json')
      .set('X-Razorpay-Signature', termSig)
      .set('X-Razorpay-Event-Id', termWh.id)
      .send(termRaw)
      .expect(200);
    expect(termRes.body.status).toBe('NO_SHOW_FORFEITED');
    expect(termRes.body.refundId).toBeTruthy();

    const [termOrderAfter] = await db.query<any[]>(
      'SELECT status FROM orders WHERE id = ?',
      [resTerminal.body.id],
    );
    expect(termOrderAfter.status).toBe('NO_SHOW_FORFEITED');

    const [termRefundRow] = await db.query<any[]>(
      'SELECT amount_paise, status FROM refunds WHERE order_id = ?',
      [resTerminal.body.id],
    );
    expect(Number(termRefundRow.amount_paise)).toBe(15800);
    expect(termRefundRow.status).toBe('PENDING');
  });

  test('10. Refund engine: FOOD_ONLY fee retention, idempotency, crash recovery, partial/bounds validation, merchant 403 & webhooks', async () => {
    const merchant = await registerVerifiedMerchant('p4-ref');
    const listing = await publishListing(merchant.token, merchant.locationId, {
      title: 'Refund Engine Pastry Box',
      originalPricePaise: 30000,
      discountedPricePaise: 15000, // ₹150 food + ₹8 fee = ₹158 (15800 paise)
      totalQty: 10,
      ...futurePickupWindow(),
      bestBefore: new Date(Date.now() + 10 * 3600_000).toISOString(),
    });
    const cust = await registerCustomer('p4-cust');

    // Explicit admin refund operations are independent of customer hold release.
    await request(app.getHttpServer()).patch(`${prefix}/admin/settings`)
      .set('Authorization', `Bearer ${adminToken}`).send({ refundFeeOnEarlyCancel: false }).expect(400);

    const resFoodOnly = await request(app.getHttpServer())
      .post(`${prefix}/reservations`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({
        locationId: merchant.locationId,
        items: [{ listingId: listing.id, quantity: 1 }],
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`${prefix}/orders/${resFoodOnly.body.id}/payment/simulate`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({ outcome: 'success' })
      .expect(200);

    await request(app.getHttpServer())
      .post(`${prefix}/orders/${resFoodOnly.body.id}/refund`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ kind: 'FOOD_ONLY', reason: 'Admin accounting test' })
      .expect(201);

    await jobsWorker.runOnce();

    const [foodOnlyOrder] = await db.query<any[]>(
      'SELECT status, amount_charged_paise, refunded_paise, merchant_payout_paise, settlement_outcome, reservation_fee_payment_status FROM orders WHERE id = ?',
      [resFoodOnly.body.id],
    );
    expect(foodOnlyOrder.status).toBe('REFUNDED');
    expect(Number(foodOnlyOrder.amount_charged_paise)).toBe(15800);
    expect(Number(foodOnlyOrder.refunded_paise)).toBe(15000);
    expect(Number(foodOnlyOrder.merchant_payout_paise)).toBe(0);
    expect(foodOnlyOrder.settlement_outcome).toBe('REFUNDED_FOOD');
    expect(foodOnlyOrder.reservation_fee_payment_status).toBe('PAID');
    // Conservation: amount_charged = refunded + merchant_share + platform_retained (15800 = 15000 + 0 + 800)
    const retainedFoodOnly =
      Number(foodOnlyOrder.amount_charged_paise) -
      Number(foodOnlyOrder.refunded_paise) -
      Number(foodOnlyOrder.merchant_payout_paise);
    expect(retainedFoodOnly).toBe(800);

    const [foodOnlyAttempt] = await db.query<any[]>(
      'SELECT id, gateway_payment_id, refunded_paise, status FROM payment_attempts WHERE order_id = ?',
      [resFoodOnly.body.id],
    );
    expect(Number(foodOnlyAttempt.refunded_paise)).toBe(15000);
    expect(foodOnlyAttempt.status).toBe('PARTIALLY_REFUNDED');

    const [foodOnlyRefund] = await db.query<any[]>(
      'SELECT id, kind, amount_paise, status FROM refunds WHERE order_id = ?',
      [resFoodOnly.body.id],
    );
    expect(foodOnlyRefund.kind).toBe('FOOD_ONLY');
    expect(Number(foodOnlyRefund.amount_paise)).toBe(15000);
    expect(foodOnlyRefund.status).toBe('PROCESSED');

    // (b) Running processRefund twice produces exactly one gateway refund
    const secondRun = await refundsService.processRefund(String(foodOnlyRefund.id));
    expect((secondRun as any).skipped).toBe(true);
    const gwRefundsFoodOnly = await paymentGateway.fetchRefunds(
      String(foodOnlyAttempt.gateway_payment_id),
    );
    expect(gwRefundsFoodOnly).toHaveLength(1);
    const [orderAfterDouble] = await db.query<any[]>(
      'SELECT refunded_paise FROM orders WHERE id = ?',
      [resFoodOnly.body.id],
    );
    expect(Number(orderAfterDouble.refunded_paise)).toBe(15000);

    // (c) Simulated crash after gateway call before DB commit -> retry converges with 1 gateway refund
    const resCrash = await request(app.getHttpServer())
      .post(`${prefix}/reservations`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({
        locationId: merchant.locationId,
        items: [{ listingId: listing.id, quantity: 1 }],
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`${prefix}/orders/${resCrash.body.id}/payment/simulate`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({ outcome: 'success' })
      .expect(200);

    const crashReq = await db.withTransaction((conn) =>
      refundsService.requestRefundInTx(conn, {
        orderId: resCrash.body.id,
        kind: 'FULL',
        reason: 'Crash recovery verification',
        actor: { id: null, role: 'SYSTEM' },
      }),
    );
    // Repeated requestRefundInTx with same orderId & kind returns existing row idempotently
    const crashReqReplay = await db.withTransaction((conn) =>
      refundsService.requestRefundInTx(conn, {
        orderId: resCrash.body.id,
        kind: 'FULL',
        reason: 'Crash recovery verification',
        actor: { id: null, role: 'SYSTEM' },
      }),
    );
    expect(crashReqReplay.refundId).toBe(crashReq.refundId);
    expect(crashReqReplay.deduplicated).toBe(true);

    const [crashAttempt] = await db.query<any[]>(
      'SELECT gateway_payment_id FROM payment_attempts WHERE order_id = ?',
      [resCrash.body.id],
    );
    const crashSpy = jest
      .spyOn(db, 'withTransaction')
      .mockRejectedValueOnce(new Error('Simulated crash before DB commit'));
    await expect(refundsService.processRefund(crashReq.refundId)).rejects.toThrow(
      'Simulated crash before DB commit',
    );
    crashSpy.mockRestore();

    // Gateway has 1 refund created with notes.ref === crashReq.refundId, while DB is still PENDING
    const gwCrashPreRetry = await paymentGateway.fetchRefunds(
      String(crashAttempt.gateway_payment_id),
    );
    expect(gwCrashPreRetry).toHaveLength(1);
    expect(gwCrashPreRetry[0]?.notes.ref).toBe(crashReq.refundId);
    const [pendingCrashRefund] = await db.query<any[]>(
      'SELECT status, gateway_refund_id FROM refunds WHERE id = ?',
      [crashReq.refundId],
    );
    expect(pendingCrashRefund.status).toBe('PENDING');
    expect(pendingCrashRefund.gateway_refund_id).toBeNull();

    // Retry converges to PROCESSED reusing the same single gateway refund
    await refundsService.processRefund(crashReq.refundId);
    const gwCrashPostRetry = await paymentGateway.fetchRefunds(
      String(crashAttempt.gateway_payment_id),
    );
    expect(gwCrashPostRetry).toHaveLength(1);
    const [crashOrderFinal] = await db.query<any[]>(
      'SELECT status, amount_charged_paise, refunded_paise, merchant_payout_paise, settlement_outcome FROM orders WHERE id = ?',
      [resCrash.body.id],
    );
    expect(crashOrderFinal.status).toBe('REFUNDED');
    expect(Number(crashOrderFinal.refunded_paise)).toBe(15800);
    expect(crashOrderFinal.settlement_outcome).toBe('REFUNDED_FULL');
    expect(
      Number(crashOrderFinal.refunded_paise) +
        Number(crashOrderFinal.merchant_payout_paise),
    ).toBe(Number(crashOrderFinal.amount_charged_paise));

    // (d) Bounds check + Admin PARTIAL refund + (e) Merchant gets 403 on POST /orders/:id/refund
    const resAdmin = await request(app.getHttpServer())
      .post(`${prefix}/reservations`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({
        locationId: merchant.locationId,
        items: [{ listingId: listing.id, quantity: 1 }],
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`${prefix}/orders/${resAdmin.body.id}/payment/simulate`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({ outcome: 'success' })
      .expect(200);

    // Merchant is forbidden from calling /refund directly (403)
    await request(app.getHttpServer())
      .post(`${prefix}/orders/${resAdmin.body.id}/refund`)
      .set('Authorization', `Bearer ${merchant.token}`)
      .send({ reason: 'Merchant should not refund directly', kind: 'FULL' })
      .expect(403);

    // Refund larger than remaining refundable amount is rejected
    await request(app.getHttpServer())
      .post(`${prefix}/orders/${resAdmin.body.id}/refund`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        reason: 'Exceeds total charged',
        kind: 'PARTIAL',
        amountPaise: 15801,
      })
      .expect(409);

    // Admin issues partial refund of ₹50 (5000 paise)
    const partialRes = await request(app.getHttpServer())
      .post(`${prefix}/orders/${resAdmin.body.id}/refund`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        reason: 'Partial goodwill refund',
        kind: 'PARTIAL',
        amountPaise: 5000,
      })
      .expect(201);
    expect(partialRes.body.refundedPaise).toBe(5000);
    expect(partialRes.body.totalRefundedPaise).toBe(5000);

    // Requesting FOOD_ONLY (15000) > remaining refundable (10800) is rejected
    await request(app.getHttpServer())
      .post(`${prefix}/orders/${resAdmin.body.id}/refund`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        reason: 'Exceeds remaining after partial',
        kind: 'FOOD_ONLY',
      })
      .expect(409);

    // Admin finishes refund with FULL (remaining 10800) -> 15800 total refunded
    const finishRes = await request(app.getHttpServer())
      .post(`${prefix}/orders/${resAdmin.body.id}/refund`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        reason: 'Complete remaining refund',
        kind: 'FULL',
      })
      .expect(201);
    expect(finishRes.body.refundedPaise).toBe(10800);
    expect(finishRes.body.totalRefundedPaise).toBe(15800);
    expect(finishRes.body.settlementOutcome).toBe('REFUNDED_FULL');

    const [adminOrderRow] = await db.query<any[]>(
      'SELECT amount_charged_paise, refunded_paise, merchant_payout_paise FROM orders WHERE id = ?',
      [resAdmin.body.id],
    );
    expect(Number(adminOrderRow.refunded_paise)).toBe(15800);
    expect(Number(adminOrderRow.merchant_payout_paise)).toBe(0);
    expect(Number(adminOrderRow.amount_charged_paise)).toBe(15800);

    // Gateway failure increments refunds.attempts + stores last_error, then refund.failed/refund.processed webhooks work
    const resWhRefund = await request(app.getHttpServer())
      .post(`${prefix}/reservations`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({
        locationId: merchant.locationId,
        items: [{ listingId: listing.id, quantity: 1 }],
      })
      .expect(201);
    await request(app.getHttpServer())
      .post(`${prefix}/orders/${resWhRefund.body.id}/payment/simulate`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({ outcome: 'success' })
      .expect(200);

    const whReq = await db.withTransaction((conn) =>
      refundsService.requestRefundInTx(conn, {
        orderId: resWhRefund.body.id,
        kind: 'FULL',
        reason: 'Webhook refund lifecycle test',
        actor: { id: null, role: 'SYSTEM' },
      }),
    );

    const errSpy = jest
      .spyOn(paymentGateway, 'refundPayment')
      .mockRejectedValueOnce(new Error('Gateway 502 temporary outage'));
    await expect(refundsService.processRefund(whReq.refundId)).rejects.toThrow(
      'Gateway 502 temporary outage',
    );
    errSpy.mockRestore();

    const [afterErrRefund] = await db.query<any[]>(
      'SELECT attempts, last_error FROM refunds WHERE id = ?',
      [whReq.refundId],
    );
    expect(Number(afterErrRefund.attempts)).toBe(1);
    expect(afterErrRefund.last_error).toContain('Gateway 502 temporary outage');

    const [whAttempt] = await db.query<any[]>(
      'SELECT gateway_payment_id FROM payment_attempts WHERE order_id = ?',
      [resWhRefund.body.id],
    );

    // refund.failed webhook marks FAILED, audits REFUND_FAILED, and keeps AUTO_REFUND retrying
    const failWh = {
      id: `evt_rfnd_fail_${crypto.randomBytes(4).toString('hex')}`,
      event: 'refund.failed',
      payload: {
        refund: {
          entity: {
            id: `rfnd_fail_${crypto.randomBytes(4).toString('hex')}`,
            payment_id: whAttempt.gateway_payment_id,
            notes: { ref: whReq.refundId },
            error_description: 'Bank rejected refund temporarily',
          },
        },
      },
    };
    const failWhRaw = JSON.stringify(failWh);
    await request(app.getHttpServer())
      .post(`${prefix}/payments/webhooks/razorpay`)
      .set('Content-Type', 'application/json')
      .set(
        'X-Razorpay-Signature',
        hmacSha256Hex(config.RAZORPAY_WEBHOOK_SECRET, failWhRaw),
      )
      .set('X-Razorpay-Event-Id', failWh.id)
      .send(failWhRaw)
      .expect(200);

    const [failedRfndRow] = await db.query<any[]>(
      'SELECT status, last_error FROM refunds WHERE id = ?',
      [whReq.refundId],
    );
    expect(failedRfndRow.status).toBe('FAILED');
    expect(failedRfndRow.last_error).toContain('Bank rejected refund');

    const [refundFailAudit] = await db.query<any[]>(
      "SELECT action FROM audit_logs WHERE entity_id = ? AND action = 'REFUND_FAILED' LIMIT 1",
      [resWhRefund.body.id],
    );
    expect(refundFailAudit?.action).toBe('REFUND_FAILED');

    // Now run AUTO_REFUND via worker -> retries FAILED refund and converges to REFUNDED
    await jobsWorker.runOnce();
    const [finalWhOrder] = await db.query<any[]>(
      'SELECT status, refunded_paise, amount_charged_paise FROM orders WHERE id = ?',
      [resWhRefund.body.id],
    );
    expect(finalWhOrder.status).toBe('REFUNDED');
    expect(Number(finalWhOrder.refunded_paise)).toBe(15800);
    expect(Number(finalWhOrder.amount_charged_paise)).toBe(15800);

    // Also verify refund.processed webhook marks PENDING refund as PROCESSED
    const resWhProc = await request(app.getHttpServer())
      .post(`${prefix}/reservations`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({
        locationId: merchant.locationId,
        items: [{ listingId: listing.id, quantity: 1 }],
      })
      .expect(201);
    await request(app.getHttpServer())
      .post(`${prefix}/orders/${resWhProc.body.id}/payment/simulate`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({ outcome: 'success' })
      .expect(200);

    const procReq = await db.withTransaction((conn) =>
      refundsService.requestRefundInTx(conn, {
        orderId: resWhProc.body.id,
        kind: 'FULL',
        reason: 'Webhook processed test',
        actor: { id: null, role: 'SYSTEM' },
      }),
    );
    const [procAttempt] = await db.query<any[]>(
      'SELECT gateway_payment_id FROM payment_attempts WHERE order_id = ?',
      [resWhProc.body.id],
    );

    const procWh = {
      id: `evt_rfnd_proc_${crypto.randomBytes(4).toString('hex')}`,
      event: 'refund.processed',
      payload: {
        refund: {
          entity: {
            id: `rfnd_proc_${crypto.randomBytes(4).toString('hex')}`,
            payment_id: procAttempt.gateway_payment_id,
            notes: { ref: procReq.refundId },
          },
        },
      },
    };
    const procWhRaw = JSON.stringify(procWh);
    await request(app.getHttpServer())
      .post(`${prefix}/payments/webhooks/razorpay`)
      .set('Content-Type', 'application/json')
      .set(
        'X-Razorpay-Signature',
        hmacSha256Hex(config.RAZORPAY_WEBHOOK_SECRET, procWhRaw),
      )
      .set('X-Razorpay-Event-Id', procWh.id)
      .send(procWhRaw)
      .expect(200);

    const [procOrderRow] = await db.query<any[]>(
      'SELECT status, refunded_paise FROM orders WHERE id = ?',
      [resWhProc.body.id],
    );
    expect(procOrderRow.status).toBe('REFUNDED');
    expect(Number(procOrderRow.refunded_paise)).toBe(15800);
  });

  test('11. Missed pickup settles immediately, preserves listing locks and conserves money', async () => {
    const assertConserved = async (orderId: string) => {
      const [row] = await db.query<any[]>(
        'SELECT amount_charged_paise, food_subtotal_paise, reservation_fee_paise, reservation_fee_tax_paise, refunded_paise, merchant_payout_paise FROM orders WHERE id = ?',
        [orderId],
      );
      const charged = Number(row.amount_charged_paise);
      const refunded = Number(row.refunded_paise);
      const merchantShare = Number(row.merchant_payout_paise);
      const fee =
        Number(row.reservation_fee_paise) + Number(row.reservation_fee_tax_paise);
      expect(charged).toBe(refunded + merchantShare + fee);
    };

    const merchant = await registerVerifiedMerchant('p5-ns');
    const cust = await registerCustomer('p5-cust');

    // Create both a COUNTER_STAFF and a MANAGER for access-control verification
    await request(app.getHttpServer())
      .post(`${prefix}/merchant/staff`)
      .set('Authorization', `Bearer ${merchant.token}`)
      .send({
        email: 'p5-counter@test.local',
        password: 'StaffPass123!',
        fullName: 'P5 Counter',
        locationId: merchant.locationId,
        staffRole: 'COUNTER_STAFF',
      })
      .expect(201);
    const counterLogin = await request(app.getHttpServer())
      .post(`${prefix}/auth/login`)
      .send({ email: 'p5-counter@test.local', password: 'StaffPass123!' })
      .expect(200);
    const counterToken = counterLogin.body.accessToken as string;

    await request(app.getHttpServer())
      .post(`${prefix}/merchant/staff`)
      .set('Authorization', `Bearer ${merchant.token}`)
      .send({
        email: 'p5-manager@test.local',
        password: 'StaffPass123!',
        fullName: 'P5 Manager',
        locationId: merchant.locationId,
        staffRole: 'MANAGER',
      })
      .expect(201);
    const managerLogin = await request(app.getHttpServer())
      .post(`${prefix}/auth/login`)
      .send({ email: 'p5-manager@test.local', password: 'StaffPass123!' })
      .expect(200);
    const managerToken = managerLogin.body.accessToken as string;

    const listing = await publishListing(merchant.token, merchant.locationId, {
      title: 'No-Show Bakery Assortment',
      originalPricePaise: 30000,
      discountedPricePaise: 15000, // food = 15000, fee = 800, charged = 15800 per unit
      totalQty: 12,
      maxPerOrder: 4,
      ...futurePickupWindow(),
      bestBefore: new Date(Date.now() + 10 * 3600_000).toISOString(),
    });

    // A missed pickup consumes the hold once without restocking.
    const missedOrder = await request(app.getHttpServer())
      .post(`${prefix}/reservations`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({
        locationId: merchant.locationId,
        items: [{ listingId: listing.id, quantity: 2 }], // food = 30000, fee = 1500, total = 31500
      })
      .expect(201);
    await request(app.getHttpServer())
      .post(`${prefix}/orders/${missedOrder.body.id}/payment/simulate`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({ outcome: 'success' })
      .expect(200);

    // (f) Listing edits blocked under paid CONFIRMED order; WITHDRAWN blocked; title/price/PAUSED allowed
    await request(app.getHttpServer())
      .patch(`${prefix}/merchant/listings/${listing.id}`)
      .set('Authorization', `Bearer ${merchant.token}`)
      .send({ pickupEnd: new Date(Date.now() + 4 * 3600_000).toISOString() })
      .expect(409);
    await request(app.getHttpServer())
      .patch(`${prefix}/merchant/listings/${listing.id}`)
      .set('Authorization', `Bearer ${merchant.token}`)
      .send({ pickupStart: new Date(Date.now() + 2.5 * 3600_000).toISOString() })
      .expect(409);
    await request(app.getHttpServer())
      .patch(`${prefix}/merchant/listings/${listing.id}`)
      .set('Authorization', `Bearer ${merchant.token}`)
      .send({ bestBefore: new Date(Date.now() + 8 * 3600_000).toISOString() })
      .expect(409);
    await request(app.getHttpServer())
      .patch(`${prefix}/merchant/listings/${listing.id}`)
      .set('Authorization', `Bearer ${merchant.token}`)
      .send({ allergens: ['PEANUTS'] })
      .expect(409);
    await request(app.getHttpServer())
      .patch(`${prefix}/merchant/listings/${listing.id}`)
      .set('Authorization', `Bearer ${merchant.token}`)
      .send({ dietaryTags: ['VEG', 'DAIRY_FREE'] })
      .expect(409);
    await request(app.getHttpServer())
      .patch(`${prefix}/merchant/listings/${listing.id}`)
      .set('Authorization', `Bearer ${merchant.token}`)
      .send({ totalQty: 1 })
      .expect(409);
    await request(app.getHttpServer())
      .post(`${prefix}/merchant/listings/${listing.id}/withdraw`)
      .set('Authorization', `Bearer ${merchant.token}`)
      .expect(409);

    // Title edit and PAUSED -> ACTIVE remain allowed
    await request(app.getHttpServer())
      .patch(`${prefix}/merchant/listings/${listing.id}`)
      .set('Authorization', `Bearer ${merchant.token}`)
      .send({ title: 'No-Show Bakery Assortment (Updated)' })
      .expect(200);
    await request(app.getHttpServer())
      .post(`${prefix}/merchant/listings/${listing.id}/pause`)
      .set('Authorization', `Bearer ${merchant.token}`)
      .expect(201);
    await request(app.getHttpServer())
      .post(`${prefix}/merchant/listings/${listing.id}/resume`)
      .set('Authorization', `Bearer ${merchant.token}`)
      .expect(201);

    // Move pickup_slot_end into the past & seed/run DETECT_NO_SHOWS worker
    await db.execute(
      'UPDATE orders SET pickup_slot_end = DATE_SUB(NOW(3), INTERVAL 2 HOUR) WHERE id = ?',
      [missedOrder.body.id],
    );
    await jobsWorker.ensureDetectNoShowsJobScheduled();
    await jobsWorker.runOnce();

    const [listingAfterNoShow] = await db.query<any[]>(
      'SELECT available_qty, reserved_qty FROM food_listings WHERE id = ?',
      [listing.id],
    );
    expect(Number(listingAfterNoShow.available_qty)).toBe(10);
    expect(Number(listingAfterNoShow.reserved_qty)).toBe(0);

    const [noShowRow] = await db.query<any[]>(
      'SELECT * FROM orders WHERE id = ?',
      [missedOrder.body.id],
    );
    expect(noShowRow.status).toBe('NO_SHOW_FORFEITED');
    expect(noShowRow).not.toHaveProperty('seller_decision');
    expect(noShowRow).not.toHaveProperty('seller_decision_deadline_at');
    expect(noShowRow.no_show_at).toBeTruthy();

    // Idempotent second detector pass changes nothing
    const secondRunMarked = await noShowService.detectAndMarkNoShows(50);
    expect(secondRunMarked).toBe(0);
    const [listingAfterSecondPass] = await db.query<any[]>(
      'SELECT available_qty, reserved_qty FROM food_listings WHERE id = ?',
      [listing.id],
    );
    expect(Number(listingAfterSecondPass.available_qty)).toBe(10);
    expect(Number(listingAfterSecondPass.reserved_qty)).toBe(0);

    // Next DETECT_NO_SHOWS job is self-rescheduled in PENDING state
    const [rescheduledDetectJob] = await db.query<any[]>(
      "SELECT id FROM background_jobs WHERE job_type = 'DETECT_NO_SHOWS' AND status = 'PENDING'",
    );
    expect(rescheduledDetectJob).toBeTruthy();

    // Customer serialization exposes noShow object on detail & list
    const custDetailPending = await request(app.getHttpServer())
      .get(`${prefix}/orders/${missedOrder.body.id}`)
      .set('Authorization', `Bearer ${cust.token}`)
      .expect(200);
    expect(custDetailPending.body.noShow).toMatchObject({
      state: 'NO_SHOW_FORFEITED',
      settlementOutcome: 'FORFEITED_TO_MERCHANT',
      refundedPaise: 0,
      platformFeeRetainedPaise: 1500,
    });
    const custListPending = await request(app.getHttpServer())
      .get(`${prefix}/orders/my`)
      .set('Authorization', `Bearer ${cust.token}`)
      .expect(200);
    expect(
      custListPending.body.find((o: any) => o.id === missedOrder.body.id)
        ?.noShow?.settlementOutcome,
    ).toBe('FORFEITED_TO_MERCHANT');
    expect(custDetailPending.body.canDispute).toBe(true);
    expect(custDetailPending.body.noShow).not.toHaveProperty('decision');
    const pendingList = await request(app.getHttpServer())
      .get(`${prefix}/merchant/no-shows`)
      .set('Authorization', `Bearer ${merchant.token}`)
      .expect(200);
    const item = pendingList.body.orders.find(
      (o: any) => o.orderId === missedOrder.body.id,
    );
    expect(item).toBeTruthy();
    expect(item.customerFirstName).toBe('Customer');
    expect(item.customerPhone).toBeUndefined();
    expect(item.amounts).toEqual({
      chargedPaise: 31500,
      foodSubtotalPaise: 30000,
      platformFeePaise: 1500,
      refundedPaise: 0,
    });

    for (const token of [merchant.token, managerToken, counterToken]) {
      for (const outcome of ['RESOLD', 'UNSOLD']) {
        await request(app.getHttpServer()).post(`${prefix}/merchant/no-shows/${missedOrder.body.id}/decision`)
          .set('Authorization', `Bearer ${token}`).send({ outcome }).expect(404);
      }
    }
    const missedId = missedOrder.body.id;
    await request(app.getHttpServer()).post(`${prefix}/orders/${missedId}/refund`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ kind: 'FULL', reason: 'Missed pickup alone' }).expect(409);
    for (const type of ['SELLER_DECISION_REMINDER', 'SELLER_DECISION_TIMEOUT']) {
      expect(await db.query('SELECT id FROM background_jobs WHERE job_type = ?', [type])).toHaveLength(0);
      await expect(jobsWorker.executeJob(type, { orderId: missedId })).rejects.toThrow('Unsupported job type');
    }
    await Promise.all([noShowService.detectAndMarkNoShows(), noShowService.detectAndMarkNoShows()]);
    expect(await db.query('SELECT amount_paise, status FROM merchant_payables WHERE order_id = ?', [missedId]))
      .toEqual([{ amount_paise: 30000, status: 'PENDING_HOLD' }]);
    expect(await db.query('SELECT id FROM refunds WHERE order_id = ?', [missedId])).toHaveLength(0);
    await assertConserved(missedId);
    for (const key of ['sellerDecisionHours', 'noShowDefaultOutcome', 'cancellationRefundCutoffMinutes']) {
      await request(app.getHttpServer()).patch(`${prefix}/admin/settings`).set('Authorization', `Bearer ${adminToken}`)
        .send({ [key]: key === 'noShowDefaultOutcome' ? 'REFUND_CUSTOMER' : 12 }).expect(400);
    }

    // (e) Concurrency race: QR collect and NO_SHOW detector run concurrently on the same order
    const orderRace = await request(app.getHttpServer())
      .post(`${prefix}/reservations`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({
        locationId: merchant.locationId,
        items: [{ listingId: listing.id, quantity: 1 }],
      })
      .expect(201);
    const racePay = await request(app.getHttpServer())
      .post(`${prefix}/orders/${orderRace.body.id}/payment/simulate`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({ outcome: 'success' })
      .expect(200);
    await db.execute(
      'UPDATE orders SET pickup_slot_start = DATE_SUB(NOW(3), INTERVAL 2 HOUR), pickup_slot_end = DATE_SUB(NOW(3), INTERVAL 16 MINUTE) WHERE id = ?',
      [orderRace.body.id],
    );

    const [collectRaceRes, detectedRaceCount] = await Promise.all([
      request(app.getHttpServer())
        .post(`${prefix}/merchant/qr/collect`)
        .set('Authorization', `Bearer ${merchant.token}`)
        .send({ qrToken: racePay.body.qrToken, foodHandedOverConfirmed: true }),
      noShowService.detectAndMarkNoShows(50),
    ]);
    const [raceFinal] = await db.query<any[]>(
      'SELECT status FROM orders WHERE id = ?',
      [orderRace.body.id],
    );
    if (collectRaceRes.status === 200) {
      expect(raceFinal.status).toBe('COLLECTED');
      expect(detectedRaceCount).toBe(0);
    } else {
      expect(collectRaceRes.status).toBe(409);
      expect(raceFinal.status).toBe('NO_SHOW_FORFEITED');
      expect(detectedRaceCount).toBe(1);
    }
  });

  test('12. Phase 6: Merchant payouts ledger, encryption/masking, batches, CSV, dispute freeze & finance summary check = 0', async () => {
    const windowFrom = new Date().toISOString();

    const m1 = await registerVerifiedMerchant('p6-m1');
    const m2 = await registerVerifiedMerchant('p6-m2');
    const cust = await registerCustomer('p6-cust');

    // Create COUNTER_STAFF to verify owner-only payout-account access
    await request(app.getHttpServer())
      .post(`${prefix}/merchant/staff`)
      .set('Authorization', `Bearer ${m1.token}`)
      .send({
        email: 'p6-staff@test.local',
        password: 'StaffPass123!',
        fullName: 'P6 Staff',
        locationId: m1.locationId,
        staffRole: 'COUNTER_STAFF',
      })
      .expect(201);
    const staffLogin = await request(app.getHttpServer())
      .post(`${prefix}/auth/login`)
      .send({ email: 'p6-staff@test.local', password: 'StaffPass123!' })
      .expect(200);
    const staffToken = staffLogin.body.accessToken as string;

    await request(app.getHttpServer())
      .get(`${prefix}/merchant/payout-account`)
      .set('Authorization', `Bearer ${staffToken}`)
      .expect(403);

    // Merchant 1 sets BANK account (never returned unmasked); Merchant 2 sets UPI (unverified initially)
    const fullBankNumber = '9988776655443322';
    const bankPut = await request(app.getHttpServer())
      .put(`${prefix}/merchant/payout-account`)
      .set('Authorization', `Bearer ${m1.token}`)
      .send({
        accountHolderName: 'M1 Bakery Foods LLP',
        bankAccountNumber: fullBankNumber,
        bankIfsc: 'hdfc0001234',
      })
      .expect(200);
    expect(bankPut.body.verified).toBe(false);
    expect(bankPut.body.account.method).toBe('BANK');
    expect(bankPut.body.account.bankIfsc).toBe('HDFC0001234');
    expect(bankPut.body.account.bankAccountLast4).toBe('3322');
    expect(JSON.stringify(bankPut.body)).not.toContain(fullBankNumber);

    // Admin verifies M1 payout account
    const verifyM1 = await request(app.getHttpServer())
      .post(`${prefix}/admin/merchants/${m1.merchantId}/payout-account/verify`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ notes: 'Cancelled cheque matched' })
      .expect(200);
    expect(verifyM1.body.verified).toBe(true);
    expect(JSON.stringify(verifyM1.body)).not.toContain(fullBankNumber);

    const accountFor = async (token: string) => (await request(app.getHttpServer())
      .get(`${prefix}/merchant/payout-account`).set('Authorization', `Bearer ${token}`).expect(200)).body;
    const ownAccount = await accountFor(m1.token);
    expect(ownAccount).toMatchObject({ configured: true, verified: true, account: { bankAccountLast4: '3322' } });
    expect(JSON.stringify(ownAccount)).not.toContain(fullBankNumber);
    expect(await accountFor(m2.token)).toMatchObject({ configured: false, verified: false, account: null });

    // Changing destination resets verified_at and writes audit log; identical re-save preserves verified_at
    const samePut = await request(app.getHttpServer())
      .put(`${prefix}/merchant/payout-account`)
      .set('Authorization', `Bearer ${m1.token}`)
      .send({
        accountHolderName: 'M1 Bakery Foods LLP',
        bankAccountNumber: fullBankNumber,
        bankIfsc: 'HDFC0001234',
      })
      .expect(200);
    expect(samePut.body.verified).toBe(true);

    const changedPut = await request(app.getHttpServer())
      .put(`${prefix}/merchant/payout-account`)
      .set('Authorization', `Bearer ${m1.token}`)
      .send({
        accountHolderName: 'M1 Bakery Foods LLP',
        bankAccountNumber: '1122334455667788',
        bankIfsc: 'SBIN0004321',
      })
      .expect(200);
    expect(changedPut.body.verified).toBe(false);
    expect(changedPut.body.account.bankAccountLast4).toBe('7788');
    expect(JSON.stringify(changedPut.body)).not.toContain('1122334455667788');

    // Re-verify M1
    await request(app.getHttpServer())
      .post(`${prefix}/admin/merchants/${m1.merchantId}/payout-account/verify`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({})
      .expect(200);

    // M2 sets UPI but leaves it UNVERIFIED for test (d)
    await request(app.getHttpServer())
      .put(`${prefix}/merchant/payout-account`)
      .set('Authorization', `Bearer ${m2.token}`)
      .send({
        accountHolderName: 'M2 Cafe Proprietor',
        upiVpa: 'm2cafe@okaxis',
      })
      .expect(200);

    const l1 = await publishListing(m1.token, m1.locationId, {
      title: 'M1 Surplus Basket',
      originalPricePaise: 30000,
      discountedPricePaise: 15000, // 15000 food + 800 fee = 15800
      totalQty: 10,
      maxPerOrder: 2,
      ...futurePickupWindow(),
      bestBefore: new Date(Date.now() + 10 * 3600_000).toISOString(),
    });
    const l2 = await publishListing(m2.token, m2.locationId, {
      title: 'M2 Cold Brew Box',
      originalPricePaise: 40000,
      discountedPricePaise: 20000, // 20000 food + 1000 fee = 21000
      totalQty: 6,
      maxPerOrder: 2,
      ...futurePickupWindow(),
      bestBefore: new Date(Date.now() + 10 * 3600_000).toISOString(),
    });

    // Helper to create & pay an order
    const createPaidOrder = async (merchantIdLoc: string, listingId: string) => {
      const res = await request(app.getHttpServer())
        .post(`${prefix}/reservations`)
        .set('Authorization', `Bearer ${cust.token}`)
        .send({ locationId: merchantIdLoc, items: [{ listingId, quantity: 1 }] })
        .expect(201);
      const pay = await request(app.getHttpServer())
        .post(`${prefix}/orders/${res.body.id}/payment/simulate`)
        .set('Authorization', `Bearer ${cust.token}`)
        .send({ outcome: 'success' })
        .expect(200);
      return { orderId: res.body.id as string, qrToken: pay.body.qrToken as string };
    };

    // (a) Collect creates exactly 1 payable; second collect attempt fails cleanly & creates 0 extra payables
    const m1Collect = await createPaidOrder(m1.locationId, l1.id);
    await db.execute(
      'UPDATE orders SET pickup_slot_start = DATE_SUB(NOW(3), INTERVAL 10 MINUTE) WHERE id = ?',
      [m1Collect.orderId],
    );
    await request(app.getHttpServer())
      .post(`${prefix}/merchant/qr/collect`)
      .set('Authorization', `Bearer ${m1.token}`)
      .send({ qrToken: m1Collect.qrToken, foodHandedOverConfirmed: true })
      .expect(200);
    await request(app.getHttpServer())
      .post(`${prefix}/merchant/qr/collect`)
      .set('Authorization', `Bearer ${m1.token}`)
      .send({ qrToken: m1Collect.qrToken, foodHandedOverConfirmed: true })
      .expect(409);

    const m1CollectPayables = await db.query<any[]>(
      'SELECT * FROM merchant_payables WHERE order_id = ?',
      [m1Collect.orderId],
    );
    expect(m1CollectPayables.length).toBe(1);
    expect(Number(m1CollectPayables[0].amount_paise)).toBe(15000);
    expect(m1CollectPayables[0].status).toBe('PENDING_HOLD');

    const lines = `${prefix}/admin/payouts/lines?status=PENDING_HOLD`;
    await request(app.getHttpServer()).get(lines).set('Authorization', `Bearer ${m1.token}`).expect(403);
    const ledger = await request(app.getHttpServer()).get(lines).set('Authorization', `Bearer ${adminToken}`).expect(200);
    expect(ledger.body.lines).toContainEqual(expect.objectContaining({
      orderId: m1Collect.orderId, merchantId: m1.merchantId, amountPaise: 15000, status: 'PENDING_HOLD',
    }));
    expect(ledger.body.lines.every((line: { status: string }) => line.status === 'PENDING_HOLD')).toBe(true);
    expect(JSON.stringify(ledger.body)).not.toContain('1122334455667788');

    // Missed pickup creates a payable. Separate admin refunds do not.
    const m1Missed = await createPaidOrder(m1.locationId, l1.id);
    const m1AdminRefund = await createPaidOrder(m1.locationId, l1.id);
    await db.execute(
      'UPDATE orders SET pickup_slot_end = DATE_SUB(NOW(3), INTERVAL 2 HOUR) WHERE id = ?',
      [m1Missed.orderId],
    );
    await noShowService.detectAndMarkNoShows(50);
    await request(app.getHttpServer()).post(`${prefix}/orders/${m1AdminRefund.orderId}/refund`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ kind: 'FOOD_ONLY', reason: 'Admin accounting test' }).expect(201);

    const m1MissedPayables = await db.query<any[]>(
      'SELECT * FROM merchant_payables WHERE order_id = ?',
      [m1Missed.orderId],
    );
    const m1AdminRefundPayables = await db.query<any[]>(
      'SELECT * FROM merchant_payables WHERE order_id = ?',
      [m1AdminRefund.orderId],
    );
    expect(m1MissedPayables.length).toBe(1);
    expect(m1MissedPayables[0].status).toBe('PENDING_HOLD');
    expect(m1AdminRefundPayables.length).toBe(0);

    // Merchant cancellation refunds the full amount and creates no payable.
    const m1Cancelled = await createPaidOrder(m1.locationId, l1.id);
    await request(app.getHttpServer())
      .post(`${prefix}/merchant/orders/${m1Cancelled.orderId}/cancel`)
      .set('Authorization', `Bearer ${m1.token}`).send({ reason: 'Shop closed' })
      .expect(201);
    await jobsWorker.runOnce(); // AUTO_REFUND
    const m1CancelPayables = await db.query<any[]>(
      'SELECT * FROM merchant_payables WHERE order_id = ?',
      [m1Cancelled.orderId],
    );
    expect(m1CancelPayables.length).toBe(0);

    // M2 collected order + disputed M1 order for (c) & (d)
    const m2Collect = await createPaidOrder(m2.locationId, l2.id);
    await db.execute(
      'UPDATE orders SET pickup_slot_start = DATE_SUB(NOW(3), INTERVAL 10 MINUTE) WHERE id = ?',
      [m2Collect.orderId],
    );
    await request(app.getHttpServer())
      .post(`${prefix}/merchant/qr/collect`)
      .set('Authorization', `Bearer ${m2.token}`)
      .send({ qrToken: m2Collect.qrToken, foodHandedOverConfirmed: true })
      .expect(200);

    const m1Disputed = await createPaidOrder(m1.locationId, l1.id);
    await db.execute(
      'UPDATE orders SET pickup_slot_start = DATE_SUB(NOW(3), INTERVAL 10 MINUTE) WHERE id = ?',
      [m1Disputed.orderId],
    );
    await request(app.getHttpServer())
      .post(`${prefix}/merchant/qr/collect`)
      .set('Authorization', `Bearer ${m1.token}`)
      .send({ qrToken: m1Disputed.qrToken, foodHandedOverConfirmed: true })
      .expect(200);

    // (c) Payable is NOT eligible before eligible_at passes; IS eligible after
    await jobsWorker.ensurePayoutEligibilityJobScheduled();
    await jobsWorker.runOnce();
    const [beforeHoldPass] = await db.query<any[]>(
      'SELECT status FROM merchant_payables WHERE order_id = ?',
      [m1Collect.orderId],
    );
    expect(beforeHoldPass.status).toBe('PENDING_HOLD');

    // Open dispute freeze check
    await db.execute("UPDATE orders SET dispute_status = 'OPEN' WHERE id = ?", [
      m1Disputed.orderId,
    ]);
    await payoutsService.holdForDispute(m1Disputed.orderId);

    // Advance eligible_at on M1 collect, M1 missed pickup, M2 collect, and M1 disputed
    await db.execute(
      'UPDATE merchant_payables SET eligible_at = DATE_SUB(NOW(3), INTERVAL 1 HOUR) WHERE order_id IN (?, ?, ?, ?)',
      [m1Collect.orderId, m1Missed.orderId, m2Collect.orderId, m1Disputed.orderId],
    );
    await db.execute(
      "UPDATE background_jobs SET run_at = NOW(3) WHERE job_type = 'PAYOUT_ELIGIBILITY' AND status = 'PENDING'",
    );
    await jobsWorker.runOnce();

    const [eligM1Collect] = await db.query<any[]>(
      'SELECT status FROM merchant_payables WHERE order_id = ?',
      [m1Collect.orderId],
    );
    const [eligM1Disputed] = await db.query<any[]>(
      'SELECT status FROM merchant_payables WHERE order_id = ?',
      [m1Disputed.orderId],
    );
    expect(eligM1Collect.status).toBe('ELIGIBLE');
    expect(eligM1Disputed.status).toBe('HELD_DISPUTE');

    // Verify self-rescheduled PAYOUT_ELIGIBILITY job exists
    const [nextEligJob] = await db.query<any[]>(
      "SELECT id FROM background_jobs WHERE job_type = 'PAYOUT_ELIGIBILITY' AND status = 'PENDING'",
    );
    expect(nextEligJob).toBeTruthy();

    // (c2) Eligible payables preview matches M1 only, skips unverified M2, and never leaks full bank account numbers
    const previewRes = await request(app.getHttpServer())
      .get(`${prefix}/admin/payouts/eligible-preview`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(previewRes.body.totalPaise).toBe(30000);
    expect(previewRes.body.merchantCount).toBe(1);
    expect(previewRes.body.merchants[0].merchantId).toBe(m1.merchantId);
    expect(previewRes.body.merchants[0].amountPaise).toBe(30000);
    expect(
      previewRes.body.skipped.some(
        (s: any) =>
          s.merchantId === m2.merchantId &&
          s.reason === 'PAYOUT_ACCOUNT_UNVERIFIED',
      ),
    ).toBe(true);
    expect(JSON.stringify(previewRes.body)).not.toContain('1122334455667788');

    // (d) + (e) Concurrent batch creation: excludes M2 (unverified) & HELD_DISPUTE; puts payables into at most 1 batch
    const [batchRes1, batchRes2] = await Promise.all([
      request(app.getHttpServer())
        .post(`${prefix}/admin/payouts/batches`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ notes: 'Cycle 1 batch' }),
      request(app.getHttpServer())
        .post(`${prefix}/admin/payouts/batches`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ notes: 'Concurrent duplicate batch' }),
    ]);
    const wonBatch = batchRes1.status === 201 ? batchRes1 : batchRes2;
    const lostBatch = batchRes1.status === 201 ? batchRes2 : batchRes1;
    expect(wonBatch.status).toBe(201);
    expect(lostBatch.status).toBe(409);

    const batchId = wonBatch.body.id as string;
    expect(wonBatch.body.totalPaise).toBe(30000); // M1 collect (15000) + M1 missed pickup (15000); excludes M2 & HELD_DISPUTE!
    expect(wonBatch.body.merchantCount).toBe(1);
    expect(wonBatch.body.items[0].destinationSnapshot).toBe('SBIN0004321 / ****7788');
    expect(JSON.stringify(wonBatch.body)).not.toContain('1122334455667788');

    // M2's payable stayed ELIGIBLE because M2's payout account is still unverified
    const [m2PayableRow] = await db.query<any[]>(
      'SELECT status, batch_id FROM merchant_payables WHERE order_id = ?',
      [m2Collect.orderId],
    );
    expect(m2PayableRow.status).toBe('ELIGIBLE');
    expect(m2PayableRow.batch_id).toBeNull();

    // CSV export checks format and moves DRAFT -> EXPORTED
    await db.execute('UPDATE payout_batch_items SET payable_count=payable_count+1 WHERE batch_id=?', [batchId]);
    await request(app.getHttpServer())
      .get(`${prefix}/admin/payouts/batches/${batchId}/export.csv`)
      .set('Authorization', `Bearer ${adminToken}`).expect(409);
    await db.execute('UPDATE payout_batch_items SET payable_count=payable_count-1 WHERE batch_id=?', [batchId]);
    const csvRes = await request(app.getHttpServer())
      .get(`${prefix}/admin/payouts/batches/${batchId}/export.csv`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.text).toContain(
      'merchant,payee_name,method,destination,amount_rupees,reference',
    );
    expect(csvRes.text).toContain('M1 Bakery Foods LLP,BANK,SBIN0004321 / ****7788,300.00');
    expect(csvRes.text).not.toContain('1122334455667788');

    // Merchant sees inFlight BEFORE mark-paid
    const m1PayoutsBeforePaid = await request(app.getHttpServer())
      .get(`${prefix}/merchant/payouts`)
      .set('Authorization', `Bearer ${m1.token}`)
      .expect(200);
    expect(m1PayoutsBeforePaid.body.totals.inFlightPaise).toBe(30000);
    expect(m1PayoutsBeforePaid.body.totals.heldDisputePaise).toBe(15000);

    // Mark batch paid -> partial and full transition to PAID
    const batchItemId = wonBatch.body.items[0].id as string;
    await db.execute('UPDATE payout_batch_items SET amount_paise=amount_paise+1 WHERE id=?', [batchItemId]);
    await request(app.getHttpServer()).post(`${prefix}/admin/payouts/batches/${batchId}/mark-paid`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ items: [{ itemId: batchItemId, utr: 'UNBALANCED' }] }).expect(409);
    await db.execute('UPDATE payout_batch_items SET amount_paise=amount_paise-1 WHERE id=?', [batchItemId]);
    const paidRes = await request(app.getHttpServer())
      .post(`${prefix}/admin/payouts/batches/${batchId}/mark-paid`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ items: [{ itemId: batchItemId, utr: 'UTR-AXIS-998877' }] })
      .expect(200);
    expect(paidRes.body.status).toBe('PAID');
    const repeatPayout = (utr: string) => request(app.getHttpServer())
      .post(`${prefix}/admin/payouts/batches/${batchId}/mark-paid`)
      .set('Authorization', `Bearer ${adminToken}`).send({ items: [{ itemId: batchItemId, utr }] });
    await repeatPayout('CHANGED-REFERENCE').expect(409);
    expect((await repeatPayout('UTR-AXIS-998877').expect(200)).body.paidAt).toBe(paidRes.body.paidAt);

    const m1PayoutsAfterPaid = await request(app.getHttpServer())
      .get(`${prefix}/merchant/payouts`)
      .set('Authorization', `Bearer ${m1.token}`)
      .expect(200);
    expect(m1PayoutsAfterPaid.body.totals.paidPaise).toBe(30000);
    expect(m1PayoutsAfterPaid.body.totals.inFlightPaise).toBe(0);

    // Now test Admin verify M2 + dispute release (RESOLVED_MERCHANT -> PENDING_HOLD -> ELIGIBLE)
    // and partial mark-paid when 2 merchants are in a batch
    await request(app.getHttpServer())
      .post(`${prefix}/admin/merchants/${m2.merchantId}/payout-account/verify`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({})
      .expect(200);
    await db.execute("UPDATE orders SET dispute_status = 'RESOLVED_MERCHANT' WHERE id = ?", [
      m1Disputed.orderId,
    ]);
    await payoutsService.releaseAfterDispute(m1Disputed.orderId, 'RESOLVED_MERCHANT');
    await payoutsService.processPayoutEligibilityPass();

    const batch2Res = await request(app.getHttpServer())
      .post(`${prefix}/admin/payouts/batches`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ notes: 'Cycle 2 partial mark-paid check' })
      .expect(201);
    expect(batch2Res.body.merchantCount).toBe(2); // M1 disputed released (15000) + M2 collect (20000)
    expect(batch2Res.body.totalPaise).toBe(35000);

    const b2Item1 = batch2Res.body.items[0].id as string;
    const b2Item2 = batch2Res.body.items[1].id as string;
    const partialPaid = await request(app.getHttpServer())
      .post(`${prefix}/admin/payouts/batches/${batch2Res.body.id}/mark-paid`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ items: [{ itemId: b2Item1, utr: 'UTR-PARTIAL-1' }] })
      .expect(200);
    expect(partialPaid.body.status).toBe('DRAFT'); // batch remains DRAFT until all items paid
    expect(partialPaid.body.paidItemCount).toBe(1);

    const completePaid = await request(app.getHttpServer())
      .post(`${prefix}/admin/payouts/batches/${batch2Res.body.id}/mark-paid`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ items: [{ itemId: b2Item2, utr: 'UTR-PARTIAL-2' }] })
      .expect(200);
    expect(completePaid.body.status).toBe('PAID');

    // Check list & get batch endpoints
    const batchesList = await request(app.getHttpServer())
      .get(`${prefix}/admin/payouts/batches`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(batchesList.body.batches.length).toBe(2);
    const batchDetail = await request(app.getHttpServer())
      .get(`${prefix}/admin/payouts/batches/${batchId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(batchDetail.body.payables.length).toBe(2);

    // (g) Finance summary: check value MUST be 0 over mixed scenario (from..to) AND globally
    const windowTo = new Date().toISOString();
    const financeWindow = await request(app.getHttpServer())
      .get(`${prefix}/admin/finance/summary`)
      .query({ from: windowFrom, to: windowTo })
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(financeWindow.body.checkPaise).toBe(0);
    expect(financeWindow.body.grossChargedPaise).toBe(
      15800 * 5 + 21000, // 4 M1 orders (collect, missed, admin refund, cancel) + M1 disputed + M2 collect => 100000
    );
    expect(financeWindow.body.refundedPaise).toBe(15000 + 15800); // admin (15000) + merchant CANCEL (15800)
    expect(financeWindow.body.platformFeeRetainedPaise).toBe(800 * 4 + 1000); // all except full merchant cancellation (4200)
    expect(financeWindow.body.paidOutPaise).toBe(65000); // 15000+15000+15000+20000

    const financeGlobal = await request(app.getHttpServer())
      .get(`${prefix}/admin/finance/summary`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(financeGlobal.body.checkPaise).toBe(0);

    // Also verify releaseAfterDispute(orderId, 'RESOLVED_CUSTOMER') -> VOID + refund keeps checkPaise = 0
    const m1VoidedDispute = await createPaidOrder(m1.locationId, l1.id);
    await db.execute(
      'UPDATE orders SET pickup_slot_start = DATE_SUB(NOW(3), INTERVAL 10 MINUTE) WHERE id = ?',
      [m1VoidedDispute.orderId],
    );
    await request(app.getHttpServer())
      .post(`${prefix}/merchant/qr/collect`)
      .set('Authorization', `Bearer ${m1.token}`)
      .send({ qrToken: m1VoidedDispute.qrToken, foodHandedOverConfirmed: true })
      .expect(200);
    await db.execute("UPDATE orders SET dispute_status = 'OPEN' WHERE id = ?", [
      m1VoidedDispute.orderId,
    ]);
    await payoutsService.holdForDispute(m1VoidedDispute.orderId);
    await request(app.getHttpServer())
      .post(`${prefix}/orders/${m1VoidedDispute.orderId}/refund`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ kind: 'FOOD_ONLY', reason: 'Open dispute' }).expect(409);
    await payoutsService.releaseAfterDispute(m1VoidedDispute.orderId, 'RESOLVED_CUSTOMER');
    await db.execute("UPDATE orders SET dispute_status = 'RESOLVED_CUSTOMER' WHERE id = ?", [m1VoidedDispute.orderId]);
    await request(app.getHttpServer())
      .post(`${prefix}/orders/${m1VoidedDispute.orderId}/refund`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ kind: 'FOOD_ONLY', reason: 'Dispute resolved in customer favour' }).expect(409);
    await request(app.getHttpServer())
      .post(`${prefix}/orders/${m1VoidedDispute.orderId}/refund`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ kind: 'FULL', reason: 'Dispute resolved in customer favour' })
      .expect(201);
    expect(await db.query('SELECT id FROM orders WHERE id = ? AND refunded_paise = total_paise', [m1VoidedDispute.orderId]))
      .toHaveLength(1);
    await jobsWorker.runOnce();

    const [voidPayable] = await db.query<any[]>(
      'SELECT status FROM merchant_payables WHERE order_id = ?',
      [m1VoidedDispute.orderId],
    );
    expect(voidPayable.status).toBe('VOID');
    const financeAfterVoid = await request(app.getHttpServer())
      .get(`${prefix}/admin/finance/summary`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(financeAfterVoid.body.checkPaise).toBe(0);
    expect(financeAfterVoid.body.merchantPayableByStatus.VOID).toBe(15000);
  });

  test('13. Phase 7a: Phone normalization, OTP hardening, uniqueness, reservation gating, hold limits, 5-expiry 24h block & per-user rate limit', async () => {
    const merchant = await registerVerifiedMerchant('p7a-m');
    const listing = await publishListing(merchant.token, merchant.locationId, {
      title: 'Phase 7a Gated Pastry Box',
      originalPricePaise: 30000,
      discountedPricePaise: 15000,
      totalQty: 20,
      maxPerOrder: 2,
      ...futurePickupWindow(),
      bestBefore: new Date(Date.now() + 10 * 3600_000).toISOString(),
    });

    // Customer registration rejects invalid non-Indian phone and normalizes valid phone
    await request(app.getHttpServer())
      .post(`${prefix}/auth/register/customer`)
      .send({
        noticeVersion:'pilot-1',
        email: 'bad-phone-p7a@test.local',
        password: 'CustomerPass123!',
        fullName: 'Bad Phone User',
        phone: '+14155552671',
      })
      .expect(400);

    const custUnverified = await registerCustomer('p7a-unver', {
      verifyPhone: false,
      phone: '09200000001',
    });
    const meBefore = await request(app.getHttpServer())
      .get(`${prefix}/auth/me`)
      .set('Authorization', `Bearer ${custUnverified.token}`)
      .expect(200);
    expect(meBefore.body.phone).toBe('+919200000001');
    expect(meBefore.body.phoneVerified).toBe(false);

    // Reservation without verified phone is rejected with 403 PHONE_NOT_VERIFIED
    const unverifiedReserve = await request(app.getHttpServer())
      .post(`${prefix}/reservations`)
      .set('Authorization', `Bearer ${custUnverified.token}`)
      .send({
        locationId: merchant.locationId,
        items: [{ listingId: listing.id, quantity: 1 }],
      })
      .expect(403);
    expect(unverifiedReserve.body.code).toBe('PHONE_NOT_VERIFIED');

    // SMS provider failure via DI token reports error (502) and does not report sent:true or insert an OTP
    const smsProvider = app.get<SmsProvider>(SMS_PROVIDER);
    const smsFailSpy = jest
      .spyOn(smsProvider, 'sendOtp')
      .mockRejectedValueOnce(new Error('Simulated SMS gateway failure'));
    const failedOtpRes = await request(app.getHttpServer())
      .post(`${prefix}/auth/phone/request-otp`)
      .set('Authorization', `Bearer ${custUnverified.token}`)
      .send({ phone: '09200000011' })
      .expect(502);
    expect(failedOtpRes.body.code).toBe('SMS_DELIVERY_FAILED');
    smsFailSpy.mockRestore();

    // Request OTP with 0-prefixed phone & verify with 91-prefixed form; verify HMAC hash stored
    const otpReq1 = await request(app.getHttpServer())
      .post(`${prefix}/auth/phone/request-otp`)
      .set('Authorization', `Bearer ${custUnverified.token}`)
      .send({ phone: '09200000011' })
      .expect(201);
    expect(otpReq1.body.sent).toBe(true);
    expect(otpReq1.body.phone).toBe('+919200000011');
    expect(otpReq1.body.devOtpPreview).toMatch(/^\d{6}$/);

    const [otpRow] = await db.query<any[]>(
      'SELECT id, otp_hash FROM phone_verification_otps WHERE user_id = ? AND phone = ? ORDER BY created_at DESC LIMIT 1',
      [custUnverified.userId, '+919200000011'],
    );
    const otpSecret = config.OTP_HMAC_SECRET ?? config.JWT_ACCESS_SECRET;
    expect(otpRow.otp_hash).toBe(
      hashPhoneOtp(otpSecret, custUnverified.userId, '+919200000011', otpReq1.body.devOtpPreview),
    );
    expect(otpRow.otp_hash).not.toBe(
      sha256Hex(`${custUnverified.userId}:+919200000011:${otpReq1.body.devOtpPreview}`),
    );

    // 30-second cooldown rejects immediate resend with 429 OTP_COOLDOWN
    const cooldownRes = await request(app.getHttpServer())
      .post(`${prefix}/auth/phone/request-otp`)
      .set('Authorization', `Bearer ${custUnverified.token}`)
      .send({ phone: '+919200000011' })
      .expect(429);
    expect(cooldownRes.body.code).toBe('OTP_COOLDOWN');

    // Advance created_at past 30s cooldown twice -> 2nd and 3rd succeed, 4th within 1 hour gets 429 OTP_HOURLY_LIMIT_EXCEEDED
    await db.execute(
      'UPDATE phone_verification_otps SET created_at = DATE_SUB(created_at, INTERVAL 5 MINUTE) WHERE phone = ?',
      ['+919200000011'],
    );
    const otpReq2 = await request(app.getHttpServer())
      .post(`${prefix}/auth/phone/request-otp`)
      .set('Authorization', `Bearer ${custUnverified.token}`)
      .send({ phone: '919200000011' })
      .expect(201);

    await db.execute(
      'UPDATE phone_verification_otps SET created_at = DATE_SUB(created_at, INTERVAL 5 MINUTE) WHERE phone = ?',
      ['+919200000011'],
    );
    const otpReq3 = await request(app.getHttpServer())
      .post(`${prefix}/auth/phone/request-otp`)
      .set('Authorization', `Bearer ${custUnverified.token}`)
      .send({ phone: '9200000011' })
      .expect(201);
    expect(otpReq2.body.devOtpPreview).toMatch(/^\d{6}$/);
    expect(otpReq3.body.devOtpPreview).toMatch(/^\d{6}$/);

    await db.execute(
      'UPDATE phone_verification_otps SET created_at = DATE_SUB(created_at, INTERVAL 5 MINUTE) WHERE phone = ?',
      ['+919200000011'],
    );
    const hourlyRes = await request(app.getHttpServer())
      .post(`${prefix}/auth/phone/request-otp`)
      .set('Authorization', `Bearer ${custUnverified.token}`)
      .send({ phone: '+919200000011' })
      .expect(429);
    expect(hourlyRes.body.code).toBe('OTP_HOURLY_LIMIT_EXCEEDED');

    // Wrong OTP persists attempts and locks after 5 failed attempts
    for (let i = 0; i < 5; i++) {
      const wrongCode = otpReq3.body.devOtpPreview === '000000' ? '111111' : '000000';
      const wrongRes = await request(app.getHttpServer())
        .post(`${prefix}/auth/phone/verify-otp`)
        .set('Authorization', `Bearer ${custUnverified.token}`)
        .send({ phone: '+919200000011', otp: wrongCode })
        .expect(400);
      expect(wrongRes.body.code).toBe('OTP_INVALID');
    }
    const lockedAttempt = await request(app.getHttpServer())
      .post(`${prefix}/auth/phone/verify-otp`)
      .set('Authorization', `Bearer ${custUnverified.token}`)
      .send({ phone: '+919200000011', otp: otpReq3.body.devOtpPreview })
      .expect(400);
    expect(lockedAttempt.body.code).toBe('OTP_ATTEMPTS_EXCEEDED');

    // Move earlier 3 OTPs > 1 hour ago (still within 24h) and request fresh OTP (4th of 8 daily), then verify using 91-prefix
    await db.execute(
      'UPDATE phone_verification_otps SET created_at = DATE_SUB(created_at, INTERVAL 2 HOUR) WHERE phone = ?',
      ['+919200000011'],
    );
    const otpReq4 = await request(app.getHttpServer())
      .post(`${prefix}/auth/phone/request-otp`)
      .set('Authorization', `Bearer ${custUnverified.token}`)
      .send({ phone: '09200000011' })
      .expect(201);

    const verifyOk = await request(app.getHttpServer())
      .post(`${prefix}/auth/phone/verify-otp`)
      .set('Authorization', `Bearer ${custUnverified.token}`)
      .send({ phone: '919200000011', otp: otpReq4.body.devOtpPreview })
      .expect(200);
    expect(verifyOk.body).toEqual({ phone: '+919200000011', phoneVerified: true });

    const [verifiedUserRow] = await db.query<any[]>(
      'SELECT verified_phone FROM users WHERE id = ?',
      [custUnverified.userId],
    );
    expect(verifiedUserRow.verified_phone).toBe('+919200000011');

    // Second account cannot verify the same phone number (409 PHONE_ALREADY_VERIFIED)
    const custSecond = await registerCustomer('p7a-second', { verifyPhone: false });
    await db.execute(
      'UPDATE phone_verification_otps SET created_at = DATE_SUB(NOW(3), INTERVAL 3 HOUR) WHERE phone = ?',
      ['+919200000011'],
    );
    const secondOtp = await request(app.getHttpServer())
      .post(`${prefix}/auth/phone/request-otp`)
      .set('Authorization', `Bearer ${custSecond.token}`)
      .send({ phone: '+919200000011' })
      .expect(201);
    const dupVerify = await request(app.getHttpServer())
      .post(`${prefix}/auth/phone/verify-otp`)
      .set('Authorization', `Bearer ${custSecond.token}`)
      .send({ phone: '9200000011', otp: secondOtp.body.devOtpPreview })
      .expect(409);
    expect(dupVerify.body.code).toBe('PHONE_ALREADY_VERIFIED');

    // Daily limit (8 per 24h) enforced on another phone
    const custDaily = await registerCustomer('p7a-daily', { verifyPhone: false });
    for (let i = 0; i < 8; i++) {
      await db.execute(
        `INSERT INTO phone_verification_otps (id, user_id, phone, otp_hash, expires_at, created_at)
         VALUES (?, ?, '+919200000022', ?, DATE_ADD(NOW(3), INTERVAL 10 MINUTE), DATE_SUB(NOW(3), INTERVAL ? HOUR))`,
        [crypto.randomUUID(), custDaily.userId, 'a'.repeat(64), i + 2],
      );
    }
    const dailyLimitRes = await request(app.getHttpServer())
      .post(`${prefix}/auth/phone/request-otp`)
      .set('Authorization', `Bearer ${custDaily.token}`)
      .send({ phone: '9200000022' })
      .expect(429);
    expect(dailyLimitRes.body.code).toBe('OTP_DAILY_LIMIT_EXCEEDED');

    // Hold limit: concurrent reservation attempts yield 1 success + 1 409 TOO_MANY_OPEN_HOLDS (and PAYMENT_PENDING also blocks)
    const [conc1, conc2] = await Promise.all([
      request(app.getHttpServer())
        .post(`${prefix}/reservations`)
        .set('Authorization', `Bearer ${custUnverified.token}`)
        .send({ locationId: merchant.locationId, items: [{ listingId: listing.id, quantity: 1 }] }),
      request(app.getHttpServer())
        .post(`${prefix}/reservations`)
        .set('Authorization', `Bearer ${custUnverified.token}`)
        .send({ locationId: merchant.locationId, items: [{ listingId: listing.id, quantity: 1 }] }),
    ]);
    const wonHold = conc1.status === 201 ? conc1 : conc2;
    const rejectedHold = conc1.status === 201 ? conc2 : conc1;
    expect(wonHold.status).toBe(201);
    expect(rejectedHold.status).toBe(409);
    expect(rejectedHold.body.code).toBe('TOO_MANY_OPEN_HOLDS');

    // Move first hold to PAYMENT_PENDING via payment/initiate -> still counts as open hold
    const initHoldPay = await request(app.getHttpServer())
      .post(`${prefix}/orders/${wonHold.body.id}/payment/initiate`)
      .set('Authorization', `Bearer ${custUnverified.token}`)
      .send({})
      .expect(201);
    expect(initHoldPay.body.amountPaise).toBe(15800);

    const rejectedWhilePaymentPending = await request(app.getHttpServer())
      .post(`${prefix}/reservations`)
      .set('Authorization', `Bearer ${custUnverified.token}`)
      .send({ locationId: merchant.locationId, items: [{ listingId: listing.id, quantity: 1 }] })
      .expect(409);
    expect(rejectedWhilePaymentPending.body.code).toBe('TOO_MANY_OPEN_HOLDS');

    // Expire this hold (1 of 5) and 4 more holds -> 5th expiry blocks reservations for 24h (429 RESERVATION_TEMPORARILY_BLOCKED)
    const expireHoldViaWorker = async (orderId: string) => {
      await db.execute(
        'UPDATE orders SET reservation_expires_at = DATE_SUB(NOW(3), INTERVAL 5 SECOND) WHERE id = ?',
        [orderId],
      );
      await db.execute(
        'UPDATE background_jobs SET run_at = DATE_SUB(NOW(3), INTERVAL 5 SECOND) WHERE dedupe_key = ?',
        [`expire:${orderId}`],
      );
      await jobsWorker.runOnce();
    };

    await expireHoldViaWorker(wonHold.body.id);
    for (let attempt = 2; attempt <= 5; attempt++) {
      const holdRes = await request(app.getHttpServer())
        .post(`${prefix}/reservations`)
        .set('Authorization', `Bearer ${custUnverified.token}`)
        .send({ locationId: merchant.locationId, items: [{ listingId: listing.id, quantity: 1 }] })
        .expect(201);
      await expireHoldViaWorker(holdRes.body.id);
    }

    const [blockedUserRow] = await db.query<any[]>(
      'SELECT expired_holds_24h_count, reservation_blocked_until FROM users WHERE id = ?',
      [custUnverified.userId],
    );
    expect(Number(blockedUserRow.expired_holds_24h_count)).toBe(5);
    expect(new Date(blockedUserRow.reservation_blocked_until).getTime()).toBeGreaterThan(
      Date.now(),
    );

    const blockedRes = await request(app.getHttpServer())
      .post(`${prefix}/reservations`)
      .set('Authorization', `Bearer ${custUnverified.token}`)
      .send({ locationId: merchant.locationId, items: [{ listingId: listing.id, quantity: 1 }] })
      .expect(429);
    expect(blockedRes.body.code).toBe('RESERVATION_TEMPORARILY_BLOCKED');

    // Daily worker reset clears expired_holds_24h_count once block window & 24h have elapsed
    await db.execute(
      'UPDATE users SET reservation_blocked_until = DATE_SUB(NOW(3), INTERVAL 1 MINUTE) WHERE id = ?',
      [custUnverified.userId],
    );
    await db.execute(
      "UPDATE platform_settings SET last_hold_reset_at = DATE_SUB(NOW(3), INTERVAL 25 HOUR) WHERE id = 'default'",
    );
    await jobsWorker.runOnce();

    const [resetUserRow] = await db.query<any[]>(
      'SELECT expired_holds_24h_count FROM users WHERE id = ?',
      [custUnverified.userId],
    );
    expect(Number(resetUserRow.expired_holds_24h_count)).toBe(0);

    // Per-user rate limit (10/min) on POST /reservations and /payment/initiate
    const rlUser1 = await registerCustomer('p7a-rl1');
    const rlUser2 = await registerCustomer('p7a-rl2');

    const rlOrder = await request(app.getHttpServer())
      .post(`${prefix}/reservations`)
      .set('Authorization', `Bearer ${rlUser1.token}`)
      .set('x-enforce-rate-limit', 'true')
      .send({ locationId: merchant.locationId, items: [{ listingId: listing.id, quantity: 1 }] })
      .expect(201);

    // Requests #2..#10 hit 409 TOO_MANY_OPEN_HOLDS (passing middleware); #11 hits 429 RATE_LIMIT_EXCEEDED
    for (let i = 2; i <= 10; i++) {
      await request(app.getHttpServer())
        .post(`${prefix}/reservations`)
        .set('Authorization', `Bearer ${rlUser1.token}`)
        .set('x-enforce-rate-limit', 'true')
        .send({ locationId: merchant.locationId, items: [{ listingId: listing.id, quantity: 1 }] })
        .expect(409);
    }
    const rlRes11 = await request(app.getHttpServer())
      .post(`${prefix}/reservations`)
      .set('Authorization', `Bearer ${rlUser1.token}`)
      .set('x-enforce-rate-limit', 'true')
      .send({ locationId: merchant.locationId, items: [{ listingId: listing.id, quantity: 1 }] })
      .expect(429);
    expect(rlRes11.body.code).toBe('RATE_LIMIT_EXCEEDED');

    // Second user on the same IP is unaffected by user 1's per-user reservation limit
    const rlUser2Order = await request(app.getHttpServer())
      .post(`${prefix}/reservations`)
      .set('Authorization', `Bearer ${rlUser2.token}`)
      .set('x-enforce-rate-limit', 'true')
      .send({ locationId: merchant.locationId, items: [{ listingId: listing.id, quantity: 1 }] })
      .expect(201);

    // 10 /payment/initiate requests for rlUser1 pass middleware; 11th returns 429 RATE_LIMIT_EXCEEDED
    for (let i = 1; i <= 10; i++) {
      await request(app.getHttpServer())
        .post(`${prefix}/orders/${rlOrder.body.id}/payment/initiate`)
        .set('Authorization', `Bearer ${rlUser1.token}`)
        .set('x-enforce-rate-limit', 'true')
        .send({})
        .expect(201);
    }
    const rlPay11 = await request(app.getHttpServer())
      .post(`${prefix}/orders/${rlOrder.body.id}/payment/initiate`)
      .set('Authorization', `Bearer ${rlUser1.token}`)
      .set('x-enforce-rate-limit', 'true')
      .send({})
      .expect(429);
    expect(rlPay11.body.code).toBe('RATE_LIMIT_EXCEEDED');

    // Second user can still initiate payment on the same IP
    await request(app.getHttpServer())
      .post(`${prefix}/orders/${rlUser2Order.body.id}/payment/initiate`)
      .set('Authorization', `Bearer ${rlUser2.token}`)
      .set('x-enforce-rate-limit', 'true')
      .send({})
      .expect(201);
  });

  test('14. Phase 7b: Disputes lifecycle, payout freeze/release, post-payout negative adjustment, fairness thresholds & no-show stats', async () => {
    const windowFrom = new Date().toISOString();
    const m1 = await registerVerifiedMerchant('p7b-m1');
    const m2 = await registerVerifiedMerchant('p7b-m2');
    const cust = await registerCustomer('p7b-c1');
    const otherCust = await registerCustomer('p7b-c2');

    // Configure & verify payout accounts for both merchants
    for (const [m, upi] of [
      [m1, 'p7bm1@okaxis'],
      [m2, 'p7bm2@okaxis'],
    ] as const) {
      await request(app.getHttpServer())
        .put(`${prefix}/merchant/payout-account`)
        .set('Authorization', `Bearer ${m.token}`)
        .send({ accountHolderName: `Payee ${upi}`, upiVpa: upi })
        .expect(200);
      await request(app.getHttpServer())
        .post(`${prefix}/admin/merchants/${m.merchantId}/payout-account/verify`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({})
        .expect(200);
    }

    const l1 = await publishListing(m1.token, m1.locationId, {
      title: 'Phase 7b Fairness Box 1',
      originalPricePaise: 30000,
      discountedPricePaise: 15000, // food 15000 + fee 800 = 15800
      totalQty: 30,
      maxPerOrder: 2,
      ...futurePickupWindow(),
      bestBefore: new Date(Date.now() + 10 * 3600_000).toISOString(),
    });
    const l2 = await publishListing(m2.token, m2.locationId, {
      title: 'Phase 7b Fairness Box 2',
      originalPricePaise: 40000,
      discountedPricePaise: 20000, // food 20000 + fee 1000 = 21000
      totalQty: 20,
      maxPerOrder: 2,
      ...futurePickupWindow(),
      bestBefore: new Date(Date.now() + 10 * 3600_000).toISOString(),
    });

    const createPaidOrder = async (
      buyerToken: string,
      locationId: string,
      listingId: string,
    ) => {
      const res = await request(app.getHttpServer())
        .post(`${prefix}/reservations`)
        .set('Authorization', `Bearer ${buyerToken}`)
        .send({ locationId, items: [{ listingId, quantity: 1 }] })
        .expect(201);
      const pay = await request(app.getHttpServer())
        .post(`${prefix}/orders/${res.body.id}/payment/simulate`)
        .set('Authorization', `Bearer ${buyerToken}`)
        .send({ outcome: 'success' })
        .expect(200);
      return { orderId: res.body.id as string, qrToken: pay.body.qrToken as string };
    };

    const makeNoShowForfeited = async (
      buyerToken: string,
      merchantToken: string,
      locationId: string,
      listingId: string,
    ) => {
      const ord = await createPaidOrder(buyerToken, locationId, listingId);
      await db.execute(
        'UPDATE orders SET pickup_slot_end = DATE_SUB(NOW(3), INTERVAL 2 HOUR) WHERE id = ?',
        [ord.orderId],
      );
      await noShowService.detectAndMarkNoShows(50);
      expect(await db.query('SELECT status FROM orders WHERE id = ?', [ord.orderId]))
        .toEqual([{ status: 'NO_SHOW_FORFEITED' }]);
      return ord.orderId;
    };

    // (a) + (e) Dispute freezes payable (payout batch skips it), creates REFUND_REQUEST ticket, notifies admin+merchant; other customer gets 403
    const forfeitedA = await makeNoShowForfeited(cust.token, m1.token, m1.locationId, l1.id);
    await db.execute(
      'UPDATE merchant_payables SET eligible_at = DATE_SUB(NOW(3), INTERVAL 1 HOUR) WHERE order_id = ?',
      [forfeitedA],
    );
    await payoutsService.processPayoutEligibilityPass();

    // Check order detail shows canDispute = true and deadline before opening dispute
    const detailBeforeDispute = await request(app.getHttpServer())
      .get(`${prefix}/orders/${forfeitedA}`)
      .set('Authorization', `Bearer ${cust.token}`)
      .expect(200);
    expect(detailBeforeDispute.body.canDispute).toBe(true);
    expect(detailBeforeDispute.body.dispute).toBeNull();
    expect(detailBeforeDispute.body.disputeDeadlineAt).toBeTruthy();

    // (e) Another customer cannot dispute someone else's order -> 403
    await request(app.getHttpServer())
      .post(`${prefix}/orders/${forfeitedA}/dispute`)
      .set('Authorization', `Bearer ${otherCust.token}`)
      .send({ kind: 'I_WAS_THERE', description: 'Trying to dispute another user order' })
      .expect(403);

    // Open dispute as owner customer
    const openDisputeA = await request(app.getHttpServer())
      .post(`${prefix}/orders/${forfeitedA}/dispute`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({
        kind: 'STORE_CLOSED',
        description: 'Reached counter 20 mins before window closed and shutter was down',
      })
      .expect(201);
    expect(openDisputeA.body.status).toBe('OPEN');
    expect(openDisputeA.body.ticketId).toBeTruthy();

    // (d) Cannot dispute twice -> 409
    await request(app.getHttpServer())
      .post(`${prefix}/orders/${forfeitedA}/dispute`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({ kind: 'I_WAS_THERE', description: 'Duplicate dispute attempt' })
      .expect(409);

    // Verify customer detail now reflects OPEN dispute & canDispute = false
    const detailDuringDispute = await request(app.getHttpServer())
      .get(`${prefix}/orders/${forfeitedA}`)
      .set('Authorization', `Bearer ${cust.token}`)
      .expect(200);
    expect(detailDuringDispute.body.canDispute).toBe(false);
    expect(detailDuringDispute.body.dispute).toMatchObject({
      status: 'OPEN',
      kind: 'STORE_CLOSED',
      resolution: null,
    });

    // Verify support ticket (REFUND_REQUEST) and admin/merchant notifications created
    const [ticketRow] = await db.query<any[]>(
      "SELECT category, status FROM support_tickets WHERE id = ?",
      [openDisputeA.body.ticketId],
    );
    expect(ticketRow.category).toBe('REFUND_REQUEST');
    expect(ticketRow.status).toBe('OPEN');

    // Payout batch skips HELD_DISPUTE payable
    const [payableFrozen] = await db.query<any[]>(
      'SELECT status FROM merchant_payables WHERE order_id = ?',
      [forfeitedA],
    );
    expect(payableFrozen.status).toBe('HELD_DISPUTE');
    await request(app.getHttpServer())
      .post(`${prefix}/admin/payouts/batches`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ notes: 'Should skip disputed payable' })
      .expect(409);

    // Admin list disputes filters properly
    const openList = await request(app.getHttpServer())
      .get(`${prefix}/admin/disputes?status=OPEN`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    const dispA = openList.body.disputes.find((d: any) => d.id === openDisputeA.body.id);
    expect(dispA).toBeTruthy();
    expect(dispA.timeline.noShowAt).toBeTruthy();
    expect(dispA.payableStatus).toBe('HELD_DISPUTE');
    expect(dispA.timeline?.disputeOpenedAt).toBeTruthy();
    expect(dispA.platformFeePaise).toBeGreaterThan(0);

    // (b) Resolve REFUND_FULL -> returns food + fee (15800), voids payable, settlement_outcome=REFUNDED_FULL, checkPaise = 0
    const resolveFullRes = await request(app.getHttpServer())
      .post(`${prefix}/admin/disputes/${openDisputeA.body.id}/resolve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        resolution: 'REFUND_FULL',
        note: 'Verified store closed early; full goodwill refund approved',
      })
      .expect(200);
    expect(resolveFullRes.body.status).toBe('RESOLVED_CUSTOMER');
    expect(resolveFullRes.body.resolution).toBe('REFUND_FULL');
    expect(resolveFullRes.body.refund.totalRefundedPaise).toBe(15800);
    expect(resolveFullRes.body.refund.settlementOutcome).toBe('REFUNDED_FULL');

    const [voidedAfterFull] = await db.query<any[]>(
      'SELECT status FROM merchant_payables WHERE order_id = ?',
      [forfeitedA],
    );
    expect(voidedAfterFull.status).toBe('VOID');

    const detailAfterFull = await request(app.getHttpServer())
      .get(`${prefix}/orders/${forfeitedA}`)
      .set('Authorization', `Bearer ${cust.token}`)
      .expect(200);
    expect(detailAfterFull.body.dispute).toMatchObject({
      status: 'RESOLVED_CUSTOMER',
      kind: 'STORE_CLOSED',
      resolution: 'REFUND_FULL',
    });

    // (c) UPHELD releases the hold so the payable becomes eligible again and can be batched
    const forfeitedUpheld = await makeNoShowForfeited(cust.token, m1.token, m1.locationId, l1.id);
    await db.execute(
      'UPDATE merchant_payables SET eligible_at = DATE_SUB(NOW(3), INTERVAL 1 HOUR) WHERE order_id = ?',
      [forfeitedUpheld],
    );
    await payoutsService.processPayoutEligibilityPass();

    const disputeUpheld = await request(app.getHttpServer())
      .post(`${prefix}/orders/${forfeitedUpheld}/dispute`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({ kind: 'I_WAS_THERE', description: 'Claiming I showed up' })
      .expect(201);

    const resolveUpheld = await request(app.getHttpServer())
      .post(`${prefix}/admin/disputes/${disputeUpheld.body.id}/resolve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ resolution: 'UPHELD', note: 'CCTV confirms store open entire pickup window' })
      .expect(200);
    expect(resolveUpheld.body.status).toBe('RESOLVED_MERCHANT');
    expect(resolveUpheld.body.refund).toBeNull();

    const [releasedPayable] = await db.query<any[]>(
      'SELECT status FROM merchant_payables WHERE order_id = ?',
      [forfeitedUpheld],
    );
    expect(releasedPayable.status).toBe('ELIGIBLE');

    const upheldBatch = await request(app.getHttpServer())
      .post(`${prefix}/admin/payouts/batches`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ notes: 'Batch after UPHELD dispute release' })
      .expect(201);
    expect(upheldBatch.body.totalPaise).toBe(15000);
    await request(app.getHttpServer())
      .post(`${prefix}/admin/payouts/batches/${upheldBatch.body.id}/mark-paid`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ items: [{ itemId: upheldBatch.body.items[0].id, utr: 'UTR-P7B-UPHELD' }] })
      .expect(200);

    // (d) Cannot dispute after 24-hour window (both NO_SHOW_FORFEITED and COLLECTED)
    const forfeitedExpired = await makeNoShowForfeited(cust.token, m1.token, m1.locationId, l1.id);
    await db.execute(
      'UPDATE orders SET no_show_at = DATE_SUB(NOW(3), INTERVAL 25 HOUR) WHERE id = ?',
      [forfeitedExpired],
    );
    const expiredDetail = await request(app.getHttpServer())
      .get(`${prefix}/orders/${forfeitedExpired}`)
      .set('Authorization', `Bearer ${cust.token}`)
      .expect(200);
    expect(expiredDetail.body.canDispute).toBe(false);
    const expiredDispute = await request(app.getHttpServer())
      .post(`${prefix}/orders/${forfeitedExpired}/dispute`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({ kind: 'OTHER', description: 'Too late to dispute' })
      .expect(409);
    expect(expiredDispute.body.code).toBe('DISPUTE_WINDOW_EXPIRED');

    // Paid cancellations fail outside and inside the old cutoff.
    const earlyCancelOrd = await createPaidOrder(cust.token, m1.locationId, l1.id);
    await request(app.getHttpServer())
      .post(`${prefix}/orders/${earlyCancelOrd.orderId}/cancel`)
      .set('Authorization', `Bearer ${cust.token}`)
      .expect(409);
    await jobsWorker.runOnce();
    await request(app.getHttpServer())
      .post(`${prefix}/orders/${earlyCancelOrd.orderId}/dispute`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({ kind: 'OTHER', description: 'Cannot dispute a confirmed order' })
      .expect(409);

    const lateCancelOrd = await createPaidOrder(cust.token, m1.locationId, l1.id);
    await db.execute(
      'UPDATE orders SET pickup_slot_start = DATE_ADD(NOW(3), INTERVAL 5 MINUTE) WHERE id = ?',
      [lateCancelOrd.orderId],
    );
    await request(app.getHttpServer())
      .post(`${prefix}/orders/${lateCancelOrd.orderId}/cancel`)
      .set('Authorization', `Bearer ${cust.token}`)
      .expect(409);
    await request(app.getHttpServer())
      .post(`${prefix}/orders/${lateCancelOrd.orderId}/dispute`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({ kind: 'I_WAS_THERE', description: 'Before pickup ends' })
      .expect(409);
    await db.execute('UPDATE orders SET pickup_slot_end = DATE_SUB(NOW(3), INTERVAL 2 HOUR) WHERE id = ?', [lateCancelOrd.orderId]);
    await noShowService.detectAndMarkNoShows();
    const lateCancelDispute = await request(app.getHttpServer())
      .post(`${prefix}/orders/${lateCancelOrd.orderId}/dispute`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({ kind: 'STORE_CLOSED', description: 'Shop closed when I arrived' })
      .expect(201);

    // At 1 lost dispute (forfeitedA) and 4 missed pickups, m1 is NOT flagged yet
    const m1AtOneLost = await request(app.getHttpServer())
      .get(`${prefix}/admin/merchants/${m1.merchantId}/no-show-stats`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(m1AtOneLost.body.last30Days.disputesLost).toBe(1);
    expect(m1AtOneLost.body.reviewFlag).toBe(false);

    // Customer-favour resolutions must include the fee.
    await request(app.getHttpServer())
      .post(`${prefix}/admin/disputes/${lateCancelDispute.body.id}/resolve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ resolution: 'REFUND_FOOD_ONLY', note: 'Deprecated resolution' }).expect(400);
    const closedShopResolution = await request(app.getHttpServer())
      .post(`${prefix}/admin/disputes/${lateCancelDispute.body.id}/resolve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ resolution: 'REFUND_FULL', note: 'Shop was closed'.padEnd(600, '.') })
      .expect(200);
    expect(closedShopResolution.body.status).toBe('RESOLVED_CUSTOMER');
    expect(closedShopResolution.body.refund.totalRefundedPaise).toBe(15800);
    expect(closedShopResolution.body.refund.settlementOutcome).toBe('REFUNDED_FULL');

    // (g) Negative adjustment created when refunding after payable already PAID, recovered in next batch
    // First clear existing eligible payables (forfeitedExpired) by leaving it PENDING_HOLD or batching it
    const collectedPaidOrd = await createPaidOrder(cust.token, m1.locationId, l1.id);
    await db.execute(
      'UPDATE orders SET pickup_slot_start = DATE_SUB(NOW(3), INTERVAL 10 MINUTE) WHERE id = ?',
      [collectedPaidOrd.orderId],
    );
    await request(app.getHttpServer())
      .post(`${prefix}/merchant/qr/collect`)
      .set('Authorization', `Bearer ${m1.token}`)
      .send({ qrToken: collectedPaidOrd.qrToken, foodHandedOverConfirmed: true })
      .expect(200);

    // Collected orders only allow wrong or unsafe food disputes
    await request(app.getHttpServer())
      .post(`${prefix}/orders/${collectedPaidOrd.orderId}/dispute`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({ kind: 'STORE_CLOSED', description: 'Wrong kind for collected order' })
      .expect(400);

    // Make collectedPaidOrd payable ELIGIBLE, batch & mark PAID
    await db.execute(
      'UPDATE merchant_payables SET eligible_at = DATE_SUB(NOW(3), INTERVAL 1 HOUR) WHERE order_id = ?',
      [collectedPaidOrd.orderId],
    );
    await payoutsService.processPayoutEligibilityPass();
    const paidBatch1 = await request(app.getHttpServer())
      .post(`${prefix}/admin/payouts/batches`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ notes: 'Pay collected order before dispute' })
      .expect(201);
    await request(app.getHttpServer())
      .post(`${prefix}/admin/payouts/batches/${paidBatch1.body.id}/mark-paid`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ items: [{ itemId: paidBatch1.body.items[0].id, utr: 'UTR-P7B-PRE' }] })
      .expect(200);

    // Now customer disputes COLLECTED order with WRONG_FOOD -> admin resolves REFUND_FULL -> creates -15000 ADJUSTMENT row
    const wrongFoodDispute = await request(app.getHttpServer())
      .post(`${prefix}/orders/${collectedPaidOrd.orderId}/dispute`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({ kind: 'WRONG_FOOD', description: 'Received spoiled wrong food items' })
      .expect(201);
    const resolveWrongFood = await request(app.getHttpServer())
      .post(`${prefix}/admin/disputes/${wrongFoodDispute.body.id}/resolve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ resolution: 'REFUND_FULL', note: 'Wrong food verified; refund after payout' })
      .expect(200);
    expect(resolveWrongFood.body.negativeAdjustmentPaise).toBe(-15000);

    const [adjRow] = await db.query<any[]>(
      "SELECT kind, amount_paise, status FROM merchant_payables WHERE order_id = ? AND kind = 'ADJUSTMENT'",
      [collectedPaidOrd.orderId],
    );
    expect(adjRow.kind).toBe('ADJUSTMENT');
    expect(Number(adjRow.amount_paise)).toBe(-15000);
    expect(adjRow.status).toBe('ELIGIBLE');

    // Run eligibility pass -> negative adjustment MUST remain ELIGIBLE (not voided)
    await payoutsService.processPayoutEligibilityPass();
    const [adjStillElig] = await db.query<any[]>(
      "SELECT status FROM merchant_payables WHERE order_id = ? AND kind = 'ADJUSTMENT'",
      [collectedPaidOrd.orderId],
    );
    expect(adjStillElig.status).toBe('ELIGIBLE');

    // While m1 has only -15000 net eligible, batch creation returns 409 (no negative payout)
    await request(app.getHttpServer())
      .post(`${prefix}/admin/payouts/batches`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ notes: 'Should not create negative batch' })
      .expect(409);

    // Next positive order (+15000 + +15000 = +30000) minus -15000 adjustment recovers +15000 in next batch!
    const recoveryOrd1 = await createPaidOrder(cust.token, m1.locationId, l1.id);
    const recoveryOrd2 = await createPaidOrder(cust.token, m1.locationId, l1.id);
    for (const oid of [recoveryOrd1.orderId, recoveryOrd2.orderId]) {
      await db.execute(
        'UPDATE orders SET pickup_slot_start = DATE_SUB(NOW(3), INTERVAL 10 MINUTE) WHERE id = ?',
        [oid],
      );
      const qr = oid === recoveryOrd1.orderId ? recoveryOrd1.qrToken : recoveryOrd2.qrToken;
      await request(app.getHttpServer())
        .post(`${prefix}/merchant/qr/collect`)
        .set('Authorization', `Bearer ${m1.token}`)
        .send({ qrToken: qr, foodHandedOverConfirmed: true })
        .expect(200);
      await db.execute(
        'UPDATE merchant_payables SET eligible_at = DATE_SUB(NOW(3), INTERVAL 1 HOUR) WHERE order_id = ?',
        [oid],
      );
    }
    await payoutsService.processPayoutEligibilityPass();

    const recoveryBatch = await request(app.getHttpServer())
      .post(`${prefix}/admin/payouts/batches`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ notes: 'Recovery batch netting post-payout adjustment' })
      .expect(201);
    expect(recoveryBatch.body.totalPaise).toBe(15000); // 15000 + 15000 - 15000
    await request(app.getHttpServer())
      .post(`${prefix}/admin/payouts/batches/${recoveryBatch.body.id}/mark-paid`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ items: [{ itemId: recoveryBatch.body.items[0].id, utr: 'UTR-P7B-RECOVER' }] })
      .expect(200);

    // (f) Fairness flags & signals:
    // Four missed pickups and three dispute losses.
    const m1StatsBefore = await request(app.getHttpServer())
      .get(`${prefix}/admin/merchants/${m1.merchantId}/no-show-stats`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(m1StatsBefore.body.last30Days.missedPickups).toBe(4);
    expect(m1StatsBefore.body.last30Days.disputesLost).toBe(3);
    expect(m1StatsBefore.body.reviewFlag).toBe(true);

    // High missed pickup counts alone cannot imply a merchant decision or trigger a flag.
    for (let count = 1; count <= 11; count++) {
      await makeNoShowForfeited(otherCust.token, m2.token, m2.locationId, l2.id);
      if (count >= 9) {
        const stats = await request(app.getHttpServer())
          .get(`${prefix}/admin/merchants/${m2.merchantId}/no-show-stats`)
          .set('Authorization', `Bearer ${adminToken}`).expect(200);
        expect(stats.body.last30Days.missedPickups).toBe(count);
        expect(stats.body.last30Days).not.toHaveProperty('unsoldRate');
        expect(stats.body.reviewFlag).toBe(false);
      }
    }

    // GET /admin/merchants exposes reviewFlag and reviewFlagReason
    const adminMerchants = await request(app.getHttpServer())
      .get(`${prefix}/admin/merchants`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    const m2Row = adminMerchants.body.find((m: any) => m.id === m2.merchantId);
    expect(m2Row.reviewFlag).toBe(false);
    expect(m2Row.reviewFlagReason).toBeFalsy();
    expect(m2Row.payoutAccount).toBeTruthy();
    expect(m2Row.payoutAccount.verified).toBe(true);
    expect(m2Row.payoutAccount.bankAccountEnc).toBeUndefined();

    // users.no_show_count_30d tracks settled no-shows and daily recompute in DETECT drops >30d records
    const [custNoShowRow] = await db.query<any[]>(
      'SELECT no_show_count_30d FROM users WHERE id = ?',
      [otherCust.userId],
    );
    expect(Number(custNoShowRow.no_show_count_30d)).toBe(11);

    await db.execute(
      `UPDATE orders
       SET no_show_at = DATE_SUB(NOW(3), INTERVAL 35 DAY)
       WHERE customer_id = ?`,
      [otherCust.userId],
    );
    await db.execute(
      "UPDATE platform_settings SET last_noshow_recompute_at = DATE_SUB(NOW(3), INTERVAL 25 HOUR) WHERE id = 'default'",
    );
    await noShowService.detectAndMarkNoShows(50);

    const [custNoShowAfterDaily] = await db.query<any[]>(
      'SELECT no_show_count_30d FROM users WHERE id = ?',
      [otherCust.userId],
    );
    expect(Number(custNoShowAfterDaily.no_show_count_30d)).toBe(0);

    // Finance summary checkPaise must be 0 globally AND in window after mixed disputes, refunds, upheld & post-payout recovery!
    const windowTo = new Date().toISOString();
    const financeWindow = await request(app.getHttpServer())
      .get(`${prefix}/admin/finance/summary`)
      .query({ from: windowFrom, to: windowTo })
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(financeWindow.body.checkPaise).toBe(0);

    const financeGlobal = await request(app.getHttpServer())
      .get(`${prefix}/admin/finance/summary`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(financeGlobal.body.checkPaise).toBe(0);
  });

  it('15. Phase 8b: Hosted checkout HTML/CSP, token validation, completion redirect, and rejection of expired/wrong-customer tokens', async () => {
    const m = await registerVerifiedMerchant('p8bh-host');
    const listing = await publishListing(m.token, m.locationId, { totalQty: 10 });
    const custA = await registerCustomer('p8b-host-a');
    const custB = await registerCustomer('p8b-host-b');

    const resOrder = await request(app.getHttpServer())
      .post(`${prefix}/reservations`)
      .set('Authorization', `Bearer ${custA.token}`)
      .send({
        locationId: m.locationId,
        items: [{ listingId: listing.id, quantity: 1 }],
      })
      .expect(201);
    const orderId = resOrder.body.id as string;

    const initRes = await request(app.getHttpServer())
      .post(`${prefix}/orders/${orderId}/payment/initiate`)
      .set('Authorization', `Bearer ${custA.token}`)
      .send({})
      .expect(201);

    const attemptId = initRes.body.attemptId as string;
    const gatewayOrderId = initRes.body.gatewayOrderId as string;
    const checkoutUrl = initRes.body.checkoutUrl as string;
    expect(checkoutUrl).toContain(`${prefix}/checkout/${attemptId}?t=`);

    const parsedUrl = new URL(checkoutUrl);
    const validToken = parsedUrl.searchParams.get('t')!;
    expect(validToken).toBeTruthy();

    // GET checkout page returns minimal HTML + relaxed CSP ONLY on checkout routes
    const pageRes = await request(app.getHttpServer())
      .get(`${prefix}/checkout/${attemptId}`)
      .query({ t: validToken })
      .expect(200);
    expect(pageRes.headers['content-type']).toContain('text/html');
    expect(pageRes.text).toContain('https://checkout.razorpay.com/v1/checkout.js');
    expect(pageRes.text).toContain('Pay before');
    expect(pageRes.text).toContain('refunded in full');
    expect(pageRes.text).toContain(`href="dezzlr://payment-result?orderId=${orderId}"`);
    expect(pageRes.text).not.toContain('&status=');
    const checkoutCsp = String(pageRes.headers['content-security-policy'] ?? '');
    expect(checkoutCsp).toContain('https://checkout.razorpay.com');
    expect(checkoutCsp).toContain('https://api.razorpay.com');
    expect(checkoutCsp).toContain('https://lumberjack.razorpay.com');

    expect(pageRes.headers['cache-control']).toContain('no-store');
    const scriptPolicy = checkoutCsp.split(';').find(s => s.trim().startsWith('script-src '));
    expect(scriptPolicy).not.toContain("'unsafe-inline'");
    const nonce = scriptPolicy?.match(/'nonce-([a-f0-9]{64})'/)?.[1];
    expect(nonce).toBeDefined();
    expect(pageRes.text).toContain(`<script nonce="${nonce}">`);
    const nextPage = await request(app.getHttpServer())
      .get(`${prefix}/checkout/${attemptId}`)
      .query({ t: validToken })
      .expect(200);
    expect(nextPage.headers['content-security-policy']).not.toContain(nonce);
    expect(nextPage.text).not.toContain(nonce);

    // Other routes retain strict CSP without checkout.razorpay.com
    const publicRes = await request(app.getHttpServer())
      .get(`${prefix}/config/public`)
      .expect(200);
    expect(publicRes.body.providerMode).toBe('simulated');
    const strictCsp = String(publicRes.headers['content-security-policy'] ?? '');
    expect(strictCsp).not.toContain('https://checkout.razorpay.com');
    expect(strictCsp).not.toContain("'unsafe-inline'");

    // Expired token is rejected (401) on GET & POST complete
    const expiredToken = signCheckoutToken(
      {
        attemptId,
        customerId: custA.userId,
        exp: Math.floor(Date.now() / 1000) - 30,
      },
      config.CHECKOUT_TOKEN_SECRET,
    );
    await request(app.getHttpServer())
      .get(`${prefix}/checkout/${attemptId}`)
      .query({ t: expiredToken })
      .expect(401);
    await request(app.getHttpServer())
      .post(`${prefix}/checkout/${attemptId}/complete`)
      .query({ t: expiredToken })
      .send({
        razorpay_order_id: gatewayOrderId,
        razorpay_payment_id: 'pay_expired_test',
        razorpay_signature: '0123456789abcdef0123456789abcdef',
      })
      .expect(401);

    const expiredBrowser = await request(app.getHttpServer())
      .get(`${prefix}/checkout/${attemptId}`).set('Accept', 'text/html')
      .query({ t: expiredToken }).expect(401);
    expect(expiredBrowser.text).toContain('href="dezzlr://payment-result"');
    expect(expiredBrowser.text).not.toContain(orderId);

    // Wrong-customer token is rejected (403) on GET & POST complete
    const wrongCustToken = signCheckoutToken(
      { attemptId, customerId: custB.userId },
      config.CHECKOUT_TOKEN_SECRET,
    );
    await request(app.getHttpServer())
      .get(`${prefix}/checkout/${attemptId}`)
      .query({ t: wrongCustToken })
      .expect(403);
    await request(app.getHttpServer())
      .post(`${prefix}/checkout/${attemptId}/complete`)
      .query({ t: wrongCustToken })
      .send({
        razorpay_order_id: gatewayOrderId,
        razorpay_payment_id: 'pay_wrong_cust',
        razorpay_signature: '0123456789abcdef0123456789abcdef',
      })
      .expect(403);

    // Record simulated captured payment on payment_attempts for fetchPayment verification
    const gatewayPaymentId = `pay_hosted_${crypto.randomBytes(6).toString('hex')}`;
    await db.execute(
      `UPDATE payment_attempts
       SET raw_response_json = ?
       WHERE id = ?`,
      [
        JSON.stringify({
          simulatedPayments: [
            {
              id: gatewayPaymentId,
              orderId: gatewayOrderId,
              status: 'captured',
              captured: true,
              amountPaise: initRes.body.amountPaise,
              currency: 'INR',
            },
          ],
        }),
        attemptId,
      ],
    );

    const validSignature = hmacSha256Hex(
      config.RAZORPAY_KEY_SECRET,
      `${gatewayOrderId}|${gatewayPaymentId}`,
    );

    // Invalid Razorpay signature with valid token cannot determine the order outcome
    const badSigComplete = await request(app.getHttpServer())
      .post(`${prefix}/checkout/${attemptId}/complete`)
      .query({ t: validToken })
      .send({
        razorpay_order_id: gatewayOrderId,
        razorpay_payment_id: gatewayPaymentId,
        razorpay_signature: '00000000000000000000000000000000',
      })
      .expect(302);
    expect(badSigComplete.headers.location).toBe(
      `dezzlr://payment-result?orderId=${orderId}`,
    );

    // Valid token + valid Razorpay payload confirms order and returns to its authenticated detail
    const completeRes = await request(app.getHttpServer())
      .post(`${prefix}/checkout/${attemptId}/complete`)
      .query({ t: validToken })
      .send({
        razorpay_order_id: gatewayOrderId,
        razorpay_payment_id: gatewayPaymentId,
        razorpay_signature: validSignature,
      })
      .expect(302);
    expect(completeRes.headers.location).toBe(
      `dezzlr://payment-result?orderId=${orderId}`,
    );

    const replay = await request(app.getHttpServer())
      .post(`${prefix}/checkout/${attemptId}/complete`).set('Accept', 'text/html')
      .query({ t: validToken }).type('form').send({}).expect(200);
    expect(replay.text).toContain(`href="dezzlr://payment-result?orderId=${orderId}"`);
    expect(replay.text).not.toContain('status=failed');

    const orderAfter = await request(app.getHttpServer())
      .get(`${prefix}/orders/${orderId}`)
      .set('Authorization', `Bearer ${custA.token}`)
      .expect(200);
    const profile = await request(app.getHttpServer()).get(`${prefix}/auth/me`)
      .set('Authorization', `Bearer ${custA.token}`).expect(200);
    expect(profile.body.stats).toMatchObject({ paidOrders: 1, collectedOrders: 0 });
    expect(orderAfter.body.status).toBe('CONFIRMED');
    expect(orderAfter.body.qrToken).toBeTruthy();
    expect(orderAfter.body.pickupCode).toBeTruthy();
  });

  it('16. Phase 8b: Customer account deletion (409 on active orders/disputes, anonymisation, accounting preserved, login blocked)', async () => {
    const m = await registerVerifiedMerchant('p8bd-del');
    const listing = await publishListing(m.token, m.locationId, { totalQty: 10 });
    const cust = await registerCustomer('p8b-del-cust');

    // Merchant role cannot delete via DELETE /auth/me
    await request(app.getHttpServer())
      .delete(`${prefix}/auth/me`)
      .set('Authorization', `Bearer ${m.token}`)
      .expect(403);

    await request(app.getHttpServer()).patch(prefix+'/auth/me').set('Authorization','Bearer '+cust.token)
      .send({notificationsEnabled:true}).expect(200);
    // Register a push token for this customer
    await request(app.getHttpServer())
      .post(`${prefix}/notifications/push-tokens`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({
        expoPushToken: `ExponentPushToken[del_${cust.userId.slice(0, 8)}]`,
        platform: 'ios',
        deviceName: 'iPhone Test',
      })
      .expect(201);

    // Create FEE_PENDING order -> 409
    const ordRes = await request(app.getHttpServer())
      .post(`${prefix}/reservations`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({
        locationId: m.locationId,
        items: [{ listingId: listing.id, quantity: 1 }],
      })
      .expect(201);
    const orderId = ordRes.body.id as string;

    await request(app.getHttpServer())
      .delete(`${prefix}/auth/me`)
      .set('Authorization', `Bearer ${cust.token}`)
      .expect(409);

    // PAYMENT_PENDING -> 409
    await request(app.getHttpServer())
      .post(`${prefix}/orders/${orderId}/payment/initiate`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({})
      .expect(201);
    await request(app.getHttpServer())
      .delete(`${prefix}/auth/me`)
      .set('Authorization', `Bearer ${cust.token}`)
      .expect(409);

    // CONFIRMED -> 409
    await request(app.getHttpServer())
      .post(`${prefix}/orders/${orderId}/payment/simulate`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({ outcome: 'success' })
      .expect(200);
    await request(app.getHttpServer())
      .delete(`${prefix}/auth/me`)
      .set('Authorization', `Bearer ${cust.token}`)
      .expect(409);

    // A missed pickup automatically settles and remains disputable.
    await db.execute(
      `UPDATE orders
       SET pickup_slot_end = DATE_SUB(NOW(3), INTERVAL 2 HOUR)
       WHERE id = ?`,
      [orderId],
    );
    await noShowService.detectAndMarkNoShows(50);
    expect(await db.query('SELECT status FROM orders WHERE id = ?', [orderId]))
      .toEqual([{ status: 'NO_SHOW_FORFEITED' }]);
    const dispRes = await request(app.getHttpServer())
      .post(`${prefix}/orders/${orderId}/dispute`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({ kind: 'I_WAS_THERE', description: 'Arrived before close' })
      .expect(201);
    await request(app.getHttpServer())
      .delete(`${prefix}/auth/me`)
      .set('Authorization', `Bearer ${cust.token}`)
      .expect(409);

    // Resolve the dispute -> creates a full refund + settles order cleanly
    await request(app.getHttpServer())
      .post(`${prefix}/admin/disputes/${dispRes.body.id}/resolve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        resolution: 'REFUND_FULL',
        note: 'Verified arrival; refund food subtotal',
      })
      .expect(200);
    await jobsWorker.runOnce();

    // Now account deletion succeeds
    const delRes = await request(app.getHttpServer())
      .delete(`${prefix}/auth/me`)
      .set('Authorization', `Bearer ${cust.token}`)
      .expect(200);
    expect(delRes.body.deleted).toBe(true);

    // User row is anonymised & suspended
    const [userRow] = await db.query<any[]>(
      'SELECT full_name, email, phone, verified_phone, status FROM users WHERE id = ?',
      [cust.userId],
    );
    expect(userRow.full_name).toBe('Deleted user');
    expect(userRow.email).toBe(`deleted+${cust.userId}@invalid`);
    expect(userRow.phone).toBeNull();
    expect(userRow.verified_phone).toBeNull();
    expect(userRow.status).toBe('SUSPENDED');

    // Push tokens deleted & refresh tokens revoked
    const [pushRows, refreshRows] = await Promise.all([
      db.query<any[]>('SELECT id FROM push_tokens WHERE user_id = ?', [cust.userId]),
      db.query<any[]>(
        'SELECT revoked_at FROM refresh_tokens WHERE user_id = ?',
        [cust.userId],
      ),
    ]);
    expect(pushRows.length).toBe(0);
    expect(refreshRows.length).toBeGreaterThan(0);
    expect(refreshRows.every((r: any) => r.revoked_at !== null)).toBe(true);

    // Accounting rows (orders, payment_attempts, refunds) preserved untouched
    const [orderRows, attemptRows, refundRows] = await Promise.all([
      db.query<any[]>('SELECT id, total_paise, refunded_paise FROM orders WHERE id = ?', [
        orderId,
      ]),
      db.query<any[]>(
        'SELECT id, amount_paise FROM payment_attempts WHERE order_id = ?',
        [orderId],
      ),
      db.query<any[]>('SELECT id, amount_paise FROM refunds WHERE order_id = ?', [
        orderId,
      ]),
    ]);
    expect(orderRows.length).toBe(1);
    expect(attemptRows.length).toBe(1);
    expect(refundRows.length).toBe(1);

    // Login, refresh, and existing access token all fail afterwards
    await request(app.getHttpServer())
      .post(`${prefix}/auth/login`)
      .send({ email: 'cust-p8b-del-cust@test.local', password: 'CustomerPass123!' })
      .expect(401);
    await request(app.getHttpServer())
      .post(`${prefix}/auth/login`)
      .send({
        email: `deleted+${cust.userId}@invalid`,
        password: 'CustomerPass123!',
      })
      .expect(400);
    await request(app.getHttpServer())
      .post(`${prefix}/auth/refresh`)
      .send({ refreshToken: cust.refreshToken })
      .expect(401);
    await request(app.getHttpServer())
      .get(`${prefix}/auth/me`)
      .set('Authorization', `Bearer ${cust.token}`)
      .expect(403);
  });

  it('17. Phase 9: Profile updation, retired referrals, favorites/usuals alerts, VEG/EGG/NON_VEG bakery filtering & customer impact', async () => {
    const m = await registerVerifiedMerchant('p9-bakery');
    const c1 = await registerCustomer('p9-c1');
    const c2 = await registerCustomer('p9-c2');

    // 1. Profile inspection & updation (PATCH /auth/me)
    const me1 = await request(app.getHttpServer())
      .get(`${prefix}/auth/me`)
      .set('Authorization', `Bearer ${c1.token}`)
      .expect(200);
    expect(me1.body).not.toHaveProperty('referralCode');
    expect(me1.body.stats).toMatchObject({ paidOrders: 0, collectedOrders: 0 });
    expect(me1.body.stats).not.toHaveProperty('co2AvoidedKg');
    expect(me1.body.dietPreference).toBe('ALL');

    const upd1 = await request(app.getHttpServer())
      .patch(`${prefix}/auth/me`)
      .set('Authorization', `Bearer ${c1.token}`)
      .send({
        fullName: 'Sample Updated',
        email: 'sample-updated@test.local',
        dietPreference: 'EGG',
        preferredCity: 'Lakhimpur',
        preferredLocalityId: 'lakhimpur-civil-lines',
        notificationsEnabled: true,
      })
      .expect(200);
    expect(upd1.body.fullName).toBe('Sample Updated');
    expect(upd1.body.email).toBe('sample-updated@test.local');
    expect(upd1.body.dietPreference).toBe('EGG');
    expect(upd1.body.preferredLocalityId).toBe('lakhimpur-civil-lines');

    // Duplicate email rejected with 409
    await request(app.getHttpServer())
      .patch(`${prefix}/auth/me`)
      .set('Authorization', `Bearer ${c2.token}`)
      .send({ email: 'sample-updated@test.local' })
      .expect(409);

    await request(app.getHttpServer())
      .post(`${prefix}/auth/referral/redeem`)
      .set('Authorization', `Bearer ${c1.token}`)
      .send({ code: 'RETIRED' }).expect(404);

    // 3. Favorites / Your usuals bell alerts
    await request(app.getHttpServer())
      .post(`${prefix}/favorites/${m.locationId}`)
      .set('Authorization', `Bearer ${c1.token}`)
      .expect(201);

    const favs = await request(app.getHttpServer())
      .get(`${prefix}/favorites`)
      .set('Authorization', `Bearer ${c1.token}`)
      .expect(200);
    expect(favs.body.length).toBe(1);
    expect(favs.body[0].locationId).toBe(m.locationId);

    // 4. Non-negotiable VEG / EGG / NON_VEG validation & itemized listing types
    const now = Date.now();
    // Contradiction: VEG with EGGS allergen must fail 400
    await request(app.getHttpServer())
      .post(`${prefix}/merchant/listings`)
      .set('Authorization', `Bearer ${m.token}`)
      .send({
        locationId: m.locationId,
        title: 'Contradictory Cake',
        description: 'Pure veg labeled cake that also marks EGGS allergen',
        category: 'DESSERTS',
        listingType: 'CAKE',
        dietaryType: 'VEG',
        imageUrl: '/assets/food-desserts.svg',
        originalPricePaise: 40000,
        discountedPricePaise: 20000,
        totalQty: 3,
        pickupStart: new Date(now + 120_000).toISOString(),
        pickupEnd: new Date(now + 3_720_000).toISOString(),
        preparedAt: new Date(now - 3600_000).toISOString(),
        bestBefore: new Date(now + 12 * 3600_000).toISOString(),
        allergens: ['GLUTEN', 'EGGS'],
        dietaryTags: ['VEG'],
        storageInstructions: 'Keep chilled at 4°C',
        collectionInstructions: 'Show QR at cake counter',
        publishImmediately: true,
      })
      .expect(400);

    const vegCake = await publishListing(m.token, m.locationId, {
      title: 'Eggless Pineapple Cream Cake (500g)',
      listingType: 'CAKE',
      dietaryType: 'VEG',
      portionLabel: 'Half-kg whole cake',
      allergens: ['GLUTEN', 'DAIRY'],
      dietaryTags: ['VEG'],
      originalPricePaise: 50000,
      discountedPricePaise: 25000,
    });
    const eggPastry = await publishListing(m.token, m.locationId, {
      title: 'Chocolate Truffle Pastry (2 pcs)',
      listingType: 'PASTRY',
      dietaryType: 'EGG',
      portionLabel: '2 slices · 240g',
      allergens: ['GLUTEN', 'DAIRY'],
      dietaryTags: ['EGG'],
      originalPricePaise: 32000,
      discountedPricePaise: 16000,
    });
    const nonVegPuff = await publishListing(m.token, m.locationId, {
      title: 'Herb Roasted Chicken Puff (2 pcs)',
      listingType: 'SAVOURY_SNACK',
      dietaryType: 'NON_VEG',
      portionLabel: '2 warm puffs',
      allergens: ['GLUTEN'],
      dietaryTags: ['NON_VEG'],
      originalPricePaise: 28000,
      discountedPricePaise: 14000,
    });
    expect(eggPastry.allergens).toContain('EGGS');
    expect(eggPastry.dietaryType).toBe('EGG');

    // Favorite bell alert was delivered to c1
    const c1Notifs = await request(app.getHttpServer())
      .get(`${prefix}/notifications`)
      .set('Authorization', `Bearer ${c1.token}`)
      .expect(200);
    expect(
      c1Notifs.body.some((n: any) => n.type === 'FAVORITE_COUNTER_LISTED'),
    ).toBe(true);

    // Discovery filters: VEG excludes EGG and NON_VEG; dietPreference=EGG includes VEG & EGG, excludes NON_VEG
    const vegOnly = await request(app.getHttpServer())
      .get(`${prefix}/discovery/listings?dietaryType=VEG`)
      .expect(200);
    expect(vegOnly.body.items.some((i: any) => i.id === vegCake.id)).toBe(true);
    expect(vegOnly.body.items.some((i: any) => i.id === eggPastry.id)).toBe(false);
    expect(vegOnly.body.items.some((i: any) => i.id === nonVegPuff.id)).toBe(false);

    const vegPlusEgg = await request(app.getHttpServer())
      .get(`${prefix}/discovery/listings?dietPreference=EGG`)
      .expect(200);
    expect(vegPlusEgg.body.items.some((i: any) => i.id === vegCake.id)).toBe(true);
    expect(vegPlusEgg.body.items.some((i: any) => i.id === eggPastry.id)).toBe(true);
    expect(vegPlusEgg.body.items.some((i: any) => i.id === nonVegPuff.id)).toBe(false);

    // 5. Complete order & verify GET /orders/impact
    const resOrder = await request(app.getHttpServer())
      .post(`${prefix}/reservations`)
      .set('Authorization', `Bearer ${c1.token}`)
      .send({
        locationId: m.locationId,
        items: [{ listingId: eggPastry.id, quantity: 2 }],
      })
      .expect(201);
    const paid = await request(app.getHttpServer())
      .post(`${prefix}/orders/${resOrder.body.id}/payment/simulate`)
      .set('Authorization', `Bearer ${c1.token}`)
      .send({ outcome: 'success' })
      .expect(200);
    await request(app.getHttpServer())
      .post(`${prefix}/merchant/qr/collect`)
      .set('Authorization', `Bearer ${m.token}`)
      .send({ qrToken: paid.body.qrToken, foodHandedOverConfirmed: true })
      .expect(200);

    const impactRes = await request(app.getHttpServer())
      .get(`${prefix}/orders/impact`)
      .set('Authorization', `Bearer ${c1.token}`)
      .expect(200);
    expect(impactRes.body.collectedOrdersCount).toBe(1);
    expect(impactRes.body.totalItemsRescued).toBe(2);
    expect(impactRes.body.totalMoneySavedPaise).toBe(32000); // 2 * (320 - 160) INR
    expect(impactRes.body.estimatedFoodSavedKg).toBe(1.3);
    expect(impactRes.body.recentRescues.length).toBe(1);

    // Unfavorite removes from list
    await request(app.getHttpServer())
      .delete(`${prefix}/favorites/${m.locationId}`)
      .set('Authorization', `Bearer ${c1.token}`)
      .expect(200);
    const favsAfter = await request(app.getHttpServer())
      .get(`${prefix}/favorites`)
      .set('Authorization', `Bearer ${c1.token}`)
      .expect(200);
    expect(favsAfter.body.length).toBe(0);
  });

  it('18. Phase 10: Google Sign-In provisioning/linking, role isolation & per-surface refresh cookie isolation', async () => {
    const devToken = (email: string, fullName: string) =>
      `dev-google:${Buffer.from(JSON.stringify({ email, fullName }), 'utf8').toString('base64url')}`;

    // 1. New customer Google Sign-In auto-provisions CUSTOMER + scoped dezzlr_refresh_customer cookie
    const gNewRes = await request(app.getHttpServer())
      .post(`${prefix}/auth/google`)
      .set('X-Client-Surface', 'customer')
      .send({ noticeVersion:'pilot-1', idToken: devToken('new-google-user@example.invalid', 'Google New') })
      .expect(200);

    expect(gNewRes.body.user.role).toBe('CUSTOMER');
    expect(gNewRes.body.user.email).toBe('new-google-user@example.invalid');
    const custCookies = gNewRes.headers['set-cookie'] as unknown as string[];
    const custCookiePair = custCookies
      ?.find((c) => c.startsWith('dezzlr_refresh_customer='))
      ?.split(';')[0];
    expect(custCookiePair).toBeDefined();

    // 2. Existing customer links Google identity seamlessly on matching verified email
    const existingCust = await registerCustomer('google-link');
    const linkRes = await request(app.getHttpServer())
      .post(`${prefix}/auth/google`)
      .set('X-Client-Surface', 'customer')
      .send({
        idToken: devToken('cust-google-link@test.local', 'Cust Link'),
      })
      .expect(200);
    expect(linkRes.body.user.id).toBe(existingCust.userId);

    // 3. Existing merchant account cannot be bypassed into customer Google flow
    await registerVerifiedMerchant('google-merch');
    await request(app.getHttpServer())
      .post(`${prefix}/auth/google`)
      .set('X-Client-Surface', 'customer')
      .send({
        idToken: devToken('merchant-google-merch@test.local', 'Merchant Account'),
      })
      .expect(409);

    // 4. Merchant login sets dezzlr_refresh_merchant cleanly WITHOUT clobbering customer's cookie
    const mLoginRes = await request(app.getHttpServer())
      .post(`${prefix}/auth/login`)
      .set('X-Client-Surface', 'merchant')
      .send({
        email: 'merchant-google-merch@test.local',
        password: 'MerchantPass123!',
      })
      .expect(200);
    const merchCookies = mLoginRes.headers['set-cookie'] as unknown as string[];
    const merchCookiePair = merchCookies
      ?.find((c) => c.startsWith('dezzlr_refresh_merchant='))
      ?.split(';')[0];
    expect(merchCookiePair).toBeDefined();

    // Customer refreshes independently using its scoped cookie even when both cookies exist on localhost
    const cRefreshRes = await request(app.getHttpServer())
      .post(`${prefix}/auth/refresh`)
      .set('X-Client-Surface', 'customer')
      .set('Cookie', `${custCookiePair}; ${merchCookiePair}`)
      .send({})
      .expect(200);
    expect(cRefreshRes.body.user.email).toBe('new-google-user@example.invalid');

    // Merchant refreshes independently using its scoped cookie
    const mRefreshRes = await request(app.getHttpServer())
      .post(`${prefix}/auth/refresh`)
      .set('X-Client-Surface', 'merchant')
      .set('Cookie', `${custCookiePair}; ${merchCookiePair}`)
      .send({})
      .expect(200);
    expect(mRefreshRes.body.user.role).toBe('MERCHANT_OWNER');
  });

  it('19. Phase 11: Password recovery via Email OTP, Verified SMS OTP, Google Account, and authenticated password setup/change', async () => {
    const devToken = (email: string, fullName: string, sub?: string) =>
      `dev-google:${Buffer.from(
        JSON.stringify({ email, fullName, ...(sub ? { sub } : {}) }),
        'utf8',
      ).toString('base64url')}`;

    // 1. Customer recovers forgotten password via Email OTP -> revokes active refresh tokens & invalidates old password
    const custEmailRes = await request(app.getHttpServer())
      .post(`${prefix}/auth/register/customer`)
      .send({
        noticeVersion:'pilot-1',
        email: 'recover-email@test.local',
        password: 'OldPassword123!',
        fullName: 'Recover Email User',
      })
      .expect(201);
    const oldRefresh = custEmailRes.body.refreshToken as string;

    const reqEmailOtp = await request(app.getHttpServer())
      .post(`${prefix}/auth/password/forgot/request-otp`)
      .send({ channel: 'EMAIL', identifier: 'recover-email@test.local' })
      .expect(200);
    expect(reqEmailOtp.body.accepted).toBe(true);
    expect(reqEmailOtp.body.devOtpPreview).toMatch(/^\d{6}$/);

    // Wrong OTP fails with 400 OTP_INVALID and increments attempts
    const badOtp = reqEmailOtp.body.devOtpPreview === '000000' ? '111111' : '000000';
    const wrongVerify = await request(app.getHttpServer())
      .post(`${prefix}/auth/password/forgot/verify-otp`)
      .send({
        channel: 'EMAIL',
        identifier: 'recover-email@test.local',
        otp: badOtp,
      })
      .expect(400);
    expect(wrongVerify.body.code).toBe('OTP_INVALID');

    const okVerify = await request(app.getHttpServer())
      .post(`${prefix}/auth/password/forgot/verify-otp`)
      .send({
        channel: 'EMAIL',
        identifier: 'recover-email@test.local',
        otp: reqEmailOtp.body.devOtpPreview,
      })
      .expect(200);
    expect(okVerify.body.resetToken).toBeDefined();
    expect(okVerify.body.method).toBe('EMAIL_OTP');

    await request(app.getHttpServer())
      .post(`${prefix}/auth/password/reset`)
      .send({
        resetToken: okVerify.body.resetToken,
        newPassword: 'BrandNewPass123!',
      })
      .expect(200);

    // Single-use resetToken cannot be reused
    const reuseRes = await request(app.getHttpServer())
      .post(`${prefix}/auth/password/reset`)
      .send({
        resetToken: okVerify.body.resetToken,
        newPassword: 'AnotherPass123!',
      })
      .expect(400);
    expect(reuseRes.body.code).toBe('RESET_TOKEN_USED');

    // Old refresh token was revoked on reset
    await request(app.getHttpServer())
      .post(`${prefix}/auth/refresh`)
      .send({ refreshToken: oldRefresh })
      .expect(401);

    // Old password rejected, new password succeeds
    await request(app.getHttpServer())
      .post(`${prefix}/auth/login`)
      .send({ email: 'recover-email@test.local', password: 'OldPassword123!' })
      .expect(401);
    await request(app.getHttpServer())
      .post(`${prefix}/auth/login`)
      .send({ email: 'recover-email@test.local', password: 'BrandNewPass123!' })
      .expect(200);

    // 2. Phone SMS OTP recovery strictly enforces verified_phone
    await request(app.getHttpServer())
      .post(`${prefix}/auth/register/customer`)
      .send({
        noticeVersion:'pilot-1',
        email: 'unverified-phone-rec@test.local',
        password: 'Password123!',
        fullName: 'Unverified Phone',
        phone: '+919500000001',
      })
      .expect(201);
    const unverifiedSmsReq = await request(app.getHttpServer())
      .post(`${prefix}/auth/password/forgot/request-otp`)
      .send({ channel: 'SMS', identifier: '9500000001' })
      .expect(200);
    expect(unverifiedSmsReq.body.devOtpPreview).toBeUndefined();

    // Verified phone customer succeeds with SMS OTP recovery
    const verifiedPhoneCust = await registerCustomer('sms-rec', {
      phone: '+919500000002',
      verifyPhone: true,
    });
    const smsOtpReq = await request(app.getHttpServer())
      .post(`${prefix}/auth/password/forgot/request-otp`)
      .send({ channel: 'SMS', identifier: '09500000002' })
      .expect(200);
    expect(smsOtpReq.body.devOtpPreview).toMatch(/^\d{6}$/);

    const smsVerifyRes = await request(app.getHttpServer())
      .post(`${prefix}/auth/password/forgot/verify-otp`)
      .send({
        channel: 'SMS',
        identifier: '+919500000002',
        otp: smsOtpReq.body.devOtpPreview,
      })
      .expect(200);
    expect(smsVerifyRes.body.method).toBe('SMS_OTP');

    await request(app.getHttpServer())
      .post(`${prefix}/auth/password/reset`)
      .send({
        resetToken: smsVerifyRes.body.resetToken,
        newPassword: 'SmsRecoveredPass1!',
      })
      .expect(200);

    const smsLogin = await request(app.getHttpServer())
      .post(`${prefix}/auth/login`)
      .send({
        email: 'cust-sms-rec@test.local',
        password: 'SmsRecoveredPass1!',
      })
      .expect(200);
    expect(smsLogin.body.user.id).toBe(verifiedPhoneCust.userId);

    // 3. Google-created customer starts with hasPasswordSet=false, can set initial password via /change or /forgot/google
    const gUserRes = await request(app.getHttpServer())
      .post(`${prefix}/auth/google`)
      .send({ noticeVersion:'pilot-1', idToken: devToken('google-rec-user@example.invalid', 'Google Rec User', 'sub-rec-1') })
      .expect(200);
    expect(gUserRes.body.user.hasPasswordSet).toBe(false);
    expect(gUserRes.body.user.hasGoogleLinked).toBe(true);

    // Authenticated initial password setup (no currentPassword required when hasPasswordSet=false)
    const setInitRes = await request(app.getHttpServer())
      .post(`${prefix}/auth/password/change`)
      .set('Authorization', `Bearer ${gUserRes.body.accessToken}`)
      .send({ newPassword: 'InitialGooglePass1!' })
      .expect(200);
    expect(setInitRes.body.user.hasPasswordSet).toBe(true);

    // Can now log in via email + password
    await request(app.getHttpServer())
      .post(`${prefix}/auth/login`)
      .send({ email: 'google-rec-user@example.invalid', password: 'InitialGooglePass1!' })
      .expect(200);

    // Wrong currentPassword fails 401; valid currentPassword updates password & revokes prior refresh token
    await request(app.getHttpServer())
      .post(`${prefix}/auth/password/change`)
      .set('Authorization', `Bearer ${setInitRes.body.accessToken}`)
      .send({ currentPassword: 'WrongPassword!', newPassword: 'ChangedViaCurrent1!' })
      .expect(401);

    const changedWithCurr = await request(app.getHttpServer())
      .post(`${prefix}/auth/password/change`)
      .set('Authorization', `Bearer ${setInitRes.body.accessToken}`)
      .send({ currentPassword: 'InitialGooglePass1!', newPassword: 'ChangedViaCurrent1!' })
      .expect(200);
    expect(changedWithCurr.body.accessToken).toBeDefined();
    await request(app.getHttpServer())
      .post(`${prefix}/auth/refresh`)
      .send({ refreshToken: setInitRes.body.refreshToken })
      .expect(401);

    // Recover & overwrite password using Google account verification (/auth/password/forgot/google)
    const gForgotRes = await request(app.getHttpServer())
      .post(`${prefix}/auth/password/forgot/google`)
      .send({ idToken: devToken('google-rec-user@example.invalid', 'Google Rec User', 'sub-rec-1') })
      .expect(200);
    expect(gForgotRes.body.method).toBe('GOOGLE');
    expect(gForgotRes.body.email).toBe('google-rec-user@example.invalid');

    await request(app.getHttpServer())
      .post(`${prefix}/auth/password/reset`)
      .send({
        resetToken: gForgotRes.body.resetToken,
        newPassword: 'GoogleResetPass2!',
      })
      .expect(200);

    await request(app.getHttpServer())
      .post(`${prefix}/auth/login`)
      .send({ email: 'google-rec-user@example.invalid', password: 'GoogleResetPass2!' })
      .expect(200);

    // Conflicting google_sub is rejected
    const mismatchRes = await request(app.getHttpServer())
      .post(`${prefix}/auth/password/forgot/google`)
      .send({ idToken: devToken('google-rec-user@example.invalid', 'Impostor', 'sub-different-999') })
      .expect(409);
    expect(mismatchRes.body.code).toBe('GOOGLE_ACCOUNT_MISMATCH');

    // 4. Merchant recovers via Email OTP and is blocked from Google recovery
    await registerVerifiedMerchant('pwd-rec');
    const merchEmail = 'merchant-pwd-rec@test.local';
    const merchGoogleErr = await request(app.getHttpServer())
      .post(`${prefix}/auth/password/forgot/google`)
      .send({ idToken: devToken(merchEmail, 'Merchant') })
      .expect(409);
    expect(merchGoogleErr.body.code).toBe('ACCOUNT_ROLE_MISMATCH');

    const merchOtpReq = await request(app.getHttpServer())
      .post(`${prefix}/auth/password/forgot/request-otp`)
      .send({ channel: 'EMAIL', identifier: merchEmail })
      .expect(200);
    const merchOtpVerify = await request(app.getHttpServer())
      .post(`${prefix}/auth/password/forgot/verify-otp`)
      .send({
        channel: 'EMAIL',
        identifier: merchEmail,
        otp: merchOtpReq.body.devOtpPreview,
      })
      .expect(200);
    await request(app.getHttpServer())
      .post(`${prefix}/auth/password/reset`)
      .send({
        resetToken: merchOtpVerify.body.resetToken,
        newPassword: 'MerchantNewPass!99',
      })
      .expect(200);
    await request(app.getHttpServer())
      .post(`${prefix}/auth/login`)
      .send({ email: merchEmail, password: 'MerchantNewPass!99' })
      .expect(200);

    // 5. ADMIN cannot be reset via public forgot-password flow
    const adminOtpReq = await request(app.getHttpServer())
      .post(`${prefix}/auth/password/forgot/request-otp`)
      .send({ channel: 'EMAIL', identifier: 'admin@test.local' })
      .expect(200);
    expect(adminOtpReq.body.accepted).toBe(true);
    expect(adminOtpReq.body.devOtpPreview).toBeUndefined();
    const adminBlockedLog = await db.query<any[]>(
      "SELECT action FROM audit_logs WHERE action = 'ADMIN_PASSWORD_RESET_BLOCKED' LIMIT 1",
    );
    expect(adminBlockedLog.length).toBe(1);
  });

  it('20. Phase 12: Post-signin email OTP verification & logged-in password change via Email/Phone OTP', async () => {
    const devToken = (email: string, fullName: string, sub?: string) =>
      `dev-google:${Buffer.from(
        JSON.stringify({ email, fullName, ...(sub ? { sub } : {}) }),
        'utf8',
      ).toString('base64url')}`;

    // 1. Email+password registration starts with emailVerified = false; Google starts with emailVerified = true
    const cust = await registerCustomer('p12-cust', { verifyPhone: false });
    const meInitial = await request(app.getHttpServer())
      .get(`${prefix}/auth/me`)
      .set('Authorization', `Bearer ${cust.token}`)
      .expect(200);
    expect(meInitial.body.emailVerified).toBe(false);

    const gSignUp = await request(app.getHttpServer())
      .post(`${prefix}/auth/google`)
      .send({ noticeVersion:'pilot-1', idToken: devToken('p12-google@example.invalid', 'P12 Google User', 'p12-google-sub') })
      .expect(200);
    expect(gSignUp.body.user.emailVerified).toBe(true);

    // 2. Unverified email & phone cannot request logged-in OTPs to change password
    const blockedEmailOtp = await request(app.getHttpServer())
      .post(`${prefix}/auth/password/change/request-otp`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({ channel: 'EMAIL' })
      .expect(403);
    expect(blockedEmailOtp.body.code).toBe('EMAIL_NOT_VERIFIED');

    const blockedSmsOtp = await request(app.getHttpServer())
      .post(`${prefix}/auth/password/change/request-otp`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({ channel: 'SMS' })
      .expect(403);
    expect(blockedSmsOtp.body.code).toBe('PHONE_NOT_VERIFIED');

    // 3. Email verification OTP: allows typo fix while unverified, enforces 30s cooldown & 5-attempt lockout
    const emailOtpReq1 = await request(app.getHttpServer())
      .post(`${prefix}/auth/email/request-otp`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({ email: 'cust-p12-fixed@test.local' })
      .expect(200);
    expect(emailOtpReq1.body.sent).toBe(true);
    expect(emailOtpReq1.body.email).toBe('cust-p12-fixed@test.local');
    expect(emailOtpReq1.body.devOtpPreview).toMatch(/^\d{6}$/);

    // Immediate resend hits 30s cooldown
    await request(app.getHttpServer())
      .post(`${prefix}/auth/email/request-otp`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({})
      .expect(429);

    // 5 wrong OTPs lock out attempts; 6th fails with OTP_ATTEMPTS_EXCEEDED even with original code
    const badVerifyOtp =
      emailOtpReq1.body.devOtpPreview === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) {
      const badRes = await request(app.getHttpServer())
        .post(`${prefix}/auth/email/verify-otp`)
        .set('Authorization', `Bearer ${cust.token}`)
        .send({ otp: badVerifyOtp })
        .expect(400);
      expect(badRes.body.code).toBe('OTP_INVALID');
    }
    const lockedRes = await request(app.getHttpServer())
      .post(`${prefix}/auth/email/verify-otp`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({ otp: emailOtpReq1.body.devOtpPreview })
      .expect(400);
    expect(lockedRes.body.code).toBe('OTP_ATTEMPTS_EXCEEDED');

    // Expire 30s cooldown deterministically in DB, request a fresh code, and verify email
    await db.execute(
      `UPDATE email_verification_otps
       SET created_at = DATE_SUB(NOW(3), INTERVAL 35 SECOND)
       WHERE user_id = ?`,
      [cust.userId],
    );
    const emailOtpReq2 = await request(app.getHttpServer())
      .post(`${prefix}/auth/email/request-otp`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({})
      .expect(200);
    const emailVerifyRes = await request(app.getHttpServer())
      .post(`${prefix}/auth/email/verify-otp`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({ otp: emailOtpReq2.body.devOtpPreview })
      .expect(200);
    expect(emailVerifyRes.body).toEqual({
      email: 'cust-p12-fixed@test.local',
      emailVerified: true,
    });

    const meVerified = await request(app.getHttpServer())
      .get(`${prefix}/auth/me`)
      .set('Authorization', `Bearer ${cust.token}`)
      .expect(200);
    expect(meVerified.body.emailVerified).toBe(true);
    expect(meVerified.body.email).toBe('cust-p12-fixed@test.local');

    // Already-verified email cannot re-verify or hijack email via requestEmailOtp
    const alreadyVerifiedErr = await request(app.getHttpServer())
      .post(`${prefix}/auth/email/request-otp`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({})
      .expect(409);
    expect(alreadyVerifiedErr.body.code).toBe('EMAIL_ALREADY_VERIFIED');

    const hijackErr = await request(app.getHttpServer())
      .post(`${prefix}/auth/email/request-otp`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({ email: 'someone-else@test.local' })
      .expect(409);
    expect(hijackErr.body.code).toBe('EMAIL_CHANGE_REQUIRES_PROFILE');

    // 4. Cross-purpose isolation: PASSWORD_RESET OTP cannot be used for logged-in password change
    const forgotReq = await request(app.getHttpServer())
      .post(`${prefix}/auth/password/forgot/request-otp`)
      .send({ channel: 'EMAIL', identifier: 'cust-p12-fixed@test.local' })
      .expect(200);
    const crossPurposeErr = await request(app.getHttpServer())
      .post(`${prefix}/auth/password/change`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({
        otpChannel: 'EMAIL',
        otp: forgotReq.body.devOtpPreview,
        newPassword: 'CrossPurposeFail1!',
      })
      .expect(400);
    expect(crossPurposeErr.body.code).toBe('OTP_NOT_FOUND');

    // 5. Logged-in password change via Email OTP (wrong code persists attempts=1; valid code updates & revokes tokens)
    const changeEmailOtpReq = await request(app.getHttpServer())
      .post(`${prefix}/auth/password/change/request-otp`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({ channel: 'EMAIL' })
      .expect(200);
    expect(changeEmailOtpReq.body.sent).toBe(true);
    expect(changeEmailOtpReq.body.channel).toBe('EMAIL');
    expect(changeEmailOtpReq.body.devOtpPreview).toMatch(/^\d{6}$/);

    const badChangeOtp =
      changeEmailOtpReq.body.devOtpPreview === '000000' ? '111111' : '000000';
    const badChangeOtpRes = await request(app.getHttpServer())
      .post(`${prefix}/auth/password/change`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({
        otpChannel: 'EMAIL',
        otp: badChangeOtp,
        newPassword: 'CustChangedByEmail1!',
      })
      .expect(400);
    expect(badChangeOtpRes.body.code).toBe('OTP_INVALID');

    const attemptRows = await db.query<any[]>(
      `SELECT attempts FROM password_reset_otps
       WHERE user_id = ? AND purpose = 'PASSWORD_CHANGE' AND channel = 'EMAIL'
       ORDER BY created_at DESC LIMIT 1`,
      [cust.userId],
    );
    expect(Number(attemptRows[0].attempts)).toBe(1);

    const changedByEmail = await request(app.getHttpServer())
      .post(`${prefix}/auth/password/change`)
      .set('Authorization', `Bearer ${cust.token}`)
      .send({
        otpChannel: 'EMAIL',
        otp: changeEmailOtpReq.body.devOtpPreview,
        newPassword: 'CustChangedByEmail1!',
      })
      .expect(200);
    expect(changedByEmail.body.accessToken).toBeDefined();

    // Old refresh token was revoked
    await request(app.getHttpServer())
      .post(`${prefix}/auth/refresh`)
      .send({ refreshToken: cust.refreshToken })
      .expect(401);

    // Login works with new password
    await request(app.getHttpServer())
      .post(`${prefix}/auth/login`)
      .send({ email: 'cust-p12-fixed@test.local', password: 'CustChangedByEmail1!' })
      .expect(200);

    // Security notification queued & audit logged
    const notifyJobs = await db.query<any[]>(
      `SELECT payload_json FROM background_jobs
       WHERE job_type = 'NOTIFY_USER' AND dedupe_key LIKE ?`,
      [`notify:${cust.userId}:SECURITY_PASSWORD_CHANGED:%`],
    );
    expect(notifyJobs.length).toBeGreaterThanOrEqual(1);

    // 6. Logged-in password change via Verified Phone SMS OTP
    const phoneOtpReq = await request(app.getHttpServer())
      .post(`${prefix}/auth/phone/request-otp`)
      .set('Authorization', `Bearer ${changedByEmail.body.accessToken}`)
      .send({ phone: cust.phone })
      .expect(201);
    await request(app.getHttpServer())
      .post(`${prefix}/auth/phone/verify-otp`)
      .set('Authorization', `Bearer ${changedByEmail.body.accessToken}`)
      .send({ phone: cust.phone, otp: phoneOtpReq.body.devOtpPreview })
      .expect(200);

    const changeSmsOtpReq = await request(app.getHttpServer())
      .post(`${prefix}/auth/password/change/request-otp`)
      .set('Authorization', `Bearer ${changedByEmail.body.accessToken}`)
      .send({ channel: 'SMS' })
      .expect(200);
    expect(changeSmsOtpReq.body.channel).toBe('SMS');

    const changedBySms = await request(app.getHttpServer())
      .post(`${prefix}/auth/password/change`)
      .set('Authorization', `Bearer ${changedByEmail.body.accessToken}`)
      .send({
        otpChannel: 'SMS',
        otp: changeSmsOtpReq.body.devOtpPreview,
        newPassword: 'CustChangedBySms2!',
      })
      .expect(200);
    expect(changedBySms.body.accessToken).toBeDefined();

    await request(app.getHttpServer())
      .post(`${prefix}/auth/login`)
      .send({ email: 'cust-p12-fixed@test.local', password: 'CustChangedBySms2!' })
      .expect(200);

    // 7. Changing email in PATCH /auth/me resets emailVerified back to false and blocks Email OTP change
    const patchEmail = await request(app.getHttpServer())
      .patch(`${prefix}/auth/me`)
      .set('Authorization', `Bearer ${changedBySms.body.accessToken}`)
      .send({ email: 'cust-p12-renamed@test.local' })
      .expect(200);
    expect(patchEmail.body.email).toBe('cust-p12-renamed@test.local');
    expect(patchEmail.body.emailVerified).toBe(false);

    const reblockedChange = await request(app.getHttpServer())
      .post(`${prefix}/auth/password/change/request-otp`)
      .set('Authorization', `Bearer ${changedBySms.body.accessToken}`)
      .send({ channel: 'EMAIL' })
      .expect(403);
    expect(reblockedChange.body.code).toBe('EMAIL_NOT_VERIFIED');

    // 8. Merchant Portal user verifies email via OTP and changes password via Email OTP
    const merch = await registerVerifiedMerchant('1201');
    const merchMeBefore = await request(app.getHttpServer())
      .get(`${prefix}/auth/me`)
      .set('Authorization', `Bearer ${merch.token}`)
      .expect(200);
    expect(merchMeBefore.body.emailVerified).toBe(false);

    const merchEmailOtp = await request(app.getHttpServer())
      .post(`${prefix}/auth/email/request-otp`)
      .set('Authorization', `Bearer ${merch.token}`)
      .send({})
      .expect(200);
    await request(app.getHttpServer())
      .post(`${prefix}/auth/email/verify-otp`)
      .set('Authorization', `Bearer ${merch.token}`)
      .send({ otp: merchEmailOtp.body.devOtpPreview })
      .expect(200);

    const merchPwdOtp = await request(app.getHttpServer())
      .post(`${prefix}/auth/password/change/request-otp`)
      .set('Authorization', `Bearer ${merch.token}`)
      .send({ channel: 'EMAIL' })
      .expect(200);
    await request(app.getHttpServer())
      .post(`${prefix}/auth/password/change`)
      .set('Authorization', `Bearer ${merch.token}`)
      .send({
        otpChannel: 'EMAIL',
        otp: merchPwdOtp.body.devOtpPreview,
        newPassword: 'MerchChangedPass9!',
      })
      .expect(200);

    const merchLogin = await request(app.getHttpServer())
      .post(`${prefix}/auth/login`)
      .send({ email: 'merchant-1201@test.local', password: 'MerchChangedPass9!' })
      .expect(200);
    expect(merchLogin.body.user.emailVerified).toBe(true);

    // 9. Merchant Portal user changes mobile number & login email via OTP verification
    await request(app.getHttpServer())
      .post(`${prefix}/auth/phone/change/request-otp`)
      .set('Authorization', `Bearer ${merchLogin.body.accessToken}`)
      .send({ phone: '09899112233', currentPassword: 'WrongPassword!' })
      .expect(401);

    const merchPhoneChangeReq = await request(app.getHttpServer())
      .post(`${prefix}/auth/phone/change/request-otp`)
      .set('Authorization', `Bearer ${merchLogin.body.accessToken}`)
      .send({ phone: '09899112233', currentPassword: 'MerchChangedPass9!' })
      .expect(200);
    expect(merchPhoneChangeReq.body.sent).toBe(true);
    expect(merchPhoneChangeReq.body.phone).toBe('+919899112233');
    expect(merchPhoneChangeReq.body.devOtpPreview).toMatch(/^\d{6}$/);

    const merchPhoneChangeOk = await request(app.getHttpServer())
      .post(`${prefix}/auth/phone/change/confirm`)
      .set('Authorization', `Bearer ${merchLogin.body.accessToken}`)
      .send({ phone: '9899112233', otp: merchPhoneChangeReq.body.devOtpPreview })
      .expect(200);
    expect(merchPhoneChangeOk.body).toEqual({
      phone: '+919899112233',
      phoneVerified: true,
    });

    await request(app.getHttpServer())
      .post(`${prefix}/auth/email/change/request-otp`)
      .set('Authorization', `Bearer ${merchLogin.body.accessToken}`)
      .send({ email: 'merchant-1201-updated@test.local', currentPassword: 'WrongPassword!' })
      .expect(401);

    const merchEmailChangeReq = await request(app.getHttpServer())
      .post(`${prefix}/auth/email/change/request-otp`)
      .set('Authorization', `Bearer ${merchLogin.body.accessToken}`)
      .send({
        email: 'merchant-1201-updated@test.local',
        currentPassword: 'MerchChangedPass9!',
      })
      .expect(200);
    expect(merchEmailChangeReq.body.email).toBe('merchant-1201-updated@test.local');
    expect(merchEmailChangeReq.body.devOtpPreview).toMatch(/^\d{6}$/);

    // Original email remains active until OTP is confirmed
    const merchBeforeEmailConfirm = await request(app.getHttpServer())
      .get(`${prefix}/auth/me`)
      .set('Authorization', `Bearer ${merchLogin.body.accessToken}`)
      .expect(200);
    expect(merchBeforeEmailConfirm.body.email).toBe('merchant-1201@test.local');
    expect(merchBeforeEmailConfirm.body.phone).toBe('+919899112233');
    expect(merchBeforeEmailConfirm.body.phoneVerified).toBe(true);

    const merchEmailChangeConfirm = await request(app.getHttpServer())
      .post(`${prefix}/auth/email/change/confirm`)
      .set('Authorization', `Bearer ${merchLogin.body.accessToken}`)
      .send({
        email: 'merchant-1201-updated@test.local',
        otp: merchEmailChangeReq.body.devOtpPreview,
      })
      .expect(200);
    expect(merchEmailChangeConfirm.body.user.email).toBe('merchant-1201-updated@test.local');
    expect(merchEmailChangeConfirm.body.user.emailVerified).toBe(true);
    expect(merchEmailChangeConfirm.body.user.phone).toBe('+919899112233');
    expect(merchEmailChangeConfirm.body.accessToken).toBeDefined();

    // Old refresh token revoked & new email signs in cleanly
    await request(app.getHttpServer())
      .post(`${prefix}/auth/refresh`)
      .send({ refreshToken: merchLogin.body.refreshToken })
      .expect(401);

    const newEmailLogin = await request(app.getHttpServer())
      .post(`${prefix}/auth/login`)
      .send({ email: 'merchant-1201-updated@test.local', password: 'MerchChangedPass9!' })
      .expect(200);
    expect(newEmailLogin.body.user.emailVerified).toBe(true);
    expect(newEmailLogin.body.user.phone).toBe('+919899112233');
  });

  test('19. Reusable Products, fixed 1h future pickup slots, strict slot lock, order snapshot immutability & soft archiving', async () => {
    const merchant = await registerVerifiedMerchant('prod-slot-arch');
    const customer = await registerCustomer('prod-slot-cust');

    // 1. Food-safety & NONE allergen contradictions rejected on /merchant/products and /merchant/listings
    await request(app.getHttpServer())
      .post(`${prefix}/merchant/products`)
      .set('Authorization', `Bearer ${merchant.token}`)
      .send({
        title: 'Contradictory Allergen Tart',
        description: 'Marks NONE allergen alongside DAIRY which must fail',
        category: 'BAKERY',
        listingType: 'PASTRY',
        dietaryType: 'VEG',
        imageUrl: '/assets/food-bakery.svg',
        allergens: ['NONE', 'DAIRY'],
        dietaryTags: ['VEG'],
        storageInstructions: 'Keep chilled',
        collectionInstructions: 'Counter desk',
      })
      .expect(400);

    await request(app.getHttpServer())
      .post(`${prefix}/merchant/products`)
      .set('Authorization', `Bearer ${merchant.token}`)
      .send({
        title: 'Eggless Fish Label Mismatch',
        description: 'Pure Veg with VEGAN tag and DAIRY allergen fails',
        category: 'MEALS',
        listingType: 'MEAL',
        dietaryType: 'VEG',
        imageUrl: '/assets/food-meals.svg',
        allergens: ['DAIRY'],
        dietaryTags: ['VEGAN'],
        storageInstructions: 'Keep warm',
        collectionInstructions: 'Counter desk',
      })
      .expect(400);

    // 2. Create reusable Product once
    const prodRes = await request(app.getHttpServer())
      .post(`${prefix}/merchant/products`)
      .set('Authorization', `Bearer ${merchant.token}`)
      .send({
        title: 'Signature Artisian Croissant Box',
        description: 'Flaky hand-laminated butter croissants fresh from evening bake',
        category: 'BAKERY',
        listingType: 'PASTRY',
        dietaryType: 'VEG',
        portionLabel: '2 croissants · 180g',
        imageUrl: '/assets/food-bakery.svg',
        allergens: ['GLUTEN', 'DAIRY'],
        dietaryTags: ['VEG'],
        storageInstructions: 'Store airtight at room temperature',
        collectionInstructions: 'Show QR at pastry counter',
      })
      .expect(201);
    const productId = prodRes.body.id as string;

    const now = Date.now();
    // 3. Reject non-1-hour or past slots when publishing from productId
    await request(app.getHttpServer())
      .post(`${prefix}/merchant/listings`)
      .set('Authorization', `Bearer ${merchant.token}`)
      .send({
        productId,
        locationId: merchant.locationId,
        originalPricePaise: 30000,
        discountedPricePaise: 15000,
        totalQty: 5,
        pickupStart: new Date(now + 120_000).toISOString(),
        pickupEnd: new Date(now + 2_700_000).toISOString(), // 43 mins != 60 mins
        preparedAt: new Date(now - 1800_000).toISOString(),
        bestBefore: new Date(now + 14_400_000).toISOString(),
      })
      .expect(400);

    await request(app.getHttpServer())
      .post(`${prefix}/merchant/listings`)
      .set('Authorization', `Bearer ${merchant.token}`)
      .send({
        productId,
        locationId: merchant.locationId,
        originalPricePaise: 30000,
        discountedPricePaise: 15000,
        totalQty: 5,
        pickupStart: new Date(now - 600_000).toISOString(), // past start
        pickupEnd: new Date(now + 3_000_000).toISOString(),
        preparedAt: new Date(now - 1800_000).toISOString(),
        bestBefore: new Date(now + 14_400_000).toISOString(),
      })
      .expect(400);

    // 4. Publish two separate day Listings from the same reusable Product using 1-hour future slots
    const day1Start = new Date(now + 5 * 60_000); // within 15m QR early window
    const day1End = new Date(day1Start.getTime() + 3_600_000);
    const day1Listing = await request(app.getHttpServer())
      .post(`${prefix}/merchant/listings`)
      .set('Authorization', `Bearer ${merchant.token}`)
      .send({
        productId,
        locationId: merchant.locationId,
        originalPricePaise: 30000,
        discountedPricePaise: 15000,
        totalQty: 5,
        pickupStart: day1Start.toISOString(),
        pickupEnd: day1End.toISOString(),
        preparedAt: new Date(now - 1800_000).toISOString(),
        bestBefore: new Date(day1End.getTime() + 7_200_000).toISOString(),
      })
      .expect(201);
    expect(day1Listing.body.productId).toBe(productId);
    expect(day1Listing.body.title).toBe('Signature Artisian Croissant Box');

    // Tomorrow 8:45 PM - 9:45 PM IST style 1-hour slot on same productId with different price/qty
    const day2Start = new Date(now + 24 * 3_600_000);
    day2Start.setMinutes(45, 0, 0);
    const day2End = new Date(day2Start.getTime() + 3_600_000);
    const day2Listing = await request(app.getHttpServer())
      .post(`${prefix}/merchant/listings`)
      .set('Authorization', `Bearer ${merchant.token}`)
      .send({
        productId,
        locationId: merchant.locationId,
        originalPricePaise: 34000,
        discountedPricePaise: 17000,
        totalQty: 8,
        pickupStart: day2Start.toISOString(),
        pickupEnd: day2End.toISOString(),
        preparedAt: new Date(now - 600_000).toISOString(),
        bestBefore: new Date(day2End.getTime() + 7_200_000).toISOString(),
      })
      .expect(201);
    expect(day2Listing.body.productId).toBe(productId);

    // 5. Place and confirm an order on Day 1
    const orderRes = await request(app.getHttpServer())
      .post(`${prefix}/reservations`)
      .set('Authorization', `Bearer ${customer.token}`)
      .send({
        locationId: merchant.locationId,
        items: [{ listingId: day1Listing.body.id, quantity: 2 }],
      })
      .expect(201);
    const payRes = await request(app.getHttpServer())
      .post(`${prefix}/orders/${orderRes.body.id}/payment/simulate`)
      .set('Authorization', `Bearer ${customer.token}`)
      .send({ outcome: 'success' })
      .expect(200);

    // 6. Strict slot lock once CONFIRMED order exists (even shifting/extending fails 409); quantity < reserved fails 409
    await request(app.getHttpServer())
      .patch(`${prefix}/merchant/listings/${day1Listing.body.id}`)
      .set('Authorization', `Bearer ${merchant.token}`)
      .send({
        pickupStart: new Date(day1Start.getTime() + 1800_000).toISOString(),
        pickupEnd: new Date(day1End.getTime() + 1800_000).toISOString(),
      })
      .expect(409);
    await request(app.getHttpServer())
      .patch(`${prefix}/merchant/listings/${day1Listing.body.id}`)
      .set('Authorization', `Bearer ${merchant.token}`)
      .send({ totalQty: 1 })
      .expect(409);

    // 7. Update Product name & photo + update Day 1 price -> existing order snapshot remains immutable
    await request(app.getHttpServer())
      .patch(`${prefix}/merchant/products/${productId}`)
      .set('Authorization', `Bearer ${merchant.token}`)
      .send({
        title: 'Renamed Almond Croissant Box',
        imageUrl: '/assets/food-cafe.svg',
      })
      .expect(200);
    await request(app.getHttpServer())
      .patch(`${prefix}/merchant/listings/${day1Listing.body.id}`)
      .set('Authorization', `Bearer ${merchant.token}`)
      .send({ discountedPricePaise: 19000 })
      .expect(200);

    const custOrderAfter = await request(app.getHttpServer())
      .get(`${prefix}/orders/${orderRes.body.id}`)
      .set('Authorization', `Bearer ${customer.token}`)
      .expect(200);
    expect(custOrderAfter.body.items[0].title).toBe('Signature Artisian Croissant Box');
    expect(custOrderAfter.body.items[0].imageUrl).toBe('/assets/food-bakery.svg');
    expect(custOrderAfter.body.items[0].unitDiscountedPricePaise).toBe(15000);
    expect(new Date(custOrderAfter.body.pickupSlotStart).getTime()).toBe(day1Start.getTime());

    // 8. Cannot archive/delete Day 1 Listing while CONFIRMED order is uncollected
    await request(app.getHttpServer())
      .delete(`${prefix}/merchant/listings/${day1Listing.body.id}`)
      .set('Authorization', `Bearer ${merchant.token}`)
      .expect(409);

    // Collect order via QR, then archive via DELETE (soft archive)
    await request(app.getHttpServer())
      .post(`${prefix}/merchant/qr/collect`)
      .set('Authorization', `Bearer ${merchant.token}`)
      .send({ qrToken: payRes.body.qrToken, foodHandedOverConfirmed: true })
      .expect(200);

    const archDay1 = await request(app.getHttpServer())
      .delete(`${prefix}/merchant/listings/${day1Listing.body.id}`)
      .set('Authorization', `Bearer ${merchant.token}`)
      .expect(200);
    expect(archDay1.body.archived).toBe(true);
    expect(archDay1.body.archivedAt).toBeTruthy();

    // Archived listing is hidden from default merchant & customer discovery, preserved in DB & ?includeArchived=true
    const merchantList = await request(app.getHttpServer())
      .get(`${prefix}/merchant/listings`)
      .set('Authorization', `Bearer ${merchant.token}`)
      .expect(200);
    expect(merchantList.body.some((l: any) => l.id === day1Listing.body.id)).toBe(false);

    const merchantListAll = await request(app.getHttpServer())
      .get(`${prefix}/merchant/listings?includeArchived=true`)
      .set('Authorization', `Bearer ${merchant.token}`)
      .expect(200);
    expect(merchantListAll.body.some((l: any) => l.id === day1Listing.body.id)).toBe(true);

    // Archive reusable Product via DELETE; new listing creation fails 409, existing order remains readable
    const archProd = await request(app.getHttpServer())
      .delete(`${prefix}/merchant/products/${productId}`)
      .set('Authorization', `Bearer ${merchant.token}`)
      .expect(200);
    expect(archProd.body.archived).toBe(true);

    await request(app.getHttpServer())
      .post(`${prefix}/merchant/listings`)
      .set('Authorization', `Bearer ${merchant.token}`)
      .send({
        productId,
        locationId: merchant.locationId,
        originalPricePaise: 30000,
        discountedPricePaise: 15000,
        totalQty: 5,
        pickupStart: new Date(now + 48 * 3_600_000).toISOString(),
        pickupEnd: new Date(now + 49 * 3_600_000).toISOString(),
        preparedAt: new Date(now - 600_000).toISOString(),
        bestBefore: new Date(now + 52 * 3_600_000).toISOString(),
      })
      .expect(409);

    const custOrderFinal = await request(app.getHttpServer())
      .get(`${prefix}/orders/${orderRes.body.id}`)
      .set('Authorization', `Bearer ${customer.token}`)
      .expect(200);
    expect(custOrderFinal.body.items[0].title).toBe('Signature Artisian Croissant Box');
  });

  test('20. Storefront discovery, media SHA-256 dedup, profile request approval, staff/slot updates & customer address persistence', async () => {
    const suffix = Date.now();
    const merchant = await registerVerifiedMerchant(`sf-merch-${suffix}`);
    const customer = await registerCustomer(`sf-cust-${suffix}`);

    // 1. Configure predefined 1-hour pickup slots (including 20:45 -> 8:45 pm – 9:45 pm IST)
    const locPatch = await request(app.getHttpServer())
      .patch(`${prefix}/merchant/locations/${merchant.locationId}`)
      .set('Authorization', `Bearer ${merchant.token}`)
      .send({ pickupSlots: ['19:00', '20:45'] })
      .expect(200);
    expect(locPatch.body.pickupSlots).toEqual(['19:00', '20:45']);

    // 2. Upload valid 1x1 PNG twice -> second upload deduplicates by SHA-256
    const pngBytes = Buffer.from(
      '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
      'hex',
    );
    const upload1 = await request(app.getHttpServer())
      .post(`${prefix}/merchant/media/upload`)
      .set('Authorization', `Bearer ${merchant.token}`)
      .field('purpose', 'STORE_COVER')
      .attach('file', pngBytes, 'storefront-cover.png')
      .expect(201);
    expect(upload1.body.deduplicated).toBe(false);
    expect(upload1.body.url).toMatch(/^\/api\/v1\/media\//);

    const upload2 = await request(app.getHttpServer())
      .post(`${prefix}/merchant/media/upload`)
      .set('Authorization', `Bearer ${merchant.token}`)
      .field('purpose', 'PRODUCT_IMAGE')
      .attach('file', pngBytes, 'same-image.png')
      .expect(201);
    expect(upload2.body.deduplicated).toBe(true);
    expect(upload2.body.url).toBe(upload1.body.url);

    // Public media route serves uploaded bytes cleanly
    await request(app.getHttpServer()).get(upload1.body.url).expect(200);

    // 3. Submit storefront profile change for verified merchant -> stays PENDING until admin approves
    const renamedStore = `Sadar Bakehouse Updated ${suffix}`;
    const prSubmit = await request(app.getHttpServer())
      .post(`${prefix}/merchant/profile-requests`)
      .set('Authorization', `Bearer ${merchant.token}`)
      .send({
        businessName: renamedStore,
        publicDescription: 'Artisan bakery offering daily surplus evening pastries.',
        coverImageUrl: upload1.body.url,
        openingHoursText: '8:00 am – 10:00 pm IST',
      })
      .expect(201);
    expect(prSubmit.body.requiresApproval).toBe(true);
    expect(prSubmit.body.status).toBe('PENDING');

    // Publish a live listing so store appears in storefront discovery
    const now = Date.now();
    const listingRes = await request(app.getHttpServer())
      .post(`${prefix}/merchant/listings`)
      .set('Authorization', `Bearer ${merchant.token}`)
      .send({
        locationId: merchant.locationId,
        title: `Truffle Pastry ${suffix}`,
        description: 'Fresh chocolate truffle pastry box prepared today.',
        category: 'BAKERY',
        listingType: 'PASTRY',
        dietaryType: 'EGG',
        imageUrl: upload1.body.url,
        originalPricePaise: 32000,
        discountedPricePaise: 19900,
        totalQty: 5,
        pickupStart: new Date(now + 2 * 3_600_000).toISOString(),
        pickupEnd: new Date(now + 3 * 3_600_000).toISOString(),
        preparedAt: new Date(now - 600_000).toISOString(),
        bestBefore: new Date(now + 5 * 3_600_000).toISOString(),
        allergens: ['GLUTEN', 'EGGS'],
        dietaryTags: ['EGG'],
        storageInstructions: 'Store refrigerated below 6°C.',
        collectionInstructions: 'Show pickup ticket at billing counter.',
      })
      .expect(201);

    // Before admin approval, public storefront still shows original name
    const storeBefore = await request(app.getHttpServer())
      .get(`${prefix}/discovery/stores/${merchant.locationId}`)
      .expect(200);
    expect(storeBefore.body.store.businessName).not.toBe(renamedStore);
    expect(storeBefore.body.listings.some((l: any) => l.id === listingRes.body.id)).toBe(true);

    const found = await request(app.getHttpServer())
      .get(`${prefix}/discovery/stores`).query({ q: `truffle pastry ${suffix}`, radiusKm: 10 }).expect(200);
    expect(found.body.items[0].matchingItems).toEqual([{
      id: listingRes.body.id, title: `Truffle Pastry ${suffix}`,
      totalPaise: storeBefore.body.listings[0].estimatedTotalPayablePaise,
    }]);
    const shopOnly = await request(app.getHttpServer())
      .get(`${prefix}/discovery/stores`).query({ q: storeBefore.body.store.businessName, radiusKm: 10 }).expect(200);
    expect(shopOnly.body.items.find((i: any) => i.locationId === merchant.locationId).matchingItems).toEqual([]);

    const filtered = await request(app.getHttpServer())
      .get(`${prefix}/discovery/stores/${merchant.locationId}?maxTotalPaise=19900`)
      .expect(200);
    expect(filtered.body.listings).toEqual([]);
    const nearby = await request(app.getHttpServer())
      .get(`${prefix}/discovery/stores?maxTotalPaise=19900&radiusKm=10`).expect(200);
    expect(nearby.body.items.some((s: any) => s.locationId === merchant.locationId)).toBe(false);
    const offer = storeBefore.body.listings.find((l: any) => l.id === listingRes.body.id);
    expect(offer.estimatedPlatformFeePaise).toBeGreaterThan(0);
    expect(offer.estimatedTotalPayablePaise).toBe(
      19900 + offer.estimatedPlatformFeePaise + offer.estimatedPlatformFeeTaxPaise,
    );

    // Expo opens this listing from the catalogue before posting a reservation.
    const detail = await request(app.getHttpServer())
      .get(`${prefix}/discovery/listings/${listingRes.body.id}`).expect(200);
    expect(detail.body).toMatchObject({
      locationId: merchant.locationId,
      merchant: { businessName: storeBefore.body.store.businessName },
      location: { id: merchant.locationId, addressLine1: expect.any(String), lat: expect.any(Number), lng: expect.any(Number) },
      feeRule: { feeMinPaise: expect.any(Number) },
      estimatedPlatformFeePaise: offer.estimatedPlatformFeePaise,
      estimatedTotalPayablePaise: offer.estimatedTotalPayablePaise,
    });

    // Admin approves request -> public storefront reflects updated name & cover
    await request(app.getHttpServer())
      .post(`${prefix}/admin/profile-requests/${prSubmit.body.id}/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'APPROVE', notes: 'Approved cover and store name' })
      .expect(200);

    const storeSearch = await request(app.getHttpServer())
      .get(`${prefix}/discovery/stores?lat=27.9462&lng=80.7794&radiusKm=10`)
      .expect(200);
    const matchedStore = storeSearch.body.items.find(
      (s: any) => s.locationId === merchant.locationId,
    );
    expect(matchedStore).toBeTruthy();
    expect(matchedStore.businessName).toBe(renamedStore);
    expect(matchedStore.coverImageUrl).toBe(upload1.body.url);
    expect(matchedStore.pickupSlots).toEqual(['19:00', '20:45']);
    expect(matchedStore.startingFromTotalPaise).toBeGreaterThan(19900);
    expect(matchedStore.startingPlatformFeePaise).toBe(offer.estimatedPlatformFeePaise);
    expect(matchedStore.startingPlatformFeeTaxPaise).toBe(offer.estimatedPlatformFeeTaxPaise);

    // 4. Merchant staff creation & role/status update
    const staffEmail = `staff-upd-${suffix}@test.local`;
    const staffAdd = await request(app.getHttpServer())
      .post(`${prefix}/merchant/staff`)
      .set('Authorization', `Bearer ${merchant.token}`)
      .send({
        fullName: 'Counter Helper',
        email: staffEmail,
        password: 'StaffPass123!',
        locationId: merchant.locationId,
        staffRole: 'COUNTER_STAFF',
      })
      .expect(201);
    const staffPatch = await request(app.getHttpServer())
      .patch(`${prefix}/merchant/staff/${staffAdd.body.id}`)
      .set('Authorization', `Bearer ${merchant.token}`)
      .send({ staffRole: 'MANAGER', isActive: false })
      .expect(200);
    expect(staffPatch.body.staffRole).toBe('MANAGER');
    expect(staffPatch.body.isActive).toBe(false);

    // 5. Customer persists manual address & coordinates
    const locUpdate = await request(app.getHttpServer())
      .patch(`${prefix}/auth/me`)
      .set('Authorization', `Bearer ${customer.token}`)
      .send({
        preferredCity: 'Lakhimpur',
        preferredAddress: '42 Hospital Road, Near Sadar Chowk',
        preferredLat: 27.9475,
        preferredLng: 80.7812,
      })
      .expect(200);
    expect(locUpdate.body.preferredAddress).toBe('42 Hospital Road, Near Sadar Chowk');
    expect(locUpdate.body.preferredLat).toBeCloseTo(27.9475, 4);
  });

  it('checks, rotates and rolls back bank account encryption as a single transaction', async () => {
    const { rotatePayoutKey } = await import('../../src/database/cli-rotate-payout-key');
    const current = config.PAYOUT_DATA_KEY;
    const next = crypto.randomBytes(32).toString('base64');
    const readAccounts = () => db.query<mysql.RowDataPacket[]>(
      'SELECT * FROM merchant_payout_accounts ORDER BY id',
    );
    const merchant = await registerVerifiedMerchant('rotate');
    const insert = (id: string, data: Buffer) => db.execute(
      `INSERT INTO merchant_payout_accounts
        (id, merchant_id, account_holder_name, bank_account_enc, bank_account_last4, verified_at)
        VALUES (?, ?, 'Test merchant', ?, '1234', NOW(3))`,
      [id, merchant.merchantId, data],
    );
    const first = await registerVerifiedMerchant('rotation-first');
    await db.execute(
      `INSERT INTO merchant_payout_accounts
        (id, merchant_id, account_holder_name, bank_account_enc, bank_account_last4)
        VALUES (?, ?, 'Earlier merchant', ?, '5678')`,
      [crypto.randomUUID(), first.merchantId, encryptField('000000005678', current)],
    );
    const lastId = 'zzzzzzzz-zzzz-zzzz-zzzz-zzzzzzzzzzzz';
    await insert(lastId, Buffer.alloc(1));
    const damaged = await readAccounts();
    await expect(rotatePayoutKey(db, current, next, 'apply')).rejects.toThrow();
    expect(await readAccounts()).toEqual(damaged);

    await db.execute('UPDATE merchant_payout_accounts SET bank_account_enc = ? WHERE id = ?', [
      encryptField('000000001234', current), lastId,
    ]);
    const before = await readAccounts();
    const count = before.filter(row => row.bank_account_enc).length;
    await expect(rotatePayoutKey(db, current, current, 'apply')).rejects.toThrow();
    expect(await rotatePayoutKey(db, current, next, 'check')).toBe(count);
    expect(await readAccounts()).toEqual(before);
    expect(await rotatePayoutKey(db, current, next, 'apply')).toBe(count);
    const after = await readAccounts();
    expect(after).toHaveLength(before.length);
    for (const [index, row] of after.entries()) {
      const original = before[index]!;
      expect({ ...row, bank_account_enc: null }).toEqual({ ...original, bank_account_enc: null });
      if (!original.bank_account_enc) {
        expect(row.bank_account_enc).toBeNull();
        continue;
      }
      expect(row.bank_account_enc).not.toEqual(original.bank_account_enc);
      expect(decryptField(row.bank_account_enc, next)).toBe(decryptField(original.bank_account_enc, current));
    }
    expect(await rotatePayoutKey(db, next, current, 'apply')).toBe(count);
  });

  it('preserves one INR settlement when provider events arrive out of order', async () => {
    const shop = await registerVerifiedMerchant('settle');
    const listing = await publishListing(shop.token, shop.locationId);
    const customer = await registerCustomer('settle');
    const auth = `Bearer ${customer.token}`;
    const { body: order } = await request(app.getHttpServer()).post(`${prefix}/reservations`)
      .set('Authorization', auth)
      .send({ locationId: shop.locationId, items: [{ listingId: listing.id, quantity: 1 }] })
      .expect(201);
    const { body: attempt } = await request(app.getHttpServer())
      .post(`${prefix}/orders/${order.id}/payment/initiate`)
      .set('Authorization', auth).send({}).expect(201);
    const payment = {
      id: 'pay_' + crypto.randomUUID(), order_id: attempt.gatewayOrderId,
      amount: order.totalPayablePaise, currency: 'INR',
    };
    const deliver = async (event: string, entity = payment) => {
      const raw = JSON.stringify({ event, payload: { payment: { entity } } }, null, 2) + '\n';
      const response = await request(app.getHttpServer())
        .post(`${prefix}/payments/webhooks/razorpay`)
        .set('Content-Type', 'application/json')
        .set('X-Razorpay-Event-Id', crypto.randomUUID())
        .set('X-Razorpay-Signature', hmacSha256Hex(config.RAZORPAY_WEBHOOK_SECRET, raw))
        .send(raw).expect(200);
      return response.body;
    };
    const state = async () => (await db.query<mysql.RowDataPacket[]>(
      `SELECT o.status, o.reservation_fee_payment_status AS paid, o.pickup_code,
        o.dezzlr_receipt_number, pa.status AS attempt, pa.gateway_payment_id
       FROM orders o JOIN payment_attempts pa ON pa.order_id = o.id WHERE o.id = ?`,
      [order.id],
    ))[0]!;
    const pending = await state();
    expect(pending).toMatchObject({ status: 'PAYMENT_PENDING', attempt: 'CREATED', pickup_code: null });
    expect(await deliver('payment.captured', { ...payment, currency: 'USD' }))
      .toMatchObject({ status: 'FAILED', code: 'PAYMENT_AMOUNT_MISMATCH' });
    expect(await state()).toEqual(pending);
    await deliver('payment.captured');
    const settled = await state();
    expect(settled).toMatchObject({
      status: 'CONFIRMED', paid: 'PAID', attempt: 'CAPTURED', gateway_payment_id: payment.id,
    });
    expect(settled.pickup_code).toHaveLength(6);
    await deliver('payment.authorized');
    await deliver('payment.failed', { ...payment, id: 'pay_earlier' });
    expect(await state()).toEqual(settled);
    expect(await db.query("SELECT id FROM order_events WHERE order_id = ? AND to_status = 'CONFIRMED'", [order.id]))
      .toHaveLength(1);
    expect(await db.query('SELECT id FROM refunds WHERE order_id = ?', [order.id])).toHaveLength(0);

    const extra = { ...payment, id: 'pay_' + crypto.randomUUID() };
    expect(await deliver('payment.authorized', extra)).toMatchObject({ code: 'PAYMENT_SETTLEMENT_CONFLICT' });
    const finance = async () => (await request(app.getHttpServer()).get(`${prefix}/admin/finance/summary`)
      .set('Authorization', `Bearer ${adminToken}`).expect(200)).body;
    const before = await finance();
    const duplicate = await deliver('payment.captured', extra);
    expect((await finance()).duplicateCharges).toMatchObject({ outstandingPaise: payment.amount, refundedPaise: 0 });
    expect(duplicate).toMatchObject({ status: 'DUPLICATE_REFUND_REQUIRED' });
    expect(await deliver('payment.captured', extra)).toMatchObject({ duplicateRefundId: duplicate.duplicateRefundId });
    // Other scenarios leave more than one batch of notifications queued. Run this job first.
    await db.execute("UPDATE background_jobs SET run_at = '2000-01-01' WHERE dedupe_key = ?", ['duplicate:' + duplicate.duplicateRefundId]);
    await jobsWorker.runOnce();
    expect(await db.query('SELECT status FROM background_jobs WHERE dedupe_key = ?', ['duplicate:' + duplicate.duplicateRefundId]))
      .toEqual([{ status: 'COMPLETED' }]);
    await jobsWorker.executeJob('AUTO_REFUND', { duplicateRefundId: duplicate.duplicateRefundId });
    expect(await paymentGateway.fetchRefunds(extra.id)).toMatchObject([
      { paymentId: extra.id, amountPaise: payment.amount, status: 'processed' },
    ]);
    expect(await paymentGateway.fetchRefunds(payment.id)).toHaveLength(0);
    expect(await finance()).toMatchObject({
      duplicateCharges: { outstandingPaise: 0, refundedPaise: payment.amount },
      grossChargedPaise: before.grossChargedPaise, checkPaise: before.checkPaise,
    });
    expect(await db.query('SELECT amount_paise, status FROM duplicate_payment_refunds WHERE order_id = ?', [order.id]))
      .toEqual([{ amount_paise: payment.amount, status: 'PROCESSED' }]);
    expect(await deliver('payment.captured', extra)).toMatchObject({ status: 'DUPLICATE_REFUNDED' });
    expect(await db.query('SELECT id FROM background_jobs WHERE dedupe_key = ?', ['duplicate:' + duplicate.duplicateRefundId])).toHaveLength(1);
    expect(await db.query('SELECT id FROM refunds WHERE order_id = ?', [order.id])).toHaveLength(0);
    expect(await state()).toEqual(settled);
  });

  it('does not refund an existing capture after missed pickup settlement', async () => {
    const { orderId } = await paidOrder('replay');
    await db.execute('UPDATE orders SET pickup_slot_end = DATE_SUB(NOW(3), INTERVAL 1 DAY) WHERE id = ?', [orderId]);
    await noShowService.detectAndMarkNoShows();
    const [row] = await db.query<mysql.RowDataPacket[]>(
      'SELECT * FROM payment_attempts WHERE order_id = ?', [orderId],
    );
    const result = await app.get(PaymentsService).settleGatewayPayment({
      gatewayOrderId: row!.gateway_order_id, gatewayPaymentId: row!.gateway_payment_id,
      capturedAmountPaise: row!.amount_paise, capturedCurrency: 'INR', alreadyCaptured: true,
      actorType: 'SYSTEM', actorId: null, rawPayload: {},
    });
    expect(result.status).toBe('NO_SHOW_FORFEITED');
    expect(await db.query('SELECT id FROM refunds WHERE order_id = ?', [orderId])).toHaveLength(0);
  });

  async function paidOrder(tag: string) {
    const shop = await registerVerifiedMerchant(tag);
    const listing = await publishListing(shop.token, shop.locationId);
    const customer = await registerCustomer(tag);
    const auth = `Bearer ${customer.token}`;
    const { body: order } = await request(app.getHttpServer()).post(`${prefix}/reservations`)
      .set('Authorization', auth)
      .send({ locationId: shop.locationId, items: [{ listingId: listing.id, quantity: 1 }] })
      .expect(201);
    await request(app.getHttpServer()).post(`${prefix}/orders/${order.id}/payment/simulate`)
      .set('Authorization', auth).send({ outcome: 'success' }).expect(200);
    return { auth, orderId: order.id as string, amount: order.totalPayablePaise as number, listingId: listing.id };
  }

  it('accepts unsafe food disputes on collected orders', async () => {
    const { orderId, auth } = await paidOrder('unsafe');
    await db.execute("UPDATE orders SET status = 'COLLECTED', collected_at = NOW(3) WHERE id = ?", [orderId]);
    await request(app.getHttpServer()).post(`${prefix}/orders/${orderId}/dispute`).set('Authorization', auth)
      .send({ kind: 'UNSAFE_FOOD', description: 'Food was spoiled' }).expect(201);
  });

  it('reserves the refundable balance until the outstanding request completes', async () => {
    const { orderId, amount } = await paidOrder('rfbalance');
    const issue = (kind: 'PARTIAL' | 'FULL') => db.withTransaction(conn =>
      refundsService.requestRefundInTx(conn, { orderId, kind, amountPaise: 100, reason: 'Balance check' }),
    );
    const pending = await issue('PARTIAL');
    expect((await issue('PARTIAL')).refundId).toBe(pending.refundId);
    await expect(issue('FULL')).rejects.toMatchObject({ response: { code: 'REFUND_IN_PROGRESS' } });
    await refundsService.processRefund(pending.refundId);
    const rest = await issue('FULL');
    expect(rest.amountPaise).toBe(amount - 100);
    await refundsService.processRefund(rest.refundId);
    expect(await db.query('SELECT refunded_paise FROM orders WHERE id = ?', [orderId]))
      .toEqual([{ refunded_paise: amount }]);
  });

  it('keeps a pending provider refund out of the ledger until reconciliation', async () => {
    const { orderId, amount } = await paidOrder('rfpending');
    const { refundId } = await db.withTransaction(conn =>
      refundsService.requestRefundInTx(conn, { orderId, kind: 'FULL', reason: 'Pending check' }),
    );
    const [attempt] = await db.query<mysql.RowDataPacket[]>(
      'SELECT gateway_payment_id FROM payment_attempts WHERE order_id = ?', [orderId],
    );
    const gatewayRefundId = 'rfnd_' + crypto.randomUUID();
    const detail = {
      id: gatewayRefundId, paymentId: attempt!.gateway_payment_id, amountPaise: amount,
      notes: { ref: refundId }, status: 'pending',
    };
    const send = jest.spyOn(paymentGateway, 'refundPayment').mockResolvedValue({ gatewayRefundId, status: 'PENDING' });
    const lookup = jest.spyOn(paymentGateway, 'fetchRefunds')
      .mockResolvedValueOnce([]).mockResolvedValueOnce([detail])
      .mockResolvedValueOnce([{ ...detail, status: 'processed' }]);
    try {
      await expect(refundsService.processRefund(refundId)).resolves.toMatchObject({ status: 'PENDING' });
      await expect(jobsWorker.executeJob('AUTO_REFUND', { refundId })).rejects.toThrow(/pending/i);
      expect(await db.query(
        `SELECT r.status, r.gateway_refund_id, o.refunded_paise FROM refunds r
         JOIN orders o ON o.id = r.order_id WHERE r.id = ?`, [refundId],
      )).toEqual([{ status: 'PENDING', gateway_refund_id: gatewayRefundId, refunded_paise: 0 }]);
      await jobsWorker.executeJob('AUTO_REFUND', { refundId });
      await jobsWorker.executeJob('AUTO_REFUND', { refundId });
      expect(send).toHaveBeenCalledTimes(1);
      expect(await db.query('SELECT refunded_paise FROM orders WHERE id = ?', [orderId]))
        .toEqual([{ refunded_paise: amount }]);
    } finally {
      send.mockRestore();
      lookup.mockRestore();
    }
  });

  it('enforces settlement uniqueness, money bounds and refund ownership in MySQL', async () => {
    const { orderId, listingId } = await paidOrder('dbmoney');
    const other = await paidOrder('dbother');
    const conn = await db.getPool().getConnection();
    try {
      await conn.beginTransaction();
      const errors: number[] = [];
      async function probe(sql: string, params: string[]) {
        await conn.query('SAVEPOINT probe');
        try {
          await conn.execute(sql, params);
          errors.push(0);
        } catch (error) {
          errors.push((error as mysql.QueryError).errno ?? -1);
        }
        await conn.query('ROLLBACK TO SAVEPOINT probe');
      }
      await probe('UPDATE food_listings SET reserved_qty = -1 WHERE id = ?', [listingId]);
      await probe('UPDATE orders SET refunded_paise = amount_charged_paise + 1 WHERE id = ?', [orderId]);
      await probe('UPDATE orders SET total_paise = total_paise - 1 WHERE id = ?', [orderId]);
      await probe('UPDATE payment_attempts SET refunded_paise = amount_paise + 1 WHERE order_id = ?', [orderId]);
      await probe(`INSERT INTO payment_attempts
        (id, order_id, provider, idempotency_key, gateway_order_id, gateway_payment_id, amount_paise, status)
        SELECT UUID(), order_id, provider, UUID(), UUID(), UUID(), amount_paise, 'CAPTURED'
        FROM payment_attempts WHERE order_id = ?`, [orderId]);
      const insertRefund = `INSERT INTO refunds (id, order_id, payment_attempt_id, amount_paise, reason)
        SELECT UUID(), ?, id, ?, 'Integrity probe' FROM payment_attempts WHERE order_id = ?`;
      await probe(insertRefund, [orderId, '0', orderId]);
      await probe(insertRefund, [other.orderId, '100', orderId]);
      expect(errors).toEqual([3819, 3819, 3819, 3819, 1062, 3819, 1452]);
    } finally {
      await conn.rollback();
      conn.release();
    }
  });

  it('rolls back inventory for listings with no common pickup window', async () => {
    const shop = await registerVerifiedMerchant('no-overlap');
    const customer = await registerCustomer('no-overlap');
    const first = await publishListing(shop.token, shop.locationId);
    const second = await publishListing(shop.token, shop.locationId, {
      ...futurePickupWindow(), title: 'Later pickup',
    });
    const { body } = await request(app.getHttpServer()).post(`${prefix}/reservations`)
      .set('Authorization', `Bearer ${customer.token}`)
      .send({ locationId: shop.locationId, items: [first, second].map(l => ({ listingId: l.id, quantity: 1 })) })
      .expect(400);
    expect(body.code).toBe('INVALID_PICKUP_SLOT');
    expect(await db.query('SELECT reserved_qty FROM food_listings WHERE location_id = ?', [shop.locationId]))
      .toEqual([{ reserved_qty: 0 }, { reserved_qty: 0 }]);
  });

  it('requires a complete requested window inside the listing to the millisecond', async () => {
    const shop = await registerVerifiedMerchant('slot-edge');
    const customer = await registerCustomer('slot-edge');
    const slot = futurePickupWindow();
    const listing = await publishListing(shop.token, shop.locationId, slot);
    const reserve = (pickupSlotStart?: string, pickupSlotEnd?: string) =>
      request(app.getHttpServer()).post(`${prefix}/reservations`).set('Authorization', `Bearer ${customer.token}`)
        .send({ locationId: shop.locationId, items: [{ listingId: listing.id, quantity: 1 }], pickupSlotStart, pickupSlotEnd });
    await reserve(slot.pickupStart).expect(400);
    await reserve(undefined, slot.pickupEnd).expect(400);
    await reserve(new Date(Date.parse(slot.pickupStart) - 1).toISOString(), slot.pickupEnd).expect(400);
    await reserve(slot.pickupStart, new Date(Date.parse(slot.pickupEnd) + 1).toISOString()).expect(400);
    await reserve(slot.pickupStart, slot.pickupEnd).expect(201);
  });

  it('cannot expire a paid hold when a competing capture finishes first', async () => {
    const { orderId, listingId } = await paidOrder('paidhold');
    const release = await db.withTransaction(conn => app.get(ReservationsService)
      .releaseReservationInTx(conn, orderId, 'EXPIRED', 'SYSTEM', null, 'Late capture cleanup'));
    expect(release).toEqual({ released: false, orderStatus: 'CONFIRMED' });
    expect(await db.query('SELECT reserved_qty FROM food_listings WHERE id = ?', [listingId]))
      .toEqual([{ reserved_qty: 1 }]);
  });

  it('refuses a cart above the signed INT paise limit without leaving holds', async () => {
    const shop = await registerVerifiedMerchant('bigcart');
    const customer = await registerCustomer('bigcart');
    const items = [];
    const slot = futurePickupWindow();
    for (let n = 0; n < 11; n++) {
      const listing = await publishListing(shop.token, shop.locationId, {
        ...slot, title: 'Cart limit item ' + n, totalQty: 20, maxPerOrder: 20,
        originalPricePaise: 10_000_000, discountedPricePaise: 9_999_999,
      });
      items.push({ listingId: listing.id, quantity: 20 });
    }
    const { body } = await request(app.getHttpServer()).post(`${prefix}/reservations`)
      .set('Authorization', `Bearer ${customer.token}`).send({ locationId: shop.locationId, items }).expect(400);
    expect(body.code).toBe('ORDER_TOTAL_OUT_OF_RANGE');
    expect(await db.query('SELECT id FROM food_listings WHERE location_id = ? AND reserved_qty > 0', [shop.locationId]))
      .toHaveLength(0);
  });

  it.each(['qrToken', 'pickupCode'] as const)('checks both ends of the collection window with %s', async kind => {
    const shop = await registerVerifiedMerchant('timing-' + kind.toLowerCase());
    const listing = await publishListing(shop.token, shop.locationId);
    const customer = await registerCustomer('timing-' + kind.toLowerCase());
    const auth = `Bearer ${customer.token}`;
    const { body: order } = await request(app.getHttpServer()).post(`${prefix}/reservations`)
      .set('Authorization', auth)
      .send({ locationId: shop.locationId, items: [{ listingId: listing.id, quantity: 1 }] })
      .expect(201);
    const { body: ticket } = await request(app.getHttpServer())
      .post(`${prefix}/orders/${order.id}/payment/simulate`)
      .set('Authorization', auth).send({ outcome: 'success' }).expect(200);
    expect(ticket[kind]).toBeTruthy();
    const [slot] = await db.query<mysql.RowDataPacket[]>(
      'SELECT pickup_slot_start, pickup_slot_end FROM orders WHERE id = ?', [order.id],
    );
    const opens = slot!.pickup_slot_start.getTime() - config.QR_EARLY_PICKUP_MINUTES * 60000;
    const closes = slot!.pickup_slot_end.getTime() + config.QR_LATE_GRACE_MINUTES * 60000;
    const pickup = app.get(QrCollectionService);
    const owner = shop.owner;
    const input = { [kind]: ticket[kind] };
    const collect = () => pickup.verifyAndCollect(owner, { ...input, foodHandedOverConfirmed: true });
    const clock = jest.spyOn(Date, 'now');
    try {
      for (const time of [opens - 1, closes + 1]) {
        clock.mockReturnValue(time);
        const outside = { response: { code: 'OUTSIDE_PICKUP_WINDOW' } };
        await expect(pickup.inspectQr(owner, input)).rejects.toMatchObject(outside);
        await expect(collect()).rejects.toMatchObject(outside);
      }
      for (const time of [opens, opens + 1, closes - 1, closes]) {
        clock.mockReturnValue(time);
        await expect(pickup.inspectQr(owner, input)).resolves.toMatchObject({ orderId: order.id });
      }
      clock.mockReturnValue(kind === 'qrToken' ? opens : closes);
      await expect(collect()).resolves.toMatchObject({ status: 'COLLECTED', orderId: order.id });
    } finally {
      clock.mockRestore();
    }
  });

  it('limits paid dispatch to 200 requests per IST day across provider instances, including timeouts', async () => {
    const obs = new ObservabilityService();
    const moduleForPaidSms = () => Test.createTestingModule({
      providers: [
        Msg91Provider, { provide: APP_CONFIG, useValue: {
          ...config, SMS_PROVIDER: 'msg91', SMS_AUTH_KEY: 'fixture', SMS_TEMPLATE_ID: 'fixture', SMS_SENDER_ID: 'fixture',
        } },
        { provide: DatabaseService, useValue: { execute: db.execute.bind(db) } },
        { provide: ObservabilityService, useValue: obs },
      ],
    }).compile();
    const one = await moduleForPaidSms();
    const two = await moduleForPaidSms();
    const first = one.get(Msg91Provider);
    const second = two.get(Msg91Provider);
    const accepted = { ok: true, json: async () => ({ type: 'success' }) } as Response;
    const transport = jest.spyOn(global, 'fetch').mockResolvedValue(accepted);
    const beforeMidnight = Date.parse('2030-01-01T18:29:59.999Z');
    const clock = jest.spyOn(Date, 'now').mockReturnValue(beforeMidnight);
    try {
      const number = '+919000000000';
      transport.mockRejectedValueOnce(new Error('simulated timeout'));
      await expect(first.sendOtp(number, '000000')).rejects.toThrow();
      const concurrent = await Promise.allSettled([
        first.sendOtp(number, '000000'), first.sendOtp(number, '000000'),
      ]);
      expect(concurrent.filter(r => r.status === 'fulfilled')).toHaveLength(1);
      expect(transport).toHaveBeenCalledTimes(2);
      const batch = await Promise.allSettled(Array.from({ length: 204 }, (_, index) =>
        (index % 2 ? first : second).sendOtp('+9191' + String(index).padStart(8, '0'), '000000')));
      expect(batch.filter(r => r.status === 'fulfilled')).toHaveLength(198);
      expect(transport).toHaveBeenCalledTimes(200);
      await expect(second.sendOtp(number, '000000')).rejects.toMatchObject({
        response: { code: 'SMS_DAILY_LIMIT' },
      });
      expect(transport).toHaveBeenCalledTimes(200);
      clock.mockReturnValue(beforeMidnight + 1);
      await second.sendOtp(number, '000000');
      expect(transport).toHaveBeenCalledTimes(201);
      expect(obs.renderPrometheus()).toContain('dezzlr_sms_dispatch_total 201');
    } finally {
      clock.mockRestore();
      transport.mockRestore();
      await one.close();
      await two.close();
    }
  });

  it('reports daily SMS thresholds on the admin dashboard and attempts each webhook once', async () => {
    const url = 'https://alerts.example.invalid/sms';
    const settings = {
      ...config, SMS_ALERT_WEBHOOK_URL: url, SMS_AUTH_KEY: 'fixture',
      SMS_TEMPLATE_ID: 'fixture', SMS_SENDER_ID: 'fixture',
    };
    const obs = new ObservabilityService();
    const providers = [new Msg91Provider(settings, db, obs), new Msg91Provider(settings, db, obs)];
    const day = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
    const next = new Date(Date.parse(day) + 86400000).toISOString().slice(0, 10);
    const alerts: unknown[] = [];
    const transport = jest.spyOn(global, 'fetch').mockImplementation(async (target, options) => {
      if (String(target) === url) {
        alerts.push(JSON.parse(String(options?.body)));
        return new Response(null, { status: alerts.length === 1 ? 503 : 204 });
      }
      return Response.json({ type: 'success' });
    });
    const check = async (requests: number, severity: string) => {
      const res = await request(app.getHttpServer()).get(`${prefix}/admin/sms-usage`)
        .set('Authorization', `Bearer ${adminToken}`).expect(200);
      expect(res.body).toEqual({
        requests, severity, limit: 200, istDay: day, resetsAt: next + 'T00:00:00+05:30',
      });
    };
    const batch = (size: number) => Promise.allSettled(Array.from({ length: size }, (_, i) =>
      providers[i % 2]!.sendOtp('+9192' + String(i).padStart(8, '0'), '000000')));
    try {
      await check(0, 'normal');
      await db.execute('INSERT INTO sms_daily_usage (ist_day, requests) VALUES (?, 149)', [day]);
      await check(149, 'normal');
      expect((await batch(1))[0]?.status).toBe('fulfilled');
      await check(150, 'warning');
      expect((await batch(49)).every(r => r.status === 'fulfilled')).toBe(true);
      await check(199, 'warning');
      expect((await batch(6)).filter(r => r.status === 'fulfilled')).toHaveLength(1);
      await check(200, 'critical');
      await check(200, 'critical');
      expect(alerts).toEqual([150, 200].map(requests => ({
        event: 'sms_daily_usage', istDay: day, requests, limit: 200,
        severity: requests === 150 ? 'warning' : 'critical', resetsAt: next + 'T00:00:00+05:30',
      })));
      expect(obs.renderPrometheus()).toContain('dezzlr_sms_alert_failed_total 1');
      expect(obs.renderPrometheus()).toContain('dezzlr_sms_alert_sent_total 1');

      // The new IST day owns a separate pair of thresholds. Cross both concurrently.
      const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.parse(next + 'T00:00:00+05:30'));
      try {
        await db.execute('INSERT INTO sms_daily_usage (ist_day, requests) VALUES (?, 148)', [next]);
        expect((await batch(55)).filter(r => r.status === 'fulfilled')).toHaveLength(52);
        expect(alerts).toHaveLength(4);
        expect(alerts.slice(2)).toEqual(expect.arrayContaining([
          expect.objectContaining({ istDay: next, requests: 150, severity: 'warning' }),
          expect.objectContaining({ istDay: next, requests: 200, severity: 'critical' }),
        ]));
      } finally {
        clock.mockRestore();
      }
    } finally {
      transport.mockRestore();
    }
  });

  it('distinguishes missing Expo tickets, acceptance and receipt outcomes without re-sending', async () => {
    const customer = await registerCustomer('expo-receipts');
    await request(app.getHttpServer()).patch(prefix+'/auth/me').set('Authorization','Bearer '+customer.token)
      .send({notificationsEnabled:true}).expect(200);
    const obs = new ObservabilityService();
    const push = new NotificationsService(db, {
      ...config, NODE_ENV: 'staging', PUSH_DELIVERY_ENABLED: true,
    }, obs);
    const tokens = Array.from({ length: 5 }, (_, index) => ({
      expoPushToken: 'fixture-device-' + index, platform: 'android' as const,
    }));
    for (const token of tokens) await push.registerPushToken(customer.userId, token);
    const transport = jest.spyOn(global, 'fetch');
    const send = {
      userId: customer.userId, type: 'GENERAL', title: 'Fixture', body: 'Message',
      notificationId: crypto.randomUUID(),
    };
    const response = (data: unknown) => ({ ok: true, json: async () => ({ data }) }) as Response;
    try {
      const disabled = new NotificationsService(db, { ...config, PUSH_DELIVERY_ENABLED: false }, obs);
      expect(await disabled.deliverNotificationJob(send)).toMatchObject({ pushAttempted: 0 });
      expect(transport).not.toHaveBeenCalled();
      transport.mockResolvedValueOnce(response([
        { status: 'ok', id: 'ticket-1' }, { status: 'ok', id: 'ticket-2' },
        { status: 'ok', id: 'ticket-3' }, { status: 'ok', id: 'ticket-4' },
      ]));
      expect(await push.deliverNotificationJob(send)).toMatchObject({
        pushAttempted: 5, pushAccepted: 4, pushUnknown: 1, pushRejected: 0,
      });
      const [job] = await db.query<mysql.RowDataPacket[]>(
        `SELECT payload_json, TIMESTAMPDIFF(SECOND, created_at, run_at) AS delay_s
         FROM background_jobs WHERE job_type = 'CHECK_PUSH_RECEIPTS'`,
      );
      expect(job!.delay_s).toBe(900);
      expect(JSON.stringify(job!.payload_json)).not.toContain('fixture-device');
      const sent = JSON.parse(String(transport.mock.calls[0]![1]!.body));
      const previousDevice = sent[2].to;
      await db.execute('UPDATE push_tokens SET last_seen_at = DATE_ADD(last_seen_at, INTERVAL 1 SECOND) WHERE expo_push_token = ?', [previousDevice]);
      transport.mockResolvedValueOnce(response({
        'ticket-1': { status: 'ok' },
        'ticket-2': { status: 'error', details: { error: 'DeviceNotRegistered' } },
        'ticket-3': { status: 'error', details: { error: 'DeviceNotRegistered' } },
      }));
      const receiptCheck = jest.spyOn(app.get(NotificationsService), 'checkPushReceipts')
        .mockImplementation(payload => push.checkPushReceipts(payload));
      try {
        await jobsWorker.executeJob('CHECK_PUSH_RECEIPTS', job!.payload_json);
      } finally {
        receiptCheck.mockRestore();
      }
      expect(transport).toHaveBeenCalledTimes(2);
      expect(String(transport.mock.calls[1]![0])).toContain('/push/getReceipts');
      const disabledTokens = await db.query<mysql.RowDataPacket[]>(
        'SELECT expo_push_token FROM push_tokens WHERE user_id = ? AND is_active = 0', [customer.userId],
      );
      expect(disabledTokens.map(t => t.expo_push_token)).toEqual([sent[1].to]);
      expect(obs.renderPrometheus()).toContain('dezzlr_push_receipts_total{outcome="accepted"} 1');
      expect(obs.renderPrometheus()).toContain('dezzlr_push_receipts_total{outcome="unknown"} 1');
    } finally {
      transport.mockRestore();
    }
  });

  async function shopTeam(tag: string) {
    const owner = await registerVerifiedMerchant(tag);
    const customer = await registerCustomer(tag);
    const email = `${tag}-staff@test.local`;
    const password = crypto.randomBytes(18).toString('hex') + 'Aa1!';
    await request(app.getHttpServer()).post(`${prefix}/merchant/staff`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ email, password, fullName: 'Counter Staff', locationId: owner.locationId, staffRole: 'COUNTER_STAFF' })
      .expect(201);
    const { body: staff } = await request(app.getHttpServer()).post(`${prefix}/auth/login`)
      .send({ email, password }).expect(200);
    return { owner, customer, staff };
  }

  it('resolves the supported actor and merchant context for every controller permission', async () => {
    const actors: Array<{ role: string; token: string; merchantId: string | null; id?: string }> = [
      { role: 'ADMIN', token: adminToken, merchantId: null },
    ];
    for (const tag of ['a-roles', 'b-roles']) {
      const { owner, customer, staff } = await shopTeam(tag);
      actors.push(
        { role: 'CUSTOMER', id: customer.userId, token: customer.token, merchantId: null },
        { role: 'MERCHANT_OWNER', id: owner.owner.id, token: owner.token, merchantId: owner.merchantId },
        { role: 'MERCHANT_STAFF', id: staff.user.id, token: staff.accessToken, merchantId: owner.merchantId },
      );
    }
    expect(new Set(actors.slice(1).map(actor => actor.id))).toHaveProperty('size', 6);
    expect(new Set(actors.map(actor => actor.merchantId).filter(Boolean))).toHaveProperty('size', 2);
    const reflector = app.get(Reflector);
    const guard = app.get(JwtAuthGuard);
    let routes = 0;
    let allowed = 0;
    let pairings = 0;
    for (const module of app.get(ModulesContainer).values()) {
      for (const { metatype: controller } of module.controllers.values()) {
        if (!controller) continue;
        for (const key of Object.getOwnPropertyNames(controller.prototype)) {
          const handler = controller.prototype[key];
          if (typeof handler !== 'function' || !Reflect.hasMetadata(METHOD_METADATA, handler)) continue;
          routes++;
          const targets = [handler, controller];
          if (reflector.getAllAndOverride(PUBLIC_KEY, targets)) {
            expect(await guard.canActivate(new ExecutionContextHost([{}], controller as Type, handler))).toBe(true);
            allowed++;
            pairings++;
            continue;
          }
          const roles = reflector.getAllAndOverride<string[]>(ROLES_KEY, targets);
          const matchedRoles = new Set<string>();
          for (const actor of actors) {
            const { role } = actor;
            if (roles?.length && !roles.includes(role)) continue;
            const req = { headers: { authorization: `Bearer ${actor.token}` }, user: undefined };
            const context = new ExecutionContextHost([req], controller as Type, handler);
            expect(await guard.canActivate(context)).toBe(true);
            expect(req.user).toMatchObject({ role, merchantId: actor.merchantId });
            if (actor.id) expect(req.user).toMatchObject({ id: actor.id });
            matchedRoles.add(role);
            pairings++;
          }
          allowed += matchedRoles.size;
        }
      }
    }
    expect({ routes, allowed }).toEqual({ routes: 132, allowed: 223 });
    expect(pairings).toBe(369); // Two customer actors no longer have the redemption route.
  });

  it('keeps two shop teams and their customer orders independent through pickup', async () => {
    const http = request(app.getHttpServer());
    const createSale = async (tag: string) => {
      const { owner, customer, staff } = await shopTeam(tag);
      const listing = await publishListing(owner.token, owner.locationId);
      const { body: order } = await http.post(`${prefix}/reservations`)
        .set('Authorization', `Bearer ${customer.token}`)
        .send({ locationId: owner.locationId, items: [{ listingId: listing.id, quantity: 1 }] })
        .expect(201);
      const { body: paid } = await http.post(`${prefix}/orders/${order.id}/payment/simulate`)
        .set('Authorization', `Bearer ${customer.token}`).send({ outcome: 'success' }).expect(200);
      return { owner, customer, staff, listing, orderId: order.id, qrToken: paid.qrToken };
    };
    const first = await createSale('east-shop');
    const second = await createSale('west-shop');
    expect(first.orderId).not.toBe(second.orderId);
    const check = async (sale: typeof first, status: string) => {
      const { owner, staff, customer, orderId, listing } = sale;
      const read = async (token: string, route: string) =>
        (await http.get(prefix + route).set('Authorization', `Bearer ${token}`).expect(200)).body;
      expect(await read(customer.token, '/orders/my')).toMatchObject([{ id: orderId, status }]);
      expect(await read(customer.token, '/orders/' + orderId)).toMatchObject({ id: orderId, status });
      for (const token of [owner.token, staff.accessToken]) {
        expect(await read(token, '/merchant/listings')).toMatchObject([{ id: listing.id }]);
        expect(await read(token, '/merchant/orders')).toMatchObject([{ id: orderId, status }]);
        expect(await read(token, '/merchant/orders?locationId=' + owner.locationId))
          .toMatchObject([{ id: orderId, status }]);
      }
    };
    await check(first, 'CONFIRMED');
    await check(second, 'CONFIRMED');
    await http.post(`${prefix}/merchant/qr/collect`)
      .set('Authorization', `Bearer ${first.staff.accessToken}`)
      .send({ qrToken: first.qrToken, foodHandedOverConfirmed: true }).expect(200);
    await check(first, 'COLLECTED');
    await check(second, 'CONFIRMED');
  });
  it.each(['success', 'failure'])('leaves a reassigned job alone after stale worker %s', async outcome => {
    const id = crypto.randomUUID();
    await db.execute(
      `INSERT INTO background_jobs (id, job_type, payload_json, run_at)
       VALUES (?, 'EXPIRE_RESERVATION', '{}', '2001-01-01')`, [id],
    );
    const execute = jest.spyOn(jobsWorker, 'executeJob').mockImplementationOnce(async () => {
      await db.execute(
        `UPDATE background_jobs SET locked_by = 'replacement', attempts = attempts + 1 WHERE id = ?`, [id],
      );
      if (outcome === 'failure') throw new Error('Simulated stale failure');
    });
    try {
      const count = await jobsWorker.runOnce(1);
      expect(await db.query('SELECT status, locked_by, attempts FROM background_jobs WHERE id = ?', [id]))
        .toEqual([{ status: 'PROCESSING', locked_by: 'replacement', attempts: 2 }]);
      expect(count).toBe(0);
    } finally {
      execute.mockRestore();
    }
  });

  it('keeps a single recurring schedule after retry exhaustion', async () => {
    await jobsWorker.ensurePayoutEligibilityJobScheduled();
    await db.execute(
      `UPDATE background_jobs SET max_attempts = 1, run_at = '2000-01-01'
       WHERE dedupe_key = 'payout-eligibility'`,
    );
    const pass = jest.spyOn(payoutsService, 'processPayoutEligibilityPass')
      .mockRejectedValueOnce(new Error('Simulated payout outage'));
    try {
      await jobsWorker.runOnce(1);
      expect(pass).toHaveBeenCalledTimes(1);
      expect(await db.query(
        `SELECT status, dedupe_key FROM background_jobs WHERE job_type = 'PAYOUT_ELIGIBILITY'
         AND status IN ('PENDING', 'DEAD_LETTER') ORDER BY status`,
      )).toEqual([
        { status: 'PENDING', dedupe_key: 'payout-eligibility' },
        { status: 'DEAD_LETTER', dedupe_key: null },
      ]);
    } finally {
      pass.mockRestore();
    }
  });

  it('reconciles a pending duplicate reversal without refunding the sale', async () => {
    const { orderId, amount } = await paidOrder('dupwait');
    const [attempt] = await db.query<mysql.RowDataPacket[]>(
      'SELECT gateway_order_id, gateway_payment_id FROM payment_attempts WHERE order_id = ?', [orderId],
    );
    const extra = 'pay_' + crypto.randomUUID();
    const send = async (event: string, item: string, entity: object) => {
      const payload = { event, payload: { [item]: { entity } } };
      const raw = Buffer.from(JSON.stringify(payload));
      return app.get(PaymentsService).handleRazorpayWebhook(
        raw, hmacSha256Hex(config.RAZORPAY_WEBHOOK_SECRET, raw), crypto.randomUUID(), payload,
      );
    };
    const capture = { id: extra, order_id: attempt!.gateway_order_id, amount, currency: 'INR' };
    const [a, b] = await Promise.all([
      send('payment.captured', 'payment', capture), send('payment.captured', 'payment', capture),
    ]);
    if (!('duplicateRefundId' in a)) throw new Error('Expected a duplicate reversal');
    const ref = a.duplicateRefundId;
    expect(b).toMatchObject({ duplicateRefundId: ref });
    const id = 'rfnd_' + crypto.randomUUID();
    const refund = jest.spyOn(paymentGateway, 'refundPayment').mockResolvedValue({ gatewayRefundId: id, status: 'PENDING' });
    try {
      await expect(jobsWorker.executeJob('AUTO_REFUND', { duplicateRefundId: ref })).rejects.toThrow('still pending');
      const entity = { id, amount, payment_id: extra, notes: { ref } };
      await send('refund.processed', 'refund', { ...entity, payment_id: attempt!.gateway_payment_id });
      expect(await db.query('SELECT status FROM duplicate_payment_refunds WHERE id = ?', [ref])).toEqual([{ status: 'PENDING' }]);
      await send('refund.processed', 'refund', entity);
      await send('refund.failed', 'refund', entity);
      await jobsWorker.executeJob('AUTO_REFUND', { duplicateRefundId: ref });
      expect(refund).toHaveBeenCalledTimes(1);
      expect(await db.query('SELECT status FROM duplicate_payment_refunds WHERE id = ?', [ref])).toEqual([{ status: 'PROCESSED' }]);
      expect(await db.query('SELECT status, refunded_paise FROM orders WHERE id = ?', [orderId]))
        .toEqual([{ status: 'CONFIRMED', refunded_paise: 0 }]);
    } finally {
      refund.mockRestore();
    }
  });

  it('retries an interrupted refund event and ignores unrelated refund amounts', async () => {
    const { orderId, amount } = await paidOrder('whretry');
    const { refundId } = await db.withTransaction(conn =>
      refundsService.requestRefundInTx(conn, { orderId, kind: 'FULL', reason: 'Event retry' }),
    );
    const [attempt] = await db.query<mysql.RowDataPacket[]>(
      'SELECT gateway_payment_id FROM payment_attempts WHERE order_id = ?', [orderId],
    );
    const entity = { id: 'rfnd_' + crypto.randomUUID(), amount, payment_id: attempt!.gateway_payment_id, notes: { ref: refundId } };
    const deliver = (id: string, changes = {}) => {
      const payload = { event: 'refund.processed', payload: { refund: { entity: { ...entity, ...changes } } } };
      const raw = Buffer.from(JSON.stringify(payload));
      return app.get(PaymentsService).handleRazorpayWebhook(raw, hmacSha256Hex(config.RAZORPAY_WEBHOOK_SECRET, raw), id, payload);
    };
    const eventId = crypto.randomUUID();
    const mark = jest.spyOn(refundsService, 'markRefundProcessedInTx').mockRejectedValueOnce(new Error('Interrupted'));
    try {
      await expect(deliver(eventId)).rejects.toThrow('Interrupted');
    } finally {
      mark.mockRestore();
    }
    expect(await db.query(
      "SELECT id FROM payment_webhook_events WHERE provider_event_id = ? AND processing_status = 'PROCESSED'", [eventId],
    )).toHaveLength(0);
    for (const changes of [{ amount: amount - 1 }, { payment_id: 'pay_different' }, { notes: {} }]) {
      await deliver(crypto.randomUUID(), changes);
      expect(await db.query('SELECT refunded_paise FROM orders WHERE id = ?', [orderId])).toEqual([{ refunded_paise: 0 }]);
    }
    await expect(deliver(eventId)).resolves.toMatchObject({ status: 'REFUNDED' });
    await expect(deliver(eventId)).resolves.toMatchObject({ deduplicated: true });
    expect(await db.query('SELECT refunded_paise FROM orders WHERE id = ?', [orderId])).toEqual([{ refunded_paise: amount }]);
  });

  async function authorizedAttempt(tag: string, lastUnit = false) {
    const shop = await registerVerifiedMerchant(tag);
    const listing = await publishListing(shop.token, shop.locationId, lastUnit ? { totalQty: 1, maxPerOrder: 1 } : {});
    const customer = await registerCustomer(tag);
    const auth = `Bearer ${customer.token}`;
    const { body: order } = await request(app.getHttpServer()).post(`${prefix}/reservations`)
      .set('Authorization', auth).send({ locationId: shop.locationId, items: [{ listingId: listing.id, quantity: 1 }] }).expect(201);
    const { body: attempt } = await request(app.getHttpServer()).post(`${prefix}/orders/${order.id}/payment/initiate`)
      .set('Authorization', auth).send({}).expect(201);
    return { order, attempt, auth, listing, locationId: shop.locationId, owner: `Bearer ${shop.token}` };
  }

  it('replaces a colliding simulated gateway order ID without another createOrder call', async () => {
    const first = await authorizedAttempt('gateway-first');
    const create = jest.spyOn(paymentGateway, 'createOrder').mockResolvedValueOnce({
      provider: 'SIMULATED_RAZORPAY', gatewayOrderId: first.attempt.gatewayOrderId,
    });
    try {
      const second = await authorizedAttempt('gateway-second');
      expect(second.attempt.gatewayOrderId).not.toBe(first.attempt.gatewayOrderId);
      expect(create).toHaveBeenCalledTimes(1);
    } finally {
      create.mockRestore();
    }
  });

  it('handles a pickup code collision between lookup and confirmation without another capture', async () => {
    const prior = await paidOrder('pickup-first');
    const [row] = await db.query<mysql.RowDataPacket[]>('SELECT pickup_code FROM orders WHERE id=?', [prior.orderId]);
    const { order, attempt } = await authorizedAttempt('pickup-race', true);
    const service = app.get(PaymentsService);
    const code = jest.spyOn(service as unknown as { generateUniquePickupCodeInTx(): Promise<string> },
      'generateUniquePickupCodeInTx').mockResolvedValueOnce(row!.pickup_code);
    const capture = jest.spyOn(paymentGateway, 'capturePayment');
    try {
      await service.settleGatewayPayment({
        gatewayOrderId: attempt.gatewayOrderId, gatewayPaymentId: 'pay_' + crypto.randomUUID(),
        alreadyCaptured: false, capturedAmountPaise: attempt.amountPaise, capturedCurrency: 'INR',
        actorType: 'SYSTEM', actorId: null, rawPayload: {},
      });
      expect(capture).toHaveBeenCalledTimes(1);
      const rows = await db.query<mysql.RowDataPacket[]>('SELECT status,pickup_code FROM orders WHERE id=?', [order.id]);
      expect(rows[0]!.status).toBe('CONFIRMED');
      expect(rows[0]!.pickup_code).not.toBe(row!.pickup_code);
      expect(await db.query("SELECT id FROM order_events WHERE order_id=? AND to_status='CONFIRMED'", [order.id])).toHaveLength(1);
    } finally {
      code.mockRestore();
      capture.mockRestore();
    }
  });

  it.each([1, 3])('recovers from %i receipt number collision(s) without repeating settlement', async (collisions) => {
    const existing = await paidOrder('prior' + collisions);
    const [prior] = await db.query<mysql.RowDataPacket[]>(
      'SELECT dezzlr_receipt_number FROM orders WHERE id = ?', [existing.orderId],
    );
    const suffix = Buffer.from(prior!.dezzlr_receipt_number.split('-').pop(), 'hex');
    const { order, attempt, auth, owner } = await authorizedAttempt('collision' + collisions, true);
    const entity = { id: 'pay_' + crypto.randomUUID(), order_id: attempt.gatewayOrderId, amount: attempt.amountPaise, currency: 'INR' };
    const eventId = 'evt_' + crypto.randomUUID();
    const raw = JSON.stringify({ id: eventId, event: 'payment.captured', payload: { payment: { entity } } });
    const deliver = () => request(app.getHttpServer()).post(`${prefix}/payments/webhooks/razorpay`)
      .set('Content-Type', 'application/json')
      .set('X-Razorpay-Event-Id', eventId)
      .set('X-Razorpay-Signature', hmacSha256Hex(config.RAZORPAY_WEBHOOK_SECRET, raw)).send(raw);
    const state = () => db.query<mysql.RowDataPacket[]>(
      `SELECT o.status, o.reservation_fee_payment_status fee, o.settlement_outcome outcome,
              o.dezzlr_receipt_number receipt, o.amount_charged_paise charged, o.platform_fee_paise platform,
              o.refunded_paise refunded, p.status attempt, p.settled, p.gateway_payment_id payment,
              p.amount_paise amount, w.provider_event_id eventId, w.gateway_payment_id reported, w.signature_valid valid,
              w.processing_status event, w.claim_id claim, m.amount_paise payable, m.status payableStatus,
              l.available_qty available, l.reserved_qty reserved, l.collected_qty collected,
              (SELECT COUNT(*) FROM order_events WHERE order_id=o.id AND to_status='CONFIRMED') confirmations
       FROM orders o JOIN payment_attempts p ON p.order_id=o.id
       JOIN payment_webhook_events w ON w.gateway_order_id=p.gateway_order_id
       JOIN order_items i ON i.order_id=o.id JOIN food_listings l ON l.id=i.listing_id
       LEFT JOIN merchant_payables m ON m.order_id=o.id WHERE o.id=?`, [order.id],
    );
    const held = {
      status: 'PAYMENT_PENDING', fee: 'PENDING', outcome: null, receipt: null, charged: 15800, platform: 800,
      refunded: 0, attempt: 'CREATED', settled: null, payment: null, event: 'RETRYABLE', claim: null,
      amount: 15800, eventId, reported: entity.id, valid: 1,
      payable: null, payableStatus: null, available: 0, reserved: 1, collected: 0, confirmations: 0,
    };
    const capture = jest.spyOn(paymentGateway, 'capturePayment');
    const randomBytes = crypto.randomBytes;
    let draws = 0;
    try {
      // Force a real MySQL unique-index violation, leaving QR randomness alone.
      const random = jest.spyOn(crypto, 'randomBytes').mockImplementation((size) =>
        size === suffix.length && ++draws <= collisions ? suffix : randomBytes(size));
      let response;
      try {
        response = await deliver();
      } finally {
        random.mockRestore();
      }
      if (collisions === 3) {
        expect(response.status).toBe(500);
        expect(await state()).toEqual([held]);
        response = await deliver();
      }
      expect(response.status).toBe(200);
      expect(draws).toBe(collisions === 3 ? 3 : 2);
      const receipt = response.body.dezzlrReceiptNumber;
      expect(receipt).toMatch(/^DZ-FEE-/);
      expect(receipt).not.toBe(prior!.dezzlr_receipt_number);
      const confirmed = { ...held, status: 'CONFIRMED', fee: 'PAID', receipt, attempt: 'CAPTURED',
        settled: 1, payment: entity.id, event: 'PROCESSED', confirmations: 1 };
      const checkReplay = async (expected: Record<string, unknown>) => {
        expect(await state()).toEqual([expected]);
        expect((await deliver().expect(200)).body.deduplicated).toBe(true);
        expect(await app.get(PaymentsService).reconcileOrderPayment(order.id))
          .toEqual({ action: 'CHECKED_' + expected.status });
        expect(await state()).toEqual([expected]);
      };
      await checkReplay(confirmed);
      const { body } = await request(app.getHttpServer()).get(`${prefix}/orders/${order.id}`)
        .set('Authorization', auth).expect(200);
      const collect = () => request(app.getHttpServer()).post(`${prefix}/merchant/qr/collect`)
        .set('Authorization', owner).send({ qrToken: body.qrToken, foodHandedOverConfirmed: true });
      await collect().expect(200);
      await collect().expect(409);
      await checkReplay({ ...confirmed, status: 'COLLECTED', outcome: 'COLLECTED', reserved: 0,
        collected: 1, payable: 15000, payableStatus: 'PENDING_HOLD' });
      expect(capture).not.toHaveBeenCalled();
      for (const table of ['refunds', 'duplicate_payment_refunds']) {
        expect(await db.query(`SELECT id FROM ${table} WHERE order_id=?`, [order.id])).toEqual([]);
      }
    } finally {
      capture.mockRestore();
    }
  });

  it('gives the last unit to exactly one of eight independent customers', async () => {
    const shop = await registerVerifiedMerchant('lastunit');
    const listing = await publishListing(shop.token, shop.locationId, { totalQty: 1, maxPerOrder: 1 });
    const buyers = await Promise.all(Array.from({ length: 8 }, (_, i) => registerCustomer('last' + i)));
    const results = await Promise.all(buyers.map(buyer => request(app.getHttpServer())
      .post(`${prefix}/reservations`).set('Authorization', `Bearer ${buyer.token}`)
      .send({ locationId: shop.locationId, items: [{ listingId: listing.id, quantity: 1 }] })));
    expect(results.map(r => r.status).sort()).toEqual([201, ...Array(7).fill(409)]);
    expect(await db.query('SELECT order_id FROM order_items WHERE listing_id = ?', [listing.id]))
      .toEqual([{ order_id: results.find(r => r.status === 201)!.body.id }]);
    expect(await db.query('SELECT available_qty, reserved_qty FROM food_listings WHERE id = ?', [listing.id]))
      .toEqual([{ available_qty: 0, reserved_qty: 1 }]);
  });

  it.each([false, true])('expires during capture with competing reservation = %s', async taken => {
    const { order, attempt, listing, locationId } = await authorizedAttempt(taken ? 'racegone' : 'racefree', true);
    const rival = await registerCustomer(taken ? 'rivalone' : 'rivaltwo');
    const payment = 'pay_' + crypto.randomUUID();
    // Pause at the external boundary, after preflight has committed but before settlement.
    const capture = jest.spyOn(paymentGateway, 'capturePayment').mockImplementationOnce(async () => {
      await db.execute('UPDATE orders SET reservation_expires_at = NOW(3) - INTERVAL 1 SECOND WHERE id = ?', [order.id]);
      await expect(app.get(ReservationsService).expireOrderIfPastDeadline(order.id)).resolves.toBe(true);
      if (taken) {
        await request(app.getHttpServer()).post(`${prefix}/reservations`)
          .set('Authorization', `Bearer ${rival.token}`)
          .send({ locationId, items: [{ listingId: listing.id, quantity: 1 }] }).expect(201);
      }
      return { id: payment, orderId: attempt.gatewayOrderId, status: 'captured',
        captured: true, amountPaise: attempt.amountPaise, currency: 'INR' };
    });
    try {
      const result = await app.get(PaymentsService).settleGatewayPayment({
        gatewayOrderId: attempt.gatewayOrderId, gatewayPaymentId: payment,
        capturedAmountPaise: attempt.amountPaise, capturedCurrency: 'INR', alreadyCaptured: false,
        actorType: 'WEBHOOK', actorId: null, rawPayload: {},
      });
      expect(capture).toHaveBeenCalledTimes(1);
      if (taken) {
        expect(result.status).toBe('REFUND_REQUIRED');
        await refundsService.processRefund(String('refundId' in result && result.refundId));
      }
      expect(await db.query('SELECT status, refunded_paise, pickup_code FROM orders WHERE id = ?', [order.id]))
        .toEqual([{ status: taken ? 'REFUNDED' : 'CONFIRMED', refunded_paise: taken ? attempt.amountPaise : 0,
          pickup_code: taken ? null : expect.any(String) }]);
      expect(await db.query('SELECT available_qty, reserved_qty FROM food_listings WHERE id = ?', [listing.id]))
        .toEqual([{ available_qty: 0, reserved_qty: 1 }]);
    } finally {
      capture.mockRestore();
    }
  });

  it('retries capture after a transient error and never confirms an unverified capture response', async () => {
    const { order, attempt } = await authorizedAttempt('capretry');
    const entity = { id: 'pay_' + crypto.randomUUID(), order_id: attempt.gatewayOrderId, amount: attempt.amountPaise, currency: 'INR' };
    const payload = { event: 'payment.authorized', payload: { payment: { entity } } };
    const eventId = crypto.randomUUID();
    const raw = Buffer.from(JSON.stringify(payload));
    const send = () => app.get(PaymentsService).handleRazorpayWebhook(
      raw, hmacSha256Hex(config.RAZORPAY_WEBHOOK_SECRET, raw), eventId, payload,
    );
    const valid = { id: entity.id, orderId: entity.order_id, amountPaise: entity.amount, currency: 'INR', captured: true, status: 'captured' };
    const capture = jest.spyOn(paymentGateway, 'capturePayment')
      .mockRejectedValueOnce(new Error('Transient error'))
      .mockResolvedValueOnce({ ...valid, captured: false })
      .mockResolvedValueOnce({ ...valid, amountPaise: entity.amount + 1 })
      .mockResolvedValueOnce(valid);
    try {
      await expect(send()).rejects.toThrow('Transient error');
      for (let i = 0; i < 2; i++) {
        await expect(send()).rejects.toMatchObject({ response: { code: 'CAPTURE_NOT_VERIFIED' } });
        expect(await db.query('SELECT status FROM orders WHERE id = ?', [order.id])).toEqual([{ status: 'PAYMENT_PENDING' }]);
      }
      // A recent claim is not proof that the capture completed.
      await db.execute(
        `UPDATE payment_webhook_events SET processing_status = 'PROCESSING', claim_id = UUID(),
         processed_at = NOW(3) WHERE provider_event_id = ?`, [eventId],
      );
      await expect(send()).rejects.toMatchObject({ response: { code: 'WEBHOOK_IN_PROGRESS' } });
      await db.execute(
        `UPDATE payment_webhook_events SET processed_at = DATE_SUB(NOW(3), INTERVAL 5 MINUTE)
         WHERE provider_event_id = ?`, [eventId],
      );
      await expect(send()).resolves.toMatchObject({ status: 'CONFIRMED' });
      await expect(send()).resolves.toMatchObject({ deduplicated: true });
      expect(capture).toHaveBeenCalledTimes(4);
    } finally {
      capture.mockRestore();
    }
  });

  it('rejects last-minute reservations and clamps a valid hold to the pickup payment deadline', async () => {
    const shop = await registerVerifiedMerchant('bookedge');
    const listing = await publishListing(shop.token, shop.locationId);
    const customer = await registerCustomer('bookedge');
    const auth = 'Bearer ' + customer.token;
    const reserve = () => request(app.getHttpServer()).post(prefix + '/reservations')
      .set('Authorization', auth).send({locationId: shop.locationId, items: [{listingId: listing.id, quantity: 1}]});
    await db.execute('UPDATE food_listings SET pickup_start=NOW(3)-INTERVAL 10 MINUTE, pickup_end=NOW(3)+INTERVAL 10 MINUTE WHERE id=?', [listing.id]);
    expect((await reserve().expect(409)).body.code).toBe('BOOKING_CLOSED');
    await db.execute('UPDATE food_listings SET pickup_end=NOW(3)+INTERVAL 11 MINUTE WHERE id=?', [listing.id]);
    const { body: order } = await reserve().expect(201);
    expect(Date.parse(order.reservationExpiresAt)).toBeLessThanOrEqual(Date.parse(order.pickupSlotEnd) - 300_000);
    await db.execute('UPDATE orders SET pickup_slot_end=NOW(3)+INTERVAL 5 MINUTE WHERE id=?', [order.id]);
    await request(app.getHttpServer()).post(prefix + '/orders/' + order.id + '/payment/initiate')
      .set('Authorization', auth).send({}).expect(409);
    expect(await db.query('SELECT id FROM payment_attempts WHERE order_id=?', [order.id])).toHaveLength(0);
  });

  it('declines a near-close authorization and refunds a subsequent capture exactly once', async () => {
    const { order, attempt, auth } = await authorizedAttempt('paymentedge');
    await db.execute('UPDATE orders SET pickup_slot_end = NOW(3) + INTERVAL 4 MINUTE WHERE id = ?', [order.id]);
    const settle = app.get(PaymentsService);
    const payment = {
      gatewayOrderId: attempt.gatewayOrderId, gatewayPaymentId: 'pay_' + crypto.randomUUID(),
      capturedAmountPaise: attempt.amountPaise, capturedCurrency: 'INR',
      actorType: 'WEBHOOK' as const, actorId: null, rawPayload: {},
    };
    const capture = jest.spyOn(paymentGateway, 'capturePayment');
    try {
      for (let n = 0; n < 2; n++) {
        await expect(settle.settleGatewayPayment({ ...payment, alreadyCaptured: false }))
          .resolves.toMatchObject({ uncapturedAutoRelease: true });
      }
      expect(capture).not.toHaveBeenCalled();
      const detail = () => request(app.getHttpServer()).get(prefix + '/orders/' + order.id).set('Authorization', auth).expect(200);
      expect((await detail()).body).toMatchObject({ status: 'EXPIRED', authorizationNotCaptured: true, qrToken: null });
      for (const alreadyCaptured of [true, true, false]) {
        await settle.settleGatewayPayment({ ...payment, alreadyCaptured });
      }
      const refunds = await db.query<mysql.RowDataPacket[]>('SELECT id FROM refunds WHERE order_id=?', [order.id]);
      expect(refunds).toHaveLength(1);
      expect((await detail()).body).toMatchObject({ status: 'REFUND_REQUIRED', authorizationNotCaptured: false, qrToken: null });
      await refundsService.processRefund(String(refunds[0]!.id));
      await settle.settleGatewayPayment({ ...payment, alreadyCaptured: true });
      expect((await detail()).body).toMatchObject({ status: 'REFUNDED', refundedPaise: attempt.amountPaise, qrToken: null });
      expect(await db.query('SELECT id FROM refunds WHERE order_id=?', [order.id])).toHaveLength(1);
    } finally {
      capture.mockRestore();
    }
  });

  it('can capture a simulated authorization before a local payment ID is stored', async () => {
    const { attempt } = await authorizedAttempt('simauth');
    await expect(app.get(PaymentsService).settleGatewayPayment({
      gatewayOrderId: attempt.gatewayOrderId, gatewayPaymentId: 'pay_' + crypto.randomUUID(),
      capturedAmountPaise: attempt.amountPaise, capturedCurrency: 'INR', alreadyCaptured: false,
      actorType: 'WEBHOOK', actorId: null, rawPayload: {},
    })).resolves.toMatchObject({ status: 'CONFIRMED' });
  });

  it.each(['slot', 'stock', 'buffer'])('rechecks %s after gateway capture before confirming recovered stock', async cause => {
    const { order, attempt, listing } = await authorizedAttempt('settlement-' + cause);
    await db.withTransaction(conn => app.get(ReservationsService)
      .releaseReservationInTx(conn, order.id, 'EXPIRED', 'SYSTEM', null, 'Hold expired'));
    const payment = 'pay_' + crypto.randomUUID();
    const capture = jest.spyOn(paymentGateway, 'capturePayment').mockImplementationOnce(async () => {
      if (cause === 'buffer') {
        await db.execute('UPDATE orders SET pickup_slot_end=NOW(3)+INTERVAL 4 MINUTE WHERE id=?', [order.id]);
      } else if (cause === 'slot') {
        await db.execute('UPDATE orders SET pickup_slot_end = NOW(3) WHERE id = ?', [order.id]);
      } else {
        await db.execute("UPDATE food_listings SET status = 'MODERATED_BLOCKED' WHERE id = ?", [listing.id]);
      }
      return { id: payment, orderId: attempt.gatewayOrderId, status: 'captured',
        captured: true, amountPaise: attempt.amountPaise, currency: 'INR' };
    });
    try {
      const result = await app.get(PaymentsService).settleGatewayPayment({
        gatewayOrderId: attempt.gatewayOrderId, gatewayPaymentId: payment,
        capturedAmountPaise: attempt.amountPaise, capturedCurrency: 'INR', alreadyCaptured: false,
        actorType: 'WEBHOOK', actorId: null, rawPayload: {},
      });
      expect(capture).toHaveBeenCalledTimes(1);
      expect(result).toMatchObject({ status: 'REFUND_REQUIRED' });
      await refundsService.processRefund(String('refundId' in result && result.refundId));
      expect(await db.query('SELECT status, refunded_paise, pickup_code FROM orders WHERE id = ?', [order.id]))
        .toEqual([{ status: 'REFUNDED', refunded_paise: attempt.amountPaise, pickup_code: null }]);
      expect(await db.query('SELECT reserved_qty, available_qty FROM food_listings WHERE id = ?', [listing.id]))
        .toEqual([{ reserved_qty: 0, available_qty: cause === 'stock' ? 4 : 5 }]);
    } finally {
      capture.mockRestore();
    }
  });

  it.each([true, false])('does not recover after the booked slot ends (expiry swept %s)', async (swept) => {
    const { order, attempt, listing } = await authorizedAttempt(swept ? 'swept' : 'unswept');
    await db.execute('UPDATE orders SET pickup_slot_end = NOW(3), reservation_expires_at = NOW(3) WHERE id = ?', [order.id]);
    if (swept) await db.withTransaction(conn => app.get(ReservationsService)
      .releaseReservationInTx(conn, order.id, 'EXPIRED', 'SYSTEM', null, 'Expired'));
    const result = await app.get(PaymentsService).settleGatewayPayment({
      gatewayOrderId: attempt.gatewayOrderId, gatewayPaymentId: 'pay_' + crypto.randomUUID(),
      capturedAmountPaise: attempt.amountPaise, capturedCurrency: 'INR', alreadyCaptured: true,
      actorType: 'WEBHOOK', actorId: null, rawPayload: {},
    });
    expect(result).toMatchObject({ status: 'REFUND_REQUIRED' });
    await refundsService.processRefund(String('refundId' in result && result.refundId));
    expect(await db.query('SELECT status, refunded_paise FROM orders WHERE id = ?', [order.id]))
      .toEqual([{ status: 'REFUNDED', refunded_paise: attempt.amountPaise }]);
    expect(await db.query('SELECT available_qty, reserved_qty FROM food_listings WHERE id = ?', [listing.id]))
      .toEqual([{ available_qty: 5, reserved_qty: 0 }]);
  });

  it('releases an unpaid hold exactly once and refunds a later capture without restoring it', async () => {
    const { order, attempt, auth, listing } = await authorizedAttempt('release');
    const release = () => request(app.getHttpServer()).post(`${prefix}/orders/${order.id}/cancel`).set('Authorization', auth);
    await release().expect(201);
    await release().expect(409);
    const result = await app.get(PaymentsService).settleGatewayPayment({
      gatewayOrderId: attempt.gatewayOrderId, gatewayPaymentId: 'pay_' + crypto.randomUUID(),
      capturedAmountPaise: attempt.amountPaise, capturedCurrency: 'INR', alreadyCaptured: true,
      actorType: 'WEBHOOK', actorId: null, rawPayload: {},
    });
    expect(result).toMatchObject({ status: 'REFUND_REQUIRED' });
    await refundsService.processRefund(String('refundId' in result && result.refundId));
    expect(await db.query('SELECT status, refunded_paise FROM orders WHERE id = ?', [order.id]))
      .toEqual([{ status: 'REFUNDED', refunded_paise: attempt.amountPaise }]);
    expect(await db.query('SELECT available_qty, reserved_qty FROM food_listings WHERE id = ?', [listing.id]))
      .toEqual([{ available_qty: 5, reserved_qty: 0 }]);
  });

  it('uses calendar-valid IST finance ranges and rejects ambiguous timestamps', async () => {
    const range = (from: string, to = from) => request(app.getHttpServer())
      .get(`${prefix}/admin/finance/summary`).query({ from, to }).set('Authorization', `Bearer ${adminToken}`);
    expect((await range('2028-02-29').expect(200)).body).toMatchObject({
      from: '2028-02-28T18:30:00.000Z', to: '2028-02-29T18:29:59.999Z',
    });
    await range('2027-02-29').expect(400);
    await range('2026-12-17T12:00:00').expect(400);
    await range('2026-12-17T12:00:00+05:30').expect(200);
    await range('2026-12-17', '2026-12-16').expect(400);
  });

  it('recovers all reported captures after a lost delivery and a failure event', async () => {
    const { order, attempt } = await authorizedAttempt('sweepall');
    await db.execute("UPDATE payment_attempts SET status='FAILED', created_at=NOW(3)-INTERVAL 6 MINUTE WHERE order_id=?", [order.id]);
    const base = { orderId: attempt.gatewayOrderId, amountPaise: attempt.amountPaise, currency: 'INR', captured: true, status: 'captured' };
    const captures = ['pay_sweep_a', 'pay_sweep_b'];
    const lookup = jest.spyOn(paymentGateway, 'fetchOrderPayments').mockImplementation(async id =>
      id === attempt.gatewayOrderId ? captures.map(id => ({ ...base, id })) : []);
    try {
      await app.get(PaymentsService).reconcileStaleGatewayAttempts();
      expect(await db.query('SELECT status FROM orders WHERE id=?', [order.id])).toEqual([{ status: 'CONFIRMED' }]);
      await jobsWorker.executeJob('RECONCILE_PAYMENT', { orderId: order.id });
      expect(await db.query('SELECT amount_paise FROM duplicate_payment_refunds WHERE order_id=?', [order.id]))
        .toEqual([{ amount_paise: attempt.amountPaise }]);
      captures.push('pay_sweep_c');
      await app.get(PaymentsService).reconcileStaleGatewayAttempts();
      const extras = await db.query<mysql.RowDataPacket[]>('SELECT id FROM duplicate_payment_refunds WHERE order_id=?', [order.id]);
      expect(extras).toHaveLength(2);
      for (const extra of extras) {
        await jobsWorker.executeJob('AUTO_REFUND', { duplicateRefundId: extra.id });
      }
      await jobsWorker.executeJob('RECONCILE_PAYMENT', { orderId: order.id });
      expect(await db.query('SELECT status, refunded_paise FROM orders WHERE id=?', [order.id]))
        .toEqual([{ status: 'CONFIRMED', refunded_paise: 0 }]);
      expect(await db.query('SELECT status FROM duplicate_payment_refunds WHERE order_id=?', [order.id]))
        .toEqual([{ status: 'PROCESSED' }, { status: 'PROCESSED' }]);
    } finally { lookup.mockRestore(); }
  });

  it('stores one inbox reminder across retries and suppresses overdue reminders', async () => {
    const { orderId } = await paidOrder('reminder');
    const [row] = await db.query<mysql.RowDataPacket[]>('SELECT customer_id FROM orders WHERE id=?', [orderId]);
    const run = () => jobsWorker.executeJob('PICKUP_REMINDER', { orderId, userId: row!.customer_id });
    await Promise.all([run(), run()]);
    const pushes = await db.query<mysql.RowDataPacket[]>(
      'SELECT payload_json FROM background_jobs WHERE dedupe_key=?', ['notify:pickup:' + orderId],
    );
    expect(pushes).toHaveLength(1);
    const deliver = jest.spyOn(app.get(NotificationsService), 'deliverNotificationJob');
    try {
      await jobsWorker.executeJob('NOTIFY_USER', pushes[0]!.payload_json);
      expect(deliver).toHaveBeenCalledTimes(1);
      await db.execute('UPDATE orders SET pickup_slot_end = NOW(3) WHERE id=?', [orderId]);
      await jobsWorker.executeJob('NOTIFY_USER', pushes[0]!.payload_json);
      expect(deliver).toHaveBeenCalledTimes(1);
    } finally { deliver.mockRestore(); }
    await db.execute("UPDATE notifications SET created_at=NOW(3)-INTERVAL 5 MINUTE WHERE user_id=? AND type='PICKUP_REMINDER'", [row!.customer_id]);
    await run();
    expect(await db.query("SELECT id FROM notifications WHERE user_id=? AND type='PICKUP_REMINDER'", [row!.customer_id])).toHaveLength(1);
  });
  describe('Phase 9', () => {
    const http = () => request(app.getHttpServer());
    const admin = () => 'Bearer ' + adminToken;
    async function fixture(tag: string) {
      const { owner, customer, staff } = await shopTeam(tag);
      const listing = await publishListing(owner.token, owner.locationId, { totalQty: 12 });
      const merchant = 'Bearer ' + owner.token;
      const auth = 'Bearer ' + customer.token;
      const hold = (token = auth, id = listing.id) => http().post(prefix+'/reservations')
        .set('Authorization',token).send({ locationId: owner.locationId, items: [{ listingId:id, quantity:1 }] });
      async function pay(id = listing.id) {
        const {body: order} = await hold(auth,id).expect(201);
        const {body: ticket} = await http().post(prefix+'/orders/'+order.id+'/payment/simulate')
          .set('Authorization',auth).send({outcome:'success'}).expect(200);
        return {...ticket, id:order.id, total:order.totalPayablePaise};
      }
      const qr = (action:string, credential:object, token=merchant) => http().post(prefix+'/merchant/qr/'+action)
        .set('Authorization',token).send({...credential,foodHandedOverConfirmed:true});
      const block = () => http().post(prefix+'/admin/listings/'+listing.id+'/moderate')
        .set('Authorization',admin()).send({action:'BLOCK',reason:'Safety stop'});
      return {owner, customer, staff, listing, merchant, auth, hold, pay, qr, block};
    }

    it('recalls sibling tickets and unpaid holds, preserving unrelated sales and refund identity', async () => {
      const f = await fixture('recall');
      const other = await publishListing(f.owner.token,f.owner.locationId,{title:'Different fresh roll'});
      const untouched = await f.pay(other.id);
      const a = await f.pay(), b = await f.pay();
      const {body: unpaid} = await f.hold().expect(201);
      await http().post(prefix+'/merchant/orders/'+a.id+'/cancel').set('Authorization',f.merchant)
        .send({unsafeFood:true,reason:'Unsafe tray'}).expect(201);
      for (const key of ['qrToken','pickupCode']) {
        await f.qr('inspect',{[key]:b[key]}).expect(409);
        await f.qr('collect',{[key]:b[key]}).expect(409);
      }
      await Promise.all([f.block().expect(201),f.block().expect(201)]);
      for (const ticket of [a,b]) {
        const rows = await db.query<any[]>('SELECT id,amount_paise FROM refunds WHERE order_id=?',[ticket.id]);
        expect(rows).toEqual([{id:expect.any(String),amount_paise:ticket.total}]);
        await refundsService.processRefund(rows[0].id);
        await refundsService.processRefund(rows[0].id);
        expect(await db.query('SELECT status,refunded_paise FROM orders WHERE id=?',[ticket.id]))
          .toEqual([{status:'REFUNDED',refunded_paise:ticket.total}]);
      }
      expect(await db.query('SELECT status FROM orders WHERE id=?',[unpaid.id])).toEqual([{status:'FOOD_SAFETY_BLOCKED'}]);
      expect(await db.query('SELECT reserved_qty FROM food_listings WHERE id=?',[f.listing.id])).toEqual([{reserved_qty:0}]);
      await f.qr('collect',{pickupCode:untouched.pickupCode}).expect(200);
    });

    it.each(['qrToken','pickupCode'])('serializes real MySQL safety stop and simultaneous %s handover', async key => {
      const f = await fixture('race9'+key.toLowerCase());
      const sale = await f.pay();
      const sibling = await f.pay();
      const [stop,scan] = await Promise.all([f.block(), f.qr('collect',{[key]:sale[key]})]);
      expect(stop.status).toBe(201);
      expect([200,409]).toContain(scan.status);
      for (const ticket of [sale,sibling]) {
        const won = ticket === sale && scan.status === 200;
        const [state] = await db.query<any[]>(`SELECT status,
          (SELECT COUNT(*) FROM refunds WHERE order_id=o.id) refunds,
          (SELECT COUNT(*) FROM merchant_payables WHERE order_id=o.id) payables
          FROM orders o WHERE id=?`, [ticket.id]);
        expect(state).toEqual(won ? {status:'COLLECTED',refunds:0,payables:1}
          : {status:'REFUND_REQUIRED',refunds:1,payables:0});
        await f.qr('verify',{[key]:ticket[key]}).expect(409);
      }
    });

    it('refunds a capture after a recall once and completes a pending partial to the last paise',async()=>{
      const f=await fixture('late9');
      const sale=await f.pay();
      const partial=await db.withTransaction(conn=>refundsService.requestRefundInTx(conn,
        {orderId:sale.id,kind:'FOOD_ONLY',reason:'Partial preceding recall'}));
      const {body:hold}=await f.hold().expect(201);
      const {body:attempt}=await http().post(prefix+'/orders/'+hold.id+'/payment/initiate')
        .set('Authorization',f.auth).send({}).expect(201);
      await f.block().expect(201);
      const payment={event:'payment.captured',payload:{payment:{entity:{id:'pay_late9',order_id:attempt.gatewayOrderId,
        amount:attempt.amountPaise,currency:'INR'}}}};
      const raw=JSON.stringify(payment);
      for(const event of ['evt_late9','evt_late9','evt_repeat9']) await http().post(prefix+'/payments/webhooks/razorpay')
        .set('Content-Type','application/json').set('X-Razorpay-Event-Id',event)
        .set('X-Razorpay-Signature',hmacSha256Hex(config.RAZORPAY_WEBHOOK_SECRET,raw)).send(raw).expect(200);
      await refundsService.processRefund(partial.refundId);
      for(const ticket of [hold,sale]) {
        const rows=await db.query<any[]>("SELECT id FROM refunds WHERE order_id=? AND kind='FULL'",[ticket.id]);
        expect(rows).toHaveLength(1);
        await refundsService.processRefund(rows[0].id);
        expect(await db.query('SELECT status,refunded_paise FROM orders WHERE id=?',[ticket.id]))
          .toEqual([{status:'REFUNDED',refunded_paise:attempt.amountPaise}]);
      }
    });

    it('recalls a mixed basket by incident, returns only safe stock and protects the unrelated listing',async()=>{
      const f=await fixture('basket9');
      const other=await publishListing(f.owner.token,f.owner.locationId,{title:'Other loaf'});
      const {body:order}=await http().post(prefix+'/reservations').set('Authorization',f.auth)
        .send({locationId:f.owner.locationId,items:[f.listing,other].map(l=>({listingId:l.id,quantity:1}))}).expect(201);
      await http().post(prefix+'/orders/'+order.id+'/payment/simulate').set('Authorization',f.auth)
        .send({outcome:'success'}).expect(200);
      await http().post(prefix+'/merchant/orders/'+order.id+'/cancel').set('Authorization',f.merchant)
        .send({unsafeFood:true,reason:'Ambiguous item'}).expect(400);
      const {body:incident}=await http().post(prefix+'/incidents').set('Authorization',f.auth)
        .send({orderId:order.id,merchantId:f.owner.merchantId,listingId:f.listing.id,summary:'Reported unsafe batch'}).expect(201);
      await http().patch(prefix+'/admin/incidents/'+incident.id).set('Authorization',admin())
        .send({status:'ACTION_TAKEN',actionTaken:'Listing recalled',blockListing:true}).expect(200);
      expect(await db.query('SELECT amount_paise FROM refunds WHERE order_id=?',[order.id])).toEqual([{amount_paise:order.totalPayablePaise}]);
      expect(await db.query('SELECT status,reserved_qty,available_qty FROM food_listings WHERE id=?',[other.id]))
        .toEqual([{status:'ACTIVE',reserved_qty:0,available_qty:5}]);
    });

    it('reverses a prior missed pickup without a second stock release or a lingering penalty',async()=>{
      const f=await fixture('missed9');
      const sale=await f.pay();
      await db.execute("UPDATE orders SET pickup_slot_end=NOW(3)-INTERVAL 2 HOUR WHERE id=?",[sale.id]);
      await noShowService.detectAndMarkNoShows(100);
      expect(await db.query("SELECT status FROM orders WHERE id=?",[sale.id])).toEqual([{status:'NO_SHOW_FORFEITED'}]);
      await f.block().expect(201);
      expect(await db.query("SELECT status FROM merchant_payables WHERE order_id=?",[sale.id])).toEqual([{status:'VOID'}]);
      await noShowService.recomputeUsersNoShowCount30d();
      expect(await db.query("SELECT no_show_count_30d n FROM users WHERE id=?",[f.customer.userId])).toEqual([{n:0}]);
      const [refund]=await db.query<any[]>("SELECT id FROM refunds WHERE order_id=?",[sale.id]);
      await refundsService.processRefund(refund.id);
      expect(await db.query("SELECT refunded_paise FROM orders WHERE id=?",[sale.id])).toEqual([{refunded_paise:sale.total}]);
      expect(await db.query("SELECT reserved_qty FROM food_listings WHERE id=?",[f.listing.id])).toEqual([{reserved_qty:0}]);
    });

    it('recovers older blocked tickets before serving and forbids stale food through grace',async()=>{
      const f=await fixture('legacy9');
      const sale=await f.pay();
      await db.execute("UPDATE food_listings SET best_before=NOW(3)-INTERVAL 1 SECOND WHERE id=?",[f.listing.id]);
      await f.qr('collect',{pickupCode:sale.pickupCode}).expect(409);
      await db.execute("UPDATE food_listings SET status='MODERATED_BLOCKED', safety_blocked_at=NOW(3) WHERE id=?",[f.listing.id]);
      await app.get(ReservationsService).onModuleInit();
      await app.get(ReservationsService).onModuleInit();
      expect(await db.query("SELECT amount_paise FROM refunds WHERE order_id=?",[sale.id])).toEqual([{amount_paise:sale.total}]);
    });

    it('keeps pickup credentials customer-only and audits guesses across shop accounts', async () => {
      const f=await fixture('secret9');
      const sale=await f.pay();
      const [record]=await db.query<any[]>('SELECT qr_nonce,qr_token_hash FROM orders WHERE id=?',[sale.id]);
      const staff='Bearer '+f.staff.accessToken;
      const safe=(data:unknown)=>{
        for(const secret of [sale.pickupCode,sale.qrToken,record.qr_nonce,record.qr_token_hash]){
          expect(JSON.stringify(data).includes(secret)).toBe(false);
        }
      };
      for (const token of [f.merchant,staff,admin()]) {
        for(const path of token===admin()?['notifications','admin/orders','admin/jobs','admin/audit-logs','admin/finance/summary']:['notifications','merchant/orders','merchant/me','merchant/settlements']) {
          safe((await http().get(prefix+'/'+path).set('Authorization',token).expect(200)).body);
        }
        await http().get(prefix+'/orders/'+sale.id).set('Authorization',token).expect(403);
      }
      safe(await db.query('SELECT payload_json FROM background_jobs WHERE payload_json->>"$.orderId"=? OR payload_json->>"$.metadata.orderId"=?',[sale.id,sale.id]));
      safe(await db.query('SELECT body,metadata_json FROM notifications WHERE metadata_json->>"$.orderId"=?',[sale.id]));
      const inspect=await f.qr('inspect',{qrToken:sale.qrToken}).expect(200);
      safe(inspect.body);
      expect(inspect.body.customerPhone).toBeUndefined();
      expect(inspect.body.customerName).toBe('Customer');
      expect((await http().get(prefix+'/merchant/orders').query({q:sale.pickupCode}).set('Authorization',staff)).body).toEqual([]);
      const guesses=await Promise.all(Array.from({length:12},(_,i)=>f.qr(i%2?'inspect':'verify',{pickupCode:'000000'},i%2?staff:f.merchant)));
      expect(guesses.filter(r=>r.status===429)).toHaveLength(2);
      const audit=await db.query<any[]>("SELECT after_json FROM audit_logs WHERE action='PICKUP_REJECTED' AND entity_id=?",[f.owner.merchantId]);
      expect(audit).toHaveLength(12);
      expect(JSON.stringify(audit)).not.toContain('000000');
      safe((await f.qr('collect',{qrToken:sale.qrToken}).expect(200)).body);
    });

    it('enforces all-in price, concurrent IST quota, shop ceiling and emergency stop',async()=>{
      const f=await fixture('pilot9');
      const settings=(fields:object)=>http().patch(prefix+'/admin/settings').set('Authorization',admin()).send(fields);
      const [used]=await db.query<any[]>("SELECT COUNT(*) n FROM orders WHERE DATE(created_at + INTERVAL 330 MINUTE)=DATE(UTC_TIMESTAMP()+INTERVAL 330 MINUTE)");
      const [shops]=await db.query<any[]>("SELECT COUNT(*) n FROM merchant_locations l JOIN merchants m ON m.id=l.merchant_id WHERE l.is_active=1 AND m.verification_status='VERIFIED'");
      try{
        await settings({maxOrderValuePaise:15000,maxDailyOrders:used.n+1,maxActiveShops:shops.n}).expect(200);
        expect((await f.hold().expect(409)).body.code).toBe('ORDER_VALUE_LIMIT');
        await settings({maxOrderValuePaise:30000}).expect(200);
        const buyers=await Promise.all(['a','b','c','d'].map(t=>registerCustomer('day9'+t)));
        const results=await Promise.all(buyers.map(c=>f.hold('Bearer '+c.token)));
        expect(results.filter(r=>r.status===201)).toHaveLength(1);
        expect(results.filter(r=>r.body.code==='DAILY_ORDER_LIMIT')).toHaveLength(3);
        if (shops.n>1) await settings({maxActiveShops:shops.n-1}).expect(409);
        await settings({reservationsPaused:true}).expect(200);
        expect((await f.hold().expect(409)).body.code).toBe('RESERVATIONS_PAUSED');
      }finally{await settings({maxOrderValuePaise:2147483647,maxDailyOrders:10000,maxActiveShops:1000,reservationsPaused:false});}
    });

    it('admits one concurrent outlet, enforces invitations and denies cross-branch changes',async()=>{
      const f=await fixture('branch9');
      const [shops]=await db.query<any[]>("SELECT COUNT(*) n FROM merchant_locations l JOIN merchants m ON m.id=l.merchant_id WHERE l.is_active=1 AND m.verification_status='VERIFIED'");
      const settings=(fields:object)=>http().patch(prefix+'/admin/settings').set('Authorization',admin()).send(fields);
      try {
        await settings({maxActiveShops:shops.n+1,inviteOnly:true}).expect(200);
        const locations=await Promise.all(['East','West'].map(name=>http().post(prefix+'/merchant/locations')
          .set('Authorization',f.merchant).send({name,addressLine1:'Main Road',neighborhood:'Market',
            city:'Lakhimpur',postalCode:'262701',lat:27.94,lng:80.76,pickupInstructions:'Front counter'})));
        expect(locations.map(x=>x.status).sort()).toEqual([201,409]);
        expect(locations.find(x=>x.status===409)!.body.code).toBe('ACTIVE_SHOP_LIMIT');
        await settings({maxActiveShops:shops.n}).expect(409);
        const listing=await publishListing(f.owner.token,locations.find(x=>x.status===201)!.body.id);
        const scoped=await http().get(prefix+'/merchant/listings').set('Authorization','Bearer '+f.staff.accessToken).expect(200);
        expect(scoped.body.map((row:{id:string})=>row.id)).not.toContain(listing.id);
        await http().post(prefix+'/merchant/listings/'+listing.id+'/pause').set('Authorization','Bearer '+f.staff.accessToken).expect(403);
        expect((await f.hold().expect(403)).body.code).toBe('PILOT_INVITE_REQUIRED');
        await http().patch(prefix+'/admin/users/'+f.customer.userId+'/status').set('Authorization',admin()).send({pilotInvited:true}).expect(200);
        await f.hold().expect(201);
      }finally{await settings({maxActiveShops:1000,inviteOnly:false}).expect(200);}
    });

    it('requires a versioned notice on account creation and suppresses placeholder contacts',async()=>{
      expect((await http().get(prefix+'/config/public').expect(200)).body.grievanceOfficer).toBeNull();
      const data={email:'notice@test.local',password:'NoticePass123!',fullName:'Notice Example'};
      for (const noticeVersion of [undefined,'old']) {
        await http().post(prefix+'/auth/register/customer').send({...data,noticeVersion}).expect(400);
      }
      const {body}=await http().post(prefix+'/auth/register/customer').send({...data,noticeVersion:'pilot-1'}).expect(201);
      expect(await db.query("SELECT version,granted FROM consent_events WHERE user_id=? AND purpose='PRIVACY_NOTICE'",[body.user.id]))
        .toEqual([{version:'pilot-1',granted:1}]);
    });

    it('limits record references and redacts staff KYC metadata',async()=>{
      const f=await fixture('records9');
      const sale=await f.pay();
      const another=await shopTeam('other9');
      const {body}=await http().get(prefix+'/merchant/me').set('Authorization','Bearer '+f.staff.accessToken).expect(200);
      await http().get(prefix+'/merchant/documents/'+f.owner.docId+'/file').set('Authorization','Bearer '+f.staff.accessToken).expect(403);
      expect(body.documents).toEqual([]);
      expect(body.staff).toEqual([]);
      await http().post(prefix+'/incidents').set('Authorization',f.auth).send({orderId:sale.id,listingId:f.listing.id,
        merchantId:another.owner.merchantId,summary:'Mismatched shop report'}).expect(403);
      await http().post(prefix+'/support/tickets').set('Authorization','Bearer '+another.owner.token)
        .send({orderId:sale.id,category:'ORDER_ISSUE',subject:'Order issue',description:'Investigate this order'}).expect(403);
    });

    it('requires affirmative optional alerts, records consent and scrubs deleted personal data',async()=>{
      const c=await registerCustomer('privacy9');
      const token='Bearer '+c.token;
      const [row]=await db.query<any[]>('SELECT notifications_enabled FROM users WHERE id=?',[c.userId]);
      expect(row.notifications_enabled).toBe(0);
      const device=()=>http().post(prefix+'/notifications/push-tokens').set('Authorization',token)
        .send({expoPushToken:'ExponentPushToken[consent-test-1234567]',platform:'ios'});
      await device().expect(403);
      for(const notificationsEnabled of [true,false]){
        await http().patch(prefix+'/auth/me').set('Authorization',token).send({notificationsEnabled}).expect(200);
        await device().expect(notificationsEnabled?201:403);
      }
      expect(await db.query('SELECT id FROM push_tokens WHERE user_id=?',[c.userId])).toEqual([]);
      expect(await db.query("SELECT granted FROM consent_events WHERE user_id=? AND purpose='ALERTS' ORDER BY id",[c.userId]))
        .toEqual([{granted:1},{granted:0}]);
      await http().delete(prefix+'/auth/me').set('Authorization',token).expect(200);
      await http().patch(prefix+'/admin/users/'+c.userId+'/status').set('Authorization',admin()).send({status:'ACTIVE'}).expect(404);
      const audit=await db.query('SELECT before_json,after_json,ip_address FROM audit_logs WHERE actor_user_id=?',[c.userId]);
      expect(JSON.stringify(audit)).not.toContain('privacy9');
      expect(JSON.stringify(audit)).not.toContain(c.phone);
      expect(await db.query('SELECT id FROM notifications WHERE user_id=?',[c.userId])).toEqual([]);
    });

    it('serializes migrations and stops before repeating partial DDL',async()=>{
      const dir=await fs.mkdtemp(path.join(os.tmpdir(),'dz-ddl-'));
      try {
        await fs.writeFile(path.join(dir,'999_test.sql'),'DO SLEEP(0.1); CREATE TABLE migration_probe (id INT)');
        const runs=await Promise.all([runMigrations(config,dir),runMigrations(config,dir)]);
        expect(runs.flat()).toEqual(['999_test.sql']);
        await fs.writeFile(path.join(dir,'999_z.sql'),'CREATE TABLE partial_probe (id INT); SELECT missing_column FROM partial_probe');
        await expect(runMigrations(config,dir)).rejects.toThrow();
        await expect(runMigrations(config,dir)).rejects.toThrow(/incomplete migration/i);
        // Reconcile this fixture explicitly, then verify a clean restart.
        await db.execute('DROP TABLE partial_probe');
        await db.execute("DELETE FROM migration_in_progress WHERE filename='999_z.sql'");
        await fs.writeFile(path.join(dir,'999_z.sql'),'CREATE TABLE partial_probe (id INT)');
        expect(await runMigrations(config,dir)).toEqual(['999_z.sql']);
        expect(await runMigrations(config,dir)).toEqual([]);
      } finally { await fs.rm(dir,{recursive:true,force:true}); }
    });
  });
});
