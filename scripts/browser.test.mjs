import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { createServer, preview } from 'vite';
import { NestFactory } from '@nestjs/core';

const host = '127.0.0.1';
const portals = { 'customer-web': 5173, merchant: 5174, admin: 5175 };
const origin = name => 'http://' + host + ':' + portals[name];
const errors = [];
const button = (page, name) => page.getByRole('button', { name }).first();

async function submit(page, name, path, expected) {
  const [response] = await Promise.all([
    page.waitForResponse(r => r.url().endsWith(path) && r.request().method() === 'POST'),
    name ? button(page, name).click() : page.locator('button[type=submit]').first().click(),
  ]);
  if (expected) assert.equal(response.status(), expected, path);
  else assert(response.ok(), path + ' returned ' + response.status());
  return response;
}

async function open(browser, portal) {
  const page = await browser.newPage({
    viewport: { width: portal === 'admin' ? 1280 : 360, height: 840 },
    serviceWorkers: 'block',
  });
  page.setDefaultTimeout(10000);
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => new URL(route.request().url()).origin === origin(portal)
    ? route.continue() : route.abort());
  await page.goto(origin(portal) + (portal === 'customer-web' ? '/account' : '/'));
  return page;
}

const browserPassword = randomUUID();

async function signIn(page, user, password) {
  const email = user + '@dezzlr.local';
  password ??= browserPassword;
  await page.locator('input[type=email]').first().fill(email);
  await page.locator('input[type=password]').first().fill(password);
  await submit(page, null, '/auth/login', 200);
}

async function checkLayout(page, label) {
  await page.locator('main').first().waitFor();
  await page.waitForLoadState('networkidle');
  for (const width of [360, 1280]) {
    await page.setViewportSize({ width, height: 840 });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert(overflow < 2, label + ' overflows by ' + overflow + ' at ' + width);
  }
}

async function checkRoutes(page, portal, paths) {
  for (const path of paths) {
    await page.goto(origin(portal) + path);
    await checkLayout(page, portal + path);
    assert.equal(new URL(page.url()).pathname, path);
  }
  await page.setViewportSize({ width: 360, height: 840 });
  console.log('PASS narrow and desktop layouts for ' + portal);
}

