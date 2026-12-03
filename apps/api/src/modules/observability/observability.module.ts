import { Global, Module } from '@nestjs/common';
import { HealthController } from './health.controller';
import { ObservabilityService } from './observability.service';

@Global()
@Module({
  controllers: [HealthController],
  providers: [ObservabilityService],
  exports: [ObservabilityService],
})
export class ObservabilityModule {}
