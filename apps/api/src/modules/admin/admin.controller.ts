import {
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
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { z } from 'zod';
import { resolveIncidentSchema } from '@dezzlr/shared';
import { ZodValidationPipe } from '../../common/zod-pipe';
import { CurrentUser, Roles } from '../auth/auth.decorators';
import { AuthUser } from '../auth/auth.types';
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
  constructor(@Inject(AdminService) private readonly admin: AdminService) {}

  @Get('analytics')
  getAnalytics() {
    return this.admin.getPlatformAnalytics();
  }

  @Get('merchants')
  listMerchants() {
    return this.admin.listMerchants();
  }

  @Get('documents/:docId/file')
  @Header('Cache-Control', 'private, no-store')
  async downloadMerchantDoc(
    @Param('docId') docId: string,
    @Res() res: Response,
  ) {
    const file = await this.admin.readAdminDocumentBinary(docId);
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader(
      'Content-Disposition',
      `inline; filename="${file.fileName.replace(/"/g, '')}"`,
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
    return this.admin.updateUserStatus(user, id, body.status, {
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

  /**
   * @deprecated Returns 410 Gone under reservation-fee business model.
   */
  @Post('settlements/generate')
  generateSettlements() {
    return this.admin.generateSettlementsDeprecated();
  }
}
