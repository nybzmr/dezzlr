import { Injectable } from '@nestjs/common';

export type LogLevel = 'info' | 'warn' | 'error';

// Additional events retain only their name and envelope until fields are reviewed.
const eventFields = new Map<string, string[]>([
  ['api_started', ['env', 'port', 'paymentProvider']],
  ['http_request', ['method', 'statusCode', 'path', 'requestId', 'durationMs']],
  ['unhandled_exception', ['path', 'requestId']],
  ['expo_push_http_error', ['status']],
]);

function logFields(event: string, fields: Record<string, unknown>) {
  const devPreview = process.env.NODE_ENV === 'development'
    && (event === 'email_otp_console' || event === 'sms_otp_console');
  const keys = devPreview ? ['otpPreview', 'purpose'] : eventFields.get(event) ?? [];
  return Object.fromEntries(keys
    .filter(key => typeof fields[key] === 'string' || typeof fields[key] === 'number')
    .map(key => [key, fields[key]]));
}

@Injectable()
export class ObservabilityService {
  private readonly counters = new Map<string, number>();

  inc(metric: string, labels?: Record<string, string | number>, by = 1): void {
    const key = labels
      ? `${metric}{${Object.entries(labels)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([k, v]) => `${k}="${String(v)}"`)
          .join(',')}}`
      : metric;
    this.counters.set(key, (this.counters.get(key) ?? 0) + by);
  }

  log(
    level: LogLevel,
    event: string,
    fields: Record<string, unknown> = {},
  ): void {
    if (process.env.NODE_ENV === 'test' && level === 'info') {
      return;
    }
    const line = JSON.stringify({
      ts: new Date().toISOString(),
      level,
      service: 'dezzlr-api',
      event,
      ...logFields(event, fields),
    });
    if (level === 'error') {
      console.error(line);
    } else if (level === 'warn') {
      console.warn(line);
    } else {
      console.log(line);
    }
  }

  renderPrometheus(): string {
    const lines: string[] = [
      '# TYPE dezzlr_process_uptime_seconds gauge',
      `dezzlr_process_uptime_seconds ${process.uptime().toFixed(2)}`,
    ];
    for (const [k, v] of this.counters.entries()) {
      lines.push(`${k} ${v}`);
    }
    return lines.join('\n') + '\n';
  }
}
