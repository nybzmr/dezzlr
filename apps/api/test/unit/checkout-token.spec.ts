import crypto from 'node:crypto';
import {
  CHECKOUT_TOKEN_TTL_SECONDS,
  signCheckoutToken,
  verifyCheckoutToken,
} from '../../src/modules/payments/checkout-token.util';

describe('Hosted checkout token sign & verify', () => {
  const secret = 'unit-test-checkout-token-secret-32-chars-min';
  const attemptId = crypto.randomUUID();
  const customerId = crypto.randomUUID();

  test('signs and verifies a valid token before expiry', () => {
    const nowMs = 1_750_000_000_000;
    const token = signCheckoutToken({ attemptId, customerId }, secret, nowMs);

    const decoded = verifyCheckoutToken(token, secret, attemptId, nowMs + 60_000);
    expect(decoded).toEqual({
      attemptId,
      customerId,
      exp: Math.floor(nowMs / 1000) + CHECKOUT_TOKEN_TTL_SECONDS,
    });
  });

  test('rejects expired tokens', () => {
    const nowMs = 1_750_000_000_000;
    const token = signCheckoutToken({ attemptId, customerId }, secret, nowMs);

    const atExpiryMs = nowMs + CHECKOUT_TOKEN_TTL_SECONDS * 1000;
    expect(verifyCheckoutToken(token, secret, attemptId, atExpiryMs)).toBeNull();
    expect(
      verifyCheckoutToken(token, secret, attemptId, atExpiryMs + 10_000),
    ).toBeNull();
  });

  test('rejects tampered payload, tampered signature, wrong secret, and mismatched attemptId', () => {
    const nowMs = 1_750_000_000_000;
    const token = signCheckoutToken({ attemptId, customerId }, secret, nowMs);
    const [encoded, sig] = token.split('.');
    expect(encoded).toBeTruthy();
    expect(sig).toBeTruthy();

    // Tamper payload (change customerId)
    const tamperedPayload = Buffer.from(
      JSON.stringify({
        attemptId,
        customerId: crypto.randomUUID(),
        exp: Math.floor(nowMs / 1000) + 600,
      }),
      'utf8',
    ).toString('base64url');
    expect(
      verifyCheckoutToken(`${tamperedPayload}.${sig}`, secret, attemptId, nowMs),
    ).toBeNull();

    // Tamper signature character
    const flippedSig =
      (sig![0] === 'a' ? 'b' : 'a') + sig!.slice(1);
    expect(
      verifyCheckoutToken(`${encoded}.${flippedSig}`, secret, attemptId, nowMs),
    ).toBeNull();

    // Wrong secret
    expect(
      verifyCheckoutToken(
        token,
        'another-secret-that-does-not-match-32-chars',
        attemptId,
        nowMs,
      ),
    ).toBeNull();

    // Wrong attemptId
    expect(
      verifyCheckoutToken(token, secret, crypto.randomUUID(), nowMs),
    ).toBeNull();

    // Malformed strings
    expect(verifyCheckoutToken('', secret, attemptId, nowMs)).toBeNull();
    expect(verifyCheckoutToken('not.a.valid.token', secret, attemptId, nowMs)).toBeNull();
  });
});
