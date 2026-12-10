import {
  Body,
  Controller,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  initiatePaymentSchema,
  REFUND_KINDS,
  verifyCheckoutPaymentSchema,
} from '@dezzlr/shared';
import { ZodValidationPipe } from '../../common/zod-pipe';
import { CurrentUser, Public, Roles } from '../auth/auth.decorators';
import { AuthUser } from '../auth/auth.types';
import { RequestWithContext } from '../observability/request-context.middleware';
import { PaymentsService } from './payments.service';
import { RefundsService } from './refunds.service';

const simOutcomeSchema = z.object({
  outcome: z
    .enum(['success', 'failure', 'duplicate_webhook', 'delayed_after_expiry'])
    .default('success'),
});

const refundSchema = z
  .object({
    reason: z.string().trim().min(4).max(300),
    kind: z.enum(REFUND_KINDS).default('FULL'),
    amountPaise: z.number().int().positive().optional(),
  })
  .superRefine((val, ctx) => {
    if (val.kind === 'PARTIAL' && val.amountPaise === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['amountPaise'],
        message: 'amountPaise is required when kind is PARTIAL',
      });
    }
  });

@ApiTags('payments')
@Controller()
export class PaymentsController {
  constructor(
    @Inject(PaymentsService) private readonly payments: PaymentsService,
    @Inject(RefundsService) private readonly refunds: RefundsService,
  ) {}

  @ApiBearerAuth()
  @Roles('CUSTOMER')
  @Post('orders/:orderId/payment/initiate')
  initiatePayment(
    @CurrentUser() user: AuthUser,
    @Param('orderId') orderId: string,
    @Body(new ZodValidationPipe(initiatePaymentSchema))
    body: z.infer<typeof initiatePaymentSchema>,
  ) {
    return this.payments.initiatePayment(user.id, orderId, body.idempotencyKey);
  }

  @ApiBearerAuth()
  @Roles('CUSTOMER')
  @HttpCode(200)
  @Post('orders/:orderId/payment/verify')
  verifyCheckout(
    @CurrentUser() user: AuthUser,
    @Param('orderId') orderId: string,
    @Body(new ZodValidationPipe(verifyCheckoutPaymentSchema))
    body: z.infer<typeof verifyCheckoutPaymentSchema>,
  ) {
    return this.payments.verifyCheckoutPayment(user.id, orderId, body);
  }

  @ApiBearerAuth()
  @Roles('CUSTOMER')
  @HttpCode(200)
  @Post('orders/:orderId/payment/simulate')
  simulateCheckout(
    @CurrentUser() user: AuthUser,
    @Param('orderId') orderId: string,
    @Body(new ZodValidationPipe(simOutcomeSchema))
    body: z.infer<typeof simOutcomeSchema>,
  ) {
    return this.payments.simulateCheckoutOutcome(user.id, orderId, body.outcome);
  }

  @Public()
  @HttpCode(200)
  @Post('payments/webhooks/razorpay')
  razorpayWebhook(
    @Req() req: RequestWithContext,
    @Headers('x-razorpay-signature') signature = '',
    @Headers('x-razorpay-event-id') eventId: string | undefined,
    @Body() body: Record<string, any>,
  ) {
    const rawBody =
      req.rawBody ?? Buffer.from(JSON.stringify(body ?? {}), 'utf8');
    return this.payments.handleRazorpayWebhook(
      rawBody,
      signature,
      eventId,
      body ?? {},
    );
  }

  @ApiBearerAuth()
  @Roles('ADMIN')
  @Post('orders/:orderId/refund')
  refundOrder(
    @CurrentUser() user: AuthUser,
    @Param('orderId') orderId: string,
    @Body(new ZodValidationPipe(refundSchema)) body: z.infer<typeof refundSchema>,
  ) {
    return this.refunds.adminIssueRefund(user, orderId, body);
  }
}
