import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  Inject,
  Param,
  Patch,
  Post,
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { z } from 'zod';
import {
  createLocationSchema,
  merchantProfileRequestSchema,
  MerchantProfileRequestInput,
  updateLocationSchema,
  UpdateLocationInput,
  updateStaffSchema,
  UpdateStaffInput,
} from '@dezzlr/shared';
import { ZodValidationPipe } from '../../common/zod-pipe';
import { CurrentUser, Roles } from '../auth/auth.decorators';
import { AuthUser } from '../auth/auth.types';
import { RequestWithContext } from '../observability/request-context.middleware';
import {
  createStaffSchema,
  MerchantsService,
  updateMerchantSchema,
  uploadDocFieldsSchema,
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
  @Post('documents/upload')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 5 * 1024 * 1024 },
    }),
  )
  uploadPrivateDocument(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(uploadDocFieldsSchema))
    body: z.infer<typeof uploadDocFieldsSchema>,
    @UploadedFile()
    file:
      | { originalname: string; mimetype: string; buffer: Buffer }
      | undefined,
    @Req() req: RequestWithContext,
  ) {
    if (!file) {
      throw new BadRequestException({
        code: 'FILE_REQUIRED',
        message: 'A PDF, JPEG, PNG, or WebP document file is required',
      });
    }
    return this.merchantsService.uploadPrivateDocument(user, body, file, {
      ip: req.ip,
      requestId: req.requestId,
    });
  }

  @Roles('MERCHANT_OWNER')
  @Post('documents')
  rejectLegacyUrlDocument() {
    throw new BadRequestException({
      code: 'PUBLIC_URL_DOC_REJECTED',
      message:
        'Submitting arbitrary public file URLs is disabled for security. Upload KYC documents privately via POST /api/v1/merchant/documents/upload.',
    });
  }

  @Roles('MERCHANT_OWNER')
  @Get('documents/:docId/file')
  @Header('Cache-Control', 'private, no-store')
  @Header('Cross-Origin-Resource-Policy', 'same-origin')
  async downloadOwnDocument(
    @CurrentUser() user: AuthUser,
    @Param('docId') docId: string,
    @Res() res: Response,
  ) {
    const file = await this.merchantsService.readMerchantDocumentBinary(user, docId);
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${file.fileName.replace(/[^a-zA-Z0-9._-]/g, '_')}"`,
    );
    res.send(file.buffer);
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
  @Patch('locations/:locationId')
  updateLocation(
    @CurrentUser() user: AuthUser,
    @Param('locationId') locationId: string,
    @Body(new ZodValidationPipe(updateLocationSchema)) body: UpdateLocationInput,
    @Req() req: RequestWithContext,
  ) {
    return this.merchantsService.updateLocation(user, locationId, body, {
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

  @Roles('MERCHANT_OWNER')
  @Patch('staff/:staffId')
  updateStaff(
    @CurrentUser() user: AuthUser,
    @Param('staffId') staffId: string,
    @Body(new ZodValidationPipe(updateStaffSchema)) body: UpdateStaffInput,
    @Req() req: RequestWithContext,
  ) {
    return this.merchantsService.updateStaffMember(user, staffId, body, {
      ip: req.ip,
      requestId: req.requestId,
    });
  }

  @Roles('MERCHANT_OWNER')
  @Get('profile-requests')
  listProfileRequests(@CurrentUser() user: AuthUser) {
    return this.merchantsService.listProfileRequests(user);
  }

  @Roles('MERCHANT_OWNER')
  @Post('profile-requests')
  submitProfileRequest(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(merchantProfileRequestSchema))
    body: MerchantProfileRequestInput,
    @Req() req: RequestWithContext,
  ) {
    return this.merchantsService.submitProfileRequest(user, body, {
      ip: req.ip,
      requestId: req.requestId,
    });
  }

  @Get('analytics')
  getAnalytics(@CurrentUser() user: AuthUser) {
    return this.merchantsService.getAnalytics(user);
  }
}
