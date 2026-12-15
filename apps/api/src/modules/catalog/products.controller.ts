import { Body, Controller, Delete, Get, Inject, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  CreateProductInput,
  createProductSchema,
  UpdateProductInput,
  updateProductSchema,
} from '@dezzlr/shared';
import { ZodValidationPipe } from '../../common/zod-pipe';
import { CurrentUser, Roles } from '../auth/auth.decorators';
import { AuthUser } from '../auth/auth.types';
import { RequestWithContext } from '../observability/request-context.middleware';
import { CatalogService } from './catalog.service';

@ApiTags('merchant-products')
@ApiBearerAuth()
@Roles('MERCHANT_OWNER', 'MERCHANT_STAFF')
@Controller('merchant/products')
export class ProductsController {
  constructor(
    @Inject(CatalogService) private readonly catalogService: CatalogService,
  ) {}

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query('includeArchived') includeArchived?: string,
  ) {
    return this.catalogService.listMerchantProducts(user, {
      includeArchived: includeArchived === 'true',
    });
  }

  @Get(':id')
  detail(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.catalogService.getMerchantProduct(user, id);
  }

  @Post()
  create(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(createProductSchema)) body: CreateProductInput,
    @Req() req: RequestWithContext,
  ) {
    return this.catalogService.createProduct(user, body, {
      ip: req.ip,
      requestId: req.requestId,
    });
  }

  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateProductSchema)) body: UpdateProductInput,
    @Req() req: RequestWithContext,
  ) {
    return this.catalogService.updateProduct(user, id, body, {
      ip: req.ip,
      requestId: req.requestId,
    });
  }

  @Post(':id/archive')
  archive(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Req() req: RequestWithContext,
  ) {
    return this.catalogService.archiveProduct(user, id, {
      ip: req.ip,
      requestId: req.requestId,
    });
  }

  @Delete(':id')
  archiveViaDelete(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Req() req: RequestWithContext,
  ) {
    return this.catalogService.archiveProduct(user, id, {
      ip: req.ip,
      requestId: req.requestId,
    });
  }
}
