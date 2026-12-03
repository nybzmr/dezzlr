import { Module } from '@nestjs/common';
import { ReservationsModule } from '../reservations/reservations.module';
import { PAYMENT_GATEWAY } from './payment-gateway.interface';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { RazorpayGateway } from './razorpay.gateway';

@Module({
  imports: [ReservationsModule],
  controllers: [PaymentsController],
  providers: [
    RazorpayGateway,
    {
      provide: PAYMENT_GATEWAY,
      useExisting: RazorpayGateway,
    },
    PaymentsService,
  ],
  exports: [PaymentsService, PAYMENT_GATEWAY],
})
export class PaymentsModule {}
