import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import assert from 'node:assert/strict';
import test from 'node:test';

test('customer discovery starts with at most 160 KiB of gzip JavaScript', () => {
  const dist = new URL('../../../customer-web/dist/', import.meta.url);
  const html = readFileSync(new URL('index.html', dist), 'utf8');
  const scripts = [...html.matchAll(/(?:src|href)="\/(assets\/[^"]+\.js)"/g)];
  assert.ok(scripts.length);
  const bytes = scripts.reduce(
    (sum, [, path]) => sum + gzipSync(readFileSync(new URL(path, dist))).length,
    0,
  );
  assert.ok(bytes <= 160 * 1024, `Initial JS is ${bytes} bytes gzipped`);
});
