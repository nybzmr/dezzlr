import { forwardRef, Module } from '@nestjs/common';
import { MerchantsModule } from '../merchants/merchants.module';
import { PaymentsModule } from '../payments/payments.module';
import { PayoutsModule } from '../payouts/payouts.module';
import { NoShowController } from './no-show.controller';
import { NoShowService } from './no-show.service';

@Module({
  imports: [MerchantsModule, PayoutsModule, forwardRef(() => PaymentsModule)],
  controllers: [NoShowController],
  providers: [NoShowService],
  exports: [NoShowService],
})
export class NoShowModule {}
