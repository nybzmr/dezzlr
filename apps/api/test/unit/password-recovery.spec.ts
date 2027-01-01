import { HttpException, HttpStatus } from '@nestjs/common';
import {
  hashEmailVerificationOtp,
  hashPassword,
  hashPasswordResetOtp,
  sha256Hex,
  verifyEmailVerificationOtpHash,
  verifyPassword,
  verifyPasswordResetOtpHash,
} from '../../src/common/crypto';
import { ConsoleEmailProvider } from '../../src/common/email/console-email.provider';
import { DisabledEmailProvider, resolveEmailProvider } from '../../src/common/email/email.module';
import {
  EmailProvider,
  formatOtpEmailContent,
} from '../../src/common/email/email-provider.interface';
import { ResendEmailProvider } from '../../src/common/email/resend-email.provider';
import { SmtpEmailProvider } from '../../src/common/email/smtp-email.provider';
import { SmsProvider } from '../../src/common/sms/sms-provider.interface';
import { getAppConfig, validateEnvObject } from '../../src/config/env';
import { DatabaseService } from '../../src/database/database.service';
import { resetAdminPassword } from '../../src/database/cli-reset-admin-password';
import { AuditService } from '../../src/modules/audit/audit.service';
import { PlatformSettingsService } from '../../src/modules/platform/platform-settings.service';
import { AuthService } from '../../src/modules/auth/auth.service';

