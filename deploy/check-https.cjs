// Run inside the disposable API container using only this test project's CA.
const https = require('node:https');
const assert = require('node:assert/strict');
const ca = process.argv[1];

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

async function check() {
  for (const [host, title] of [
    ['shop.localhost', 'Dezzlr — Fresh Bakery'],
    ['merchant.localhost', 'Dezzlr Merchant'],
    ['admin.localhost', 'Dezzlr Admin'],
    ['api.localhost', null],
  ]) {
    const config = JSON.parse(await get(host, '/api/v1/config/public'));
    assert.equal(config.providerMode, 'razorpay');
    assert.equal(config.googleAuth.enabled, false);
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
