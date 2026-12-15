import { Module } from '@nestjs/common';
import { MerchantMediaController, PublicMediaController } from './media.controller';
import { MerchantsController } from './merchants.controller';
import { MerchantsService } from './merchants.service';

@Module({
  controllers: [MerchantsController, MerchantMediaController, PublicMediaController],
  providers: [MerchantsService],
  exports: [MerchantsService],
})
export class MerchantsModule {}
