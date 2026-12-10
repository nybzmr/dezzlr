import { Module } from '@nestjs/common';
import { NoShowModule } from '../no-show/no-show.module';
import { PaymentsModule } from '../payments/payments.module';
import { PayoutsModule } from '../payouts/payouts.module';
import { ReservationsModule } from '../reservations/reservations.module';
import { JobsWorkerService } from './jobs-worker.service';

@Module({
  imports: [ReservationsModule, PaymentsModule, NoShowModule, PayoutsModule],
  providers: [JobsWorkerService],
  exports: [JobsWorkerService],
})
export class JobsModule {}
