import { forwardRef, Module } from '@nestjs/common';
import { MerchantsModule } from '../merchants/merchants.module';
import { PayoutsModule } from '../payouts/payouts.module';
import { PaymentsModule } from '../payments/payments.module';
import { ReservationsController } from './reservations.controller';
import { ReservationsService } from './reservations.service';

@Module({
  imports: [MerchantsModule, PayoutsModule, forwardRef(() => PaymentsModule)],
  controllers: [ReservationsController],
  providers: [ReservationsService],
  exports: [ReservationsService],
})
export class ReservationsModule {}
