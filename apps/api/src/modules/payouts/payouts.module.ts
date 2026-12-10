import { Module } from '@nestjs/common';
import { MerchantsModule } from '../merchants/merchants.module';
import { AdminPayoutsController } from './admin-payouts.controller';
import { MerchantPayoutsController } from './merchant-payouts.controller';
import { PayoutsService } from './payouts.service';

@Module({
  imports: [MerchantsModule],
  controllers: [MerchantPayoutsController, AdminPayoutsController],
  providers: [PayoutsService],
  exports: [PayoutsService],
})
export class PayoutsModule {}