async function recoverAndRelist(page) {
  await button(page, /Forgot password/i).click();
  await page.locator('input[type=tel]').fill('+919800000010');
  assert.equal(await button(page, /Email OTP/).count(), 0);
  const otp = await submit(page, /Send 6-Digit OTP/, '/forgot/request-otp');
  await page.getByPlaceholder('Enter 6-digit OTP').fill((await otp.json()).devOtpPreview);
  await button(page, /Verify OTP/).click();
  const password = randomUUID() + 'Aa1!';
  await page.getByPlaceholder(/New password \(/).fill(password);
  await page.getByPlaceholder('Confirm new password').fill(password);
  await submit(page, /Save New Password/, '/auth/password/reset');
  await page.getByText(/Password reset successful/).waitFor();
  await signIn(page, 'bakery', password);
  await page.goto(origin('merchant') + '/listings');
  await button(page, /Past Slots/).click();
  await page.getByRole('link', { name: 'Relist' }).first().click();
  await button(page, /Tomorrow/).click();
  await page.locator('#listing-slot-start').selectOption('20:45');
  await page.locator('#listing-selling-price').fill('45.75');
  const published = await submit(page, /Publish New Slot/, '/republish');
  assert.equal(published.request().postDataJSON().discountedPricePaise, 4575);
  await page.waitForURL('**/listings');
  await checkRoutes(page, 'merchant', ['/', '/listings', '/listings/new', '/scan', '/no-shows', '/payouts',
    '/store/profile', '/store/kyc', '/store/staff', '/security']);
  console.log('PASS merchant SMS reset, login and relist');
}

async function checkout(page, db) {
  await page.getByText('Create Account', { exact: true }).click();
  await page.getByRole('checkbox',{name:/privacy notice/}).check();
  await page.locator('input[type=text]').first().fill('Test Buyer');
  await page.locator('input[type=email]').fill('buyer@example.invalid');
  await page.locator('input[type=password]').fill(randomUUID() + 'Aa1!');
  await page.locator('button[type=submit]').click();
  await button(page, /Verify Mobile Number/).click();
  await page.locator('input[type=tel]').fill('+919911223344');
  const otp = await submit(page, /Send OTP/, '/phone/request-otp');
  await page.locator('input[inputmode=numeric]').fill((await otp.json()).devOtpPreview);
  await page.locator('button[type=submit]').click();
  await page.getByText('Verified mobile number ready for instant checkout.').waitFor();
  await page.goto(origin('customer-web'));
  await page.locator('article a[href$="0201"]').click();
  await page.locator('a[href^="/listings/"]').first().click();
  await button(page, /Review basket/).click();
  await button(page, /Confirm & Pay/).waitFor();
  // Change only this disposable fixture after the customer has seen the basket.
  await db.execute("UPDATE platform_settings SET fee_min_paise = 1600, fee_max_paise = 1600 WHERE id = 'default'");
  const initiations = [];
  page.on('request', r => {
    if (r.url().endsWith('/payment/initiate')) initiations.push(r.url());
  });
  const order = await (await submit(page, /Confirm & Pay/, '/reservations', 201)).json();
  assert.equal(order.reservationFeePaise, 1600);
  await page.getByText(/The price or pickup time changed/).waitFor();
  await button(page, /Pay Now/).waitFor();
  assert.equal(initiations.length, 0);
  await button(page, /Pay Now/).click();
  await page.locator('select').selectOption('failure');
  await button(page, /Confirm payment/).click();
  await page.getByText('Payment failed. You can retry until the hold expires.').waitFor();
  await button(page, /Retry Payment|Pay Now/).click();
  const confirmed = page.waitForResponse(async r => r.url().endsWith('/orders/my') && r.ok()
    && (await r.json()).some(o => o.id === order.id && o.status === 'CONFIRMED'));
  await button(page, /Confirm payment/).click();
  await page.getByText('Payment confirmed! Show your QR ticket at pickup.').first().waitFor();
  const paid = (await (await confirmed).json()).find(o => o.id === order.id);
  assert(paid.pickupCode);
  assert.equal(paid.totalPayablePaise, order.totalPayablePaise);
  await page.getByText(paid.pickupCode, { exact: true }).first().waitFor();
  await checkRoutes(page, 'customer-web', ['/', '/orders', '/impact', '/help', '/account', '/account/profile',
    '/account/location', '/account/security', '/account/delete', '/legal/privacy', '/legal/terms', '/legal/refunds']);
  await page.goto(origin('customer-web') + '/account');
  await page.getByText(/1 paid order · 0 collected/).waitFor();
  await page.goto(origin('customer-web'));
  await page.getByPlaceholder(/Search bakeries/).fill('buns');
  await page.locator('article a[href^="/listings/"]').first().waitFor();
  await page.locator('article a[href*="q=buns"]').first().click();
  await page.getByRole('searchbox').waitFor();
  assert.equal(await page.getByRole('searchbox').inputValue(), 'buns');
  await checkLayout(page, 'store');
  const badge = page.locator('[data-dietary-type]').first();
  assert(await badge.evaluate(el => el.clientWidth < 144 && el.scrollWidth <= el.clientWidth));
  await page.locator('a[href^="/listings/"]').first().click();
  await checkLayout(page, 'item');
  console.log('PASS signup, SMS verification, discovery, payment retry and ticket');
  return paid;
}

async function collect(staff, order) {
  await signIn(staff, 'staff');
  await staff.goto(origin('merchant') + '/scan');
  const input = staff.locator('input[placeholder]').first();
  await input.fill(order.pickupCode);
  await submit(staff, /Inspect QR/, '/qr/inspect', 200);
  await submit(staff, /Hand over/, '/qr/collect', 200);
  await input.fill(order.pickupCode);
  await submit(staff, /Inspect QR/, '/qr/inspect', 409);
  console.log('PASS staff inspection, collection and replay rejection');
}

async function refund(customer, admin, order) {
  await customer.goto(origin('customer-web') + '/orders');
  await button(customer, /Past ·/).click();
  await button(customer, /Report a problem/).click();
  await customer.locator('select').selectOption('WRONG_FOOD');
  await customer.locator('textarea').fill('Test order missing buns from pickup.');
  await submit(customer, /Submit Report/, '/dispute');
  await signIn(admin, 'admin');
  const jobs = /\/api\/v1\/admin\/jobs$/;
  await admin.locator('nav').getByText('Operations Dashboard').first().waitFor();
  await admin.waitForLoadState('networkidle');
  await admin.route(jobs, route => route.fulfill({ status: 503, json: { message: 'Test outage' } }));
  await admin.locator('nav').getByText('Background Jobs').first().click();
  await admin.getByText('This section could not be loaded.').waitFor();
  await admin.unroute(jobs);
  await button(admin, /^Retry$/).click();
  await admin.getByText('This section could not be loaded.').waitFor({state:'hidden'});
  for (const tab of ['Operations Dashboard', 'Orders & Refunds', 'Payouts', 'Settlements & Finance',
    'Merchants & KYC', 'Profile Requests', 'Listings Moderation', 'Users', 'Food Safety', 'Support Desk',
    'Background Jobs', 'Audit Logs', 'Settings']) {
    await admin.locator('nav').getByText(tab, {exact:true}).first().click();
    await checkLayout(admin, tab);
  }
  console.log('PASS narrow and desktop admin sections and error recovery');
  const queue = /\/api\/v1\/admin\/disputes(\?.*)?$/;
  await admin.route(queue, route => route.fulfill({ status: 503, json: { message: 'Test outage' } }));
  await button(admin, /Disputes/).click();
  await admin.getByText(/Could not load disputes/).waitFor();
  assert.equal(await admin.getByText(/No disputes match/).count(), 0);
  await admin.unroute(queue);
  await admin.getByRole('button', { name: 'Refresh', exact: true }).click();
  const row = admin.locator('div').filter({ hasText: 'Test order missing buns' })
    .filter({ has: admin.getByRole('button', { name: /Refund in full/ }) }).last();
  await row.getByRole('button', { name: /Refund in full/ }).click();
  await admin.getByText(order.orderNumber, { exact: false }).first().waitFor();
  await submit(admin, /Confirm Resolution/, '/resolve');
  // The real worker processes the simulated refund asynchronously.
  for (let i = 0; i < 15; i++) {
    const [response] = await Promise.all([
      customer.waitForResponse(r => r.url().endsWith('/orders/my') && r.ok()),
      button(customer, /Refresh/).click(),
    ]);
    const updated = (await response.json()).find(o => o.id === order.id);
    if (updated.status === 'REFUNDED') {
      assert.equal(updated.refundedPaise, order.totalPayablePaise);
      console.log('PASS customer dispute, admin resolution and full refund');
      return;
    }
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  assert.fail('Refund did not complete');
}

assert.equal(process.env.DB_HOST, host);
assert.equal(process.env.DB_NAME, 'dezzlr_test');
assert.equal(process.env.NODE_ENV, 'test');
const tmp = await mkdtemp(join(tmpdir(), 'dezzlr-browser-'));
Object.assign(process.env, {
  CORS_ORIGINS: Object.keys(portals).map(origin).join(','),
  EMAIL_PROVIDER: 'disabled', PUSH_DELIVERY_ENABLED: 'false', SMS_ALERT_WEBHOOK_URL: '',
  JOB_WORKER_ENABLED: 'true', JOB_POLL_INTERVAL_MS: '500', PRIVATE_UPLOAD_DIR: join(tmp, 'private'),
});
const servers = [];
let app, browser;
try {
  const { getAppConfig } = await import('../apps/api/dist/config/env.js');
  const { runMigrations } = await import('../apps/api/dist/database/migrator.js');
  const { runSeed } = await import('../apps/api/dist/database/seed.js');
  const { configureApp } = await import('../apps/api/dist/app.bootstrap.js');
  const { AppModule } = await import('../apps/api/dist/app.module.js');
  const config = getAppConfig(true);
  assert.equal(config.PAYMENT_PROVIDER, 'simulated_razorpay');
  assert.equal(config.SMS_PROVIDER, 'console');
  await runMigrations(config);
  await runSeed(config, browserPassword);
  app = await NestFactory.create(AppModule, { rawBody: true, logger: ['error'], abortOnError: false });
  configureApp(app, config);
  await app.listen(0, host);
  for (const [name, port] of Object.entries(portals)) {
    // The payment simulator is deliberately excluded from customer production bundles.
    if (name === 'customer-web') {
      const api = await app.getUrl();
      const server = await createServer({
        root: 'apps/' + name, envFile: false,
        server: { host, port, strictPort: true, hmr: false, proxy: { '/api': api, '/assets': api } },
      });
      servers.push(server);
      await server.listen();
      continue;
    }
    servers.push(await preview({
      configFile: false, root: 'apps/' + name, envFile: false,
      preview: { host, port, strictPort: true, proxy: { '/api': await app.getUrl() } },
    }));
  }
  browser = await chromium.launch(process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' });
  await recoverAndRelist(await open(browser, 'merchant'));
  const customer = await open(browser, 'customer-web');
  const { DatabaseService } = await import('../apps/api/dist/database/database.service.js');
  const order = await checkout(customer, app.get(DatabaseService));
  await collect(await open(browser, 'merchant'), order);
  await refund(customer, await open(browser, 'admin'), order);
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await Promise.all(servers.map(server => server.close()));
  await app?.close();
  await rm(tmp, { recursive: true, force: true });
}
