import { Body, Controller, Get, Inject, Put, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { upsertPayoutAccountSchema } from '@dezzlr/shared';
import { ZodValidationPipe } from '../../common/zod-pipe';
import { CurrentUser, Roles } from '../auth/auth.decorators';
import { AuthUser } from '../auth/auth.types';
import { RequestWithContext } from '../observability/request-context.middleware';
import { PayoutsService } from './payouts.service';

@ApiTags('merchant-payouts')
@ApiBearerAuth()
@Roles('MERCHANT_OWNER', 'MERCHANT_STAFF')
@Controller('merchant')
export class MerchantPayoutsController {
  constructor(
    @Inject(PayoutsService) private readonly payouts: PayoutsService,
  ) {}

  @Roles('MERCHANT_OWNER')
  @Get('payout-account')
  getPayoutAccount(@CurrentUser() user: AuthUser) {
    return this.payouts.getMerchantPayoutAccount(user);
  }

  @Roles('MERCHANT_OWNER')
  @Put('payout-account')
  upsertPayoutAccount(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(upsertPayoutAccountSchema))
    body: z.infer<typeof upsertPayoutAccountSchema>,
    @Req() req: RequestWithContext,
  ) {
    return this.payouts.upsertMerchantPayoutAccount(user, body, {
      ip: req.ip,
      requestId: req.requestId,
    });
  }

  @Get('payouts')
  getPayouts(
    @CurrentUser() user: AuthUser,
    @Query('status') status?: string,
    @Query('q') q?: string,
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
  ) {
    return this.payouts.getMerchantPayouts(user, {
      status,
      q,
      fromDate,
      toDate,
    });
  }

  /**
   * Backwards-compatible alias for legacy /merchant/settlements callers.
   */
  @Get('settlements')
  async getSettlementsAlias(@CurrentUser() user: AuthUser) {
    const payouts = await this.payouts.getMerchantPayouts(user);
    return {
      deprecatedAliasFor: '/api/v1/merchant/payouts',
      ...payouts,
    };
  }
}
