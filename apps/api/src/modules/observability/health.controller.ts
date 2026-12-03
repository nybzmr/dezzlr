import { Controller, Get, Header, Inject, ServiceUnavailableException } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { DatabaseService } from '../../database/database.service';
import { Public } from '../auth/auth.decorators';
import { ObservabilityService } from './observability.service';

@ApiTags('health')
@Public()
@Controller()
export class HealthController {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(ObservabilityService) private readonly obs: ObservabilityService,
  ) {}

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
  async ready() {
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
  metrics(): string {
    return this.obs.renderPrometheus();
  }
}
