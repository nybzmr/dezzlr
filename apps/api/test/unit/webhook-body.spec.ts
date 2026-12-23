import { BadRequestException } from '@nestjs/common';
import { RequestWithContext } from '../../src/modules/observability/request-context.middleware';
import { PaymentsController } from '../../src/modules/payments/payments.controller';
import { PaymentsService } from '../../src/modules/payments/payments.service';
import { RefundsService } from '../../src/modules/payments/refunds.service';

describe('Razorpay transport contract', () => {
  const event = { event: 'payment.captured' };
  const handleRazorpayWebhook = jest.fn();
  const controller = new PaymentsController(
    { handleRazorpayWebhook } as unknown as PaymentsService,
    {} as RefundsService,
  );
  beforeEach(() => handleRazorpayWebhook.mockClear());

  it('passes the original bytes including whitespace to the payment service', async () => {
    const rawBody = Buffer.from(JSON.stringify(event, null, 2) + '\n');
    handleRazorpayWebhook.mockResolvedValueOnce({
      received: true, deduplicated: false, status: 'CONFIRMED',
      pickupCode: 'fixture', qrToken: 'fixture',
    });
    const response = await controller.razorpayWebhook(
      { rawBody } as RequestWithContext, 'sample', 'event-id', event,
    );
    expect(response).toEqual({ received: true, deduplicated: false, status: 'CONFIRMED' });
    expect(handleRazorpayWebhook).toHaveBeenCalledWith(rawBody, 'sample', 'event-id', event);
  });

  it('requires a raw request body before delegating to payments', () => {
    expect(() => controller.razorpayWebhook({} as RequestWithContext, 'sample', 'event-id', event))
      .toThrow(BadRequestException);
    expect(handleRazorpayWebhook).not.toHaveBeenCalled();
  });
});
