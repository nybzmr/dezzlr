import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

const profiles = JSON.parse(readFileSync('apps/customer-mobile/eas.json')).build;
for (const [stage, profile, customer, prefix] of [
  ['production', 'production', 'dezzlr.com', ''],
  ['staging', 'preview', 'staging.dezzlr.com', 'staging-'],
]) {
  test(stage + ' Caddy hosts, browser origins and Expo agree', () => {
    const env = parseEnv(readFileSync('deploy/' + stage + '.env.example', 'utf8'));
    const hosts = ['CUSTOMER', 'MERCHANT', 'ADMIN', 'API'].map(k => env[k + '_DOMAIN']);
    assert.deepEqual(hosts, [customer, ...['merchant', 'admin', 'api'].map(k => prefix + k + '.dezzlr.com')]);
    assert.equal(env.CORS_ORIGINS, hosts.slice(0, 3).map(h => 'https://' + h).join(','));
    assert.equal(profiles[profile].env.EXPO_PUBLIC_API_URL, 'https://' + hosts[3] + '/api/v1');
  });
}
