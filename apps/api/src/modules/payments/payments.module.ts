import { forwardRef, Module } from '@nestjs/common';
import { ReservationsModule } from '../reservations/reservations.module';
import { PAYMENT_GATEWAY } from './payment-gateway.interface';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { RazorpayGateway } from './razorpay.gateway';
import { RefundsService } from './refunds.service';

@Module({
  imports: [forwardRef(() => ReservationsModule)],
  controllers: [PaymentsController],
  providers: [
    RazorpayGateway,
    {
      provide: PAYMENT_GATEWAY,
      useExisting: RazorpayGateway,
    },
    RefundsService,
    PaymentsService,
  ],
  exports: [PaymentsService, RefundsService, PAYMENT_GATEWAY],
})
export class PaymentsModule {}
