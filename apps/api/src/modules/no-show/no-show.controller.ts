import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { sellerNoShowDecisionSchema } from '@dezzlr/shared';
import { ZodValidationPipe } from '../../common/zod-pipe';
import { CurrentUser, Roles } from '../auth/auth.decorators';
import { AuthUser } from '../auth/auth.types';
import { RequestWithContext } from '../observability/request-context.middleware';
import { NoShowService } from './no-show.service';

const listNoShowsQuerySchema = z.object({
  state: z.enum(['pending', 'decided']).optional(),
});

@ApiTags('no-show')
@ApiBearerAuth()
@Roles('MERCHANT_OWNER', 'MERCHANT_STAFF')
@Controller('merchant/no-shows')
export class NoShowController {
  constructor(
    @Inject(NoShowService) private readonly noShows: NoShowService,
  ) {}

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query(new ZodValidationPipe(listNoShowsQuerySchema))
    query: z.infer<typeof listNoShowsQuerySchema>,
  ) {
    return this.noShows.listMerchantNoShows(user, query.state);
  }

  @HttpCode(200)
  @Post(':orderId/decision')
  submitDecision(
    @CurrentUser() user: AuthUser,
    @Param('orderId') orderId: string,
    @Body(new ZodValidationPipe(sellerNoShowDecisionSchema))
    body: z.infer<typeof sellerNoShowDecisionSchema>,
    @Req() req: RequestWithContext,
  ) {
    return this.noShows.submitSellerDecision(user, orderId, body, {
      ip: req.ip,
      requestId: req.requestId,
    });
  }
}
