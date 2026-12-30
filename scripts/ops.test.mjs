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

test('monitor catches retryable declines and checks the archive chain',async()=>{
  const {query} = await import('../deploy/watch.mjs');
  assert.match(query,/event_type='payment.failed'.*signature_valid=1/);
  const {verifyChain} = await import('../deploy/verify-chain.mjs');
  const files=['/snapshot/binlog.000012','/snapshot/binlog.000013'];
  const uuid='dca54163-c903-45eb-839b-9b3cda477f18';
  const source="SOURCE_LOG_FILE='binlog.000012', SOURCE_LOG_POS=122\n"+uuid+'\t2026-12-22';
  const server=uuid+'\t2026-12-23';
  verifyChain(source,server,files);
  assert.throws(()=>verifyChain(source,'other',files));
  assert.throws(()=>verifyChain(source,server,files.slice(1)));
  assert.throws(()=>verifyChain(source,server,[...files,'/snapshot/binlog.000015']));
});

test('archive monitor rejects stale, missing or cross-host snapshots',async()=>{
  const {snapshotIds} = await import('../deploy/verify-chain.mjs');
  const now=Date.now();
  const input=['full','binlog'].map((tag,i)=>({hostname:'pilot',tags:[tag],time:new Date(now-60000*(2-i)),id:String(i).repeat(64)}));
  assert.deepEqual(snapshotIds(input,'pilot',now),input.map(s=>s.id));
  assert.throws(()=>snapshotIds(input,'other',now));
  assert.throws(()=>snapshotIds(input.slice(1),'pilot',now));
  assert.throws(()=>snapshotIds(input,'pilot',now+16*60000));
});

test('only an exact independently verified capture can resolve a missing callback', async () => {
  const { verify } = await import('../deploy/verify-capture.cjs');
  const row = {gateway_payment_id:'p',gateway_order_id:'o',amount_paise:15800,currency:'INR'};
  const payment = {id:'p',order_id:'o',status:'captured',captured:true,amount:15800,currency:'INR',amount_refunded:0};
  assert.deepEqual(JSON.parse(verify(row,payment)),{payment:'p',order:'o',amount:15800,currency:'INR'});
  for (const [key,value] of Object.entries({id:'other',order_id:'other',status:'authorized',
    captured:false,amount:1,currency:'USD',amount_refunded:1})) {
    assert.throws(()=>verify(row,{...payment,[key]:value}));
  }
});
