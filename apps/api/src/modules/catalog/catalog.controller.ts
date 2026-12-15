import { Body, Controller, Delete, Get, Inject, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { createListingSchema } from '@dezzlr/shared';
import { ZodValidationPipe } from '../../common/zod-pipe';
import { CurrentUser, Roles } from '../auth/auth.decorators';
import { AuthUser } from '../auth/auth.types';
import { RequestWithContext } from '../observability/request-context.middleware';
import { CatalogService, updateListingSchema } from './catalog.service';

@ApiTags('merchant-catalog')
@ApiBearerAuth()
@Roles('MERCHANT_OWNER', 'MERCHANT_STAFF')
@Controller('merchant/listings')
export class CatalogController {
  constructor(
    @Inject(CatalogService) private readonly catalogService: CatalogService,
  ) {}

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query('includeArchived') includeArchived?: string,
  ) {
    return this.catalogService.listMerchantListings(user, {
      includeArchived: includeArchived === 'true',
    });
  }

  @Post()
  create(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(createListingSchema)) body: z.infer<typeof createListingSchema>,
    @Req() req: RequestWithContext,
  ) {
    return this.catalogService.createListing(user, body, {
      ip: req.ip,
      requestId: req.requestId,
    });
  }

  @Post(':id/republish')
  republish(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(createListingSchema)) body: z.infer<typeof createListingSchema>,
    @Req() req: RequestWithContext,
  ) {
    return this.catalogService.createListing(
      user,
      { ...body, replacesListingId: id },
      {
        ip: req.ip,
        requestId: req.requestId,
      },
    );
  }

  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateListingSchema)) body: z.infer<typeof updateListingSchema>,
    @Req() req: RequestWithContext,
  ) {
    return this.catalogService.updateListing(user, id, body, {
      ip: req.ip,
      requestId: req.requestId,
    });
  }

  @Post(':id/pause')
  pause(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Req() req: RequestWithContext,
  ) {
    return this.catalogService.changeStatus(user, id, 'PAUSED', {
      ip: req.ip,
      requestId: req.requestId,
    });
  }

  @Post(':id/publish')
  publish(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Req() req: RequestWithContext,
  ) {
    return this.catalogService.changeStatus(user, id, 'ACTIVE', {
      ip: req.ip,
      requestId: req.requestId,
    });
  }

  @Post(':id/resume')
  resume(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Req() req: RequestWithContext,
  ) {
    return this.catalogService.changeStatus(user, id, 'ACTIVE', {
      ip: req.ip,
      requestId: req.requestId,
    });
  }

  @Post(':id/withdraw')
  withdraw(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Req() req: RequestWithContext,
  ) {
    return this.catalogService.changeStatus(user, id, 'WITHDRAWN', {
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
    return this.catalogService.archiveListing(user, id, {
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
    return this.catalogService.archiveListing(user, id, {
      ip: req.ip,
      requestId: req.requestId,
    });
  }
}
