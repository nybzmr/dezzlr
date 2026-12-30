// Run inside the API container. This operation can only read the provider
// and append a separate audit record. It never replays a webhook.
const { randomUUID } = require('node:crypto');
const assert = require('node:assert/strict');

function verify(row, payment) {
  assert.equal(payment.id, row.gateway_payment_id);
  assert.equal(payment.order_id, row.gateway_order_id);
  assert.equal(payment.status, 'captured');
  assert.equal(payment.captured, true);
  assert.equal(payment.amount, row.amount_paise);
  assert.equal(payment.currency, row.currency);
  assert.equal(payment.amount_refunded, 0);
  return JSON.stringify({ payment: payment.id, order: payment.order_id,
    amount: payment.amount, currency: payment.currency });
}

async function main(e) {
  assert.equal(e.PAYMENT_PROVIDER, 'razorpay');
  assert.equal(e.DB_HOST, 'mysql');
  assert.ok((e.DB_NAME === 'dezzlr_staging' && e.RAZORPAY_KEY_ID.startsWith('rzp_test_')) ||
    (e.DB_NAME === 'dezzlr_production' && e.RAZORPAY_KEY_ID.startsWith('rzp_live_')));
  const { DatabaseService } = require('./apps/api/dist/database/database.service.js');
  const service = new DatabaseService();
  const db = await service.getPool().getConnection();
  try {
    const sql = `SELECT a.id, a.gateway_payment_id, a.gateway_order_id, a.amount_paise, a.currency
      FROM payment_attempts a JOIN orders o ON o.id=a.order_id
      WHERE a.status='CAPTURED' AND a.provider='RAZORPAY' AND a.settled=1
        AND o.reservation_fee_payment_status='PAID' AND o.currency=a.currency
        AND a.updated_at < UTC_TIMESTAMP()-INTERVAL 10 MINUTE
        AND NOT EXISTS (SELECT 1 FROM payment_webhook_events w WHERE w.gateway_payment_id=a.gateway_payment_id
          AND w.event_type IN ('payment.captured','order.paid') AND w.signature_valid=1 AND w.processing_status='PROCESSED')
        AND NOT EXISTS (SELECT 1 FROM audit_logs l WHERE l.entity_id=a.id AND l.entity_type='PAYMENT_ATTEMPT'
          AND l.action='GATEWAY_CAPTURE_VERIFIED' AND l.actor_role='SYSTEM')`;
    const [rows] = await db.query(sql+' LIMIT 11');
    assert.ok(rows.length <= 10);
    let verified = 0;
    for (const row of rows) {
      assert.match(row.gateway_payment_id, /^pay_[A-Za-z0-9]+$/);
      const result = await fetch('https://api.razorpay.com/v1/payments/'+row.gateway_payment_id, {
        headers: {Authorization:'Basic '+Buffer.from(e.RAZORPAY_KEY_ID+':'+e.RAZORPAY_KEY_SECRET).toString('base64')},
        redirect:'error', signal:AbortSignal.timeout(10000),
      });
      assert.ok(result.ok);
      const proof = verify(row, await result.json());
      if (process.argv[2] !== 'record') {
        console.log('CHECK verified capture (read only)');
        continue;
      }
      await db.beginTransaction();
      const [locked] = await db.execute(sql+' AND a.id=? FOR UPDATE',[row.id]);
      assert.deepEqual(locked, [row]);
      await db.execute(`INSERT INTO audit_logs (id,actor_role,action,entity_type,entity_id,after_json)
        VALUES (?, 'SYSTEM', 'GATEWAY_CAPTURE_VERIFIED','PAYMENT_ATTEMPT',?,?)`,[randomUUID(),row.id,proof]);
      await db.commit();
      verified++;
    }
    console.log('CHECK candidates', rows.length, 'recorded', verified);
  } finally { db.destroy(); await service.onModuleDestroy(); }
}
module.exports = { verify };
if (require.main === module || process.argv[1] === '-') main(process.env).catch(() => {
  console.error('CHECK gateway verification failed');
  process.exitCode = 1;
});
