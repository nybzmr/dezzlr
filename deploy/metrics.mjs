import { readFileSync, statfsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export function sample(meminfo, disk) {
  const AvailableMiB = Number(meminfo.match(/^MemAvailable:\s+(\d+) kB/m)?.[1]) / 1024;
  const DiskUsed = 100 * (1 - disk.bavail / disk.blocks);
  if (![AvailableMiB,DiskUsed].every(Number.isFinite)) throw Error('Bad host measurements');
  return { AvailableMiB, DiskUsed };
}

export function business(report) {
  return {
    PaymentFailures: (report.payments ?? 0) + (report.refunds ?? 0) + (report.webhooks ?? 0),
    MonitorFailed: Number(Boolean(report.probeFailed || report.jobs || report.http5xx)),
  };
}

export function publish(values) {
  const stage = process.env.PILOT_STAGE;
  if (!['staging','production'].includes(stage)) throw Error('Missing stage');
  const data = Object.entries(values).map(([MetricName,Value]) => ({ MetricName, Value }));
  const result = spawnSync('aws',['cloudwatch','put-metric-data','--namespace','Dezzlr/'+stage,
    '--metric-data',JSON.stringify(data)], { timeout: 20000, stdio: 'ignore' });
  if (result.status !== 0) throw Error('Metric submission failed');
}
if (import.meta.url === pathToFileURL(process.argv[1]).href)
  publish(sample(readFileSync('/proc/meminfo','utf8'), statfsSync('/var/lib/docker')));
