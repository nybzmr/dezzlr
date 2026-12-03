import { Module } from '@nestjs/common';
import { PaymentsModule } from '../payments/payments.module';
import { ReservationsModule } from '../reservations/reservations.module';
import { JobsWorkerService } from './jobs-worker.service';

@Module({
  imports: [ReservationsModule, PaymentsModule],
  providers: [JobsWorkerService],
  exports: [JobsWorkerService],
})
export class JobsModule {}
