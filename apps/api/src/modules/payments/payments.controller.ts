import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpException,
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
  initiatePaymentSchema,
  REFUND_KINDS,
  verifyCheckoutPaymentSchema,
} from '@dezzlr/shared';
import { Errors } from '../../common/errors';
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
    @Req() req: RequestWithContext,
  ) {
    const host = req.get('host');
    const baseOrigin = host ? `${req.protocol}://${host}` : undefined;
    return this.payments.initiatePayment(
      user.id,
      orderId,
      body.idempotencyKey,
      baseOrigin,
    );
  }

  @Public()
  @Get('checkout/:attemptId')
  async hostedCheckoutPage(
    @Param('attemptId') attemptId: string,
    @Query('t') token = '',
    @Res() res: Response,
  ) {
    return this.renderCheckout(res, () =>
      this.payments.getHostedCheckoutPage(attemptId, token, res.locals.cspNonce),
    );
  }

  private async renderCheckout(
    res: Response,
    load: () => Promise<{ redirectUrl?: string; html?: string }>,
  ) {
    const browser = res.req.get('accept')?.includes('text/html');
    let target = 'dezzlr://payment-result';
    let autoReturn = false;
    try {
      const result = await load();
      if (!result.redirectUrl) return res.type('html').send(result.html);
      if (!browser) return res.redirect(302, result.redirectUrl);
      target = result.redirectUrl;
      autoReturn = true;
    } catch (error) {
      if (!browser) throw error;
      res.status(error instanceof HttpException ? error.getStatus() : 503);
    }
    // Android browsers may block launching an app without a fresh user gesture.
    return res.type('html').send(`<!doctype html><html lang="en"><head>
      <meta name="viewport" content="width=device-width,initial-scale=1"><title>Dezzlr Orders</title>
      </head><body style="font:1.1rem system-ui;margin:10%;color:#064e3b">
      <h1>${autoReturn ? 'Check your order' : 'Checkout unavailable'}</h1>
      <p>Open Orders in Dezzlr to check payment and pickup status. If debited, do not pay again.</p>
      <a style="display:inline-block;padding:1em;background:#064e3b;color:white;border-radius:12px"
         id="return" href="${target}">Return to Dezzlr</a>
      ${autoReturn ? `<script nonce="${res.locals.cspNonce}">location.replace(document.getElementById('return').href)</script>` : ''}
      </body></html>`);
  }

  @Public()
  @HttpCode(200)
  @Post('checkout/:attemptId/complete')
  async completeHostedCheckout(
    @Param('attemptId') attemptId: string,
    @Query('t') token = '',
    @Body()
    body: {
      razorpay_order_id?: string;
      razorpay_payment_id?: string;
      razorpay_signature?: string;
      gatewayOrderId?: string;
      gatewayPaymentId?: string;
      signature?: string;
    },
    @Res() res: Response,
  ) {
    return this.renderCheckout(res, () =>
      this.payments.completeHostedCheckout(attemptId, token, body ?? {}),
    );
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
    const rawBody = req.rawBody;
    if (!Buffer.isBuffer(rawBody) || rawBody.length === 0) {
      throw Errors.badRequest('MISSING_WEBHOOK_BODY', 'Raw webhook body required');
    }
    return this.payments.handleRazorpayWebhook(
      rawBody,
      signature,
      eventId,
      body ?? {},
    ).then(result => {
      // A signed delivery authorizes settlement only. Tickets belong to the buyer.
      const response = { ...result };
      Reflect.deleteProperty(response, 'pickupCode');
      Reflect.deleteProperty(response, 'qrToken');
      return response;
    });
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
