import test from 'node:test';
import assert from 'node:assert/strict';
import { summarize, deliver } from '../deploy/watch.mjs';

test('only counts leave the host for HTTP and business failures', async () => {
  const logs = 'noise\n{"event":"http_request","statusCode":502,"path":"private"}\n{"event":"http_request","statusCode":200}';
  const report = summarize('1\t2\t3\t4\n', logs);
  assert.deepEqual(report, { payments: 1, refunds: 2, jobs: 3, webhooks: 4, http5xx: 1 });
  assert.throws(() => summarize('', ''));
  await assert.rejects(deliver('http://example.invalid', report));
  await assert.rejects(deliver('https://example.invalid', report, async (_, request) => {
    assert.equal(request.redirect, 'error');
    assert.deepEqual(JSON.parse(request.body), report);
    return { ok: false };
  }), /rejected/);
});
