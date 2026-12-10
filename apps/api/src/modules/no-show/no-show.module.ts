import { forwardRef, Module } from '@nestjs/common';
import { DisputesModule } from '../disputes/disputes.module';
import { MerchantsModule } from '../merchants/merchants.module';
import { PaymentsModule } from '../payments/payments.module';
import { PayoutsModule } from '../payouts/payouts.module';
import { NoShowController } from './no-show.controller';
import { NoShowService } from './no-show.service';

@Module({
  imports: [MerchantsModule, PayoutsModule, DisputesModule, forwardRef(() => PaymentsModule)],
  controllers: [NoShowController],
  providers: [NoShowService],
  exports: [NoShowService],
})
export class NoShowModule {}
