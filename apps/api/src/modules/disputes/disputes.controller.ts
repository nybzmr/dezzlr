import { Body, Controller, Inject, Param, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { createOrderDisputeSchema } from '@dezzlr/shared';
import { ZodValidationPipe } from '../../common/zod-pipe';
import { CurrentUser, Roles } from '../auth/auth.decorators';
import { AuthUser } from '../auth/auth.types';
import { RequestWithContext } from '../observability/request-context.middleware';
import { DisputesService } from './disputes.service';

@ApiTags('disputes')
@ApiBearerAuth()
@Controller()
export class DisputesController {
  constructor(
    @Inject(DisputesService) private readonly disputes: DisputesService,
  ) {}

  @Roles('CUSTOMER')
  @Post('orders/:id/dispute')
  openDispute(
    @CurrentUser() user: AuthUser,
    @Param('id') orderId: string,
    @Body(new ZodValidationPipe(createOrderDisputeSchema))
    body: z.infer<typeof createOrderDisputeSchema>,
    @Req() req: RequestWithContext,
  ) {
    return this.disputes.openDispute(user.id, orderId, body, {
      ip: req.ip,
      requestId: req.requestId,
    });
  }
}
