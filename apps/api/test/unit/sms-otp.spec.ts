import { HttpException, HttpStatus } from '@nestjs/common';
import { ConsoleSmsProvider } from '../../src/common/sms/console-sms.provider';
import { Msg91Provider } from '../../src/common/sms/msg91-sms.provider';
import { SmsProvider } from '../../src/common/sms/sms-provider.interface';
import { sha256Hex, verifyPhoneOtpHash } from '../../src/common/crypto';
import { getAppConfig } from '../../src/config/env';
import { DatabaseService } from '../../src/database/database.service';
import { AuditService } from '../../src/modules/audit/audit.service';
import { ObservabilityService } from '../../src/modules/observability/observability.service';
import { AuthService } from '../../src/modules/auth/auth.service';

describe('SMS Provider & OTP Hardening Unit Tests', () => {
  const baseConfig = getAppConfig(true);

  test('AuthService.requestPhoneOtp invokes SmsProvider, stores HMAC hash, and hides devOtpPreview in production', async () => {
    const query = jest.fn().mockResolvedValue([
      { cooldown_count: 0, hour_count: 0, day_count: 0 },
    ]);
    const execute = jest.fn().mockResolvedValue({ affectedRows: 1 });
    const db = { query, execute } as unknown as DatabaseService;
    const audit = { record: jest.fn() } as unknown as AuditService;
    const sendOtp = jest.fn().mockResolvedValue(undefined);
    const smsProvider: SmsProvider = { sendOtp };

    const authDev = new AuthService(
      db,
      { ...baseConfig, NODE_ENV: 'development' },
      audit,
      smsProvider,
    );

    const devRes = await authDev.requestPhoneOtp('user-123', '09876543210');
    expect(devRes.sent).toBe(true);
    expect(devRes.phone).toBe('+919876543210');
    expect(devRes.devOtpPreview).toMatch(/^\d{6}$/);
    expect(sendOtp).toHaveBeenCalledTimes(1);
    expect(sendOtp).toHaveBeenCalledWith('+919876543210', devRes.devOtpPreview);

    const insertCall = execute.mock.calls.find(([sql]) =>
      String(sql).includes('INSERT INTO phone_verification_otps'),
    );
    expect(insertCall).toBeDefined();
    const storedHash = (insertCall?.[1] as unknown[])[3] as string;
    const secret = baseConfig.OTP_HMAC_SECRET ?? baseConfig.JWT_ACCESS_SECRET;
    expect(storedHash).not.toBe(sha256Hex(`user-123:+919876543210:${devRes.devOtpPreview}`));
    expect(storedHash).not.toBe(sha256Hex(devRes.devOtpPreview!));
    expect(
      verifyPhoneOtpHash(secret, 'user-123', '+919876543210', devRes.devOtpPreview!, storedHash),
    ).toBe(true);

    // Production omits devOtpPreview
    sendOtp.mockClear();
    const authProd = new AuthService(
      db,
      { ...baseConfig, NODE_ENV: 'production' },
      audit,
      smsProvider,
    );
    const prodRes = await authProd.requestPhoneOtp('user-123', '9876543210');
    expect(prodRes.sent).toBe(true);
    expect(prodRes.devOtpPreview).toBeUndefined();
    expect(sendOtp).toHaveBeenCalledWith('+919876543210', expect.stringMatching(/^\d{6}$/));
  });

  test('AuthService.requestPhoneOtp reports error and does not persist OTP or report sent:true when provider fails', async () => {
    const query = jest.fn().mockResolvedValue([
      { cooldown_count: 0, hour_count: 0, day_count: 0 },
    ]);
    const execute = jest.fn().mockResolvedValue({ affectedRows: 1 });
    const db = { query, execute } as unknown as DatabaseService;
    const audit = { record: jest.fn() } as unknown as AuditService;
    const obs = new ObservabilityService();
    const log = jest.spyOn(obs, 'log').mockImplementation(() => {});
    const smsProvider: SmsProvider = {
      sendOtp: jest.fn().mockRejectedValue(new Error('MSG91 timeout')),
    };

    const auth = new AuthService(
      db,
      { ...baseConfig, NODE_ENV: 'development' },
      audit,
      smsProvider,
      obs,
    );

    let thrown: unknown;
    try {
      await auth.requestPhoneOtp('user-123', '+919876543210');
    } catch (err) {
      thrown = err;
    }

    expect(thrown).toBeInstanceOf(HttpException);
    expect((thrown as HttpException).getStatus()).toBe(HttpStatus.BAD_GATEWAY);
    expect(execute).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith('error', 'sms_otp_delivery_failed');
    expect(JSON.stringify(log.mock.calls)).not.toContain('MSG91 timeout');
  });

  test('AuthService.requestPhoneOtp enforces 30s cooldown, 3/hour, and 8/day limits', async () => {
    const execute = jest.fn().mockResolvedValue({ affectedRows: 1 });
    const audit = { record: jest.fn() } as unknown as AuditService;
    const smsProvider: SmsProvider = { sendOtp: jest.fn().mockResolvedValue(undefined) };

    const makeAuth = (counts: { cooldown_count: number; hour_count: number; day_count: number }) =>
      new AuthService(
        { query: jest.fn().mockResolvedValue([counts]), execute } as unknown as DatabaseService,
        { ...baseConfig, NODE_ENV: 'development' },
        audit,
        smsProvider,
      );

    await expect(
      makeAuth({ cooldown_count: 1, hour_count: 1, day_count: 1 }).requestPhoneOtp(
        'u1',
        '9876543210',
      ),
    ).rejects.toMatchObject({ status: HttpStatus.TOO_MANY_REQUESTS });

    await expect(
      makeAuth({ cooldown_count: 0, hour_count: 3, day_count: 3 }).requestPhoneOtp(
        'u1',
        '9876543210',
      ),
    ).rejects.toMatchObject({ status: HttpStatus.TOO_MANY_REQUESTS });

    await expect(
      makeAuth({ cooldown_count: 0, hour_count: 0, day_count: 8 }).requestPhoneOtp(
        'u1',
        '9876543210',
      ),
    ).rejects.toMatchObject({ status: HttpStatus.TOO_MANY_REQUESTS });

    expect(smsProvider.sendOtp).not.toHaveBeenCalled();
  });

  test('Msg91Provider calls MSG91 Flow HTTP API and throws on HTTP or API errors', async () => {
    const originalFetch = global.fetch;
    const fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;

    try {
      const provider = new Msg91Provider({
        ...baseConfig,
        SMS_PROVIDER: 'msg91',
        SMS_AUTH_KEY: 'test-msg91-key',
        SMS_TEMPLATE_ID: 'tmpl-123',
        SMS_SENDER_ID: 'DEZZLR',
      }, { execute: jest.fn().mockResolvedValue({ affectedRows: 1 }) } as unknown as DatabaseService);

      fetchMock.mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ type: 'success', message: '3462736d...' }),
      });

      await provider.sendOtp('+919876543210', '654321');
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(url).toBe('https://control.msg91.com/api/v5/flow');
      expect(init.method).toBe('POST');
      expect((init.headers as Record<string, string>).authkey).toBe('test-msg91-key');
      const body = JSON.parse(String(init.body));
      expect(body.template_id).toBe('tmpl-123');
      expect(body.sender).toBe('DEZZLR');
      expect(body.recipients[0]).toMatchObject({
        mobiles: '919876543210',
        otp: '654321',
      });

      fetchMock.mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ type: 'error', message: 'Invalid template id' }),
      });
      await expect(provider.sendOtp('+919876543210', '654321')).rejects.toThrow(
        /Invalid template id/,
      );

      fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({}) });
      await expect(provider.sendOtp('+919876543210', '654321')).rejects.toThrow(/acceptance/);

      fetchMock.mockResolvedValueOnce({
        ok: false,
        status: 401,
        text: async () => 'Unauthorized',
      });
      await expect(provider.sendOtp('+919876543210', '654321')).rejects.toThrow(/HTTP 401/);
    } finally {
      global.fetch = originalFetch;
    }
  });

  test('ConsoleSmsProvider works in dev/test and refuses production', async () => {
    const devProvider = new ConsoleSmsProvider({ ...baseConfig, NODE_ENV: 'test' });
    await expect(devProvider.sendOtp('+919876543210', '123456')).resolves.toBeUndefined();

    const prodProvider = new ConsoleSmsProvider({ ...baseConfig, NODE_ENV: 'production' });
    await expect(prodProvider.sendOtp('+919876543210', '123456')).rejects.toThrow(/production/);
  });
});

