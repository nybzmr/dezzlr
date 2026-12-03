import { Module } from '@nestjs/common';
import { MerchantsModule } from '../merchants/merchants.module';
import { QrCollectionController } from './qr-collection.controller';
import { QrCollectionService } from './qr-collection.service';

@Module({
  imports: [MerchantsModule],
  controllers: [QrCollectionController],
  providers: [QrCollectionService],
  exports: [QrCollectionService],
})
export class QrCollectionModule {}
