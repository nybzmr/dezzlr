import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { getAppConfig, validateEnvObject } from '../../src/config/env';
import { GoogleTokenVerifier } from '../../src/modules/auth/google-token.verifier';

describe('GoogleTokenVerifier & env Google OAuth config', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  test('verifies simulated dev token only in non-production simulated mode', async () => {
    const devCfg = {
      ...getAppConfig(true),
      NODE_ENV: 'development' as const,
      GOOGLE_AUTH_MODE: 'simulated' as const,
      GOOGLE_CLIENT_ID: undefined,
      GOOGLE_IOS_CLIENT_ID: undefined,
      GOOGLE_ANDROID_CLIENT_ID: undefined,
    };
    const verifier = new GoogleTokenVerifier(devCfg);
    expect(verifier.getEffectiveMode()).toBe('simulated');

    const payload = Buffer.from(
      JSON.stringify({
        email: 'Sample.Google@example.invalid',
        fullName: 'Sample Buyer',
        picture: 'https://example.com/avatar.png',
      }),
      'utf8',
    ).toString('base64url');

    const identity = await verifier.verifyIdToken(`dev-google:${payload}`);
    expect(identity.email).toBe('sample.google@example.invalid');
    expect(identity.fullName).toBe('Sample Buyer');
    expect(identity.sub).toMatch(/^dev-google-/);
    expect(identity.avatarUrl).toBe('https://example.com/avatar.png');

    // Simulated token must fail in production / live Google mode
    const prodVerifier = new GoogleTokenVerifier({
      ...devCfg,
      NODE_ENV: 'production',
      GOOGLE_AUTH_MODE: 'google',
      GOOGLE_CLIENT_ID: '12345.apps.googleusercontent.com',
    });
    await expect(prodVerifier.verifyIdToken(`dev-google:${payload}`)).rejects.toMatchObject({
      status: 401,
    });
  });

  test('verifies live Google RS256 OIDC ID tokens against Google JWKS', async () => {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
      modulusLength: 2048,
    });
    const publicJwk = publicKey.export({ format: 'jwk' }) as Record<string, unknown>;
    const kid = 'google-test-key-1';
    const clientId = '999999-web.apps.googleusercontent.com';

    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      headers: { get: () => 'public, max-age=3600' },
      json: async () => ({
        keys: [{ ...publicJwk, kid, use: 'sig', alg: 'RS256' }],
      }),
    }) as unknown as typeof fetch;

    const cfg = {
      ...getAppConfig(true),
      NODE_ENV: 'production' as const,
      GOOGLE_AUTH_MODE: 'google' as const,
      GOOGLE_CLIENT_ID: clientId,
    };
    const verifier = new GoogleTokenVerifier(cfg);

    const validIdToken = jwt.sign(
      {
        sub: 'google-oauth-sub-42',
        email: 'customer.google@example.com',
        email_verified: true,
        name: 'Google Patron',
        picture: 'https://lh3.googleusercontent.com/test',
      },
      privateKey,
      {
        algorithm: 'RS256',
        keyid: kid,
        issuer: 'https://accounts.google.com',
        audience: clientId,
        expiresIn: '5m',
      },
    );

    const res = await verifier.verifyIdToken(validIdToken);
    expect(res).toEqual({
      sub: 'google-oauth-sub-42',
      email: 'customer.google@example.com',
      fullName: 'Google Patron',
      avatarUrl: 'https://lh3.googleusercontent.com/test',
    });

    // Reject wrong audience
    const wrongAudToken = jwt.sign(
      {
        sub: 'google-oauth-sub-42',
        email: 'customer.google@example.com',
        email_verified: true,
      },
      privateKey,
      {
        algorithm: 'RS256',
        keyid: kid,
        issuer: 'https://accounts.google.com',
        audience: 'wrong-client-id.apps.googleusercontent.com',
        expiresIn: '5m',
      },
    );
    await expect(verifier.verifyIdToken(wrongAudToken)).rejects.toMatchObject({
      status: 401,
    });
  });

  test('envSchema rejects GOOGLE_AUTH_MODE=simulated in production', () => {
    expect(() =>
      validateEnvObject({
        ...process.env,
        NODE_ENV: 'production',
        DB_PASSWORD: 'StrongProdPassword123!',
        JWT_ACCESS_SECRET: 'prod-access-secret-key-with-at-least-32-chars-01',
        JWT_REFRESH_SECRET: 'prod-refresh-secret-key-with-at-least-32-chars-02',
        QR_SIGNING_SECRET: 'prod-qr-secret-key-with-at-least-32-characters-03',
        DOCUMENT_SIGNING_SECRET: 'prod-doc-secret-key-with-at-least-32-characters-04',
        CHECKOUT_TOKEN_SECRET: 'prod-checkout-secret-with-at-least-32-chars-05',
        PAYOUT_DATA_KEY: Buffer.alloc(32, 7).toString('base64'),
        PAYMENT_PROVIDER: 'razorpay',
        RAZORPAY_KEY_ID: 'rzp_live_1234567890abcdef',
        RAZORPAY_KEY_SECRET: 'live_razorpay_secret_key_value_999',
        RAZORPAY_WEBHOOK_SECRET: 'live_webhook_secret_key_value_999',
        CORS_ORIGINS: 'https://dezzlr.com',
        SMS_PROVIDER: 'msg91',
        SMS_AUTH_KEY: 'live_msg91_auth_key_value_1234',
        SMS_TEMPLATE_ID: 'live_msg91_tpl_5678',
        SMS_SENDER_ID: 'DEZZLR',
        GOOGLE_AUTH_MODE: 'simulated',
      }),
    ).toThrow(/GOOGLE_AUTH_MODE=simulated is forbidden in production/);
  });
});
