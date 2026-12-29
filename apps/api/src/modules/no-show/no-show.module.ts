import { Module } from '@nestjs/common';
import { MerchantsModule } from '../merchants/merchants.module';
import { PayoutsModule } from '../payouts/payouts.module';
import { NoShowController } from './no-show.controller';
import { NoShowService } from './no-show.service';

@Module({
  imports: [MerchantsModule, PayoutsModule],
  controllers: [NoShowController],
  providers: [NoShowService],
  exports: [NoShowService],
})
export class NoShowModule {}
