import { randomBytes } from 'node:crypto';
import { Test } from '@nestjs/testing';
import { SmsModule } from '../../src/common/sms/sms.module';
import { SMS_PROVIDER, SmsProvider } from '../../src/common/sms/sms-provider.interface';
import { validateEnvObject } from '../../src/config/env';
import { DatabaseModule } from '../../src/database/database.module';
import { APP_CONFIG, DatabaseService } from '../../src/database/database.service';

const staging = {
  NODE_ENV: 'production',
  DB_NAME: 'dezzlr_staging',
  CORS_ORIGINS: 'https://staging.dezzlr.com,https://staging-merchant.dezzlr.com,https://staging-admin.dezzlr.com',
  RAZORPAY_KEY_ID: 'rzp_test_' + randomBytes(8).toString('hex'),
  PAYMENT_PROVIDER: 'razorpay',
  SMS_PROVIDER: 'disabled',
  EMAIL_PROVIDER: 'disabled',
  PUSH_DELIVERY_ENABLED: 'false',
  PAYOUT_DATA_KEY: randomBytes(32).toString('base64'),
  ...Object.fromEntries([
    'JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET', 'QR_SIGNING_SECRET', 'CHECKOUT_TOKEN_SECRET',
    'DOCUMENT_SIGNING_SECRET', 'DB_PASSWORD', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET',
  ].map(key => [key, randomBytes(32).toString('hex')])),
};

test.each([
  ['SMS_PROVIDER', 'console'], ['SMS_PROVIDER', 'msg91'], ['SMS_AUTH_KEY', 'unexpected'],
  ['SMS_TEMPLATE_ID', 'unexpected'], ['SMS_SENDER_ID', 'unexpected'],
  ['SMS_ALERT_WEBHOOK_URL', 'https://example.invalid'], ['PUSH_DELIVERY_ENABLED', 'true'],
  ['EMAIL_PROVIDER', 'auto'], ['RAZORPAY_KEY_ID', 'rzp_live_' + 'x'],
  ['PAYMENT_PROVIDER', 'simulated_razorpay'], ['CORS_ORIGINS', 'https://dezzlr.com'],
  ['DB_NAME', 'dezzlr_production'], ['NODE_ENV', 'staging'],
])('public staging rejects unsafe %s', (key, value) => {
  expect(() => validateEnvObject({ ...staging, [key]: value })).toThrow();
});

test('staging SMS fails closed without a network call, preview or quota charge', async () => {
  const config = validateEnvObject(staging);
  const db = { execute: jest.fn() };
  const moduleRef = await Test.createTestingModule({ imports: [DatabaseModule, SmsModule] })
    .overrideProvider(APP_CONFIG).useValue(config)
    .overrideProvider(DatabaseService).useValue(db)
    .compile();
  const request = jest.spyOn(global, 'fetch').mockRejectedValue(new Error('unexpected request'));
  const log = jest.spyOn(console, 'log').mockImplementation(() => {});
  try {
    const provider = moduleRef.get<SmsProvider>(SMS_PROVIDER);
    await expect(provider.sendOtp('unused', 'unused')).rejects.toThrow('SMS delivery disabled');
    expect(request).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
    expect(db.execute).not.toHaveBeenCalled();
  } finally {
    request.mockRestore();
    log.mockRestore();
    await moduleRef.close();
  }
});
