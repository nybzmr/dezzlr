import { preview } from 'vite';
import { chromium } from 'playwright-core';
import { fileURLToPath } from 'node:url';

export async function measurePage(target) {
  const server = await preview({
    configFile: false,
    root: fileURLToPath(new URL('../../../customer-web/', import.meta.url)),
    preview: {
      host: '127.0.0.1',
      port: 4173,
      proxy: { '/api': target, '^/assets/food-': target },
    },
  });
  let browser;
  try {
    browser = await chromium.launch({ channel: 'chrome' });
    console.log('Chrome', browser.version());
    for (let i = 0; i < 5; i++) {
      const page = await browser.newPage({
        viewport: { width: 390, height: 844 },
      });
      const session = await page.context().newCDPSession(page);
      await session.send('Network.enable');
      await session.send('Network.emulateNetworkConditions', {
        offline: false,
        latency: 100,
        downloadThroughput: 200000,
        uploadThroughput: 100000,
      });
      await page.goto(server.resolvedUrls.local[0], {
        waitUntil: 'domcontentloaded',
      });
      await page.locator('a[href^="/stores/"]').first().waitFor();
      console.log(
        'page',
        JSON.stringify(
          await page.evaluate(() => ({
            visibleMs: Math.round(performance.now()),
            jsBytes: performance
              .getEntriesByType('resource')
              .filter((r) => r.name.endsWith('.js'))
              .reduce((n, r) => n + r.encodedBodySize, 0),
          })),
        ),
      );
      await page.close();
    }
  } finally {
    await browser?.close();
    server.httpServer.close();
  }
}
