import crypto from 'node:crypto';
import { forwardRef, HttpException, Inject, Injectable } from '@nestjs/common';
import { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { OrderStatus } from '@dezzlr/shared';
import {
  generatePickupCode,
  hmacSha256Hex,
} from '../../common/crypto';
import { Errors } from '../../common/errors';
import { AppConfig } from '../../config/env';
import { APP_CONFIG, DatabaseService } from '../../database/database.service';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { ObservabilityService } from '../observability/observability.service';
import { hashQrToken, signQrToken } from '../qr-collection/qr-token.util';
import { ReservationsService } from '../reservations/reservations.service';
import { PAYMENT_GATEWAY, PaymentGateway } from './payment-gateway.interface';
import { RefundsService } from './refunds.service';
import { signCheckoutToken, verifyCheckoutToken } from './checkout-token.util';

function formatReceiptNumber(): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `DZ-FEE-${datePart}-${rand}`;
}

@Injectable()
export class PaymentsService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(PAYMENT_GATEWAY) private readonly gateway: PaymentGateway,
    @Inject(forwardRef(() => ReservationsService))
    private readonly reservations: ReservationsService,
    @Inject(RefundsService) private readonly refunds: RefundsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(ObservabilityService) private readonly obs: ObservabilityService,
  ) {}

  private buildCheckoutUrl(
    attemptId: string,
    customerId: string,
    baseOrigin?: string,
  ): string {
    const token = signCheckoutToken(
      { attemptId, customerId },
      this.config.CHECKOUT_TOKEN_SECRET,
    );
    const origin = (
      baseOrigin?.trim() || `http://127.0.0.1:${this.config.API_PORT}`
    ).replace(/\/+$/, '');
    const prefix = this.config.API_PREFIX.replace(/^\/+|\/+$/g, '');
    return `${origin}/${prefix}/checkout/${attemptId}?t=${encodeURIComponent(token)}`;
  }

  async initiatePayment(
    customerId: string,
    orderId: string,
    providedIdempotencyKey?: string,
    baseOrigin?: string,
  ) {
    await this.reservations.expireOrderIfPastDeadline(orderId);

    const idempotencyKey =
      providedIdempotencyKey ?? `pay_${orderId}_${crypto.randomBytes(6).toString('hex')}`;

    return this.db.withTransaction(async (conn) => {
      const [orderRows] = await conn.query<RowDataPacket[]>(
        'SELECT * FROM orders WHERE id = ? FOR UPDATE',
        [orderId],
      );
      const order = orderRows[0];
      if (!order) throw Errors.notFound('ORDER_NOT_FOUND', 'Reservation not found');
      if (String(order.customer_id) !== customerId) {
        throw Errors.forbidden('ORDER_ACCESS_DENIED', 'Cannot pay for another user’s reservation');
      }
      if (order.status === 'CONFIRMED' || order.status === 'COLLECTED') {
        throw Errors.conflict('ORDER_ALREADY_PAID', 'Order payment is already completed');
      }
      if (
        order.status !== 'FEE_PENDING' &&
        order.status !== 'RESERVED' &&
        order.status !== 'PAYMENT_PENDING'
      ) {
        throw Errors.conflict(
          'ORDER_NOT_PAYABLE',
          `Order cannot be paid in status ${order.status}`,
        );
      }
      if (new Date(order.reservation_expires_at).getTime() <= Date.now()) {
        await this.reservations.releaseReservationInTx(
          conn,
          orderId,
          'EXPIRED',
          'SYSTEM',
          null,
          'Reservation expired prior to fee payment initiation',
        );
        throw Errors.conflict(
          'RESERVATION_EXPIRED',
          'Your reservation hold has expired',
        );
      }

      const totalDuePaise = Number(order.total_paise);

      const [existingByKey] = await conn.query<RowDataPacket[]>(
        'SELECT * FROM payment_attempts WHERE idempotency_key = ? LIMIT 1',
        [idempotencyKey],
      );
      if (existingByKey[0]) {
        const existing = existingByKey[0];
        if (String(existing.order_id) !== orderId) {
          throw Errors.conflict('IDEMPOTENCY_KEY_CONFLICT', 'Idempotency key belongs to a different reservation');
        }
        return {
          attemptId: String(existing.id),
          orderId,
          provider: String(existing.provider),
          keyId: this.config.RAZORPAY_KEY_ID,
          gatewayOrderId: String(existing.gateway_order_id),
          amountPaise: Number(existing.amount_paise),
          payNowPaise: Number(existing.amount_paise),
          payAtPickupPaise: 0,
          currency: String(existing.currency),
          status: String(existing.status),
          reservationExpiresAt: order.reservation_expires_at,
          checkoutUrl: this.buildCheckoutUrl(
            String(existing.id),
            customerId,
            baseOrigin,
          ),
        };
      }

      const [openAttempts] = await conn.query<RowDataPacket[]>(
        `SELECT * FROM payment_attempts
         WHERE order_id = ? AND status = 'CREATED'
         ORDER BY created_at DESC LIMIT 1`,
        [orderId],
      );
      if (openAttempts[0]) {
        const open = openAttempts[0];
        return {
          attemptId: String(open.id),
          orderId,
          provider: String(open.provider),
          keyId: this.config.RAZORPAY_KEY_ID,
          gatewayOrderId: String(open.gateway_order_id),
          amountPaise: Number(open.amount_paise),
          payNowPaise: Number(open.amount_paise),
          payAtPickupPaise: 0,
          currency: String(open.currency),
          status: String(open.status),
          reservationExpiresAt: order.reservation_expires_at,
          checkoutUrl: this.buildCheckoutUrl(
            String(open.id),
            customerId,
            baseOrigin,
          ),
        };
      }

      const gwOrder = await this.gateway.createOrder({
        amountPaise: totalDuePaise,
        currency: String(order.currency),
        receipt: String(order.order_number),
        notes: {
          orderId,
          customerId,
          purpose: 'DEZZLR_ORDER_PREPAY',
          foodSubtotalPaise: String(order.food_subtotal_paise || order.subtotal_paise),
        },
      });

      const attemptId = crypto.randomUUID();
      await conn.execute(
        `INSERT INTO payment_attempts
          (id, order_id, provider, idempotency_key, gateway_order_id, amount_paise, currency, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'CREATED')`,
        [
          attemptId,
          orderId,
          gwOrder.provider,
          idempotencyKey,
          gwOrder.gatewayOrderId,
          totalDuePaise,
          String(order.currency),
        ],
      );

      await conn.execute(
        `UPDATE orders
         SET status = 'PAYMENT_PENDING',
             reservation_fee_payment_status = 'PENDING'
         WHERE id = ?`,
        [orderId],
      );

      await conn.execute(
        `INSERT INTO order_events (id, order_id, from_status, to_status, actor_type, actor_id, reason)
         VALUES (?, ?, ?, 'PAYMENT_PENDING', 'CUSTOMER', ?, 'Prepay checkout initiated')`,
        [crypto.randomUUID(), orderId, String(order.status), customerId],
      );

      const reconcileAt2m = new Date(Date.now() + 2 * 60_000);
      const reconcileAtTtl = new Date(
        new Date(order.reservation_expires_at).getTime() + 60_000,
      );

      await conn.execute(
        `INSERT IGNORE INTO background_jobs (id, job_type, dedupe_key, payload_json, status, run_at)
         VALUES
           (?, 'RECONCILE_PAYMENT', ?, ?, 'PENDING', ?),
           (?, 'RECONCILE_PAYMENT', ?, ?, 'PENDING', ?)`,
        [
          crypto.randomUUID(),
          `reconcile:${attemptId}:2m`,
          JSON.stringify({ orderId, attemptId }),
          reconcileAt2m,
          crypto.randomUUID(),
          `reconcile:${attemptId}:ttl`,
          JSON.stringify({ orderId, attemptId }),
          reconcileAtTtl,
        ],
      );

      return {
        attemptId,
        orderId,
        provider: gwOrder.provider,
        keyId: this.config.RAZORPAY_KEY_ID,
        gatewayOrderId: gwOrder.gatewayOrderId,
        amountPaise: totalDuePaise,
        payNowPaise: totalDuePaise,
        payAtPickupPaise: 0,
        currency: String(order.currency),
        status: 'CREATED',
        reservationExpiresAt: order.reservation_expires_at,
        checkoutUrl: this.buildCheckoutUrl(attemptId, customerId, baseOrigin),
      };
    });
  }

  async getHostedCheckoutPage(
    attemptId: string,
    token: string,
    cspNonce: string,
  ): Promise<{ html?: string; redirectUrl?: string }> {
    const payload = verifyCheckoutToken(
      token,
      this.config.CHECKOUT_TOKEN_SECRET,
      attemptId,
    );
    if (!payload) {
      throw Errors.unauthorized(
        'INVALID_CHECKOUT_TOKEN',
        'Checkout token is missing, invalid, or expired',
      );
    }

    const rows = await this.db.query<RowDataPacket[]>(
      `SELECT pa.id AS attempt_id, pa.order_id, pa.gateway_order_id, pa.amount_paise, pa.currency,
              o.customer_id, o.order_number, o.status AS order_status, o.reservation_expires_at,
              u.verified_phone, u.phone
       FROM payment_attempts pa
       JOIN orders o ON o.id = pa.order_id
       JOIN users u ON u.id = o.customer_id
       WHERE pa.id = ?
       LIMIT 1`,
      [attemptId],
    );
    const row = rows[0];
    if (!row) {
      throw Errors.notFound('PAYMENT_ATTEMPT_NOT_FOUND', 'Payment attempt not found');
    }
    if (String(row.customer_id) !== payload.customerId) {
      throw Errors.forbidden(
        'ORDER_ACCESS_DENIED',
        'Checkout token does not match reservation owner',
      );
    }

    const orderId = String(row.order_id);
    const orderStatus = String(row.order_status);
    if (orderStatus === 'CONFIRMED' || orderStatus === 'COLLECTED') {
      return {
        redirectUrl: `dezzlr://payment-result?orderId=${encodeURIComponent(orderId)}&status=success`,
      };
    }

    const expiresAtMs = new Date(row.reservation_expires_at).getTime();
    const remainingSeconds = Math.floor((expiresAtMs - Date.now()) / 1000);
    if (
      !['FEE_PENDING', 'RESERVED', 'PAYMENT_PENDING'].includes(orderStatus) ||
      remainingSeconds < 15
    ) {
      return {
        redirectUrl: `dezzlr://payment-result?orderId=${encodeURIComponent(orderId)}&status=failed`,
      };
    }

    const checkoutTimeoutSeconds = Math.max(15, remainingSeconds - 10);
    const prefix = this.config.API_PREFIX.replace(/^\/+|\/+$/g, '');
    const completeActionUrl = `/${prefix}/checkout/${encodeURIComponent(attemptId)}/complete?t=${encodeURIComponent(token)}`;
    const cancelRedirectUrl = `dezzlr://payment-result?orderId=${encodeURIComponent(orderId)}&status=failed`;

    const safeJson = (val: unknown) =>
      JSON.stringify(val).replace(/</g, '\\u003c');

    const checkoutConfig = {
      key: this.config.RAZORPAY_KEY_ID,
      orderId: String(row.gateway_order_id),
      amount: Number(row.amount_paise),
      currency: String(row.currency),
      orderNumber: String(row.order_number),
      contact: String(row.verified_phone ?? row.phone ?? ''),
      timeout: checkoutTimeoutSeconds,
      completeActionUrl,
      cancelRedirectUrl,
    };

    const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Dezzlr Checkout</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #f5f5f4; color: #1c1917; display: flex; min-height: 100vh; align-items: center; justify-content: center; margin: 0; padding: 20px; }
    .card { background: #ffffff; border: 1px solid #e7e5e4; border-radius: 16px; padding: 24px; max-width: 360px; width: 100%; text-align: center; box-shadow: 0 4px 16px rgba(0,0,0,0.06); }
    h1 { font-size: 18px; margin: 0 0 8px; color: #064e3b; }
    p { font-size: 13px; color: #57534e; margin: 0 0 16px; line-height: 1.5; }
    button, a.btn { display: inline-block; width: 100%; box-sizing: border-box; border: 0; border-radius: 12px; padding: 12px 16px; font-size: 14px; font-weight: 700; text-decoration: none; cursor: pointer; }
    .primary { background: #064e3b; color: #ffffff; margin-bottom: 10px; }
    .secondary { background: #f5f5f4; color: #1c1917; }
  </style>
  <script src="https://checkout.razorpay.com/v1/checkout.js"></script>
</head>
<body>
  <div class="card">
    <h1>Dezzlr Checkout</h1>
    <p id="statusText">Opening secure Razorpay checkout...</p>
    <button id="retryBtn" type="button" class="primary" style="display:none;">Open Payment</button>
    <a id="cancelLink" class="btn secondary" href="${cancelRedirectUrl}">Return to Dezzlr</a>
  </div>
  <form id="completeForm" method="POST" action="${completeActionUrl}" style="display:none;">
    <input type="hidden" name="razorpay_order_id" id="rzpOrderId" />
    <input type="hidden" name="razorpay_payment_id" id="rzpPaymentId" />
    <input type="hidden" name="razorpay_signature" id="rzpSignature" />
  </form>
  <script nonce="${cspNonce}">
    (function () {
      var cfg = ${safeJson(checkoutConfig)};
      var submitted = false;
      var statusEl = document.getElementById('statusText');
      var retryBtn = document.getElementById('retryBtn');
      function launch() {
        if (typeof window.Razorpay !== 'function') {
          statusEl.textContent = 'Unable to load Razorpay Checkout. Check your connection and retry.';
          retryBtn.style.display = 'inline-block';
          return;
        }
        var rzp = new window.Razorpay({
          key: cfg.key,
          order_id: cfg.orderId,
          amount: cfg.amount,
          currency: cfg.currency,
          name: 'Dezzlr',
          description: 'Order ' + cfg.orderNumber,
          timeout: cfg.timeout,
          prefill: { contact: cfg.contact },
          handler: function (res) {
            submitted = true;
            statusEl.textContent = 'Verifying payment...';
            document.getElementById('rzpOrderId').value = res.razorpay_order_id || '';
            document.getElementById('rzpPaymentId').value = res.razorpay_payment_id || '';
            document.getElementById('rzpSignature').value = res.razorpay_signature || '';
            document.getElementById('completeForm').submit();
          },
          modal: {
            ondismiss: function () {
              if (!submitted) {
                window.location.href = cfg.cancelRedirectUrl;
              }
            }
          }
        });
        rzp.open();
      }
      retryBtn.addEventListener('click', launch);
      launch();
    })();
  </script>
</body>
</html>`;

    return { html };
  }

  async completeHostedCheckout(
    attemptId: string,
    token: string,
    body: {
      razorpay_order_id?: string;
      razorpay_payment_id?: string;
      razorpay_signature?: string;
      gatewayOrderId?: string;
      gatewayPaymentId?: string;
      signature?: string;
    },
  ): Promise<{ redirectUrl: string }> {
    const payload = verifyCheckoutToken(
      token,
      this.config.CHECKOUT_TOKEN_SECRET,
      attemptId,
    );
    if (!payload) {
      throw Errors.unauthorized(
        'INVALID_CHECKOUT_TOKEN',
        'Checkout token is missing, invalid, or expired',
      );
    }

    const rows = await this.db.query<RowDataPacket[]>(
      `SELECT pa.id AS attempt_id, pa.order_id, o.customer_id
       FROM payment_attempts pa
       JOIN orders o ON o.id = pa.order_id
       WHERE pa.id = ?
       LIMIT 1`,
      [attemptId],
    );
    const row = rows[0];
    if (!row) {
      throw Errors.notFound('PAYMENT_ATTEMPT_NOT_FOUND', 'Payment attempt not found');
    }
    if (String(row.customer_id) !== payload.customerId) {
      throw Errors.forbidden(
        'ORDER_ACCESS_DENIED',
        'Checkout token does not match reservation owner',
      );
    }

    const orderId = String(row.order_id);
    const gatewayOrderId = String(
      body.razorpay_order_id ?? body.gatewayOrderId ?? '',
    ).trim();
    const gatewayPaymentId = String(
      body.razorpay_payment_id ?? body.gatewayPaymentId ?? '',
    ).trim();
    const signature = String(
      body.razorpay_signature ?? body.signature ?? '',
    ).trim();

    if (!gatewayOrderId || !gatewayPaymentId || !signature) {
      return {
        redirectUrl: `dezzlr://payment-result?orderId=${encodeURIComponent(orderId)}&status=failed`,
      };
    }

    try {
      await this.verifyCheckoutPayment(payload.customerId, orderId, {
        gatewayOrderId,
        gatewayPaymentId,
        signature,
      });
      return {
        redirectUrl: `dezzlr://payment-result?orderId=${encodeURIComponent(orderId)}&status=success`,
      };
    } catch (err) {
      this.obs.log('warn', 'hosted_checkout_verify_failed', {
        attemptId,
        orderId,
        error: err instanceof Error ? err.message : String(err),
      });
      return {
        redirectUrl: `dezzlr://payment-result?orderId=${encodeURIComponent(orderId)}&status=failed`,
      };
    }
  }

  async verifyCheckoutPayment(
    customerId: string,
    orderId: string,
    input: {
      gatewayOrderId: string;
      gatewayPaymentId: string;
      signature: string;
    },
  ) {
    const valid = this.gateway.verifyCheckoutSignature(input);
    if (!valid) {
      throw Errors.unauthorized(
        'INVALID_PAYMENT_SIGNATURE',
        'Payment signature verification failed',
      );
    }

    const orderMetaRows = await this.db.query<RowDataPacket[]>(
      'SELECT id, customer_id, currency FROM orders WHERE id = ? LIMIT 1',
      [orderId],
    );
    const orderMeta = orderMetaRows[0];
    if (!orderMeta) {
      throw Errors.notFound('ORDER_NOT_FOUND', 'Order not found');
    }
    if (String(orderMeta.customer_id) !== customerId) {
      throw Errors.forbidden(
        'ORDER_ACCESS_DENIED',
        'Reservation belongs to a different user',
      );
    }

    const attemptMetaRows = await this.db.query<RowDataPacket[]>(
      'SELECT * FROM payment_attempts WHERE gateway_order_id = ? LIMIT 1',
      [input.gatewayOrderId],
    );
    const attemptMeta = attemptMetaRows[0];
    if (!attemptMeta) {
      throw Errors.notFound(
        'PAYMENT_ATTEMPT_NOT_FOUND',
        `No payment attempt found for gatewayOrderId ${input.gatewayOrderId}`,
      );
    }
    if (String(attemptMeta.order_id) !== orderId) {
      await this.audit.record({
        actorUserId: customerId,
        actorRole: 'CUSTOMER',
        action: 'PAYMENT_AMOUNT_MISMATCH',
        entityType: 'order',
        entityId: orderId,
        after: {
          source: 'VERIFY_CHECKOUT',
          reason: 'GATEWAY_ORDER_ID_MISMATCH',
          expectedOrderId: String(attemptMeta.order_id),
          requestedOrderId: orderId,
          gatewayOrderId: input.gatewayOrderId,
          gatewayPaymentId: input.gatewayPaymentId,
        },
      });
      throw Errors.conflict(
        'PAYMENT_AMOUNT_MISMATCH',
        'Gateway order does not belong to this reservation',
      );
    }

    const gwPayment = await this.gateway.fetchPayment(input.gatewayPaymentId);
    const expectedAmountPaise = Number(attemptMeta.amount_paise);
    const expectedCurrency = String(orderMeta.currency).toUpperCase();
    const isValidGatewayState =
      gwPayment !== null &&
      (gwPayment.captured === true ||
        gwPayment.status === 'captured' ||
        gwPayment.status === 'authorized');
    const gwMatches =
      isValidGatewayState &&
      gwPayment.orderId === String(attemptMeta.gateway_order_id) &&
      gwPayment.amountPaise === expectedAmountPaise &&
      gwPayment.currency.toUpperCase() === expectedCurrency;

    if (!gwMatches) {
      await this.audit.record({
        actorUserId: customerId,
        actorRole: 'CUSTOMER',
        action: 'PAYMENT_AMOUNT_MISMATCH',
        entityType: 'order',
        entityId: orderId,
        after: {
          source: 'VERIFY_CHECKOUT',
          gatewayOrderId: input.gatewayOrderId,
          gatewayPaymentId: input.gatewayPaymentId,
          expectedAmountPaise,
          expectedCurrency,
          gatewayPayment: gwPayment,
        },
      });
      throw Errors.conflict(
        'PAYMENT_AMOUNT_MISMATCH',
        'Gateway payment failed authorization/capture, order, amount, or currency verification',
      );
    }

    const settled = await this.settleGatewayPayment({
      gatewayOrderId: input.gatewayOrderId,
      gatewayPaymentId: input.gatewayPaymentId,
      alreadyCaptured: Boolean(gwPayment.captured || gwPayment.status === 'captured'),
      expectedCustomerId: customerId,
      capturedAmountPaise: gwPayment.amountPaise,
      capturedCurrency: gwPayment.currency,
      actorType: 'CUSTOMER',
      actorId: customerId,
      rawPayload: { ...input, gatewayPayment: gwPayment },
    });

    if ('uncapturedAutoRelease' in settled && settled.uncapturedAutoRelease) {
      throw Errors.conflict(
        'RESERVATION_EXPIRED_SOLD_OUT',
        'Items sold out after your 5-minute hold ended. Your payment was not captured and any bank hold will release automatically within 12 minutes.',
      );
    }
    return settled;
  }

  async handleRazorpayWebhook(
    rawBody: Buffer,
    signatureHeader: string,
    eventIdHeader: string | undefined,
    payload: Record<string, any>,
  ) {
    const signatureValid = this.gateway.verifyWebhookSignature(
      rawBody,
      signatureHeader,
    );

    const eventType = String(payload.event ?? 'unknown');
    const paymentEntity = payload?.payload?.payment?.entity;
    const refundEntity = payload?.payload?.refund?.entity;
    const gatewayOrderId =
      paymentEntity?.order_id ? String(paymentEntity.order_id) : null;
    const gatewayPaymentId =
      paymentEntity?.id
        ? String(paymentEntity.id)
        : refundEntity?.payment_id
          ? String(refundEntity.payment_id)
          : null;

    const providerEventId =
      eventIdHeader?.trim() ||
      (typeof payload.id === 'string' && payload.id) ||
      hmacSha256Hex('dedupe', rawBody);

    if (!signatureValid) {
      await this.db.execute(
        `INSERT IGNORE INTO payment_webhook_events
          (id, provider, provider_event_id, event_type, gateway_order_id, gateway_payment_id, signature_valid, processing_status, payload_json)
         VALUES (?, ?, ?, ?, ?, ?, 0, 'FAILED', ?)`,
        [
          crypto.randomUUID(),
          this.gateway.providerName,
          `invalid:${providerEventId}`,
          eventType,
          gatewayOrderId,
          gatewayPaymentId,
          JSON.stringify(payload),
        ],
      );
      throw Errors.unauthorized(
        'INVALID_WEBHOOK_SIGNATURE',
        'Webhook HMAC signature check failed',
      );
    }

    const webhookClaim = await this.db.withTransaction(async (conn) => {
      try {
        await conn.execute(
          `INSERT INTO payment_webhook_events
            (id, provider, provider_event_id, event_type, gateway_order_id, gateway_payment_id, signature_valid, processing_status, payload_json)
           VALUES (?, ?, ?, ?, ?, ?, 1, 'PROCESSED', ?)`,
          [
            crypto.randomUUID(),
            this.gateway.providerName,
            providerEventId,
            eventType,
            gatewayOrderId,
            gatewayPaymentId,
            JSON.stringify(payload),
          ],
        );
        return { deduplicated: false as const };
      } catch (err: any) {
        if (err?.code === 'ER_DUP_ENTRY') {
          this.obs.inc('dezzlr_webhook_deduped_total');
          return {
            deduplicated: true as const,
            response: {
              received: true,
              deduplicated: true,
              providerEventId,
            },
          };
        }
        throw err;
      }
    });

    if (webhookClaim.deduplicated) {
      return webhookClaim.response;
    }

    if (
      (eventType === 'payment.captured' || eventType === 'payment.authorized') &&
      gatewayOrderId &&
      gatewayPaymentId
    ) {
      const capturedAmountPaise =
        paymentEntity?.amount !== undefined && paymentEntity?.amount !== null
          ? Number(paymentEntity.amount)
          : null;
      const capturedCurrency = paymentEntity?.currency
        ? String(paymentEntity.currency)
        : null;
      const alreadyCaptured =
        eventType === 'payment.captured' ||
        Boolean(paymentEntity?.captured) ||
        paymentEntity?.status === 'captured';

      try {
        const result = await this.settleGatewayPayment({
          gatewayOrderId,
          gatewayPaymentId,
          alreadyCaptured,
          capturedAmountPaise,
          capturedCurrency,
          actorType: 'WEBHOOK',
          actorId: null,
          rawPayload: payload,
        });
        return { received: true, deduplicated: false, ...result };
      } catch (err) {
        if (err instanceof HttpException) {
          const resp = err.getResponse();
          const code =
            resp && typeof resp === 'object' && 'code' in resp
              ? String((resp as { code?: unknown }).code)
              : '';
          if (code === 'PAYMENT_AMOUNT_MISMATCH') {
            await this.db.execute(
              `UPDATE payment_webhook_events
               SET processing_status = 'FAILED'
               WHERE provider = ? AND provider_event_id = ?`,
              [this.gateway.providerName, providerEventId],
            );
            return {
              received: true,
              deduplicated: false,
              status: 'FAILED',
              code: 'PAYMENT_AMOUNT_MISMATCH',
            };
          }
        }
        throw err;
      }
    }

    return this.db.withTransaction(async (conn) => {

      if (eventType === 'payment.failed' && gatewayOrderId) {
        const [attemptLookup] = await conn.query<RowDataPacket[]>(
          'SELECT id, order_id FROM payment_attempts WHERE gateway_order_id = ? LIMIT 1',
          [gatewayOrderId],
        );
        const failedOrderId = attemptLookup[0]?.order_id
          ? String(attemptLookup[0].order_id)
          : null;

        let orderRow: RowDataPacket | undefined;
        if (failedOrderId) {
          const [lockedOrderRows] = await conn.query<RowDataPacket[]>(
            `SELECT id, customer_id, order_number, status, reservation_expires_at
             FROM orders WHERE id = ? FOR UPDATE`,
            [failedOrderId],
          );
          orderRow = lockedOrderRows[0];
        }

        await conn.execute(
          `UPDATE payment_attempts
           SET failure_code = ?,
               failure_reason = ?,
               raw_response_json = ?
           WHERE gateway_order_id = ? AND status = 'CREATED'`,
          [
            paymentEntity?.error_code ?? 'PAYMENT_FAILED',
            paymentEntity?.error_description ?? 'Payment failed at gateway',
            JSON.stringify(payload),
            gatewayOrderId,
          ],
        );

        if (
          orderRow &&
          (orderRow.status === 'FEE_PENDING' ||
            orderRow.status === 'RESERVED' ||
            orderRow.status === 'PAYMENT_PENDING')
        ) {
          const previousStatus = String(orderRow.status);
          if (previousStatus !== 'PAYMENT_PENDING') {
            await conn.execute(
              `UPDATE orders
               SET status = 'PAYMENT_PENDING',
                   reservation_fee_payment_status = 'PENDING'
               WHERE id = ?`,
              [failedOrderId],
            );
          }

          await conn.execute(
            `INSERT INTO order_events (id, order_id, from_status, to_status, actor_type, actor_id, reason)
             VALUES (?, ?, ?, 'PAYMENT_PENDING', 'WEBHOOK', NULL, 'Payment failed at gateway; reservation hold retained for retry')`,
            [crypto.randomUUID(), failedOrderId, previousStatus],
          );

          const expiryFormatted = new Date(
            orderRow.reservation_expires_at,
          ).toLocaleString('en-IN', {
            timeZone: 'Asia/Kolkata',
            dateStyle: 'medium',
            timeStyle: 'short',
          });
          const retryMessage = `payment failed, you can retry before ${expiryFormatted}`;

          const failNotifId = await this.notifications.create(
            {
              userId: String(orderRow.customer_id),
              type: 'PAYMENT_FAILED',
              title: `Payment failed (${orderRow.order_number})`,
              body: retryMessage,
              metadata: {
                orderId: failedOrderId,
                gatewayPaymentId,
                errorCode: paymentEntity?.error_code ?? 'PAYMENT_FAILED',
              },
            },
            conn,
          );

          await this.notifications.enqueueNotifyUserJob(
            {
              userId: String(orderRow.customer_id),
              type: 'PAYMENT_FAILED',
              title: `Payment failed (${orderRow.order_number})`,
              body: retryMessage,
              metadata: { orderId: failedOrderId, gatewayPaymentId },
              dedupeKey: `notify:pay_fail:${providerEventId}`,
              notificationId: failNotifId,
            },
            conn,
          );
        }

        return {
          received: true,
          deduplicated: false,
          status: 'PAYMENT_FAILED_RETRYABLE',
        };
      }

      if (
        (eventType === 'refund.processed' || eventType === 'refund.failed') &&
        refundEntity
      ) {
        const refIdFromNotes =
          typeof refundEntity?.notes?.ref === 'string' && refundEntity.notes.ref
            ? refundEntity.notes.ref
            : null;
        const gwRefundId = refundEntity?.id ? String(refundEntity.id) : null;
        const gwPayId = refundEntity?.payment_id
          ? String(refundEntity.payment_id)
          : null;

        let targetRefundId: string | null = refIdFromNotes;
        if (!targetRefundId && gwRefundId) {
          const [byGw] = await conn.query<RowDataPacket[]>(
            'SELECT id FROM refunds WHERE gateway_refund_id = ? LIMIT 1',
            [gwRefundId],
          );
          if (byGw[0]?.id) targetRefundId = String(byGw[0].id);
        }
        if (!targetRefundId && gwPayId) {
          const [byPay] = await conn.query<RowDataPacket[]>(
            `SELECT r.id
             FROM refunds r
             JOIN payment_attempts pa ON pa.id = r.payment_attempt_id
             WHERE pa.gateway_payment_id = ? AND r.status IN ('PENDING', 'FAILED')
             ORDER BY r.created_at DESC
             LIMIT 1`,
            [gwPayId],
          );
          if (byPay[0]?.id) targetRefundId = String(byPay[0].id);
        }

        if (!targetRefundId) {
          return {
            received: true,
            deduplicated: false,
            ignoredEvent: eventType,
            reason: 'REFUND_NOT_FOUND',
          };
        }

        if (eventType === 'refund.processed') {
          const [curRows] = await conn.query<RowDataPacket[]>(
            'SELECT status FROM refunds WHERE id = ? LIMIT 1',
            [targetRefundId],
          );
          if (curRows[0] && String(curRows[0].status) === 'PENDING') {
            const processed = await this.refunds.markRefundProcessedInTx(
              conn,
              targetRefundId,
              gwRefundId ?? `rfnd_wh_${crypto.randomBytes(6).toString('hex')}`,
              { id: null, role: 'WEBHOOK' },
            );
            return { received: true, deduplicated: false, ...processed };
          }
          return {
            received: true,
            deduplicated: false,
            refundId: targetRefundId,
            status: curRows[0] ? String(curRows[0].status) : 'UNKNOWN',
          };
        }

        const errorDesc =
          refundEntity?.error_description ||
          refundEntity?.failure_reason ||
          payload?.error?.description ||
          'Refund failed at gateway';
        await this.refunds.markRefundFailedInTx(
          conn,
          targetRefundId,
          gwRefundId,
          String(errorDesc),
        );
        return {
          received: true,
          deduplicated: false,
          refundId: targetRefundId,
          status: 'FAILED',
        };
      }

      return { received: true, deduplicated: false, ignoredEvent: eventType };
    });
  }

  async simulateCheckoutOutcome(
    customerId: string,
    orderId: string,
    outcome: 'success' | 'failure' | 'duplicate_webhook' | 'delayed_after_expiry',
  ) {
    if (
      this.config.NODE_ENV === 'production' ||
      this.config.NODE_ENV === 'staging' ||
      this.config.PAYMENT_PROVIDER !== 'simulated_razorpay'
    ) {
      throw Errors.forbidden(
        'SIMULATION_DISABLED',
        'Simulated payments are permitted only in development and test environments',
      );
    }

    const attempt = await this.initiatePayment(customerId, orderId);
    const gatewayPaymentId = `pay_sim_${crypto.randomBytes(8).toString('hex')}`;

    if (outcome === 'failure') {
      const failBody = {
        id: `evt_sim_fail_${crypto.randomBytes(6).toString('hex')}`,
        event: 'payment.failed',
        payload: {
          payment: {
            entity: {
              id: gatewayPaymentId,
              order_id: attempt.gatewayOrderId,
              error_code: 'BAD_REQUEST_ERROR',
              error_description: 'Simulated bank decline by user for testing',
            },
          },
        },
      };
      const raw = Buffer.from(JSON.stringify(failBody), 'utf8');
      const sig = hmacSha256Hex(this.config.RAZORPAY_WEBHOOK_SECRET, raw);
      const webhookRes = await this.handleRazorpayWebhook(
        raw,
        sig,
        failBody.id,
        failBody,
      );
      return { outcome, attempt, webhookRes };
    }

    if (outcome === 'delayed_after_expiry') {
      await this.db.withTransaction(async (conn) => {
        await this.reservations.releaseReservationInTx(
          conn,
          orderId,
          'EXPIRED',
          'SYSTEM',
          null,
          'Simulated expiry before delayed webhook arrival',
        );
      });
    }

    const captureEvent = {
      id: `evt_sim_cap_${crypto.randomBytes(6).toString('hex')}`,
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: gatewayPaymentId,
            order_id: attempt.gatewayOrderId,
            amount: attempt.payNowPaise,
            currency: attempt.currency,
          },
        },
      },
    };
    const raw = Buffer.from(JSON.stringify(captureEvent), 'utf8');
    const webhookSig = hmacSha256Hex(this.config.RAZORPAY_WEBHOOK_SECRET, raw);

    if (outcome === 'duplicate_webhook') {
      const first = await this.handleRazorpayWebhook(
        raw,
        webhookSig,
        captureEvent.id,
        captureEvent,
      );
      const second = await this.handleRazorpayWebhook(
        raw,
        webhookSig,
        captureEvent.id,
        captureEvent,
      );
      return { outcome, first, second };
    }

    if (outcome === 'delayed_after_expiry') {
      const delayedRes = await this.handleRazorpayWebhook(
        raw,
        webhookSig,
        captureEvent.id,
        captureEvent,
      );
      return { outcome, delayedRes };
    }

    await this.db.execute(
      `UPDATE payment_attempts
       SET gateway_payment_id = ?, raw_response_json = ?
       WHERE id = ? AND status = 'CREATED'`,
      [
        gatewayPaymentId,
        JSON.stringify({
          simulatedGateway: {
            id: gatewayPaymentId,
            orderId: attempt.gatewayOrderId,
            status: 'captured',
            amountPaise: attempt.amountPaise,
            currency: attempt.currency,
            captured: true,
          },
        }),
        attempt.attemptId,
      ],
    );

    const checkoutSig = hmacSha256Hex(
      this.config.RAZORPAY_KEY_SECRET,
      `${attempt.gatewayOrderId}|${gatewayPaymentId}`,
    );
    const verified = await this.verifyCheckoutPayment(customerId, orderId, {
      gatewayOrderId: attempt.gatewayOrderId,
      gatewayPaymentId,
      signature: checkoutSig,
    });
    return { outcome, ...verified };
  }

  private async generateUniquePickupCodeInTx(conn: PoolConnection): Promise<string> {
    for (let i = 0; i < 12; i++) {
      const candidate = generatePickupCode();
      const [existing] = await conn.query<RowDataPacket[]>(
        'SELECT id FROM orders WHERE pickup_code = ? LIMIT 1',
        [candidate],
      );
      if (existing.length === 0) {
        return candidate;
      }
    }
    return `D${crypto.randomBytes(4).toString('hex').toUpperCase().slice(0, 7)}`;
  }

  private async prepareOrderForSettlementInTx(
    conn: PoolConnection,
    input: {
      gatewayOrderId: string;
      gatewayPaymentId: string;
      expectedCustomerId?: string;
      capturedAmountPaise?: number | null;
      capturedCurrency?: string | null;
      actorType: 'CUSTOMER' | 'WEBHOOK' | 'SYSTEM';
      actorId: string | null;
    },
  ): Promise<
    | {
        outcome: 'ALREADY_CONFIRMED';
        orderId: string;
        orderNumber: string;
        status: OrderStatus;
        dezzlrReceiptNumber: string | null;
      }
    | {
        outcome: 'READY';
        orderId: string;
        orderNumber: string;
        attemptId: string;
        expectedAmountPaise: number;
        expectedCurrency: string;
        reclaimedFromExpired: boolean;
      }
    | {
        outcome: 'CANNOT_FULFILL';
        orderId: string;
        orderNumber: string;
        currentStatus: OrderStatus;
        attemptId: string;
        customerId: string;
        reason: string;
      }
  > {
    const [attemptLookup] = await conn.query<RowDataPacket[]>(
      'SELECT id, order_id FROM payment_attempts WHERE gateway_order_id = ? LIMIT 1',
      [input.gatewayOrderId],
    );
    const lookupRow = attemptLookup[0];
    if (!lookupRow) {
      throw Errors.notFound(
        'PAYMENT_ATTEMPT_NOT_FOUND',
        `No payment attempt found for gatewayOrderId ${input.gatewayOrderId}`,
      );
    }

    const orderId = String(lookupRow.order_id);
    const [orderRows] = await conn.query<RowDataPacket[]>(
      `SELECT o.*, m.owner_user_id
       FROM orders o
       JOIN merchants m ON m.id = o.merchant_id
       WHERE o.id = ? FOR UPDATE`,
      [orderId],
    );
    const order = orderRows[0];
    if (!order) throw Errors.notFound('ORDER_NOT_FOUND', 'Order not found');
    if (input.expectedCustomerId && String(order.customer_id) !== input.expectedCustomerId) {
      throw Errors.forbidden(
        'ORDER_ACCESS_DENIED',
        'Reservation belongs to a different user',
      );
    }

    const [attemptRows] = await conn.query<RowDataPacket[]>(
      'SELECT * FROM payment_attempts WHERE id = ? FOR UPDATE',
      [lookupRow.id],
    );
    const attempt = attemptRows[0];
    if (!attempt) {
      throw Errors.notFound(
        'PAYMENT_ATTEMPT_NOT_FOUND',
        `No payment attempt found for gatewayOrderId ${input.gatewayOrderId}`,
      );
    }

    const expectedAmountPaise = Number(attempt.amount_paise);
    const expectedCurrency = String(order.currency).toUpperCase();
    const capturedAmount = input.capturedAmountPaise;
    const capturedCurrency = input.capturedCurrency
      ? String(input.capturedCurrency).toUpperCase()
      : '';

    if (
      typeof capturedAmount !== 'number' ||
      !Number.isInteger(capturedAmount) ||
      capturedAmount !== expectedAmountPaise ||
      capturedCurrency !== expectedCurrency
    ) {
      await this.audit.record({
        actorUserId: input.actorId,
        actorRole: input.actorType,
        action: 'PAYMENT_AMOUNT_MISMATCH',
        entityType: 'order',
        entityId: orderId,
        after: {
          source: input.actorType,
          gatewayOrderId: input.gatewayOrderId,
          gatewayPaymentId: input.gatewayPaymentId,
          expectedAmountPaise,
          capturedAmountPaise: capturedAmount ?? null,
          expectedCurrency,
          capturedCurrency: input.capturedCurrency ?? null,
        },
      });
      throw Errors.conflict(
        'PAYMENT_AMOUNT_MISMATCH',
        `Captured payment (${capturedAmount ?? 'unknown'} ${input.capturedCurrency ?? ''}) does not match expected (${expectedAmountPaise} ${expectedCurrency})`,
      );
    }

    const currentStatus = String(order.status) as OrderStatus;
    if (currentStatus === 'CONFIRMED' || currentStatus === 'COLLECTED') {
      return {
        outcome: 'ALREADY_CONFIRMED',
        orderId,
        orderNumber: String(order.order_number),
        status: currentStatus,
        dezzlrReceiptNumber: order.dezzlr_receipt_number
          ? String(order.dezzlr_receipt_number)
          : null,
      };
    }

    if (
      currentStatus === 'FEE_PENDING' ||
      currentStatus === 'RESERVED' ||
      currentStatus === 'PAYMENT_PENDING'
    ) {
      return {
        outcome: 'READY',
        orderId,
        orderNumber: String(order.order_number),
        attemptId: String(attempt.id),
        expectedAmountPaise,
        expectedCurrency,
        reclaimedFromExpired: false,
      };
    }

    if (currentStatus === 'EXPIRED') {
      // Lock user before food_listings to preserve global lock order:
      // orders -> payment_attempts -> users -> food_listings.
      await conn.query<RowDataPacket[]>(
        'SELECT expired_holds_24h_count FROM users WHERE id = ? FOR UPDATE',
        [String(order.customer_id)],
      );
      const [orderItems] = await conn.query<RowDataPacket[]>(
        'SELECT listing_id, quantity FROM order_items WHERE order_id = ? ORDER BY listing_id ASC',
        [orderId],
      );
      const listingIds = orderItems.map((i) => String(i.listing_id));
      let canReclaim = orderItems.length > 0;
      const listingMap = new Map<string, RowDataPacket>();

      if (listingIds.length > 0) {
        const placeholders = listingIds.map(() => '?').join(',');
        const [listingRows] = await conn.query<RowDataPacket[]>(
          `SELECT id, status, archived_at, available_qty, pickup_end, best_before
           FROM food_listings
           WHERE id IN (${placeholders})
           ORDER BY id ASC
           FOR UPDATE`,
          listingIds,
        );
        for (const r of listingRows) {
          listingMap.set(String(r.id), r);
        }
        const nowMs = Date.now();
        for (const item of orderItems) {
          const listing = listingMap.get(String(item.listing_id));
          if (
            !listing ||
            listing.archived_at ||
            (listing.status !== 'ACTIVE' && listing.status !== 'SOLD_OUT') ||
            new Date(listing.pickup_end).getTime() <= nowMs ||
            new Date(listing.best_before).getTime() <= nowMs ||
            Number(listing.available_qty) < Number(item.quantity)
          ) {
            canReclaim = false;
            break;
          }
        }
      }

      if (canReclaim) {
        for (const item of orderItems) {
          const lid = String(item.listing_id);
          const qty = Number(item.quantity);
          const listing = listingMap.get(lid)!;
          const nextAvail = Number(listing.available_qty) - qty;
          const nextListingStatus = nextAvail === 0 ? 'SOLD_OUT' : 'ACTIVE';
          await conn.execute(
            `UPDATE food_listings
             SET available_qty = available_qty - ?,
                 reserved_qty = reserved_qty + ?,
                 status = ?,
                 version = version + 1
             WHERE id = ?`,
            [qty, qty, nextListingStatus, lid],
          );
        }

        await conn.execute(
          `UPDATE users
           SET expired_holds_24h_count = GREATEST(0, expired_holds_24h_count - 1)
           WHERE id = ?`,
          [String(order.customer_id)],
        );

        await conn.execute(
          `UPDATE orders
           SET status = 'PAYMENT_PENDING',
               reservation_fee_payment_status = 'PENDING',
               cancellation_reason = NULL
           WHERE id = ?`,
          [orderId],
        );

        await conn.execute(
          `INSERT INTO order_events (id, order_id, from_status, to_status, actor_type, actor_id, reason)
           VALUES (?, ?, 'EXPIRED', 'PAYMENT_PENDING', ?, ?, 'Late payment arrived while items still available; stock reclaimed to avoid refund')`,
          [crypto.randomUUID(), orderId, input.actorType, input.actorId],
        );

        return {
          outcome: 'READY',
          orderId,
          orderNumber: String(order.order_number),
          attemptId: String(attempt.id),
          expectedAmountPaise,
          expectedCurrency,
          reclaimedFromExpired: true,
        };
      }

      return {
        outcome: 'CANNOT_FULFILL',
        orderId,
        orderNumber: String(order.order_number),
        currentStatus,
        attemptId: String(attempt.id),
        customerId: String(order.customer_id),
        reason: 'Items sold out or pickup window closed after hold expired',
      };
    }

    return {
      outcome: 'CANNOT_FULFILL',
      orderId,
      orderNumber: String(order.order_number),
      currentStatus,
      attemptId: String(attempt.id),
      customerId: String(order.customer_id),
      reason: 'Order closed before payment settled',
    };
  }

  private async recordUncapturedAuthorizationInTx(
    conn: PoolConnection,
    input: {
      orderId: string;
      attemptId: string;
      gatewayPaymentId: string;
      reason: string;
      actorType: 'CUSTOMER' | 'WEBHOOK' | 'SYSTEM';
      actorId: string | null;
      rawPayload: unknown;
    },
  ) {
    const [orderRows] = await conn.query<RowDataPacket[]>(
      'SELECT id, order_number, customer_id, status FROM orders WHERE id = ? FOR UPDATE',
      [input.orderId],
    );
    const order = orderRows[0];
    if (!order) throw Errors.notFound('ORDER_NOT_FOUND', 'Order not found');

    const [attemptRows] = await conn.query<RowDataPacket[]>(
      'SELECT id, status, gateway_payment_id FROM payment_attempts WHERE id = ? FOR UPDATE',
      [input.attemptId],
    );
    const attempt = attemptRows[0];
    if (!attempt) {
      throw Errors.notFound('PAYMENT_ATTEMPT_NOT_FOUND', 'Payment attempt not found');
    }

    if (
      attempt.status === 'FAILED' &&
      attempt.gateway_payment_id === input.gatewayPaymentId
    ) {
      return {
        orderId: String(order.id),
        orderNumber: String(order.order_number),
        status: String(order.status) as OrderStatus,
        uncapturedAutoRelease: true,
        alreadyDeclined: true,
      };
    }

    await conn.execute(
      `UPDATE payment_attempts
       SET status = 'FAILED',
           gateway_payment_id = ?,
           failure_code = 'UNCAPTURED_HOLD_CLOSED',
           failure_reason = ?,
           raw_response_json = ?
       WHERE id = ? AND status = 'CREATED'`,
      [
        input.gatewayPaymentId,
        input.reason.slice(0, 300),
        JSON.stringify(input.rawPayload),
        input.attemptId,
      ],
    );

    const currentStatus = String(order.status) as OrderStatus;
    await conn.execute(
      `INSERT INTO order_events (id, order_id, from_status, to_status, actor_type, actor_id, reason)
       VALUES (?, ?, ?, ?, ?, ?, 'Late authorization left uncaptured to avoid gateway commission; bank hold auto-releases')`,
      [
        crypto.randomUUID(),
        input.orderId,
        currentStatus,
        currentStatus,
        input.actorType,
        input.actorId,
      ],
    );

    const notifId = await this.notifications.create(
      {
        userId: String(order.customer_id),
        type: 'PAYMENT_AUTO_RELEASED',
        title: `Payment hold released (${order.order_number})`,
        body: 'Items sold out after the 5-minute hold ended, so your payment was not captured. Any bank hold will release automatically within 12 minutes.',
        metadata: { orderId: input.orderId, gatewayPaymentId: input.gatewayPaymentId },
      },
      conn,
    );

    await this.notifications.enqueueNotifyUserJob(
      {
        userId: String(order.customer_id),
        type: 'PAYMENT_AUTO_RELEASED',
        title: `Payment hold released (${order.order_number})`,
        body: 'Payment authorization was not claimed; bank hold auto-releases within 12 minutes.',
        metadata: { orderId: input.orderId, gatewayPaymentId: input.gatewayPaymentId },
        dedupeKey: `notify:uncaptured_release:${input.orderId}:${input.gatewayPaymentId}`,
        notificationId: notifId,
      },
      conn,
    );

    return {
      orderId: String(order.id),
      orderNumber: String(order.order_number),
      status: currentStatus,
      uncapturedAutoRelease: true,
    };
  }

  async settleGatewayPayment(input: {
    gatewayOrderId: string;
    gatewayPaymentId: string;
    alreadyCaptured: boolean;
    expectedCustomerId?: string;
    capturedAmountPaise?: number | null;
    capturedCurrency?: string | null;
    actorType: 'CUSTOMER' | 'WEBHOOK' | 'SYSTEM';
    actorId: string | null;
    rawPayload: unknown;
  }) {
    const prep = await this.db.withTransaction((conn) =>
      this.prepareOrderForSettlementInTx(conn, {
        gatewayOrderId: input.gatewayOrderId,
        gatewayPaymentId: input.gatewayPaymentId,
        expectedCustomerId: input.expectedCustomerId,
        capturedAmountPaise: input.capturedAmountPaise,
        capturedCurrency: input.capturedCurrency,
        actorType: input.actorType,
        actorId: input.actorId,
      }),
    );

    if (prep.outcome === 'ALREADY_CONFIRMED') {
      return {
        orderId: prep.orderId,
        orderNumber: prep.orderNumber,
        status: prep.status,
        dezzlrReceiptNumber: prep.dezzlrReceiptNumber,
        alreadyConfirmed: true,
      };
    }

    if (prep.outcome === 'CANNOT_FULFILL') {
      if (!input.alreadyCaptured) {
        return this.db.withTransaction((conn) =>
          this.recordUncapturedAuthorizationInTx(conn, {
            orderId: prep.orderId,
            attemptId: prep.attemptId,
            gatewayPaymentId: input.gatewayPaymentId,
            reason: prep.reason,
            actorType: input.actorType,
            actorId: input.actorId,
            rawPayload: input.rawPayload,
          }),
        );
      }

      return this.db.withTransaction((conn) =>
        this.confirmCapturedPaymentInTx(conn, {
          gatewayOrderId: input.gatewayOrderId,
          gatewayPaymentId: input.gatewayPaymentId,
          capturedAmountPaise: input.capturedAmountPaise,
          capturedCurrency: input.capturedCurrency,
          actorType: input.actorType,
          actorId: input.actorId,
          rawPayload: input.rawPayload,
        }),
      );
    }

    let finalPayload = input.rawPayload;
    if (!input.alreadyCaptured) {
      try {
        const captured = await this.gateway.capturePayment({
          gatewayPaymentId: input.gatewayPaymentId,
          amountPaise: prep.expectedAmountPaise,
          currency: prep.expectedCurrency,
        });
        finalPayload = {
          ...(typeof input.rawPayload === 'object' && input.rawPayload
            ? (input.rawPayload as Record<string, unknown>)
            : {}),
          capturedGatewayPayment: captured,
        };
      } catch (err) {
        if (prep.reclaimedFromExpired) {
          await this.db.withTransaction((conn) =>
            this.reservations.releaseReservationInTx(
              conn,
              prep.orderId,
              'EXPIRED',
              'SYSTEM',
              null,
              'Late authorization could not be captured before gateway timeout; stock returned',
            ),
          );
        }
        throw err;
      }
    }

    return this.db.withTransaction((conn) =>
      this.confirmCapturedPaymentInTx(conn, {
        gatewayOrderId: input.gatewayOrderId,
        gatewayPaymentId: input.gatewayPaymentId,
        capturedAmountPaise: input.capturedAmountPaise,
        capturedCurrency: input.capturedCurrency,
        actorType: input.actorType,
        actorId: input.actorId,
        rawPayload: finalPayload,
      }),
    );
  }

  async confirmCapturedPaymentInTx(
    conn: PoolConnection,
    input: {
      gatewayOrderId: string;
      gatewayPaymentId: string;
      capturedAmountPaise?: number | null;
      capturedCurrency?: string | null;
      actorType: 'CUSTOMER' | 'WEBHOOK' | 'SYSTEM';
      actorId: string | null;
      rawPayload: unknown;
    },
  ) {
    const [attemptLookup] = await conn.query<RowDataPacket[]>(
      'SELECT id, order_id FROM payment_attempts WHERE gateway_order_id = ? LIMIT 1',
      [input.gatewayOrderId],
    );
    const lookupRow = attemptLookup[0];
    if (!lookupRow) {
      throw Errors.notFound(
        'PAYMENT_ATTEMPT_NOT_FOUND',
        `No payment attempt found for gatewayOrderId ${input.gatewayOrderId}`,
      );
    }

    const orderId = String(lookupRow.order_id);
    const [orderRows] = await conn.query<RowDataPacket[]>(
      `SELECT o.*, m.owner_user_id
       FROM orders o
       JOIN merchants m ON m.id = o.merchant_id
       WHERE o.id = ? FOR UPDATE`,
      [orderId],
    );
    const order = orderRows[0];
    if (!order) throw Errors.notFound('ORDER_NOT_FOUND', 'Order not found');

    const [attemptRows] = await conn.query<RowDataPacket[]>(
      'SELECT * FROM payment_attempts WHERE id = ? FOR UPDATE',
      [lookupRow.id],
    );
    const attempt = attemptRows[0];
    if (!attempt) {
      throw Errors.notFound(
        'PAYMENT_ATTEMPT_NOT_FOUND',
        `No payment attempt found for gatewayOrderId ${input.gatewayOrderId}`,
      );
    }

    const expectedAmountPaise = Number(attempt.amount_paise);
    const expectedCurrency = String(order.currency).toUpperCase();
    const capturedAmount = input.capturedAmountPaise;
    const capturedCurrency = input.capturedCurrency
      ? String(input.capturedCurrency).toUpperCase()
      : '';

    if (
      typeof capturedAmount !== 'number' ||
      !Number.isInteger(capturedAmount) ||
      capturedAmount !== expectedAmountPaise ||
      capturedCurrency !== expectedCurrency
    ) {
      await this.audit.record({
        actorUserId: input.actorId,
        actorRole: input.actorType,
        action: 'PAYMENT_AMOUNT_MISMATCH',
        entityType: 'order',
        entityId: orderId,
        after: {
          source: input.actorType,
          gatewayOrderId: input.gatewayOrderId,
          gatewayPaymentId: input.gatewayPaymentId,
          expectedAmountPaise,
          capturedAmountPaise: capturedAmount ?? null,
          expectedCurrency,
          capturedCurrency: input.capturedCurrency ?? null,
        },
      });
      throw Errors.conflict(
        'PAYMENT_AMOUNT_MISMATCH',
        `Captured payment (${capturedAmount ?? 'unknown'} ${input.capturedCurrency ?? ''}) does not match expected (${expectedAmountPaise} ${expectedCurrency})`,
      );
    }

    const currentStatus = String(order.status) as OrderStatus;

    if (currentStatus === 'CONFIRMED' || currentStatus === 'COLLECTED') {
      return {
        orderId,
        orderNumber: String(order.order_number),
        status: currentStatus,
        dezzlrReceiptNumber: order.dezzlr_receipt_number,
        alreadyConfirmed: true,
      };
    }

    // Delayed capture arriving after expiry, cancellation, or any non-confirmable terminal state -> auto-refund unless attempt already refunded
    if (
      currentStatus !== 'FEE_PENDING' &&
      currentStatus !== 'RESERVED' &&
      currentStatus !== 'PAYMENT_PENDING'
    ) {
      const attemptStatus = String(attempt.status);
      if (
        attemptStatus === 'REFUNDED' ||
        attemptStatus === 'PARTIALLY_REFUNDED' ||
        attemptStatus === 'REFUND_PENDING'
      ) {
        return {
          orderId,
          orderNumber: String(order.order_number),
          status: currentStatus,
          alreadyRefunded: true,
        };
      }

      const [existingRefunds] = await conn.query<RowDataPacket[]>(
        'SELECT id FROM refunds WHERE payment_attempt_id = ? LIMIT 1',
        [attempt.id],
      );
      if (existingRefunds.length > 0) {
        return {
          orderId,
          orderNumber: String(order.order_number),
          status: currentStatus,
          alreadyRefunded: true,
        };
      }

      await conn.execute(
        `UPDATE payment_attempts
         SET status = 'CAPTURED',
             gateway_payment_id = ?,
             captured_at = COALESCE(captured_at, NOW(3)),
             raw_response_json = ?
         WHERE id = ?`,
        [input.gatewayPaymentId, JSON.stringify(input.rawPayload), attempt.id],
      );

      const shouldMoveToRefundRequired =
        currentStatus === 'EXPIRED' ||
        currentStatus === 'CANCELLED' ||
        currentStatus === 'MERCHANT_CANCELLED';
      const nextStatus: OrderStatus = shouldMoveToRefundRequired
        ? 'REFUND_REQUIRED'
        : currentStatus;

      const requestedRefund = await this.refunds.requestRefundInTx(conn, {
        orderId,
        kind: 'FULL',
        reason: 'Delayed capture after expiry or terminal state',
        actor: { id: input.actorId, role: input.actorType },
        keepOrderStatus: !shouldMoveToRefundRequired,
      });
      const refundId = requestedRefund.refundId;

      await conn.execute(
        `INSERT INTO order_events (id, order_id, from_status, to_status, actor_type, actor_id, reason)
         VALUES (?, ?, ?, ?, ?, ?, 'Payment captured after hold closed; auto-refund queued')`,
        [
          crypto.randomUUID(),
          orderId,
          currentStatus,
          nextStatus,
          input.actorType,
          input.actorId,
        ],
      );

      const delayedNotifId = await this.notifications.create(
        {
          userId: String(order.customer_id),
          type: 'DELAYED_CAPTURE_AUTO_REFUND',
          title: `Refund initiated (${order.order_number})`,
          body: 'Your payment arrived after the order closed. A full refund has been queued automatically.',
          metadata: { orderId, refundId },
        },
        conn,
      );

      await this.notifications.enqueueNotifyUserJob(
        {
          userId: String(order.customer_id),
          type: 'DELAYED_CAPTURE_AUTO_REFUND',
          title: `Refund initiated (${order.order_number})`,
          body: 'Delayed payment will be refunded automatically.',
          metadata: { orderId, refundId },
          dedupeKey: `notify:delayed_refund:${orderId}`,
          notificationId: delayedNotifId,
        },
        conn,
      );

      return {
        orderId,
        orderNumber: String(order.order_number),
        status: nextStatus,
        refundId,
      };
    }

    const [itemRows] = await conn.query<RowDataPacket[]>(
      `SELECT fl.pickup_end
       FROM order_items oi
       JOIN food_listings fl ON fl.id = oi.listing_id
       WHERE oi.order_id = ?`,
      [orderId],
    );
    const maxPickupEndMs = order.pickup_slot_end
      ? new Date(order.pickup_slot_end).getTime()
      : itemRows.length > 0
        ? Math.max(...itemRows.map((i) => new Date(i.pickup_end).getTime()))
        : Date.now() + 4 * 3600_000;

    const qrNonce = crypto.randomBytes(16).toString('hex');
    const pickupCode = await this.generateUniquePickupCodeInTx(conn);
    const receiptNumber = formatReceiptNumber();
    const qrToken = signQrToken(
      {
        v: 1,
        oid: orderId,
        mid: String(order.merchant_id),
        lid: String(order.location_id),
        uid: String(order.customer_id),
        nonce: qrNonce,
        exp: Math.floor(maxPickupEndMs / 1000),
      },
      this.config.QR_SIGNING_SECRET,
    );
    const qrTokenHash = hashQrToken(qrToken);

    await conn.execute(
      `UPDATE payment_attempts
       SET status = 'CAPTURED',
           gateway_payment_id = ?,
           captured_at = COALESCE(captured_at, NOW(3)),
           raw_response_json = ?
       WHERE id = ?`,
      [input.gatewayPaymentId, JSON.stringify(input.rawPayload), attempt.id],
    );

    await conn.execute(
      `UPDATE orders
       SET status = 'CONFIRMED',
           reservation_fee_payment_status = 'PAID',
           confirmed_at = NOW(3),
           qr_nonce = ?,
           qr_token_hash = ?,
           pickup_code = ?,
           dezzlr_receipt_number = ?
       WHERE id = ?`,
      [qrNonce, qrTokenHash, pickupCode, receiptNumber, orderId],
    );

    await conn.execute(
      `INSERT INTO order_events (id, order_id, from_status, to_status, actor_type, actor_id, reason)
       VALUES (?, ?, ?, 'CONFIRMED', ?, ?, 'Online payment verified; QR pickup ticket issued')`,
      [
        crypto.randomUUID(),
        orderId,
        currentStatus,
        input.actorType,
        input.actorId,
      ],
    );

    const paidPaise = Number(attempt.amount_paise);
    const paidRupees =
      paidPaise % 100 === 0 ? String(paidPaise / 100) : (paidPaise / 100).toFixed(2);
    const windowEndMs = order.pickup_slot_end
      ? new Date(order.pickup_slot_end).getTime()
      : maxPickupEndMs;
    const windowEndFormatted = new Date(windowEndMs).toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      dateStyle: 'medium',
      timeStyle: 'short',
    });
    const customerNotificationBody = `Paid Rs ${paidRupees}. Show code ${pickupCode} at the store before ${windowEndFormatted}. If you miss pickup the store decides about a refund of the food price; the platform fee is not refunded.`;
    const merchantNotificationBody = `New prepaid order. Hand over against code ${pickupCode}.`;

    const custConfirmNotifId = await this.notifications.create(
      {
        userId: String(order.customer_id),
        type: 'RESERVATION_CONFIRMED',
        title: `Pickup ticket ready (${order.order_number})`,
        body: customerNotificationBody,
        metadata: { orderId, pickupCode, receiptNumber },
      },
      conn,
    );

    await this.notifications.enqueueNotifyUserJob(
      {
        userId: String(order.customer_id),
        type: 'RESERVATION_CONFIRMED',
        title: `Pickup ticket ready (${order.order_number})`,
        body: customerNotificationBody,
        metadata: { orderId, pickupCode, receiptNumber },
        dedupeKey: `notify:confirm_cust:${orderId}`,
        notificationId: custConfirmNotifId,
      },
      conn,
    );

    const merchConfirmNotifId = await this.notifications.create(
      {
        userId: String(order.owner_user_id),
        type: 'NEW_RESERVATION_CONFIRMED',
        title: `New prepaid order ${order.order_number}`,
        body: merchantNotificationBody,
        metadata: { orderId, pickupCode },
      },
      conn,
    );

    await this.notifications.enqueueNotifyUserJob(
      {
        userId: String(order.owner_user_id),
        type: 'NEW_RESERVATION_CONFIRMED',
        title: `New prepaid order ${order.order_number}`,
        body: merchantNotificationBody,
        metadata: { orderId, pickupCode },
        dedupeKey: `notify:confirm_merch:${orderId}`,
        notificationId: merchConfirmNotifId,
      },
      conn,
    );

    // Schedule pickup reminder 30 mins before pickup window ends if enough time remains
    const reminderAtMs = maxPickupEndMs - 30 * 60_000;
    if (reminderAtMs > Date.now() + 5 * 60_000) {
      await conn.execute(
        `INSERT IGNORE INTO background_jobs (id, job_type, dedupe_key, payload_json, status, run_at)
         VALUES (?, 'PICKUP_REMINDER', ?, ?, 'PENDING', ?)`,
        [
          crypto.randomUUID(),
          `reminder:${orderId}`,
          JSON.stringify({
            orderId,
            userId: String(order.customer_id),
            orderNumber: String(order.order_number),
            pickupCode,
          }),
          new Date(reminderAtMs),
        ],
      );
    }

    this.obs.inc('dezzlr_payments_captured_total');

    return {
      orderId,
      orderNumber: String(order.order_number),
      status: 'CONFIRMED' as OrderStatus,
      reservationFeePaymentStatus: 'PAID',
      dezzlrReceiptNumber: receiptNumber,
      payNowPaise: Number(attempt.amount_paise),
      payAtPickupPaise: 0,
      pickupCode,
      qrToken,
    };
  }

  async reconcileOrderPayment(orderId: string): Promise<{ action: string }> {
    const expired = await this.reservations.expireOrderIfPastDeadline(orderId);

    const orderRows = await this.db.query<RowDataPacket[]>(
      'SELECT id, status, currency FROM orders WHERE id = ? LIMIT 1',
      [orderId],
    );
    const order = orderRows[0];
    if (!order) {
      return { action: 'ORDER_MISSING' };
    }

    const status = String(order.status) as OrderStatus;
    if (status === 'CONFIRMED' || status === 'COLLECTED') {
      return { action: `ALREADY_${status}` };
    }

    if (
      status !== 'FEE_PENDING' &&
      status !== 'PAYMENT_PENDING' &&
      status !== 'EXPIRED' &&
      status !== 'CANCELLED'
    ) {
      return { action: `CHECKED_${status}` };
    }

    const attemptRows = await this.db.query<RowDataPacket[]>(
      `SELECT * FROM payment_attempts
       WHERE order_id = ?
       ORDER BY created_at DESC`,
      [orderId],
    );
    if (attemptRows.length === 0) {
      return { action: expired ? 'EXPIRED_STALE_HOLD' : `NO_ATTEMPT_${status}` };
    }

    for (const attempt of attemptRows) {
      const gatewayOrderId = String(attempt.gateway_order_id);
      const gwPayments = await this.gateway.fetchOrderPayments(gatewayOrderId);
      const candidate =
        gwPayments.find((p) => p.captured === true && p.status === 'captured') ??
        gwPayments.find((p) => p.status === 'authorized' && !p.captured);
      if (!candidate) continue;

      const result = await this.settleGatewayPayment({
        gatewayOrderId,
        gatewayPaymentId: candidate.id,
        alreadyCaptured: Boolean(candidate.captured || candidate.status === 'captured'),
        capturedAmountPaise: candidate.amountPaise,
        capturedCurrency: candidate.currency,
        actorType: 'SYSTEM',
        actorId: null,
        rawPayload: { reconciledFromGateway: true, payment: candidate },
      });

      if ('uncapturedAutoRelease' in result && result.uncapturedAutoRelease) {
        return { action: 'RECONCILED_UNCAPTURED_RELEASED' };
      }
      if ('refundId' in result && result.refundId) {
        return { action: 'RECONCILED_LATE_CAPTURE_REFUND' };
      }
      if ('alreadyRefunded' in result && result.alreadyRefunded) {
        return { action: 'ALREADY_REFUNDED' };
      }
      return { action: 'RECONCILED_CONFIRMED' };
    }

    return { action: expired ? 'EXPIRED_STALE_HOLD' : `CHECKED_${status}` };
  }

  async reconcileStaleGatewayAttempts(limit = 50): Promise<{
    checked: number;
    reconciled: number;
  }> {
    const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
    const rows = await this.db.query<RowDataPacket[]>(
      `SELECT order_id
       FROM payment_attempts
       WHERE status = 'CREATED'
         AND created_at >= DATE_SUB(NOW(3), INTERVAL 24 HOUR)
         AND created_at <= DATE_SUB(NOW(3), INTERVAL 3 MINUTE)
       GROUP BY order_id
       ORDER BY MIN(created_at) ASC
       LIMIT ?`,
      [safeLimit],
    );

    let reconciled = 0;
    for (const row of rows) {
      const orderId = String(row.order_id);
      try {
        const res = await this.reconcileOrderPayment(orderId);
        if (
          res.action === 'RECONCILED_CONFIRMED' ||
          res.action === 'RECONCILED_LATE_CAPTURE_REFUND' ||
          res.action === 'RECONCILED_UNCAPTURED_RELEASED'
        ) {
          reconciled++;
        }
      } catch (err) {
        this.obs.log('warn', 'reconcile_gateway_order_failed', {
          orderId,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    return { checked: rows.length, reconciled };
  }
}
