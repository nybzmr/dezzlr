import crypto from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  hmacSha256Hex,
  timingSafeEqualString,
} from '../../common/crypto';
import { AppConfig } from '../../config/env';
import { APP_CONFIG } from '../../database/database.service';
import {
  CreateGatewayOrderInput,
  GatewayOrderResult,
  PaymentGateway,
  RefundResult,
} from './payment-gateway.interface';

/**
 * Razorpay-compatible PaymentGateway.
 * In `simulated_razorpay` mode, order creation & refunds execute locally while
 * checkout and webhook signatures still enforce strict HMAC-SHA256 verification.
 * In `razorpay` mode, it calls Razorpay's official REST APIs with Basic Auth.
 */
@Injectable()
export class RazorpayGateway implements PaymentGateway {
  readonly providerName: 'RAZORPAY' | 'SIMULATED_RAZORPAY';

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {
    this.providerName =
      config.PAYMENT_PROVIDER === 'razorpay'
        ? 'RAZORPAY'
        : 'SIMULATED_RAZORPAY';
  }

  async createOrder(
    input: CreateGatewayOrderInput,
  ): Promise<GatewayOrderResult> {
    if (this.providerName === 'SIMULATED_RAZORPAY') {
      return {
        provider: 'SIMULATED_RAZORPAY',
        gatewayOrderId: `order_sim_${crypto.randomBytes(8).toString('hex')}`,
      };
    }

    const auth = Buffer.from(
      `${this.config.RAZORPAY_KEY_ID}:${this.config.RAZORPAY_KEY_SECRET}`,
    ).toString('base64');

    const res = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: input.amountPaise,
        currency: input.currency,
        receipt: input.receipt,
        notes: input.notes ?? {},
      }),
    });

    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Razorpay createOrder failed (${res.status}): ${body}`);
    }

    const data = (await res.json()) as { id: string };
    return {
      provider: 'RAZORPAY',
      gatewayOrderId: data.id,
    };
  }

  verifyCheckoutSignature(input: {
    gatewayOrderId: string;
    gatewayPaymentId: string;
    signature: string;
  }): boolean {
    const payload = `${input.gatewayOrderId}|${input.gatewayPaymentId}`;
    const expected = hmacSha256Hex(this.config.RAZORPAY_KEY_SECRET, payload);
    return timingSafeEqualString(input.signature, expected);
  }

  verifyWebhookSignature(rawBody: Buffer, signatureHeader: string): boolean {
    if (!signatureHeader) return false;
    const expected = hmacSha256Hex(
      this.config.RAZORPAY_WEBHOOK_SECRET,
      rawBody,
    );
    return timingSafeEqualString(signatureHeader, expected);
  }

  async refundPayment(input: {
    gatewayPaymentId: string;
    amountPaise: number;
    reason: string;
  }): Promise<RefundResult> {
    if (this.providerName === 'SIMULATED_RAZORPAY') {
      return {
        gatewayRefundId: `rfnd_sim_${crypto.randomBytes(8).toString('hex')}`,
        status: 'PROCESSED',
      };
    }

    const auth = Buffer.from(
      `${this.config.RAZORPAY_KEY_ID}:${this.config.RAZORPAY_KEY_SECRET}`,
    ).toString('base64');

    const res = await fetch(
      `https://api.razorpay.com/v1/payments/${encodeURIComponent(input.gatewayPaymentId)}/refund`,
      {
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: input.amountPaise,
          notes: { reason: input.reason },
        }),
      },
    );

    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Razorpay refund failed (${res.status}): ${body}`);
    }
    const data = (await res.json()) as { id: string };
    return {
      gatewayRefundId: data.id,
      status: 'PROCESSED',
    };
  }
}
