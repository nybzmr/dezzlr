import crypto from 'node:crypto';
import { HttpException, Inject, Injectable } from '@nestjs/common';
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
import { AuthUser } from '../auth/auth.types';
import { NotificationsService } from '../notifications/notifications.service';
import { ObservabilityService } from '../observability/observability.service';
import { hashQrToken, signQrToken } from '../qr-collection/qr-token.util';
import { ReservationsService } from '../reservations/reservations.service';
import { PAYMENT_GATEWAY, PaymentGateway } from './payment-gateway.interface';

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
    @Inject(ReservationsService) private readonly reservations: ReservationsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(ObservabilityService) private readonly obs: ObservabilityService,
  ) {}

  async initiatePayment(
    customerId: string,
    orderId: string,
    providedIdempotencyKey?: string,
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
        throw Errors.conflict('ORDER_ALREADY_PAID', 'Reservation fee is already paid');
      }
      if (
        order.status !== 'FEE_PENDING' &&
        order.status !== 'RESERVED' &&
        order.status !== 'PAYMENT_PENDING'
      ) {
        throw Errors.conflict(
          'ORDER_NOT_PAYABLE',
          `Reservation fee cannot be paid in status ${order.status}`,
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
      };
    });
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
    const gwMatches =
      gwPayment !== null &&
      gwPayment.captured === true &&
      gwPayment.status === 'captured' &&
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
        'Gateway payment failed capture, order, amount, or currency verification',
      );
    }

    return this.db.withTransaction(async (conn) => {
      const [orderRows] = await conn.query<RowDataPacket[]>(
        'SELECT customer_id FROM orders WHERE id = ? FOR UPDATE',
        [orderId],
      );
      if (!orderRows[0]) {
        throw Errors.notFound('ORDER_NOT_FOUND', 'Order not found');
      }
      if (String(orderRows[0].customer_id) !== customerId) {
        throw Errors.forbidden('ORDER_ACCESS_DENIED', 'Reservation belongs to a different user');
      }

      return this.confirmCapturedPaymentInTx(conn, {
        gatewayOrderId: input.gatewayOrderId,
        gatewayPaymentId: input.gatewayPaymentId,
        capturedAmountPaise: gwPayment.amountPaise,
        capturedCurrency: gwPayment.currency,
        actorType: 'CUSTOMER',
        actorId: customerId,
        rawPayload: { ...input, gatewayPayment: gwPayment },
      });
    });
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

    return this.db.withTransaction(async (conn) => {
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
      } catch (err: any) {
        if (err?.code === 'ER_DUP_ENTRY') {
          this.obs.inc('dezzlr_webhook_deduped_total');
          return {
            received: true,
            deduplicated: true,
            providerEventId,
          };
        }
        throw err;
      }

      if (eventType === 'payment.captured' && gatewayOrderId && gatewayPaymentId) {
        const capturedAmountPaise =
          paymentEntity?.amount !== undefined && paymentEntity?.amount !== null
            ? Number(paymentEntity.amount)
            : null;
        const capturedCurrency = paymentEntity?.currency
          ? String(paymentEntity.currency)
          : null;

        try {
          const result = await this.confirmCapturedPaymentInTx(conn, {
            gatewayOrderId,
            gatewayPaymentId,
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
              await conn.execute(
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

          await this.notifications.create(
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

      const refundId = crypto.randomUUID();
      await conn.execute(
        `INSERT INTO refunds (id, order_id, payment_attempt_id, amount_paise, kind, reason, idempotency_key, status)
         VALUES (?, ?, ?, ?, 'FULL', 'Delayed capture after expiry or terminal state', ?, 'PENDING')`,
        [
          refundId,
          orderId,
          attempt.id,
          Number(attempt.amount_paise),
          `delayed_capture:${attempt.id}`,
        ],
      );

      const shouldMoveToRefundRequired =
        currentStatus === 'EXPIRED' ||
        currentStatus === 'CANCELLED' ||
        currentStatus === 'MERCHANT_CANCELLED';
      const nextStatus: OrderStatus = shouldMoveToRefundRequired
        ? 'REFUND_REQUIRED'
        : currentStatus;

      if (shouldMoveToRefundRequired) {
        await conn.execute(
          `UPDATE orders
           SET status = 'REFUND_REQUIRED',
               reservation_fee_payment_status = 'REFUND_PENDING'
           WHERE id = ?`,
          [orderId],
        );
      }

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

      await conn.execute(
        `INSERT IGNORE INTO background_jobs (id, job_type, dedupe_key, payload_json, status, run_at)
         VALUES (?, 'AUTO_REFUND', ?, ?, 'PENDING', NOW(3))`,
        [
          crypto.randomUUID(),
          `autorefund:${refundId}`,
          JSON.stringify({ refundId, orderId, reason: 'Delayed payment capture on closed order' }),
        ],
      );

      await this.notifications.create(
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
    const maxPickupEndMs =
      itemRows.length > 0
        ? Math.max(...itemRows.map((i) => new Date(i.pickup_end).getTime()))
        : Date.now() + 4 * 3600_000;

    const qrNonce = crypto.randomBytes(16).toString('hex');
    const pickupCode = generatePickupCode();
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
       VALUES (?, ?, ?, 'CONFIRMED', ?, ?, 'Reservation fee verified; QR ticket issued')`,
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

    await this.notifications.create(
      {
        userId: String(order.customer_id),
        type: 'RESERVATION_CONFIRMED',
        title: `Order ${order.order_number} confirmed!`,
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
      },
      conn,
    );

    await this.notifications.create(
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
      const captured = gwPayments.find(
        (p) => p.captured === true && p.status === 'captured',
      );
      if (!captured) continue;

      const result = await this.db.withTransaction((conn) =>
        this.confirmCapturedPaymentInTx(conn, {
          gatewayOrderId,
          gatewayPaymentId: captured.id,
          capturedAmountPaise: captured.amountPaise,
          capturedCurrency: captured.currency,
          actorType: 'SYSTEM',
          actorId: null,
          rawPayload: { reconciledFromGateway: true, payment: captured },
        }),
      );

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
          res.action === 'RECONCILED_LATE_CAPTURE_REFUND'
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

  async issueRefund(
    actor: AuthUser | null,
    orderId: string,
    reason: string,
    existingRefundId?: string,
  ) {
    const prep = await this.db.withTransaction(async (conn) => {
      const [orderRows] = await conn.query<RowDataPacket[]>(
        'SELECT * FROM orders WHERE id = ? FOR UPDATE',
        [orderId],
      );
      const order = orderRows[0];
      if (!order) throw Errors.notFound('ORDER_NOT_FOUND', 'Order not found');

      if (actor && actor.role !== 'ADMIN') {
        if (actor.merchantId !== String(order.merchant_id)) {
          throw Errors.forbidden('MERCHANT_ACCESS_DENIED', 'Cannot refund another merchant’s reservation');
        }
      }

      if (order.status === 'REFUNDED') {
        return { alreadyRefunded: true as const };
      }
      if (
        order.status !== 'CONFIRMED' &&
        order.status !== 'REFUND_REQUIRED' &&
        order.status !== 'MERCHANT_CANCELLED' &&
        order.status !== 'FOOD_SAFETY_BLOCKED'
      ) {
        throw Errors.conflict(
          'ORDER_NOT_REFUNDABLE',
          `Cannot refund reservation fee in status ${order.status}`,
        );
      }

      const [attemptRows] = await conn.query<RowDataPacket[]>(
        `SELECT * FROM payment_attempts WHERE order_id = ? AND status = 'CAPTURED' LIMIT 1`,
        [orderId],
      );
      const attempt = attemptRows[0];
      if (!attempt || !attempt.gateway_payment_id) {
        throw Errors.conflict('NO_CAPTURED_PAYMENT', 'No captured reservation fee found for refund');
      }

      const refundId = existingRefundId ?? crypto.randomUUID();
      if (!existingRefundId) {
        await conn.execute(
          `INSERT INTO refunds (id, order_id, payment_attempt_id, amount_paise, reason, initiated_by_user_id, status)
           VALUES (?, ?, ?, ?, ?, ?, 'PENDING')`,
          [
            refundId,
            orderId,
            attempt.id,
            Number(attempt.amount_paise),
            reason,
            actor?.id ?? null,
          ],
        );
      }

      return {
        alreadyRefunded: false as const,
        refundId,
        attemptId: String(attempt.id),
        gatewayPaymentId: String(attempt.gateway_payment_id),
        amountPaise: Number(attempt.amount_paise),
        previousStatus: String(order.status),
        customerId: String(order.customer_id),
        orderNumber: String(order.order_number),
      };
    });

    if (prep.alreadyRefunded) {
      return { orderId, status: 'REFUNDED', alreadyRefunded: true };
    }

    const gwRefund = await this.gateway.refundPayment({
      gatewayPaymentId: prep.gatewayPaymentId,
      amountPaise: prep.amountPaise,
      reason,
    });

    return this.db.withTransaction(async (conn) => {
      await conn.execute('SELECT id FROM orders WHERE id = ? FOR UPDATE', [orderId]);

      await conn.execute(
        `UPDATE refunds SET gateway_refund_id = ?, status = 'PROCESSED' WHERE id = ?`,
        [gwRefund.gatewayRefundId, prep.refundId],
      );
      await conn.execute(
        `UPDATE payment_attempts SET status = 'REFUNDED' WHERE id = ?`,
        [prep.attemptId],
      );
      await conn.execute(
        `UPDATE orders
         SET status = 'REFUNDED',
             reservation_fee_payment_status = 'REFUNDED',
             cancellation_reason = COALESCE(cancellation_reason, ?)
         WHERE id = ?`,
        [reason, orderId],
      );

      if (prep.previousStatus === 'CONFIRMED') {
        await this.reservations.restoreListingInventoryInTx(conn, orderId, false);
      }

      await conn.execute(
        `INSERT INTO order_events (id, order_id, from_status, to_status, actor_type, actor_id, reason)
         VALUES (?, ?, ?, 'REFUNDED', ?, ?, ?)`,
        [
          crypto.randomUUID(),
          orderId,
          prep.previousStatus,
          actor?.role === 'ADMIN' ? 'ADMIN' : actor ? 'MERCHANT' : 'SYSTEM',
          actor?.id ?? null,
          reason,
        ],
      );

      await this.notifications.create(
        {
          userId: prep.customerId,
          type: 'RESERVATION_FEE_REFUNDED',
          title: `Reservation fee refunded (${prep.orderNumber})`,
          body: `Dezzlr reservation fee refund of ₹${(prep.amountPaise / 100).toFixed(0)} processed (${reason}).`,
          metadata: { orderId, refundId: prep.refundId },
        },
        conn,
      );

      await this.notifications.enqueueNotifyUserJob(
        {
          userId: prep.customerId,
          type: 'RESERVATION_FEE_REFUNDED',
          title: `Fee refunded (${prep.orderNumber})`,
          body: `Your ₹${(prep.amountPaise / 100).toFixed(0)} reservation fee refund has been processed.`,
          metadata: { orderId, refundId: prep.refundId },
          dedupeKey: `notify:refunded:${prep.refundId}`,
        },
        conn,
      );

      await this.audit.record(
        {
          actorUserId: actor?.id ?? null,
          actorRole: actor?.role ?? 'SYSTEM',
          action: 'RESERVATION_FEE_REFUNDED',
          entityType: 'order',
          entityId: orderId,
          before: { status: prep.previousStatus },
          after: {
            status: 'REFUNDED',
            refundedFeePaise: prep.amountPaise,
            refundId: prep.refundId,
            gatewayRefundId: gwRefund.gatewayRefundId,
          },
        },
        conn,
      );

      return {
        orderId,
        status: 'REFUNDED',
        reservationFeePaymentStatus: 'REFUNDED',
        refundId: prep.refundId,
        refundedFeePaise: prep.amountPaise,
        gatewayRefundId: gwRefund.gatewayRefundId,
      };
    });
  }
}
