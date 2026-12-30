import { business, publish } from './metrics.mjs';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export const query = `SELECT
 (SELECT COUNT(*) FROM payment_attempts WHERE status='FAILED' AND updated_at >= @since) +
 (SELECT COUNT(*) FROM payment_webhook_events WHERE event_type='payment.failed' AND signature_valid=1
    AND processing_status='PROCESSED' AND created_at >= @since),
 (SELECT COUNT(*) FROM refunds WHERE status='FAILED' OR (status='PENDING' AND created_at < @since)) +
 (SELECT COUNT(*) FROM duplicate_payment_refunds WHERE status='FAILED' OR (status='PENDING' AND created_at < @since)),
 (SELECT COUNT(*) FROM background_jobs WHERE status IN ('FAILED','DEAD_LETTER')
    OR (status='PENDING' AND (last_error IS NOT NULL OR run_at < @since))
    OR (status='PROCESSING' AND locked_at < @since)),
 (SELECT COUNT(*) FROM payment_webhook_events WHERE (processing_status='FAILED' AND created_at >= @since)
    OR (processing_status IN ('PROCESSING','RETRYABLE') AND created_at < @since)) +
 (SELECT COUNT(*) FROM payment_attempts a WHERE a.status='CAPTURED' AND a.updated_at < @since
    AND NOT EXISTS (SELECT 1 FROM payment_webhook_events w WHERE w.gateway_payment_id=a.gateway_payment_id
      AND w.signature_valid=1 AND w.processing_status='PROCESSED' AND w.event_type IN ('payment.captured','order.paid'))
    AND NOT EXISTS (SELECT 1 FROM audit_logs l WHERE l.entity_type='PAYMENT_ATTEMPT' AND l.entity_id=a.id
      AND l.action='GATEWAY_CAPTURE_VERIFIED' AND l.actor_role='SYSTEM' AND l.created_at >= a.updated_at
      AND a.provider='RAZORPAY' AND a.settled=1
      AND BINARY l.after_json->>'$.payment'=BINARY a.gateway_payment_id
      AND BINARY l.after_json->>'$.order'=BINARY a.gateway_order_id
      AND l.after_json->'$.amount'=a.amount_paise AND l.after_json->>'$.currency'=a.currency));`;

export function summarize(row, logs) {
  if (!/^\d+(\t\d+){3}$/.test(row.trim())) throw Error('Invalid counts');
  const [payments, refunds, jobs, webhooks] = row.trim().split('\t').map(Number);
  let http5xx = 0;
  for (const line of logs.split('\n')) {
    try {
      const entry = JSON.parse(line);
      if (entry.event === 'http_request' && entry.statusCode >= 500) http5xx++;
    } catch { /* Ignore framework startup text */ }
  }
  return { payments, refunds, jobs, webhooks, http5xx };
}

export async function deliver(url, report, send = fetch) {
  if (new URL(url).protocol !== 'https:') throw Error('HTTPS required');
  const result = await send(url, { method: 'POST', redirect: 'error',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(report),
    signal: AbortSignal.timeout(5000) });
  if (!result.ok) throw Error('Notification rejected');
}

function compose(...args) {
  const result = spawnSync('docker', ['compose', ...args], {
    encoding: 'utf8', timeout: 20000, maxBuffer: 32 * 1024 * 1024,
  });
  if (result.status !== 0) throw Error('Probe failed');
  return result.stdout;
}

function probe() {
  const services = compose('ps', '--status', 'running', '--services').trim().split('\n');
  if (!services.includes('web')) throw Error('Gateway down');
  compose('exec', '-T', 'api', 'node', '-e',
    "if(process.env.DB_HOST!=='mysql'||process.env.DB_PORT!=='3306')process.exit(1);" +
    "fetch('http://127.0.0.1:3001/ready',{headers:{'X-Metrics-Token':process.env.METRICS_TOKEN||''}}).then(r=>process.exit(r.ok?0:1))");
  const row = compose('exec', '-T', 'mysql', 'sh', '-ec',
    'MYSQL_PWD="$MYSQL_PASSWORD" mysql -u "$MYSQL_USER" "$MYSQL_DATABASE" -Nse "$1"',
    'sh', 'SET @since=UTC_TIMESTAMP()-INTERVAL 10 MINUTE; ' + query);
  return summarize(row, compose('logs', '--no-color', '--no-log-prefix', '--since', '10m', 'api'));
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  let report;
  try {
    report = process.argv[2] === 'backup-failed' ? { backupFailed: 1 } : probe();
  } catch {
    report = { probeFailed: 1 };
  }
  if (process.argv[2] !== 'check' && process.env.PILOT_STAGE) {
    try { publish(report.backupFailed ? { RecoveryChain: 0 } : business(report)); }
    catch { report.monitorFailed = 1; }
  }
  console.log(JSON.stringify(report));
  if (Object.values(report).some(Boolean)) {
    process.exitCode = 1;
    if (process.argv[2] !== 'check') {
      try { await deliver(process.env.OPS_ALERT_URL, report); }
      catch { console.error('Alert delivery failed'); process.exitCode = 2; }
    }
  }
}
