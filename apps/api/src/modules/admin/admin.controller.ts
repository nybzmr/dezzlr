import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { z } from 'zod';
import {
  resolveIncidentSchema,
  resolveOrderDisputeSchema,
  reviewProfileRequestSchema,
  ReviewProfileRequestInput,
} from '@dezzlr/shared';
import { ZodValidationPipe } from '../../common/zod-pipe';
import { CurrentUser, Roles } from '../auth/auth.decorators';
import { AuthUser } from '../auth/auth.types';
import { DisputesService } from '../disputes/disputes.service';
import { RequestWithContext } from '../observability/request-context.middleware';
import {
  AdminService,
  moderateListingSchema,
  resolveTicketSchema,
  updateUserStatusSchema,
  verifyMerchantSchema,
} from './admin.service';

@ApiTags('admin')
@ApiBearerAuth()
@Roles('ADMIN')
@Controller('admin')
export class AdminController {
  constructor(
    @Inject(AdminService) private readonly admin: AdminService,
    @Inject(DisputesService) private readonly disputes: DisputesService,
  ) {}

  @Get('analytics')
  getAnalytics() {
    return this.admin.getPlatformAnalytics();
  }

  @Get('merchants')
  listMerchants() {
    return this.admin.listMerchants();
  }

  @Get('profile-requests')
  listProfileRequests(@Query('status') status?: string) {
    return this.admin.listProfileRequests(status);
  }

  @HttpCode(200)
  @Post('profile-requests/:id/review')
  reviewProfileRequest(
    @CurrentUser() user: AuthUser,
    @Param('id') requestId: string,
    @Body(new ZodValidationPipe(reviewProfileRequestSchema))
    body: ReviewProfileRequestInput,
    @Req() req: RequestWithContext,
  ) {
    return this.admin.reviewProfileRequest(user, requestId, body, {
      ip: req.ip,
      requestId: req.requestId,
    });
  }

  @Get('merchants/:id/no-show-stats')
  getMerchantNoShowStats(@Param('id') merchantId: string) {
    return this.disputes.getMerchantNoShowStats(merchantId);
  }

  @Get('disputes')
  listDisputes(@Query('status') status?: string) {
    return this.disputes.listAdminDisputes(status);
  }

  @HttpCode(200)
  @Post('disputes/:id/resolve')
  resolveDispute(
    @CurrentUser() user: AuthUser,
    @Param('id') disputeId: string,
    @Body(new ZodValidationPipe(resolveOrderDisputeSchema))
    body: z.infer<typeof resolveOrderDisputeSchema>,
    @Req() req: RequestWithContext,
  ) {
    return this.disputes.resolveDispute(user, disputeId, body, {
      ip: req.ip,
      requestId: req.requestId,
    });
  }

  @Get('documents/:docId/file')
  @Header('Cache-Control', 'private, no-store')
  @Header('Cross-Origin-Resource-Policy', 'same-origin')
  async downloadMerchantDoc(
    @Param('docId') docId: string,
    @Res() res: Response,
  ) {
    const file = await this.admin.readAdminDocumentBinary(docId);
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${file.fileName.replace(/[^a-zA-Z0-9._-]/g, '_')}"`,
    );
    res.send(file.buffer);
  }

  @Post('merchants/:id/verify')
  verifyMerchant(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(verifyMerchantSchema))
    body: z.infer<typeof verifyMerchantSchema>,
    @Req() req: RequestWithContext,
  ) {
    return this.admin.verifyMerchant(user, id, body, {
      ip: req.ip,
      requestId: req.requestId,
    });
  }

  @Get('listings')
  listListings() {
    return this.admin.listAllListings();
  }

  @Post('listings/:id/moderate')
  moderateListing(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(moderateListingSchema))
    body: z.infer<typeof moderateListingSchema>,
    @Req() req: RequestWithContext,
  ) {
    return this.admin.moderateListing(user, id, body, {
      ip: req.ip,
      requestId: req.requestId,
    });
  }

  @Get('orders')
  listOrders() {
    return this.admin.listOrders();
  }

  @Get('users')
  listUsers() {
    return this.admin.listUsers();
  }

  @Patch('users/:id/status')
  updateUserStatus(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateUserStatusSchema))
    body: z.infer<typeof updateUserStatusSchema>,
    @Req() req: RequestWithContext,
  ) {
    return this.admin.updateUserStatus(user, id, body, {
      ip: req.ip,
      requestId: req.requestId,
    });
  }

  @Get('tickets')
  listTickets() {
    return this.admin.listTickets();
  }

  @Patch('tickets/:id')
  resolveTicket(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(resolveTicketSchema))
    body: z.infer<typeof resolveTicketSchema>,
    @Req() req: RequestWithContext,
  ) {
    return this.admin.resolveTicket(user, id, body, {
      ip: req.ip,
      requestId: req.requestId,
    });
  }

  @Get('incidents')
  listIncidents() {
    return this.admin.listIncidents();
  }

  @Patch('incidents/:id')
  resolveIncident(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(resolveIncidentSchema))
    body: z.infer<typeof resolveIncidentSchema>,
    @Req() req: RequestWithContext,
  ) {
    return this.admin.resolveIncident(user, id, body, {
      ip: req.ip,
      requestId: req.requestId,
    });
  }

  @Get('jobs')
  listJobs() {
    return this.admin.listJobs();
  }

  @Post('jobs/:id/retry')
  retryJob(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.admin.retryJob(user, id);
  }

  @Get('audit-logs')
  listAuditLogs() {
    return this.admin.listAuditLogs();
  }

  @Get('sms-usage')
  @Header('Cache-Control', 'private, no-store')
  getSmsUsage() {
    return this.admin.getSmsUsage();
  }
}
