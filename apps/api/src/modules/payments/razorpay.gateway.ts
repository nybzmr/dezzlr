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
  CapturePaymentInput,
  CreateGatewayOrderInput,
  GatewayOrderResult,
  GatewayPaymentDetails,
  GatewayRefundDetails,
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
  private readonly simulatedRefunds = new Map<string, GatewayRefundDetails[]>();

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
        payment: {
          capture: 'manual',
          capture_options: {
            automatic_expiry_period: 12,
            manual_expiry_period: 12,
            refund_speed: 'normal',
          },
        },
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

  async capturePayment(
    input: CapturePaymentInput,
  ): Promise<GatewayPaymentDetails> {
    if (this.providerName === 'SIMULATED_RAZORPAY') {
      const existing = await this.fetchPayment(input.gatewayPaymentId);
      if (this.db) {
        const rows = await this.db.query<RowDataPacket[]>(
          'SELECT id, gateway_order_id, amount_paise, currency, raw_response_json FROM payment_attempts WHERE gateway_payment_id = ? LIMIT 1',
          [input.gatewayPaymentId],
        );
        const row = rows[0];
        if (row) {
          const parsed = this.parseRawJson(row.raw_response_json) ?? {};
          const nextRaw = {
            ...parsed,
            simulatedGateway: {
              ...(typeof parsed.simulatedGateway === 'object' && parsed.simulatedGateway
                ? parsed.simulatedGateway
                : {}),
              id: input.gatewayPaymentId,
              orderId: String(row.gateway_order_id),
              status: 'captured',
              amountPaise: input.amountPaise,
              currency: input.currency,
              captured: true,
            },
          };
          await this.db.execute(
            'UPDATE payment_attempts SET raw_response_json = ? WHERE id = ?',
            [JSON.stringify(nextRaw), row.id],
          );
        }
      }
      return {
        id: input.gatewayPaymentId,
        orderId: existing?.orderId ?? input.simulatedOrderId ?? '',
        status: 'captured',
        amountPaise: input.amountPaise,
        currency: input.currency,
        captured: true,
      };
    }

    const res = await fetch(
      `https://api.razorpay.com/v1/payments/${encodeURIComponent(input.gatewayPaymentId)}/capture`,
      {
        method: 'POST',
        headers: {
          Authorization: this.getBasicAuthHeader(),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: input.amountPaise,
          currency: input.currency,
        }),
      },
    );

    if (!res.ok) {
      const body = await res.text();
      if (res.status === 400 && body.toLowerCase().includes('already been captured')) {
        const current = await this.fetchPayment(input.gatewayPaymentId);
        if (current && current.captured) {
          return current;
        }
      }
      throw new Error(`Razorpay capturePayment failed (${res.status}): ${body}`);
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
    ref: string;
  }): Promise<RefundResult> {
    if (this.providerName === 'SIMULATED_RAZORPAY') {
      const notes: Record<string, string> = { reason: input.reason };
      if (input.ref) {
        notes.ref = input.ref;
      }

      const existing = this.simulatedRefunds.get(input.gatewayPaymentId) ?? [];
      if (input.ref) {
        const match = existing.find(
          (r) => r.notes.ref === input.ref && r.status !== 'failed',
        );
        if (match) {
          return {
            gatewayRefundId: match.id,
            status: match.status === 'processed' ? 'PROCESSED' : 'PENDING',
          };
        }
      }

      const gatewayRefundId = `rfnd_sim_${crypto.randomBytes(8).toString('hex')}`;
      existing.push({
        id: gatewayRefundId,
        paymentId: input.gatewayPaymentId,
        amountPaise: input.amountPaise,
        status: 'processed',
        notes,
      });
      this.simulatedRefunds.set(input.gatewayPaymentId, existing);

      return {
        gatewayRefundId,
        status: 'PROCESSED',
      };
    }

    const notes: Record<string, string> = { reason: input.reason };
    if (input.ref) {
      notes.ref = input.ref;
    }

    const res = await fetch(
      `https://api.razorpay.com/v1/payments/${encodeURIComponent(input.gatewayPaymentId)}/refund`,
      {
        method: 'POST',
        headers: {
          Authorization: this.getBasicAuthHeader(),
          'Content-Type': 'application/json',
          'X-Refund-Idempotency': input.ref,
        },
        body: JSON.stringify({
          amount: input.amountPaise,
          notes,
        }),
      },
    );

    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Razorpay refund failed (${res.status}): ${body}`);
    }
    const data = (await res.json()) as { id: string; status?: string };
    if (!data.id || (data.status !== 'processed' && data.status !== 'pending')) {
      throw new Error('Razorpay refund was not accepted');
    }
    return {
      gatewayRefundId: data.id,
      status: data.status === 'pending' ? 'PENDING' : 'PROCESSED',
    };
  }

  async fetchRefunds(paymentId: string): Promise<GatewayRefundDetails[]> {
    if (this.providerName === 'SIMULATED_RAZORPAY') {
      const byId = new Map<string, GatewayRefundDetails>();
      for (const r of this.simulatedRefunds.get(paymentId) ?? []) {
        byId.set(r.id, r);
      }
      if (this.db) {
        const rows = await this.db.query<RowDataPacket[]>(
          `SELECT r.id AS refund_id, r.gateway_refund_id, r.amount_paise, r.status, r.reason
           FROM refunds r
           JOIN payment_attempts pa ON pa.id = r.payment_attempt_id
           WHERE pa.gateway_payment_id = ? AND r.gateway_refund_id IS NOT NULL
           ORDER BY r.created_at ASC`,
          [paymentId],
        );
        for (const row of rows) {
          const gwId = String(row.gateway_refund_id);
          if (!byId.has(gwId)) {
            byId.set(gwId, {
              id: gwId,
              paymentId,
              amountPaise: Number(row.amount_paise),
              status: String(row.status).toLowerCase(),
              notes: {
                reason: String(row.reason ?? ''),
                ref: String(row.refund_id),
              },
            });
          }
        }
      }
      return [...byId.values()];
    }

    const res = await fetch(
      `https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}/refunds`,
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
      throw new Error(`Razorpay fetchRefunds failed (${res.status}): ${body}`);
    }

    const data = (await res.json()) as {
      items?: Array<{
        id: string;
        payment_id?: string | null;
        amount: number;
        status: string;
        notes?: Record<string, unknown> | null;
      }>;
    };

    return (data.items ?? []).map((item) => {
      const notes: Record<string, string> = {};
      if (item.notes && typeof item.notes === 'object' && !Array.isArray(item.notes)) {
        for (const [k, v] of Object.entries(item.notes)) {
          if (v !== undefined && v !== null) notes[k] = String(v);
        }
      }
      return {
        id: String(item.id),
        paymentId: String(item.payment_id ?? paymentId),
        amountPaise: Number(item.amount),
        status: String(item.status),
        notes,
      };
    });
  }
}
