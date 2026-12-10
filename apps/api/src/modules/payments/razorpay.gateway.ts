import crypto from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { RowDataPacket } from 'mysql2/promise';
import {
  hmacSha256Hex,
  timingSafeEqualString,
} from '../../common/crypto';
import { AppConfig } from '../../config/env';
import { APP_CONFIG, DatabaseService } from '../../database/database.service';
import {
  CreateGatewayOrderInput,
  GatewayOrderResult,
  GatewayPaymentDetails,
  PaymentGateway,
  RefundResult,
} from './payment-gateway.interface';

/**
 * Razorpay-compatible PaymentGateway.
 * In `simulated_razorpay` mode, order creation, payment lookups, & refunds execute locally
 * backed by `payment_attempts` rows while checkout and webhook signatures still enforce
 * strict HMAC-SHA256 verification.
 * In `razorpay` mode, it calls Razorpay's official REST APIs with Basic Auth.
 */
@Injectable()
export class RazorpayGateway implements PaymentGateway {
  readonly providerName: 'RAZORPAY' | 'SIMULATED_RAZORPAY';

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Optional() @Inject(DatabaseService) private readonly db?: DatabaseService,
  ) {
    this.providerName =
      config.PAYMENT_PROVIDER === 'razorpay'
        ? 'RAZORPAY'
        : 'SIMULATED_RAZORPAY';
  }

  private getBasicAuthHeader(): string {
    const auth = Buffer.from(
      `${this.config.RAZORPAY_KEY_ID}:${this.config.RAZORPAY_KEY_SECRET}`,
    ).toString('base64');
    return `Basic ${auth}`;
  }

  private parseRawJson(raw: unknown): Record<string, any> | null {
    if (!raw) return null;
    if (typeof raw === 'string') {
      try {
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? (parsed as Record<string, any>) : null;
      } catch {
        return null;
      }
    }
    return typeof raw === 'object' ? (raw as Record<string, any>) : null;
  }

  private mapSimulatedPaymentItem(
    item: Record<string, any>,
    fallbackOrderId: string,
    fallbackAmountPaise: number,
    fallbackCurrency: string,
    fallbackPaymentId?: string | null,
  ): GatewayPaymentDetails | null {
    const id = item.id ? String(item.id) : fallbackPaymentId ? String(fallbackPaymentId) : '';
    if (!id) return null;
    const status = String(item.status ?? (item.captured ? 'captured' : 'created'));
    const captured =
      item.captured !== undefined ? Boolean(item.captured) : status === 'captured';
    return {
      id,
      orderId: String(item.orderId ?? item.order_id ?? fallbackOrderId),
      status,
      amountPaise: Number(item.amountPaise ?? item.amount ?? fallbackAmountPaise),
      currency: String(item.currency ?? fallbackCurrency),
      captured,
    };
  }

  private extractSimulatedPaymentsFromRow(row: RowDataPacket): GatewayPaymentDetails[] {
    const raw = this.parseRawJson(row.raw_response_json);
    const gatewayOrderId = String(row.gateway_order_id);
    const attemptAmount = Number(row.amount_paise);
    const attemptCurrency = String(row.currency);
    const gatewayPaymentId = row.gateway_payment_id ? String(row.gateway_payment_id) : null;

    if (raw && Array.isArray(raw.simulatedPayments)) {
      return raw.simulatedPayments
        .map((p) =>
          p && typeof p === 'object'
            ? this.mapSimulatedPaymentItem(
                p as Record<string, any>,
                gatewayOrderId,
                attemptAmount,
                attemptCurrency,
                gatewayPaymentId,
              )
            : null,
        )
        .filter((p): p is GatewayPaymentDetails => p !== null);
    }

    if (raw?.simulatedGateway && typeof raw.simulatedGateway === 'object') {
      const mapped = this.mapSimulatedPaymentItem(
        raw.simulatedGateway as Record<string, any>,
        gatewayOrderId,
        attemptAmount,
        attemptCurrency,
        gatewayPaymentId,
      );
      return mapped ? [mapped] : [];
    }

    if (raw && (raw.status === 'captured' || raw.captured === true)) {
      const mapped = this.mapSimulatedPaymentItem(
        raw,
        gatewayOrderId,
        attemptAmount,
        attemptCurrency,
        gatewayPaymentId,
      );
      return mapped ? [mapped] : [];
    }

    const attemptStatus = String(row.status);
    if (
      gatewayPaymentId &&
      (attemptStatus === 'CAPTURED' ||
        attemptStatus === 'REFUND_PENDING' ||
        attemptStatus === 'PARTIALLY_REFUNDED' ||
        attemptStatus === 'REFUNDED')
    ) {
      return [
        {
          id: gatewayPaymentId,
          orderId: gatewayOrderId,
          status: 'captured',
          amountPaise: attemptAmount,
          currency: attemptCurrency,
          captured: true,
        },
      ];
    }

    if (gatewayPaymentId && attemptStatus === 'FAILED') {
      return [
        {
          id: gatewayPaymentId,
          orderId: gatewayOrderId,
          status: 'failed',
          amountPaise: attemptAmount,
          currency: attemptCurrency,
          captured: false,
        },
      ];
    }

    if (gatewayPaymentId) {
      return [
        {
          id: gatewayPaymentId,
          orderId: gatewayOrderId,
          status: 'created',
          amountPaise: attemptAmount,
          currency: attemptCurrency,
          captured: false,
        },
      ];
    }

    return [];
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

    const res = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: this.getBasicAuthHeader(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: input.amountPaise,
        currency: input.currency,
        receipt: input.receipt,
        payment_capture: 1,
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

  async fetchPayment(paymentId: string): Promise<GatewayPaymentDetails | null> {
    if (this.providerName === 'SIMULATED_RAZORPAY') {
      if (!this.db) return null;
      const rows = await this.db.query<RowDataPacket[]>(
        'SELECT * FROM payment_attempts WHERE gateway_payment_id = ? LIMIT 1',
        [paymentId],
      );
      if (rows[0]) {
        const payments = this.extractSimulatedPaymentsFromRow(rows[0]);
        return payments.find((p) => p.id === paymentId) ?? payments[0] ?? null;
      }

      const recentWithRaw = await this.db.query<RowDataPacket[]>(
        `SELECT * FROM payment_attempts
         WHERE raw_response_json IS NOT NULL
         ORDER BY created_at DESC
         LIMIT 50`,
      );
      for (const row of recentWithRaw) {
        const payments = this.extractSimulatedPaymentsFromRow(row);
        const found = payments.find((p) => p.id === paymentId);
        if (found) return found;
      }
      return null;
    }

    const res = await fetch(
      `https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`,
      {
        method: 'GET',
        headers: {
          Authorization: this.getBasicAuthHeader(),
        },
      },
    );

    if (res.status === 404) {
      return null;
    }
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Razorpay fetchPayment failed (${res.status}): ${body}`);
    }

    const data = (await res.json()) as {
      id: string;
      order_id?: string | null;
      status: string;
      amount: number;
      currency: string;
      captured?: boolean;
    };

    return {
      id: String(data.id),
      orderId: String(data.order_id ?? ''),
      status: String(data.status),
      amountPaise: Number(data.amount),
      currency: String(data.currency),
      captured: Boolean(data.captured ?? data.status === 'captured'),
    };
  }

  async fetchOrderPayments(
    gatewayOrderId: string,
  ): Promise<GatewayPaymentDetails[]> {
    if (this.providerName === 'SIMULATED_RAZORPAY') {
      if (!this.db) return [];
      const rows = await this.db.query<RowDataPacket[]>(
        'SELECT * FROM payment_attempts WHERE gateway_order_id = ? ORDER BY created_at ASC',
        [gatewayOrderId],
      );
      return rows.flatMap((row) => this.extractSimulatedPaymentsFromRow(row));
    }

    const res = await fetch(
      `https://api.razorpay.com/v1/orders/${encodeURIComponent(gatewayOrderId)}/payments`,
      {
        method: 'GET',
        headers: {
          Authorization: this.getBasicAuthHeader(),
        },
      },
    );

    if (res.status === 404) {
      return [];
    }
    if (!res.ok) {
      const body = await res.text();
      throw new Error(
        `Razorpay fetchOrderPayments failed (${res.status}): ${body}`,
      );
    }

    const data = (await res.json()) as {
      items?: Array<{
        id: string;
        order_id?: string | null;
        status: string;
        amount: number;
        currency: string;
        captured?: boolean;
      }>;
    };

    return (data.items ?? []).map((item) => ({
      id: String(item.id),
      orderId: String(item.order_id ?? gatewayOrderId),
      status: String(item.status),
      amountPaise: Number(item.amount),
      currency: String(item.currency),
      captured: Boolean(item.captured ?? item.status === 'captured'),
    }));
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

    const res = await fetch(
      `https://api.razorpay.com/v1/payments/${encodeURIComponent(input.gatewayPaymentId)}/refund`,
      {
        method: 'POST',
        headers: {
          Authorization: this.getBasicAuthHeader(),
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
