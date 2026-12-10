import {
  Controller,
  Get,
  Header,
  Headers,
  Inject,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { timingSafeEqualString } from '../../common/crypto';
import { Errors } from '../../common/errors';
import { AppConfig, getAppConfig } from '../../config/env';
import { APP_CONFIG, DatabaseService } from '../../database/database.service';
import { Public } from '../auth/auth.decorators';
import { ObservabilityService } from './observability.service';

@ApiTags('health')
@Public()
@Controller()
export class HealthController {
  private readonly metricsToken: string | undefined;

  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(ObservabilityService) private readonly obs: ObservabilityService,
    @Optional() @Inject(APP_CONFIG) config?: AppConfig,
  ) {
    this.metricsToken = (config ?? getAppConfig()).METRICS_TOKEN;
  }

  private assertMetricsToken(providedToken: string | string[] | undefined): void {
    const expected = this.metricsToken;
    if (!expected) {
      return;
    }
    if (
      typeof providedToken !== 'string' ||
      !timingSafeEqualString(providedToken, expected)
    ) {
      throw Errors.unauthorized(
        'INVALID_METRICS_TOKEN',
        'Valid X-Metrics-Token header is required',
      );
    }
  }

  @Get('health')
  health() {
    return {
      status: 'ok',
      service: 'dezzlr-api',
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    };
  }

  @Get('ready')
  async ready(@Headers('x-metrics-token') metricsToken?: string | string[]) {
    this.assertMetricsToken(metricsToken);
    try {
      const ok = await this.db.ping();
      if (!ok) {
        throw new Error('DB ping returned false');
      }
      return { status: 'ready', database: 'connected' };
    } catch {
      throw new ServiceUnavailableException({
        code: 'DB_NOT_READY',
        message: 'Database connectivity check failed',
      });
    }
  }

  @Get('metrics')
  @Header('Content-Type', 'text/plain; version=0.0.4; charset=utf-8')
  metrics(@Headers('x-metrics-token') metricsToken?: string | string[]): string {
    this.assertMetricsToken(metricsToken);
    return this.obs.renderPrometheus();
  }
}