it('does not wait for an alert receiver or send to an insecure destination', async () => {
  const transport = jest.spyOn(globalThis, 'fetch').mockImplementation(async target =>
    String(target).includes('alerts.example.invalid') ? new Promise<Response>(() => {})
      : Response.json({ type: 'success' }));
  try {
    for (const url of [undefined, 'http://alerts.example.invalid', 'https://alerts.example.invalid']) {
      const settings = { ...getAppConfig(true), SMS_AUTH_KEY: 'fixture', SMS_TEMPLATE_ID: 'fixture',
        SMS_SENDER_ID: 'fixture', SMS_ALERT_WEBHOOK_URL: url };
      const provider = new Msg91Provider(settings, {
        execute: jest.fn().mockResolvedValue({ affectedRows: 1, insertId: 150 }),
      } as unknown as DatabaseService);
      await provider.sendOtp('+919000000000', '000000');
    }
    const hooks = transport.mock.calls.filter(([target]) => String(target).includes('alerts.example.invalid'));
    expect(hooks).toHaveLength(1);
    expect(String(hooks[0]![0])).toMatch(/^https:/);
    expect(hooks[0]![1]).toMatchObject({ method: 'POST', redirect: 'error', signal: expect.anything() });
  } finally {
    transport.mockRestore();
  }
});
