import { ReservationsModule } from '../reservations/reservations.module';
import { Module } from '@nestjs/common';
import { DisputesModule } from '../disputes/disputes.module';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';

@Module({
  imports: [DisputesModule, ReservationsModule],
  controllers: [AdminController],
  providers: [AdminService],
  exports: [AdminService],
})
export class AdminModule {}
