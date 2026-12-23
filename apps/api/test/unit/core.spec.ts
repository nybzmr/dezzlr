import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  decryptField,
  encryptField,
  generatePickupCode,
  hashPassword,
  hashPhoneOtp,
  hmacSha256Hex,
  sha256Hex,
  verifyPassword,
  verifyPhoneOtpHash,
} from '../../src/common/crypto';
import { InMemoryCacheService } from '../../src/common/cache.service';
import { PrivateStorageService } from '../../src/common/storage.service';
import { getAppConfig, validateEnvObject } from '../../src/config/env';
import { RazorpayGateway } from '../../src/modules/payments/razorpay.gateway';
import {
  signQrToken,
  verifyAndDecodeQrToken,
} from '../../src/modules/qr-collection/qr-token.util';

describe('Core Cryptography, Config Hardening, Storage, QR & Cache Unit Tests', () => {
  test('scrypt password hashing verifies correct passwords and rejects wrong ones', () => {
    const hash = hashPassword('StrongPass!2026');
    expect(hash.startsWith('scrypt$')).toBe(true);
    expect(verifyPassword('StrongPass!2026', hash)).toBe(true);
    expect(verifyPassword('WrongPass!2026', hash)).toBe(false);
    expect(verifyPassword('StrongPass!2026', 'invalid-format')).toBe(false);
  });

  test('QR token HMAC signing prevents tampering', () => {
    const secret = 'unit-test-qr-secret-at-least-32-chars-long';
    const token = signQrToken(
      {
        v: 1,
        oid: '11111111-1111-4111-8111-111111111111',
        mid: '22222222-2222-4222-8222-222222222222',
        lid: '33333333-3333-4333-8333-333333333333',
        uid: '44444444-4444-4444-8444-444444444444',
        nonce: 'a'.repeat(32),
        exp: Math.floor(Date.now() / 1000) + 3600,
      },
      secret,
    );

    const decoded = verifyAndDecodeQrToken(token, secret);
    expect(decoded).not.toBeNull();
    expect(decoded?.oid).toBe('11111111-1111-4111-8111-111111111111');

    const tampered = token.slice(0, -1) + (token.endsWith('a') ? 'b' : 'a');
    expect(verifyAndDecodeQrToken(tampered, secret)).toBeNull();
    expect(
      verifyAndDecodeQrToken(token, 'wrong-secret-at-least-32-chars-long'),
    ).toBeNull();
  });

  test('RazorpayGateway verifies checkout and webhook HMAC signatures', () => {
    const cfg = getAppConfig(true);
    const gw = new RazorpayGateway(cfg);

    const sig = hmacSha256Hex(cfg.RAZORPAY_KEY_SECRET, 'order_123|pay_456');
    expect(
      gw.verifyCheckoutSignature({
        gatewayOrderId: 'order_123',
        gatewayPaymentId: 'pay_456',
        signature: sig,
      }),
    ).toBe(true);
    expect(
      gw.verifyCheckoutSignature({
        gatewayOrderId: 'order_123',
        gatewayPaymentId: 'pay_456',
        signature: 'deadbeef'.repeat(8),
      }),
    ).toBe(false);

    const raw = Buffer.from(JSON.stringify({ event: 'payment.captured' }), 'utf8');
    const whSig = hmacSha256Hex(cfg.RAZORPAY_WEBHOOK_SECRET, raw);
    expect(gw.verifyWebhookSignature(raw, whSig)).toBe(true);
    expect(gw.verifyWebhookSignature(raw, 'bad')).toBe(false);
  });

  test('generatePickupCode emits 6 unambiguous alphanumeric characters', () => {
    const code = generatePickupCode();
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
  });

  test('InMemoryCacheService expires TTL and invalidates prefixes', async () => {
    const cache = new InMemoryCacheService();
    await cache.set('disc:lakhimpur:1', { count: 3 }, 5000);
    await cache.set('disc:lakhimpur:2', { count: 4 }, 5000);
    await cache.set('other:key', 99, 5000);

    expect(await cache.get<{ count: number }>('disc:lakhimpur:1')).toEqual({
      count: 3,
    });
    await cache.invalidatePrefix('disc:lakhimpur:');
    expect(await cache.get('disc:lakhimpur:1')).toBeNull();
    expect(await cache.get('other:key')).toBe(99);
  });

  test('validateEnvObject rejects dev placeholders, wildcard CORS, and simulated payments in production', () => {
    expect(() =>
      validateEnvObject({
        NODE_ENV: 'production',
        DB_PASSWORD: 'change-me-db-pw',
        CORS_ORIGINS: '*',
        PAYMENT_PROVIDER: 'simulated_razorpay',
        JWT_ACCESS_SECRET: 'dev-only-short',
      }),
    ).toThrow();

    const validProd = validateEnvObject({
      NODE_ENV: 'production',
      DB_PASSWORD: 'prod_strong_mysql_password_9876',
      CORS_ORIGINS: 'https://dezzlr.com,https://merchant.dezzlr.com',
      PAYMENT_PROVIDER: 'razorpay',
      RAZORPAY_KEY_ID: 'rzp_live_actualkey123456',
      RAZORPAY_KEY_SECRET: 'actual_razorpay_live_secret_9876543210',
      RAZORPAY_WEBHOOK_SECRET: 'actual_razorpay_webhook_secret_9876543210',
      JWT_ACCESS_SECRET: '9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2f1a0b9c',
      JWT_REFRESH_SECRET: '1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c',
      QR_SIGNING_SECRET: '4f3e2d1c0b9a8f7e6d5c4b3a2f1e0d9c8b7a6f5e4d',
      DOCUMENT_SIGNING_SECRET: '7c6b5a49382716f5e4d3c2b1a0f9e8d7c6b5a4f3e2',
      CHECKOUT_TOKEN_SECRET: '3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c',
      PAYOUT_DATA_KEY: Buffer.alloc(32, 7).toString('base64'),
      SMS_PROVIDER: 'msg91',
      SMS_AUTH_KEY: 'msg91_live_auth_key_actual_secret',
      SMS_TEMPLATE_ID: '675800000000000000000001',
      SMS_SENDER_ID: 'DEZZLR',
    });
    expect(validProd.NODE_ENV).toBe('production');
    expect(validProd.PAYMENT_PROVIDER).toBe('razorpay');
    expect(validProd.SMS_PROVIDER).toBe('msg91');

    expect(() =>
      validateEnvObject({
        NODE_ENV: 'production',
        DB_PASSWORD: 'prod_strong_mysql_password_9876',
        CORS_ORIGINS: 'https://dezzlr.com',
        PAYMENT_PROVIDER: 'razorpay',
        RAZORPAY_KEY_ID: 'rzp_live_actualkey123456',
        RAZORPAY_KEY_SECRET: 'actual_razorpay_live_secret_9876543210',
        RAZORPAY_WEBHOOK_SECRET: 'actual_razorpay_webhook_secret_9876543210',
        JWT_ACCESS_SECRET: '9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2f1a0b9c',
        JWT_REFRESH_SECRET: '1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c',
        QR_SIGNING_SECRET: '4f3e2d1c0b9a8f7e6d5c4b3a2f1e0d9c8b7a6f5e4d',
        DOCUMENT_SIGNING_SECRET: '7c6b5a49382716f5e4d3c2b1a0f9e8d7c6b5a4f3e2',
        CHECKOUT_TOKEN_SECRET: '3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c',
        SMS_PROVIDER: 'msg91',
        SMS_AUTH_KEY: 'msg91_live_auth_key_actual_secret',
        SMS_TEMPLATE_ID: '675800000000000000000001',
        SMS_SENDER_ID: 'DEZZLR',
      }),
    ).toThrow(/PAYOUT_DATA_KEY/);

    expect(() =>
      validateEnvObject({
        NODE_ENV: 'production',
        DB_PASSWORD: 'prod_strong_mysql_password_9876',
        CORS_ORIGINS: 'https://dezzlr.com',
        PAYMENT_PROVIDER: 'razorpay',
        RAZORPAY_KEY_ID: 'rzp_live_actualkey123456',
        RAZORPAY_KEY_SECRET: 'actual_razorpay_live_secret_9876543210',
        RAZORPAY_WEBHOOK_SECRET: 'actual_razorpay_webhook_secret_9876543210',
        JWT_ACCESS_SECRET: '9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2f1a0b9c',
        JWT_REFRESH_SECRET: '1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c',
        QR_SIGNING_SECRET: '4f3e2d1c0b9a8f7e6d5c4b3a2f1e0d9c8b7a6f5e4d',
        DOCUMENT_SIGNING_SECRET: '7c6b5a49382716f5e4d3c2b1a0f9e8d7c6b5a4f3e2',
        CHECKOUT_TOKEN_SECRET: '3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c',
        PAYOUT_DATA_KEY: Buffer.alloc(32, 7).toString('base64'),
        SMS_PROVIDER: 'console',
      }),
    ).toThrow(/SMS_PROVIDER/);

    expect(() =>
      validateEnvObject({
        NODE_ENV: 'production',
        DB_PASSWORD: 'prod_strong_mysql_password_9876',
        CORS_ORIGINS: 'https://dezzlr.com',
        PAYMENT_PROVIDER: 'razorpay',
        RAZORPAY_KEY_ID: 'rzp_live_actualkey123456',
        RAZORPAY_KEY_SECRET: 'actual_razorpay_live_secret_9876543210',
        RAZORPAY_WEBHOOK_SECRET: 'actual_razorpay_webhook_secret_9876543210',
        JWT_ACCESS_SECRET: '9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2f1a0b9c',
        JWT_REFRESH_SECRET: '1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c',
        QR_SIGNING_SECRET: '4f3e2d1c0b9a8f7e6d5c4b3a2f1e0d9c8b7a6f5e4d',
        DOCUMENT_SIGNING_SECRET: '7c6b5a49382716f5e4d3c2b1a0f9e8d7c6b5a4f3e2',
        PAYOUT_DATA_KEY: Buffer.alloc(32, 7).toString('base64'),
        SMS_PROVIDER: 'msg91',
        SMS_AUTH_KEY: 'msg91_live_auth_key_actual_secret',
        SMS_TEMPLATE_ID: '675800000000000000000001',
        SMS_SENDER_ID: 'DEZZLR',
      }),
    ).toThrow(/CHECKOUT_TOKEN_SECRET/);

    expect(() =>
      validateEnvObject({
        NODE_ENV: 'production',
        DB_PASSWORD: 'prod_strong_mysql_password_9876',
        CORS_ORIGINS: 'https://dezzlr.com',
        PAYMENT_PROVIDER: 'razorpay',
        RAZORPAY_KEY_ID: 'rzp_live_actualkey123456',
        RAZORPAY_KEY_SECRET: 'actual_razorpay_live_secret_9876543210',
        RAZORPAY_WEBHOOK_SECRET: 'actual_razorpay_webhook_secret_9876543210',
        JWT_ACCESS_SECRET: '9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2f1a0b9c',
        JWT_REFRESH_SECRET: '1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c',
        QR_SIGNING_SECRET: '4f3e2d1c0b9a8f7e6d5c4b3a2f1e0d9c8b7a6f5e4d',
        DOCUMENT_SIGNING_SECRET: '7c6b5a49382716f5e4d3c2b1a0f9e8d7c6b5a4f3e2',
        CHECKOUT_TOKEN_SECRET: '3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c',
        PAYOUT_DATA_KEY: Buffer.alloc(32, 7).toString('base64'),
        SMS_PROVIDER: 'msg91',
      }),
    ).toThrow(/SMS_AUTH_KEY/);
  });

  test('hashPhoneOtp uses server-keyed HMAC-SHA256 distinct from plain sha256', () => {
    const secret = 'otp-hmac-secret-at-least-32-chars-long-value';
    const digest = hashPhoneOtp(secret, 'user-1', '+919876543210', '482913');
    const plain = sha256Hex('user-1:+919876543210:482913');

    expect(digest).toMatch(/^[a-f0-9]{64}$/);
    expect(digest).not.toBe(plain);
    expect(digest).not.toBe(sha256Hex('482913'));
    expect(
      verifyPhoneOtpHash(secret, 'user-1', '+919876543210', '482913', digest),
    ).toBe(true);
    expect(
      verifyPhoneOtpHash(secret, 'user-1', '+919876543210', '000000', digest),
    ).toBe(false);
    expect(
      verifyPhoneOtpHash(
        'different-secret-at-least-32-chars-long-val',
        'user-1',
        '+919876543210',
        '482913',
        digest,
      ),
    ).toBe(false);
  });

  test('encryptField and decryptField provide AES-256-GCM round-trip and tamper detection', () => {
    const keyB64 = Buffer.from('0123456789abcdef0123456789abcdef', 'utf8').toString('base64');
    const wrongKeyB64 = Buffer.from('fedcba9876543210fedcba9876543210', 'utf8').toString('base64');

    const c1 = encryptField('91827364550123', keyB64);
    const c2 = encryptField('91827364550123', keyB64);
    // Random IV ensures distinct ciphertexts for identical plaintext
    expect(c1.equals(c2)).toBe(false);
    expect(decryptField(c1, keyB64)).toBe('91827364550123');
    expect(decryptField(c2, keyB64)).toBe('91827364550123');

    // Wrong key fails authentication
    expect(() => decryptField(c1, wrongKeyB64)).toThrow();

    // Tampered ciphertext / tag / IV fails authentication
    const tamperedCiphertext = Buffer.from(c1);
    tamperedCiphertext[tamperedCiphertext.length - 1]! ^= 0xff;
    expect(() => decryptField(tamperedCiphertext, keyB64)).toThrow();

    const tamperedTag = Buffer.from(c1);
    tamperedTag[15]! ^= 0x01;
    expect(() => decryptField(tamperedTag, keyB64)).toThrow();

    const tamperedIv = Buffer.from(c1);
    tamperedIv[0]! ^= 0x01;
    expect(() => decryptField(tamperedIv, keyB64)).toThrow();
  });

  test('PrivateStorageService validates magic bytes, enforces private storage, and signs access queries', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'dezzlr-storage-'));
    try {
      const cfg = {
        ...getAppConfig(true),
        PRIVATE_UPLOAD_DIR: tmpDir,
      };
      const storage = new PrivateStorageService(cfg);

      // Reject disguised executable/text pretending to be PDF
      await expect(
        storage.savePrivateDocument({
          merchantId: 'merchant-1',
          originalName: 'evil.pdf',
          declaredMimeType: 'application/pdf',
          buffer: Buffer.from('#!/bin/sh\necho pwned', 'utf8'),
        }),
      ).rejects.toThrow();

      // Accept genuine PDF magic bytes
      const pdfBuf = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n', 'utf8');
      const saved = await storage.savePrivateDocument({
        merchantId: 'merchant-1',
        originalName: 'fssai.pdf',
        declaredMimeType: 'application/octet-stream',
        buffer: pdfBuf,
      });
      expect(saved.mimeType).toBe('application/pdf');
      expect(saved.storageKey.endsWith('.pdf')).toBe(true);

      const filePath = path.join(tmpDir, saved.storageKey);
      expect((await fs.stat(filePath)).mode & 0o777).toBe(0o600);
      expect((await fs.stat(path.dirname(filePath))).mode & 0o777).toBe(0o700);
      const loaded = await storage.readPrivateDocument(saved.storageKey);
      expect(loaded.equals(pdfBuf)).toBe(true);

      const q = storage.createSignedAccessQuery('doc-123', 120);
      expect(storage.verifySignedAccessQuery('doc-123', q.expires, q.sig)).toBe(
        true,
      );
      expect(storage.verifySignedAccessQuery('doc-999', q.expires, q.sig)).toBe(
        false,
      );
      expect(storage.verifySignedAccessQuery('doc-123', q.expires - 1000, q.sig)).toBe(
        false,
      );
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
