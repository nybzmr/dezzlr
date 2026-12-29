import { Module } from '@nestjs/common';
import { SupportController } from './support.controller';

import { MerchantsModule } from '../merchants/merchants.module';

@Module({
  imports: [MerchantsModule],
  controllers: [SupportController],
})
export class SupportModule {}
