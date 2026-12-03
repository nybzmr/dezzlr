import { Body, Controller, Get, Inject, Param, Patch, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { createLocationSchema, submitDocumentSchema } from '@dezzlr/shared';
import { ZodValidationPipe } from '../../common/zod-pipe';
import { CurrentUser, Roles } from '../auth/auth.decorators';
import { AuthUser } from '../auth/auth.types';
import { RequestWithContext } from '../observability/request-context.middleware';
import {
  createStaffSchema,
  MerchantsService,
  updateMerchantSchema,
} from './merchants.service';

const toggleLocationSchema = z.object({ isActive: z.boolean() });

@ApiTags('merchant')
@ApiBearerAuth()
@Roles('MERCHANT_OWNER', 'MERCHANT_STAFF')
@Controller('merchant')
export class MerchantsController {
  constructor(
    @Inject(MerchantsService) private readonly merchantsService: MerchantsService,
  ) {}

  @Get('me')
  getProfile(@CurrentUser() user: AuthUser) {
    return this.merchantsService.getMerchantDashboardProfile(user);
  }

  @Roles('MERCHANT_OWNER')
  @Patch('me')
  updateProfile(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(updateMerchantSchema)) body: z.infer<typeof updateMerchantSchema>,
    @Req() req: RequestWithContext,
  ) {
    return this.merchantsService.updateMerchant(user, body, {
      ip: req.ip,
      requestId: req.requestId,
    });
  }

  @Roles('MERCHANT_OWNER')
  @Post('documents')
  submitDocument(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(submitDocumentSchema)) body: z.infer<typeof submitDocumentSchema>,
    @Req() req: RequestWithContext,
  ) {
    return this.merchantsService.submitDocument(user, body, {
      ip: req.ip,
      requestId: req.requestId,
    });
  }

  @Roles('MERCHANT_OWNER')
  @Post('locations')
  createLocation(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(createLocationSchema)) body: z.infer<typeof createLocationSchema>,
    @Req() req: RequestWithContext,
  ) {
    return this.merchantsService.createLocation(user, body, {
      ip: req.ip,
      requestId: req.requestId,
    });
  }

  @Roles('MERCHANT_OWNER')
  @Patch('locations/:locationId/status')
  toggleLocation(
    @CurrentUser() user: AuthUser,
    @Param('locationId') locationId: string,
    @Body(new ZodValidationPipe(toggleLocationSchema)) body: z.infer<typeof toggleLocationSchema>,
  ) {
    return this.merchantsService.toggleLocationActive(user, locationId, body.isActive);
  }

  @Roles('MERCHANT_OWNER')
  @Post('staff')
  createStaff(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(createStaffSchema)) body: z.infer<typeof createStaffSchema>,
    @Req() req: RequestWithContext,
  ) {
    return this.merchantsService.createStaffMember(user, body, {
      ip: req.ip,
      requestId: req.requestId,
    });
  }

  @Get('analytics')
  getAnalytics(@CurrentUser() user: AuthUser) {
    return this.merchantsService.getAnalytics(user);
  }

  @Get('settlements')
  getSettlements(@CurrentUser() user: AuthUser) {
    return this.merchantsService.getSettlements(user);
  }
}
