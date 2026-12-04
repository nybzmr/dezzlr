import crypto from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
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

      const feeDuePaise =
        Number(order.reservation_fee_paise) + Number(order.reservation_fee_tax_paise);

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
          payAtPickupPaise: Number(order.food_subtotal_paise || order.subtotal_paise),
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
          payAtPickupPaise: Number(order.food_subtotal_paise || order.subtotal_paise),
          currency: String(open.currency),
          status: String(open.status),
          reservationExpiresAt: order.reservation_expires_at,
        };
      }

      // Gateway order charges ONLY Dezzlr reservation fee (never full food price)
      const gwOrder = await this.gateway.createOrder({
        amountPaise: feeDuePaise,
        currency: String(order.currency),
        receipt: String(order.order_number),
        notes: {
          orderId,
          customerId,
          purpose: 'DEZZLR_RESERVATION_FEE',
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
          feeDuePaise,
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
         VALUES (?, ?, ?, 'PAYMENT_PENDING', 'CUSTOMER', ?, 'Reservation fee checkout initiated')`,
        [crypto.randomUUID(), orderId, String(order.status), customerId],
      );

      await conn.execute(
        `INSERT IGNORE INTO background_jobs (id, job_type, dedupe_key, payload_json, status, run_at)
         VALUES (?, 'RECONCILE_PAYMENT', ?, ?, 'PENDING', DATE_ADD(NOW(3), INTERVAL 4 MINUTE))`,
        [
          crypto.randomUUID(),
          `reconcile:${attemptId}`,
          JSON.stringify({ orderId, attemptId }),
        ],
      );

      return {
        attemptId,
        orderId,
        provider: gwOrder.provider,
        keyId: this.config.RAZORPAY_KEY_ID,
        gatewayOrderId: gwOrder.gatewayOrderId,
        amountPaise: feeDuePaise,
        payNowPaise: feeDuePaise,
        payAtPickupPaise: Number(order.food_subtotal_paise || order.subtotal_paise),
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
        actorType: 'CUSTOMER',
        actorId: customerId,
        rawPayload: input,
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
        const result = await this.confirmCapturedPaymentInTx(conn, {
          gatewayOrderId,
          gatewayPaymentId,
          actorType: 'WEBHOOK',
          actorId: null,
          rawPayload: payload,
        });
        return { received: true, deduplicated: false, ...result };
      }

      if (eventType === 'payment.failed' && gatewayOrderId) {
        const [attemptRows] = await conn.query<RowDataPacket[]>(
          'SELECT order_id FROM payment_attempts WHERE gateway_order_id = ? LIMIT 1',
          [gatewayOrderId],
        );
        await conn.execute(
          `UPDATE payment_attempts
           SET status = 'FAILED',
               gateway_payment_id = COALESCE(gateway_payment_id, ?),
               failure_code = ?,
               failure_reason = ?,
               raw_response_json = ?
           WHERE gateway_order_id = ? AND status = 'CREATED'`,
          [
            gatewayPaymentId,
            paymentEntity?.error_code ?? 'PAYMENT_FAILED',
            paymentEntity?.error_description ?? 'Reservation fee payment failed at gateway',
            JSON.stringify(payload),
            gatewayOrderId,
          ],
        );

        const failedOrderId = attemptRows[0]?.order_id
          ? String(attemptRows[0].order_id)
          : null;
        if (failedOrderId) {
          await conn.execute(
            `UPDATE orders SET reservation_fee_payment_status = 'FAILED'
             WHERE id = ? AND status IN ('FEE_PENDING', 'RESERVED', 'PAYMENT_PENDING')`,
            [failedOrderId],
          );
          await this.reservations.releaseReservationInTx(
            conn,
            failedOrderId,
            'CANCELLED',
            'WEBHOOK',
            null,
            'Reservation fee payment failed; held stock released',
          );
        }
        return {
          received: true,
          deduplicated: false,
          status: 'PAYMENT_FAILED_RELEASED',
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
      actorType: 'CUSTOMER' | 'WEBHOOK';
      actorId: string | null;
      rawPayload: unknown;
    },
  ) {
    const [attemptRows] = await conn.query<RowDataPacket[]>(
      'SELECT * FROM payment_attempts WHERE gateway_order_id = ? FOR UPDATE',
      [input.gatewayOrderId],
    );
    const attempt = attemptRows[0];
    if (!attempt) {
      throw Errors.notFound(
        'PAYMENT_ATTEMPT_NOT_FOUND',
        `No payment attempt found for gatewayOrderId ${input.gatewayOrderId}`,
      );
    }

    const orderId = String(attempt.order_id);
    const [orderRows] = await conn.query<RowDataPacket[]>(
      `SELECT o.*, m.owner_user_id
       FROM orders o
       JOIN merchants m ON m.id = o.merchant_id
       WHERE o.id = ? FOR UPDATE`,
      [orderId],
    );
    const order = orderRows[0];
    if (!order) throw Errors.notFound('ORDER_NOT_FOUND', 'Order not found');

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

    // Delayed capture arriving after expiry/cancellation -> NEVER oversell, auto-refund reservation fee
    if (
      currentStatus === 'EXPIRED' ||
      currentStatus === 'CANCELLED' ||
      currentStatus === 'MERCHANT_CANCELLED'
    ) {
      await conn.execute(
        `UPDATE payment_attempts
         SET status = 'CAPTURED', gateway_payment_id = ?, raw_response_json = ?
         WHERE id = ?`,
        [input.gatewayPaymentId, JSON.stringify(input.rawPayload), attempt.id],
      );

      const refundId = crypto.randomUUID();
      await conn.execute(
        `INSERT INTO refunds (id, order_id, payment_attempt_id, amount_paise, reason, status)
         VALUES (?, ?, ?, ?, 'Delayed reservation-fee capture after expiry', 'PENDING')`,
        [refundId, orderId, attempt.id, Number(attempt.amount_paise)],
      );

      await conn.execute(
        `UPDATE orders
         SET status = 'REFUND_REQUIRED',
             reservation_fee_payment_status = 'REFUND_PENDING'
         WHERE id = ?`,
        [orderId],
      );

      await conn.execute(
        `INSERT INTO order_events (id, order_id, from_status, to_status, actor_type, actor_id, reason)
         VALUES (?, ?, ?, 'REFUND_REQUIRED', ?, ?, 'Reservation fee captured after hold expired; auto-refund queued')`,
        [
          crypto.randomUUID(),
          orderId,
          currentStatus,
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
          JSON.stringify({ refundId, orderId, reason: 'Delayed reservation-fee capture after expiry' }),
        ],
      );

      await this.notifications.create(
        {
          userId: String(order.customer_id),
          type: 'DELAYED_CAPTURE_AUTO_REFUND',
          title: `Reservation fee refund initiated (${order.order_number})`,
          body: 'Your reservation fee payment arrived after the hold expired. Full fee refund queued automatically.',
          metadata: { orderId, refundId },
        },
        conn,
      );

      await this.notifications.enqueueNotifyUserJob(
        {
          userId: String(order.customer_id),
          type: 'DELAYED_CAPTURE_AUTO_REFUND',
          title: `Refund initiated (${order.order_number})`,
          body: 'Delayed reservation fee payment will be refunded automatically.',
          metadata: { orderId, refundId },
          dedupeKey: `notify:delayed_refund:${orderId}`,
        },
        conn,
      );

      return {
        orderId,
        orderNumber: String(order.order_number),
        status: 'REFUND_REQUIRED' as OrderStatus,
        refundId,
      };
    }

    if (
      currentStatus !== 'FEE_PENDING' &&
      currentStatus !== 'RESERVED' &&
      currentStatus !== 'PAYMENT_PENDING'
    ) {
      return {
        orderId,
        orderNumber: String(order.order_number),
        status: currentStatus,
        ignored: true,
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
       SET status = 'CAPTURED', gateway_payment_id = ?, raw_response_json = ?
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

    const foodDueRupees = (Number(order.food_subtotal_paise || order.subtotal_paise) / 100).toFixed(0);
    const feePaidRupees = (Number(attempt.amount_paise) / 100).toFixed(0);

    await this.notifications.create(
      {
        userId: String(order.customer_id),
        type: 'RESERVATION_CONFIRMED',
        title: `Reservation ${order.order_number} confirmed!`,
        body: `Reservation fee ₹${feePaidRupees} paid (${receiptNumber}). Show QR/code ${pickupCode} & pay ₹${foodDueRupees} directly at pickup.`,
        metadata: { orderId, pickupCode, receiptNumber },
      },
      conn,
    );

    await this.notifications.enqueueNotifyUserJob(
      {
        userId: String(order.customer_id),
        type: 'RESERVATION_CONFIRMED',
        title: `Pickup ticket ready (${order.order_number})`,
        body: `Show code ${pickupCode} & pay ₹${foodDueRupees} directly to the merchant at pickup.`,
        metadata: { orderId, pickupCode, receiptNumber },
        dedupeKey: `notify:confirm_cust:${orderId}`,
      },
      conn,
    );

    await this.notifications.create(
      {
        userId: String(order.owner_user_id),
        type: 'NEW_RESERVATION_CONFIRMED',
        title: `New reservation ${order.order_number}`,
        body: `Customer paid Dezzlr reservation fee. Collect ₹${foodDueRupees} directly at pickup (Code: ${pickupCode}).`,
        metadata: { orderId, pickupCode },
      },
      conn,
    );

    await this.notifications.enqueueNotifyUserJob(
      {
        userId: String(order.owner_user_id),
        type: 'NEW_RESERVATION_CONFIRMED',
        title: `New pickup reservation ${order.order_number}`,
        body: `Collect ₹${foodDueRupees} directly at store upon verifying QR/code ${pickupCode}.`,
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
      payAtPickupPaise: Number(order.food_subtotal_paise || order.subtotal_paise),
      pickupCode,
      qrToken,
    };
  }

  async reconcileOrderPayment(orderId: string): Promise<{ action: string }> {
    const expired = await this.reservations.expireOrderIfPastDeadline(orderId);
    if (expired) {
      return { action: 'EXPIRED_STALE_HOLD' };
    }
    const rows = await this.db.query<RowDataPacket[]>(
      'SELECT status FROM orders WHERE id = ? LIMIT 1',
      [orderId],
    );
    const status = rows[0]?.status;
    if (status === 'CONFIRMED' || status === 'COLLECTED' || status === 'CANCELLED') {
      return { action: `ALREADY_${status}` };
    }
    return { action: `CHECKED_${status ?? 'MISSING'}` };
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
