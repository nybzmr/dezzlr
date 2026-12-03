import { Injectable } from '@nestjs/common';

export type LogLevel = 'info' | 'warn' | 'error';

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
      ...fields,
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
