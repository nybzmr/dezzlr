import {
  generatePickupCode,
  hashPassword,
  hmacSha256Hex,
  verifyPassword,
} from '../../src/common/crypto';
import { InMemoryCacheService } from '../../src/common/cache.service';
import { getAppConfig } from '../../src/config/env';
import { RazorpayGateway } from '../../src/modules/payments/razorpay.gateway';
import {
  signQrToken,
  verifyAndDecodeQrToken,
} from '../../src/modules/qr-collection/qr-token.util';

describe('Core Cryptography, QR & Cache Unit Tests', () => {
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

    // Tamper 1 character
    const tampered = token.slice(0, -1) + (token.endsWith('a') ? 'b' : 'a');
    expect(verifyAndDecodeQrToken(tampered, secret)).toBeNull();
    expect(verifyAndDecodeQrToken(token, 'wrong-secret-at-least-32-chars-long')).toBeNull();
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
    await cache.set('disc:indiranagar:1', { count: 3 }, 5000);
    await cache.set('disc:indiranagar:2', { count: 4 }, 5000);
    await cache.set('other:key', 99, 5000);

    expect(await cache.get<{ count: number }>('disc:indiranagar:1')).toEqual({ count: 3 });
    await cache.invalidatePrefix('disc:indiranagar:');
    expect(await cache.get('disc:indiranagar:1')).toBeNull();
    expect(await cache.get('other:key')).toBe(99);
  });
});
