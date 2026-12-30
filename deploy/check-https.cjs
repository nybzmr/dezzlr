// Run inside the disposable API container using only this test project's CA.
const https = require('node:https');
const assert = require('node:assert/strict');
const ca = process.argv[1];
const privateStaging = process.argv[2] === '--private-staging';
const origin = privateStaging ? 'https://shop.localhost:8443' : 'https://shop.localhost';

function get(host, path, status = 200) {
  return new Promise((resolve, reject) => {
    https.get({
      hostname: 'web', servername: host, headers: { Host: host }, path, ca,
      timeout: 10000,
    }, res => {
      if (res.statusCode !== status) {
        reject(new Error(`${host}${path} returned ${res.statusCode}`));
      }
      if (status === 200 && res.headers['content-type']?.startsWith('text/html')) {
        const policy = res.headers['content-security-policy'] ?? '';
        const scripts = policy.split(';').find(rule => rule.trim().startsWith('script-src '));
        assert.ok(scripts?.includes("'self'"), host + ' must allow its own application bundle');
        assert.ok(!scripts.includes("'unsafe-inline'"));
        assert.equal(scripts.includes('https://checkout.razorpay.com'), host === 'shop.localhost');
        assert.match(policy, /object-src 'none'/);
        assert.match(policy, /frame-ancestors 'none'/);
        assert.equal(res.headers['x-content-type-options'], 'nosniff');
      }
      let body = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => resolve(body));
    }).on('timeout', function () { this.destroy(new Error('HTTPS timeout')); })
      .on('error', reject);
  });
}

async function checkRegistration() {
  const { randomBytes, randomUUID } = require('node:crypto');
  const { DatabaseService } = require('./apps/api/dist/database/database.service.js');
  const requestId = randomUUID();
  const host = 'shop.localhost';
  const { address, status, headers } = await new Promise((resolve, reject) => {
    const req = https.request({
      hostname: 'web', servername: host, ca, method: 'POST', timeout: 10000,
      path: '/api/v1/auth/register/customer',
      headers: {
        Host: privateStaging ? host + ':8443' : host, Origin: origin, 'X-Request-Id': requestId,
        'Content-Type': 'application/json', 'X-Client-Surface': 'customer',
      },
    }, res => {
      const address = res.socket.localAddress;
      res.resume();
      res.on('end', () => resolve({ address, status: res.statusCode, headers: res.headers }));
    });
    req.on('error', reject).on('timeout', () => req.destroy(new Error('Registration timeout')));
    req.end(JSON.stringify({
      noticeVersion:'pilot-1', email: 'proxy-' + requestId + '@example.invalid', fullName: 'Test Customer',
      password: randomBytes(24).toString('hex'),
    }));
  });
  assert.equal(status, 201);
  assert.equal(headers['x-request-id'], requestId);
  assert.equal(headers['access-control-allow-origin'], origin);
  const cookie = headers['set-cookie']?.find(value => value.startsWith('dezzlr_refresh_customer='));
  assert.ok(cookie);
  assert.doesNotMatch(cookie, /;\s*domain=/i);
  for (const flag of ['Secure', 'HttpOnly', 'SameSite=Lax', 'Path=/api/v1/auth']) {
    assert.ok(cookie.split('; ').includes(flag), 'Missing cookie attribute ' + flag);
  }
  const db = new DatabaseService();
  try {
    const rows = await db.query(
      "SELECT ip_address FROM audit_logs WHERE action = 'USER_REGISTERED' AND request_id = ?",
      [requestId],
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0].ip_address, address);
  } finally {
    await db.onModuleDestroy();
  }
}

async function check() {
  if (privateStaging) {
    assert.equal(process.env.NODE_ENV, 'staging');
    assert.equal(process.env.DB_NAME, 'dezzlr_staging');
    assert.equal(process.env.PAYMENT_PROVIDER, 'simulated_razorpay');
    assert.equal(process.env.SMS_PROVIDER, 'console');
    assert.equal(process.env.PUSH_DELIVERY_ENABLED, 'false');
    assert.equal(process.env.EMAIL_PROVIDER, 'disabled');
    assert.ok(!process.env.SMS_AUTH_KEY && !process.env.RAZORPAY_KEY_SECRET);
  }
  await checkRegistration();
  for (const [host, title] of [
    ['shop.localhost', 'Dezzlr — Fresh Bakery'],
    ['merchant.localhost', 'Dezzlr Merchant'],
    ['admin.localhost', 'Dezzlr Admin'],
    ['api.localhost', null],
  ]) {
    const config = JSON.parse(await get(host, '/api/v1/config/public'));
    assert.equal(config.providerMode, privateStaging ? 'simulated' : 'razorpay');
    assert.equal(config.googleAuth.enabled, privateStaging);
    if (privateStaging) assert.equal(config.googleAuth.mode, 'simulated');
    assert.equal(config.emailOtpEnabled, false);
    assert.match(await get(host, '/assets/food-bakery.svg'), /<svg/);
    if (title) {
      const html = await get(host, '/');
      assert.ok(html.includes('<title>' + title));
      assert.equal(await get(host, '/orders/123'), html);
      const script = html.match(/src="(\/assets\/[^"]+\.js)"/)[1];
      assert.ok((await get(host, script)).length > 1000);
      await get(host, '/assets/missing.js', 404);
    } else {
      await get(host, '/metrics', 404);
      await get(host, '/ready', 404);
    }
  }
}
check().catch(error => { console.error(error); process.exitCode = 1; });
