import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { validateEnvObject } from '../apps/api/dist/config/env.js';

const project = 'dezzlr-test-' + randomBytes(8).toString('hex');
const env = { PATH: process.env.PATH, HOME: process.env.HOME,
  CORS_ORIGINS: 'https://shop.localhost,https://merchant.localhost,https://admin.localhost',
  PAYOUT_DATA_KEY: randomBytes(32).toString('base64'),
};
for (const key of [
  'MYSQL_ROOT_PASSWORD', 'DB_PASSWORD', 'JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET',
  'QR_SIGNING_SECRET', 'DOCUMENT_SIGNING_SECRET', 'CHECKOUT_TOKEN_SECRET',
  'RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET',
  'SMS_AUTH_KEY', 'SMS_TEMPLATE_ID', 'SMS_SENDER_ID', 'OTP_HMAC_SECRET', 'METRICS_TOKEN',
]) env[key] = randomBytes(32).toString('hex');

function compose(...args) {
  const result = spawnSync('docker', ['compose', '--env-file', '/dev/null',
    '-p', project, '-f', 'docker-compose.yml', ...args], { env, encoding: 'utf8' });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stderr.slice(-1500));
  return result.stdout;
}
const { services } = JSON.parse(compose('config', '--format', 'json'));

test('Compose passes production validation and forwards optional keys', () => {
  const config = validateEnvObject(services.api.environment);
  assert.equal(config.EMAIL_PROVIDER, "disabled");
  assert.equal(config.SMS_PROVIDER, "msg91");
  for (const key of ['OTP_HMAC_SECRET', 'METRICS_TOKEN']) assert.equal(config[key], env[key]);
});

test('missing production credentials prevent startup', () => {
  for (const key of ['CHECKOUT_TOKEN_SECRET', 'PAYOUT_DATA_KEY', 'SMS_AUTH_KEY',
    'SMS_TEMPLATE_ID', 'SMS_SENDER_ID']) {
    const value = env[key];
    env[key] = '';
    assert.throws(() => compose('config', '--quiet'), new RegExp(key));
    env[key] = value;
  }
});

