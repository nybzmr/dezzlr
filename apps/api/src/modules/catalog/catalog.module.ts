import { Module } from '@nestjs/common';
import { MerchantsModule } from '../merchants/merchants.module';
import { CatalogController } from './catalog.controller';
import { CatalogService } from './catalog.service';
import { ProductsController } from './products.controller';

@Module({
  imports: [MerchantsModule],
  controllers: [CatalogController, ProductsController],
  providers: [CatalogService],
  exports: [CatalogService],
})
export class CatalogModule {}