describe('Password Recovery, Email Providers & Admin Reset CLI Unit Tests', () => {
  const baseConfig = getAppConfig(true);

  test('hashPasswordResetOtp binds otpId, userId, channel, target, and otp via HMAC-SHA256', () => {
    const secret = 'test-otp-hmac-secret-32-chars-minimum';
    const hash = hashPasswordResetOtp(
      secret,
      'otp-1',
      'user-1',
      'EMAIL',
      'recovery-user@example.invalid',
      '482913',
    );
    expect(hash).toHaveLength(64);
    expect(hash).not.toBe(sha256Hex('482913'));
    expect(
      verifyPasswordResetOtpHash(secret, 'otp-1', 'user-1', 'EMAIL', 'recovery-user@example.invalid', '482913', hash),
    ).toBe(true);
    expect(
      verifyPasswordResetOtpHash(secret, 'otp-2', 'user-1', 'EMAIL', 'recovery-user@example.invalid', '482913', hash),
    ).toBe(false);
    expect(
      verifyPasswordResetOtpHash(secret, 'otp-1', 'user-1', 'SMS', 'recovery-user@example.invalid', '482913', hash),
    ).toBe(false);
    expect(
      verifyPasswordResetOtpHash(secret, 'otp-1', 'user-1', 'EMAIL', 'recovery-user@example.invalid', '000000', hash),
    ).toBe(false);
  });

  test.each(['disabled', 'auto', 'smtp', 'resend'] as const)(
    'public config reports effective production email delivery for %s', async mode => {
      const settings = new PlatformSettingsService(
        { query: async () => [{}] } as unknown as DatabaseService,
        { ...baseConfig, NODE_ENV: 'production', EMAIL_PROVIDER: mode,
          RESEND_API_KEY: undefined, SMTP_HOST: undefined }, {} as AuditService,
      );
      await expect(settings.getPublicConfig()).resolves.toMatchObject({
        emailOtpEnabled: mode === 'smtp' || mode === 'resend',
      });
    },
  );

  test('reports SMS recovery as unavailable when SMS delivery is disabled', async () => {
    const settings = new PlatformSettingsService(
      { query: async () => [{}] } as unknown as DatabaseService,
      { ...baseConfig, SMS_PROVIDER: 'disabled' }, {} as AuditService,
    );
    await expect(settings.getPublicConfig()).resolves.toMatchObject({ smsOtpEnabled: false });
  });

  test('resolveEmailProvider and envSchema validate EMAIL_PROVIDER modes cleanly', () => {
    const consoleP = new ConsoleEmailProvider({ ...baseConfig, NODE_ENV: 'development' });
    const resendP = new ResendEmailProvider({ ...baseConfig, RESEND_API_KEY: 're_test_123' });
    const smtpP = new SmtpEmailProvider({
      ...baseConfig,
      SMTP_HOST: 'smtp.example.com',
      SMTP_USER: 'user',
      SMTP_PASS: 'pass',
    });
    const disabledP = new DisabledEmailProvider();

    expect(
      resolveEmailProvider(
        { ...baseConfig, NODE_ENV: 'development', EMAIL_PROVIDER: 'auto', RESEND_API_KEY: undefined, SMTP_HOST: undefined },
        { console: consoleP, resend: resendP, smtp: smtpP, disabled: disabledP },
      ),
    ).toBe(consoleP);

    expect(
      resolveEmailProvider(
        { ...baseConfig, NODE_ENV: 'production', EMAIL_PROVIDER: 'auto', RESEND_API_KEY: 're_live_123' },
        { console: consoleP, resend: resendP, smtp: smtpP, disabled: disabledP },
      ),
    ).toBe(resendP);

    expect(
      resolveEmailProvider(
        {
          ...baseConfig,
          NODE_ENV: 'production',
          EMAIL_PROVIDER: 'auto',
          RESEND_API_KEY: undefined,
          SMTP_HOST: 'smtp.example.com',
          SMTP_USER: 'u',
          SMTP_PASS: 'p',
        },
        { console: consoleP, resend: resendP, smtp: smtpP, disabled: disabledP },
      ),
    ).toBe(smtpP);

    expect(
      resolveEmailProvider(
        { ...baseConfig, NODE_ENV: 'production', EMAIL_PROVIDER: 'auto', RESEND_API_KEY: undefined, SMTP_HOST: undefined },
        { console: consoleP, resend: resendP, smtp: smtpP, disabled: disabledP },
      ),
    ).toBe(disabledP);

    expect(() =>
      validateEnvObject({
        ...process.env,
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
        SMS_AUTH_KEY: 'msg91_live_auth_key_actual_secret',
        SMS_TEMPLATE_ID: '675800000000000000000001',
        SMS_SENDER_ID: 'DEZZLR',
        EMAIL_PROVIDER: 'console',
      }),
    ).toThrow(/EMAIL_PROVIDER=console is forbidden in production/);
  });

  test('ResendEmailProvider posts expected payload and ConsoleEmailProvider forbids production', async () => {
    const origFetch = global.fetch;
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => '{"id":"msg_1"}',
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    try {
      const resend = new ResendEmailProvider({
        ...baseConfig,
        EMAIL_PROVIDER: 'resend',
        RESEND_API_KEY: 're_test_key',
        EMAIL_FROM: 'Dezzlr <no-reply@example.invalid>',
      });
      await resend.sendPasswordResetOtp('recovery-user@example.invalid', '654321', {
        fullName: 'Sample',
        expiresInMinutes: 10,
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      const payload = JSON.parse(String(init.body));
      expect(payload.to).toEqual(['recovery-user@example.invalid']);
      expect(payload.subject).toContain('654321');
    } finally {
      global.fetch = origFetch;
    }

    const consoleProd = new ConsoleEmailProvider({ ...baseConfig, NODE_ENV: 'production' });
    await expect(consoleProd.sendPasswordResetOtp('a@example.invalid', '123456')).rejects.toThrow(/production/);
  });

  test('AuthService.requestPasswordResetOtp avoids enumeration, blocks ADMIN, enforces rate limits, and handles provider errors', async () => {
    const execute = jest.fn().mockResolvedValue({ affectedRows: 1 });
    const audit = { record: jest.fn() } as unknown as AuditService;
    const smsProvider: SmsProvider = { sendOtp: jest.fn().mockResolvedValue(undefined) };
    const emailProvider: EmailProvider = { sendPasswordResetOtp: jest.fn().mockResolvedValue(undefined) };

    // Unknown user returns accepted:true without calling emailProvider or exposing devOtpPreview
    const unknownDb = {
      query: jest
        .fn()
        .mockResolvedValueOnce([{ cooldown_count: 0, hour_count: 0, day_count: 0 }])
        .mockResolvedValueOnce([]),
      execute,
    } as unknown as DatabaseService;

    const authDev = new AuthService(
      unknownDb,
      { ...baseConfig, NODE_ENV: 'development' },
      audit,
      smsProvider,
      undefined,
      undefined,
      undefined,
      emailProvider,
    );
    const unknownRes = await authDev.requestPasswordResetOtp({
      channel: 'EMAIL',
      identifier: 'nobody@example.com',
    });
    expect(unknownRes.accepted).toBe(true);
    expect((unknownRes as { devOtpPreview?: string }).devOtpPreview).toBeUndefined();
    expect(emailProvider.sendPasswordResetOtp).not.toHaveBeenCalled();

    // ADMIN user returns accepted:true, logs ADMIN_PASSWORD_RESET_BLOCKED, and sends no OTP
    const adminDb = {
      query: jest
        .fn()
        .mockResolvedValueOnce([{ cooldown_count: 0, hour_count: 0, day_count: 0 }])
        .mockResolvedValueOnce([
          { id: 'admin-1', email: 'admin@dezzlr.local', full_name: 'Admin', role: 'ADMIN', status: 'ACTIVE' },
        ]),
      execute,
    } as unknown as DatabaseService;
    const authAdminTest = new AuthService(
      adminDb,
      { ...baseConfig, NODE_ENV: 'development' },
      audit,
      smsProvider,
      undefined,
      undefined,
      undefined,
      emailProvider,
    );
    const adminRes = await authAdminTest.requestPasswordResetOtp({
      channel: 'EMAIL',
      identifier: 'admin@dezzlr.local',
    });
    expect(adminRes.accepted).toBe(true);
    expect((adminRes as { devOtpPreview?: string }).devOtpPreview).toBeUndefined();
    expect(emailProvider.sendPasswordResetOtp).not.toHaveBeenCalled();
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'ADMIN_PASSWORD_RESET_BLOCKED', entityId: 'admin-1' }),
    );

    // Rate limit enforcement (cooldown, hourly, daily)
    const makeLimitedAuth = (counts: { cooldown_count: number; hour_count: number; day_count: number }) =>
      new AuthService(
        { query: jest.fn().mockResolvedValueOnce([counts]), execute } as unknown as DatabaseService,
        { ...baseConfig, NODE_ENV: 'development' },
        audit,
        smsProvider,
        undefined,
        undefined,
        undefined,
        emailProvider,
      );

    await expect(
      makeLimitedAuth({ cooldown_count: 1, hour_count: 1, day_count: 1 }).requestPasswordResetOtp({
        channel: 'EMAIL',
        identifier: 'cust@example.com',
      }),
    ).rejects.toMatchObject({ status: HttpStatus.TOO_MANY_REQUESTS });

    await expect(
      makeLimitedAuth({ cooldown_count: 0, hour_count: 3, day_count: 3 }).requestPasswordResetOtp({
        channel: 'EMAIL',
        identifier: 'cust@example.com',
      }),
    ).rejects.toMatchObject({ status: HttpStatus.TOO_MANY_REQUESTS });

    await expect(
      makeLimitedAuth({ cooldown_count: 0, hour_count: 0, day_count: 8 }).requestPasswordResetOtp({
        channel: 'EMAIL',
        identifier: 'cust@example.com',
      }),
    ).rejects.toMatchObject({ status: HttpStatus.TOO_MANY_REQUESTS });

    // Email provider failure returns 502 and does not insert password_reset_otps row
    const failDb = {
      query: jest
        .fn()
        .mockResolvedValueOnce([{ cooldown_count: 0, hour_count: 0, day_count: 0 }])
        .mockResolvedValueOnce([
          { id: 'u1', email: 'cust@example.com', full_name: 'Cust', role: 'CUSTOMER', status: 'ACTIVE' },
        ]),
      execute,
    } as unknown as DatabaseService;
    const failingEmail: EmailProvider = {
      sendPasswordResetOtp: jest.fn().mockRejectedValue(new Error('SMTP down')),
    };
    const authFail = new AuthService(
      failDb,
      { ...baseConfig, NODE_ENV: 'development' },
      audit,
      smsProvider,
      undefined,
      undefined,
      undefined,
      failingEmail,
    );
    let err: unknown;
    try {
      await authFail.requestPasswordResetOtp({ channel: 'EMAIL', identifier: 'cust@example.com' });
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(HttpException);
    expect((err as HttpException).getStatus()).toBe(HttpStatus.BAD_GATEWAY);
    expect(execute).not.toHaveBeenCalled();

    // Production hides devOtpPreview
    const prodDb = {
      query: jest
        .fn()
        .mockResolvedValueOnce([{ cooldown_count: 0, hour_count: 0, day_count: 0 }])
        .mockResolvedValueOnce([
          { id: 'u1', email: 'cust@example.com', full_name: 'Cust', role: 'CUSTOMER', status: 'ACTIVE' },
        ]),
      execute,
    } as unknown as DatabaseService;
    const authProd = new AuthService(
      prodDb,
      { ...baseConfig, NODE_ENV: 'production' },
      audit,
      smsProvider,
      undefined,
      undefined,
      undefined,
      emailProvider,
    );
    const prodRes = await authProd.requestPasswordResetOtp({
      channel: 'EMAIL',
      identifier: 'cust@example.com',
    });
    expect(prodRes.accepted).toBe(true);
    expect((prodRes as { devOtpPreview?: string }).devOtpPreview).toBeUndefined();
    expect(emailProvider.sendPasswordResetOtp).toHaveBeenCalledTimes(1);
  });

  test('resetAdminPassword CLI helper updates password, revokes refresh tokens, and audits', async () => {
    const query = jest.fn().mockResolvedValueOnce([
      [{ id: 'admin-uuid', role: 'ADMIN', status: 'ACTIVE' }],
    ]);
    const execute = jest.fn().mockResolvedValue({ affectedRows: 1 });
    const beginTransaction = jest.fn().mockResolvedValue(undefined);
    const commit = jest.fn().mockResolvedValue(undefined);
    const rollback = jest.fn().mockResolvedValue(undefined);

    const res = await resetAdminPassword(
      { query, execute, beginTransaction, commit, rollback },
      { email: 'Admin@Dezzlr.Local', newPassword: 'NewStrongAdminPass!2026' },
    );
    expect(res).toEqual({ userId: 'admin-uuid', email: 'admin@dezzlr.local' });
    expect(commit).toHaveBeenCalledTimes(1);
    expect(rollback).not.toHaveBeenCalled();

    const updateUserCall = execute.mock.calls.find(([sql]) =>
      String(sql).includes('UPDATE users SET password_hash'),
    );
    expect(updateUserCall).toBeDefined();
    const newHash = String((updateUserCall?.[1] as unknown[])[0]);
    expect(verifyPassword('NewStrongAdminPass!2026', newHash)).toBe(true);
    expect(
      execute.mock.calls.some(([sql]) => String(sql).includes('UPDATE refresh_tokens SET revoked_at')),
    ).toBe(true);
    expect(
      execute.mock.calls.some(([sql]) => String(sql).includes('ADMIN_PASSWORD_RESET_CLI')),
    ).toBe(true);

    // Rejects unknown admin
    const emptyConn = {
      query: jest.fn().mockResolvedValueOnce([[]]),
      execute: jest.fn(),
      beginTransaction: jest.fn().mockResolvedValue(undefined),
      commit: jest.fn(),
      rollback: jest.fn().mockResolvedValue(undefined),
    };
    await expect(
      resetAdminPassword(emptyConn, {
        email: 'missing@dezzlr.local',
        newPassword: 'ValidAdminPass!123',
      }),
    ).rejects.toThrow(/No ADMIN user found/);
    expect(emptyConn.rollback).toHaveBeenCalledTimes(1);
  });

  test('email verification OTP HMAC and purpose separation (PASSWORD_RESET vs PASSWORD_CHANGE)', () => {
    const secret = 'test-otp-hmac-secret-32-chars-minimum';
    const emailHash = hashEmailVerificationOtp(secret, 'otp-e1', 'user-1', 'user@example.com', '112233');
    expect(emailHash).toHaveLength(64);
    expect(
      verifyEmailVerificationOtpHash(secret, 'otp-e1', 'user-1', 'user@example.com', '112233', emailHash),
    ).toBe(true);
    expect(
      verifyEmailVerificationOtpHash(secret, 'otp-e1', 'user-1', 'other@example.com', '112233', emailHash),
    ).toBe(false);
    expect(
      verifyEmailVerificationOtpHash(secret, 'otp-e1', 'user-1', 'user@example.com', '999999', emailHash),
    ).toBe(false);

    // Cross-purpose replay protection between PASSWORD_RESET and PASSWORD_CHANGE
    const resetHash = hashPasswordResetOtp(
      secret,
      'otp-p1',
      'user-1',
      'EMAIL',
      'user@example.com',
      '654321',
      'PASSWORD_RESET',
    );
    expect(
      verifyPasswordResetOtpHash(
        secret,
        'otp-p1',
        'user-1',
        'EMAIL',
        'user@example.com',
        '654321',
        resetHash,
        'PASSWORD_RESET',
      ),
    ).toBe(true);
    expect(
      verifyPasswordResetOtpHash(
        secret,
        'otp-p1',
        'user-1',
        'EMAIL',
        'user@example.com',
        '654321',
        resetHash,
        'PASSWORD_CHANGE',
      ),
    ).toBe(false);
  });

  test('formatOtpEmailContent renders distinct copy for EMAIL_VERIFICATION, PASSWORD_CHANGE, and PASSWORD_RESET', () => {
    const verifyMsg = formatOtpEmailContent('246810', {
      fullName: 'Asha',
      expiresInMinutes: 10,
      purpose: 'EMAIL_VERIFICATION',
    });
    expect(verifyMsg.subject).toContain('Verify your Dezzlr email address: 246810');
    expect(verifyMsg.text).toContain('confirm your Dezzlr email address');

    const changeMsg = formatOtpEmailContent('135790', {
      fullName: 'Asha',
      expiresInMinutes: 10,
      purpose: 'PASSWORD_CHANGE',
    });
    expect(changeMsg.subject).toContain('Confirm your Dezzlr password change: 135790');
    expect(changeMsg.text).toContain('confirm changing your Dezzlr account password');

    const resetMsg = formatOtpEmailContent('987654', {
      fullName: 'Asha',
      expiresInMinutes: 10,
      purpose: 'PASSWORD_RESET',
    });
    expect(resetMsg.subject).toContain('Your Dezzlr password reset code: 987654');
  });

  test('AuthService.requestEmailOtp and requestChangePasswordOtp enforce verified-target & rate-limit guards', async () => {
    const audit = { record: jest.fn().mockResolvedValue(undefined) } as unknown as AuditService;
    const smsProvider = { sendOtp: jest.fn().mockResolvedValue(undefined) } as unknown as SmsProvider;
    const emailProvider: EmailProvider = {
      sendPasswordResetOtp: jest.fn().mockResolvedValue(undefined),
    };

    // 1. Already-verified user cannot request redundant email verification or overwrite email via requestEmailOtp
    const verifiedQueryMock = {
      query: jest.fn().mockResolvedValue([
        {
          id: 'u1',
          email: 'verified@example.com',
          email_verified_at: new Date(),
          full_name: 'Verified User',
          role: 'CUSTOMER',
          status: 'ACTIVE',
        },
      ]),
      execute: jest.fn(),
    } as unknown as DatabaseService;
    const authVerified = new AuthService(
      verifiedQueryMock,
      { ...baseConfig, NODE_ENV: 'development' },
      audit,
      smsProvider,
      undefined,
      undefined,
      undefined,
      emailProvider,
    );
    await expect(authVerified.requestEmailOtp('u1')).rejects.toMatchObject({
      status: HttpStatus.CONFLICT,
      response: expect.objectContaining({ code: 'EMAIL_ALREADY_VERIFIED' }),
    });
    await expect(authVerified.requestEmailOtp('u1', 'other@example.com')).rejects.toMatchObject({
      status: HttpStatus.CONFLICT,
      response: expect.objectContaining({ code: 'EMAIL_CHANGE_REQUIRES_PROFILE' }),
    });

    // 2. Email verification OTP rate limit enforcement
    const rateLimitedEmailDb = {
      query: jest
        .fn()
        .mockResolvedValueOnce([
          {
            id: 'u2',
            email: 'unverified@example.com',
            email_verified_at: null,
            full_name: 'Unverified',
            role: 'CUSTOMER',
            status: 'ACTIVE',
          },
        ])
        .mockResolvedValueOnce([{ cooldown_count: 1, hour_count: 1, day_count: 1 }]),
      execute: jest.fn(),
    } as unknown as DatabaseService;
    const authEmailLimited = new AuthService(
      rateLimitedEmailDb,
      { ...baseConfig, NODE_ENV: 'development' },
      audit,
      smsProvider,
      undefined,
      undefined,
      undefined,
      emailProvider,
    );
    await expect(authEmailLimited.requestEmailOtp('u2')).rejects.toMatchObject({
      status: HttpStatus.TOO_MANY_REQUESTS,
    });

    // 3. requestChangePasswordOtp blocks unverified email (EMAIL_NOT_VERIFIED) and unverified phone (PHONE_NOT_VERIFIED)
    const unverifiedChangeDb = {
      query: jest.fn().mockResolvedValue([
        {
          id: 'u2',
          email: 'unverified@example.com',
          email_verified_at: null,
          verified_phone: null,
          phone_verified_at: null,
          full_name: 'Unverified',
          role: 'CUSTOMER',
          status: 'ACTIVE',
        },
      ]),
      execute: jest.fn(),
    } as unknown as DatabaseService;
    const authChangeBlocked = new AuthService(
      unverifiedChangeDb,
      { ...baseConfig, NODE_ENV: 'development' },
      audit,
      smsProvider,
      undefined,
      undefined,
      undefined,
      emailProvider,
    );
    await expect(authChangeBlocked.requestChangePasswordOtp('u2', 'EMAIL')).rejects.toMatchObject({
      status: HttpStatus.FORBIDDEN,
      response: expect.objectContaining({ code: 'EMAIL_NOT_VERIFIED' }),
    });
    await expect(authChangeBlocked.requestChangePasswordOtp('u2', 'SMS')).rejects.toMatchObject({
      status: HttpStatus.FORBIDDEN,
      response: expect.objectContaining({ code: 'PHONE_NOT_VERIFIED' }),
    });

    // 4. Production requestEmailOtp & requestChangePasswordOtp omit devOtpPreview and pass purpose
    const prodChangeDb = {
      query: jest
        .fn()
        .mockResolvedValueOnce([
          {
            id: 'u1',
            email: 'verified@example.com',
            email_verified_at: new Date(),
            verified_phone: '+919876543210',
            phone_verified_at: new Date(),
            full_name: 'Verified User',
            role: 'CUSTOMER',
            status: 'ACTIVE',
          },
        ])
        .mockResolvedValueOnce([{ cooldown_count: 0, hour_count: 0, day_count: 0 }]),
      execute: jest.fn().mockResolvedValue({ affectedRows: 1 }),
    } as unknown as DatabaseService;
    const authProdChange = new AuthService(
      prodChangeDb,
      { ...baseConfig, NODE_ENV: 'production' },
      audit,
      smsProvider,
      undefined,
      undefined,
      undefined,
      emailProvider,
    );
    const prodChangeRes = await authProdChange.requestChangePasswordOtp('u1', 'EMAIL');
    expect(prodChangeRes.sent).toBe(true);
    expect((prodChangeRes as { devOtpPreview?: string }).devOtpPreview).toBeUndefined();
    expect(emailProvider.sendPasswordResetOtp).toHaveBeenCalledWith(
      'verified@example.com',
      expect.stringMatching(/^\d{6}$/),
      expect.objectContaining({ purpose: 'PASSWORD_CHANGE' }),
    );
  });

  test('requestEmailChangeOtp and requestPhoneChangeOtp enforce current password and target conflicts before dispatching OTP', async () => {
    const emailProvider: EmailProvider = {
      sendPasswordResetOtp: jest.fn().mockResolvedValue(undefined),
      sendSecurityNotice: jest.fn().mockResolvedValue(undefined),
    };
    const smsProvider: SmsProvider = {
      sendOtp: jest.fn().mockResolvedValue(undefined),
    };
    const audit = { record: jest.fn() } as unknown as AuditService;
    const pwdHash = hashPassword('CorrectPass1!');

    const baseUser = {
      id: 'm-1',
      email: 'owner@bakery.local',
      email_verified_at: new Date(),
      phone: '+919800000010',
      verified_phone: '+919800000010',
      password_hash: pwdHash,
      has_password_set: 1,
      full_name: 'Bakery Owner',
      role: 'MERCHANT_OWNER',
      status: 'ACTIVE',
    };

    const wrongPwdDb = {
      query: jest.fn().mockResolvedValue([baseUser]),
      execute: jest.fn().mockResolvedValue({ affectedRows: 1 }),
    } as unknown as DatabaseService;
    const authWrongPwd = new AuthService(
      wrongPwdDb,
      { ...baseConfig, NODE_ENV: 'development' },
      audit,
      smsProvider,
      undefined,
      undefined,
      undefined,
      emailProvider,
    );

    await expect(
      authWrongPwd.requestEmailChangeOtp('m-1', {
        email: 'new-owner@bakery.local',
        currentPassword: 'WrongPassword!',
      }),
    ).rejects.toMatchObject({
      status: HttpStatus.UNAUTHORIZED,
      response: expect.objectContaining({ code: 'INVALID_CURRENT_PASSWORD' }),
    });

    await expect(
      authWrongPwd.requestPhoneChangeOtp('m-1', {
        phone: '+919811112222',
        currentPassword: 'WrongPassword!',
      }),
    ).rejects.toMatchObject({
      status: HttpStatus.UNAUTHORIZED,
      response: expect.objectContaining({ code: 'INVALID_CURRENT_PASSWORD' }),
    });

    await expect(
      authWrongPwd.requestEmailChangeOtp('m-1', {
        email: 'owner@bakery.local',
        currentPassword: 'CorrectPass1!',
      }),
    ).rejects.toMatchObject({
      status: HttpStatus.CONFLICT,
      response: expect.objectContaining({ code: 'EMAIL_UNCHANGED' }),
    });

    const dupPhoneDb = {
      query: jest
        .fn()
        .mockResolvedValueOnce([baseUser])
        .mockResolvedValueOnce([{ id: 'other-user' }]),
      execute: jest.fn().mockResolvedValue({ affectedRows: 1 }),
    } as unknown as DatabaseService;
    const authDupPhone = new AuthService(
      dupPhoneDb,
      { ...baseConfig, NODE_ENV: 'development' },
      audit,
      smsProvider,
      undefined,
      undefined,
      undefined,
      emailProvider,
    );
    await expect(
      authDupPhone.requestPhoneChangeOtp('m-1', {
        phone: '09811112222',
        currentPassword: 'CorrectPass1!',
      }),
    ).rejects.toMatchObject({
      status: HttpStatus.CONFLICT,
      response: expect.objectContaining({ code: 'PHONE_ALREADY_VERIFIED' }),
    });
    expect(smsProvider.sendOtp).not.toHaveBeenCalled();

    const okEmailDb = {
      query: jest
        .fn()
        .mockResolvedValueOnce([baseUser])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ cooldown_count: 0, hour_count: 0, day_count: 0 }]),
      execute: jest.fn().mockResolvedValue({ affectedRows: 1 }),
    } as unknown as DatabaseService;
    const authOk = new AuthService(
      okEmailDb,
      { ...baseConfig, NODE_ENV: 'production' },
      audit,
      smsProvider,
      undefined,
      undefined,
      undefined,
      emailProvider,
    );
    const reqRes = await authOk.requestEmailChangeOtp('m-1', {
      email: 'new-owner@bakery.local',
      currentPassword: 'CorrectPass1!',
    });
    expect(reqRes.sent).toBe(true);
    expect(reqRes.email).toBe('new-owner@bakery.local');
    expect((reqRes as { devOtpPreview?: string }).devOtpPreview).toBeUndefined();
    expect(emailProvider.sendPasswordResetOtp).toHaveBeenCalledWith(
      'new-owner@bakery.local',
      expect.stringMatching(/^\d{6}$/),
      expect.objectContaining({ purpose: 'EMAIL_VERIFICATION' }),
    );
  });
});
