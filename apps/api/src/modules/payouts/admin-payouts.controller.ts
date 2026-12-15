import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { z } from 'zod';
import {
  createPayoutBatchSchema,
  markPayoutBatchPaidSchema,
  verifyPayoutAccountSchema,
} from '@dezzlr/shared';
import { ZodValidationPipe } from '../../common/zod-pipe';
import { CurrentUser, Roles } from '../auth/auth.decorators';
import { AuthUser } from '../auth/auth.types';
import { RequestWithContext } from '../observability/request-context.middleware';
import { PayoutsService } from './payouts.service';

@ApiTags('admin-payouts')
@ApiBearerAuth()
@Roles('ADMIN')
@Controller('admin')
export class AdminPayoutsController {
  constructor(
    @Inject(PayoutsService) private readonly payouts: PayoutsService,
  ) {}

  @Get('payouts/eligible-preview')
  previewEligiblePayouts() {
    return this.payouts.previewEligiblePayouts();
  }

  @Get('payouts/lines')
  listPayableLines(@Query('status') status?: string) {
    return this.payouts.listAdminPayableLines(status);
  }

  @Post('payouts/batches')
  createBatch(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(createPayoutBatchSchema))
    body: z.infer<typeof createPayoutBatchSchema>,
    @Req() req: RequestWithContext,
  ) {
    return this.payouts.createPayoutBatch(user, body, {
      ip: req.ip,
      requestId: req.requestId,
    });
  }

  @Get('payouts/batches')
  listBatches() {
    return this.payouts.listPayoutBatches();
  }

  @Get('payouts/batches/:id')
  getBatch(@Param('id') id: string) {
    return this.payouts.getPayoutBatch(id);
  }

  @Get('payouts/batches/:id/export.csv')
  async exportBatchCsv(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Req() req: RequestWithContext,
    @Res() res: Response,
  ) {
    const csv = await this.payouts.exportPayoutBatchCsv(user, id, {
      ip: req.ip,
      requestId: req.requestId,
    });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="payout-batch-${id.replace(/[^a-zA-Z0-9_-]/g, '')}.csv"`,
    );
    res.send(csv);
  }

  @HttpCode(200)
  @Post('payouts/batches/:id/mark-paid')
  markBatchPaid(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(markPayoutBatchPaidSchema))
    body: z.infer<typeof markPayoutBatchPaidSchema>,
    @Req() req: RequestWithContext,
  ) {
    return this.payouts.markPayoutBatchPaid(user, id, body, {
      ip: req.ip,
      requestId: req.requestId,
    });
  }

  @HttpCode(200)
  @Post('merchants/:id/payout-account/verify')
  verifyPayoutAccount(
    @CurrentUser() user: AuthUser,
    @Param('id') merchantId: string,
    @Body(new ZodValidationPipe(verifyPayoutAccountSchema))
    body: z.infer<typeof verifyPayoutAccountSchema>,
    @Req() req: RequestWithContext,
  ) {
    return this.payouts.verifyMerchantPayoutAccountByAdmin(user, merchantId, body.notes, {
      ip: req.ip,
      requestId: req.requestId,
    });
  }

  @Get('finance/summary')
  getFinanceSummary(
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.payouts.getFinanceSummary({ from, to });
  }
}
