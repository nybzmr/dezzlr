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
      if (!order) throw Errors.notFound('ORDER_NOT_FOUND', 'Order not found');
      if (String(order.customer_id) !== customerId) {
        throw Errors.forbidden('ORDER_ACCESS_DENIED', 'Cannot pay for another user’s order');
      }
      if (order.status === 'CONFIRMED' || order.status === 'COLLECTED') {
        throw Errors.conflict('ORDER_ALREADY_PAID', 'Order is already paid');
      }
      if (order.status !== 'RESERVED' && order.status !== 'PAYMENT_PENDING') {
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
          'Reservation expired prior to payment initiation',
        );
        throw Errors.conflict(
          'RESERVATION_EXPIRED',
          'Your 5-minute reservation has expired',
        );
      }

      // Idempotent lookup by idempotencyKey or existing open CREATED attempt
      const [existingByKey] = await conn.query<RowDataPacket[]>(
        'SELECT * FROM payment_attempts WHERE idempotency_key = ? LIMIT 1',
        [idempotencyKey],
      );
      if (existingByKey[0]) {
        const existing = existingByKey[0];
        if (String(existing.order_id) !== orderId) {
          throw Errors.conflict('IDEMPOTENCY_KEY_CONFLICT', 'Idempotency key belongs to a different order');
        }
        return {
          attemptId: String(existing.id),
          orderId,
          provider: String(existing.provider),
          keyId: this.config.RAZORPAY_KEY_ID,
          gatewayOrderId: String(existing.gateway_order_id),
          amountPaise: Number(existing.amount_paise),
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
          currency: String(open.currency),
          status: String(open.status),
          reservationExpiresAt: order.reservation_expires_at,
        };
      }

      const gwOrder = await this.gateway.createOrder({
        amountPaise: Number(order.total_paise),
        currency: String(order.currency),
        receipt: String(order.order_number),
        notes: { orderId, customerId },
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
          Number(order.total_paise),
          String(order.currency),
        ],
      );

      if (order.status === 'RESERVED') {
        await conn.execute(
          `UPDATE orders SET status = 'PAYMENT_PENDING' WHERE id = ?`,
          [orderId],
        );
        await conn.execute(
          `INSERT INTO order_events (id, order_id, from_status, to_status, actor_type, actor_id, reason)
           VALUES (?, ?, 'RESERVED', 'PAYMENT_PENDING', 'CUSTOMER', ?, 'Checkout initiated')`,
          [crypto.randomUUID(), orderId, customerId],
        );
      }

      return {
        attemptId,
        orderId,
        provider: gwOrder.provider,
        keyId: this.config.RAZORPAY_KEY_ID,
        gatewayOrderId: gwOrder.gatewayOrderId,
        amountPaise: Number(order.total_paise),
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
        throw Errors.forbidden('ORDER_ACCESS_DENIED', 'Order belongs to a different user');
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
            paymentEntity?.error_description ?? 'Payment failed at gateway',
            JSON.stringify(payload),
            gatewayOrderId,
          ],
        );
        return { received: true, deduplicated: false, status: 'PAYMENT_FAILED_RECORDED' };
      }

      return { received: true, deduplicated: false, ignoredEvent: eventType };
    });
  }

  /**
   * Simulates Razorpay Checkout + Webhook in `simulated_razorpay` mode,
   * executing the EXACT same cryptographic signing and idempotent verification pipeline.
   */
  async simulateCheckoutOutcome(
    customerId: string,
    orderId: string,
    outcome: 'success' | 'failure' | 'duplicate_webhook' | 'delayed_after_expiry',
  ) {
    if (this.config.PAYMENT_PROVIDER !== 'simulated_razorpay') {
      throw Errors.forbidden(
        'SIMULATION_DISABLED',
        'Simulated payment helper is disabled in live Razorpay mode',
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
      // Force expiry first to simulate reservation timing out right before delayed webhook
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
            amount: attempt.amountPaise,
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

    // Normal checkout signature verification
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

    // Already confirmed / collected -> idempotent return
    if (currentStatus === 'CONFIRMED' || currentStatus === 'COLLECTED') {
      return {
        orderId,
        orderNumber: String(order.order_number),
        status: currentStatus,
        alreadyConfirmed: true,
      };
    }

    // Delayed payment after reservation expired or cancelled -> NEVER oversell, trigger auto-refund!
    if (currentStatus === 'EXPIRED' || currentStatus === 'CANCELLED') {
      await conn.execute(
        `UPDATE payment_attempts
         SET status = 'CAPTURED', gateway_payment_id = ?, raw_response_json = ?
         WHERE id = ?`,
        [
          input.gatewayPaymentId,
          JSON.stringify(input.rawPayload),
          attempt.id,
        ],
      );

      const refundId = crypto.randomUUID();
      await conn.execute(
        `INSERT INTO refunds (id, order_id, payment_attempt_id, amount_paise, reason, status)
         VALUES (?, ?, ?, ?, 'Delayed capture after reservation expiry', 'PENDING')`,
        [refundId, orderId, attempt.id, Number(attempt.amount_paise)],
      );

      await conn.execute(
        `UPDATE orders SET status = 'REFUND_REQUIRED' WHERE id = ?`,
        [orderId],
      );

      await conn.execute(
        `INSERT INTO order_events (id, order_id, from_status, to_status, actor_type, actor_id, reason)
         VALUES (?, ?, ?, 'REFUND_REQUIRED', ?, ?, 'Payment captured after reservation expiry; auto-refund queued')`,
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
          JSON.stringify({ refundId, orderId }),
        ],
      );

      await this.notifications.create(
        {
          userId: String(order.customer_id),
          type: 'DELAYED_CAPTURE_AUTO_REFUND',
          title: `Refund initiated for ${order.order_number}`,
          body: 'Your payment arrived after the 5-minute reservation expired. A full refund is being processed automatically.',
          metadata: { orderId, refundId },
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

    if (currentStatus !== 'RESERVED' && currentStatus !== 'PAYMENT_PENDING') {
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
           confirmed_at = NOW(3),
           qr_nonce = ?,
           qr_token_hash = ?,
           pickup_code = ?
       WHERE id = ?`,
      [qrNonce, qrTokenHash, pickupCode, orderId],
    );

    await conn.execute(
      `INSERT INTO order_events (id, order_id, from_status, to_status, actor_type, actor_id, reason)
       VALUES (?, ?, ?, 'CONFIRMED', ?, ?, 'Payment captured and QR issued')`,
      [
        crypto.randomUUID(),
        orderId,
        currentStatus,
        input.actorType,
        input.actorId,
      ],
    );

    await this.notifications.create(
      {
        userId: String(order.customer_id),
        type: 'ORDER_CONFIRMED',
        title: `Order ${order.order_number} confirmed!`,
        body: `Show pickup code ${pickupCode} or your QR ticket at the store during pickup.`,
        metadata: { orderId, pickupCode },
      },
      conn,
    );

    await this.notifications.create(
      {
        userId: String(order.owner_user_id),
        type: 'NEW_ORDER_CONFIRMED',
        title: `New confirmed pickup ${order.order_number}`,
        body: `Customer payment confirmed. Pickup code: ${pickupCode}.`,
        metadata: { orderId, pickupCode },
      },
      conn,
    );

    this.obs.inc('dezzlr_payments_captured_total');

    return {
      orderId,
      orderNumber: String(order.order_number),
      status: 'CONFIRMED' as OrderStatus,
      pickupCode,
      qrToken,
    };
  }

  async issueRefund(
    actor: AuthUser | null,
    orderId: string,
    reason: string,
    existingRefundId?: string,
  ) {
    // Execute refund within a transaction, calling gateway safely
    const prep = await this.db.withTransaction(async (conn) => {
      const [orderRows] = await conn.query<RowDataPacket[]>(
        'SELECT * FROM orders WHERE id = ? FOR UPDATE',
        [orderId],
      );
      const order = orderRows[0];
      if (!order) throw Errors.notFound('ORDER_NOT_FOUND', 'Order not found');

      if (actor && actor.role !== 'ADMIN') {
        if (actor.merchantId !== String(order.merchant_id)) {
          throw Errors.forbidden('MERCHANT_ACCESS_DENIED', 'Cannot refund another merchant’s order');
        }
      }

      if (order.status === 'REFUNDED') {
        return { alreadyRefunded: true as const };
      }
      if (order.status !== 'CONFIRMED' && order.status !== 'REFUND_REQUIRED') {
        throw Errors.conflict(
          'ORDER_NOT_REFUNDABLE',
          `Cannot refund order in status ${order.status}`,
        );
      }

      const [attemptRows] = await conn.query<RowDataPacket[]>(
        `SELECT * FROM payment_attempts WHERE order_id = ? AND status = 'CAPTURED' LIMIT 1`,
        [orderId],
      );
      const attempt = attemptRows[0];
      if (!attempt || !attempt.gateway_payment_id) {
        throw Errors.conflict('NO_CAPTURED_PAYMENT', 'No captured payment found for refund');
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
        `UPDATE orders SET status = 'REFUNDED', cancellation_reason = ? WHERE id = ?`,
        [reason, orderId],
      );

      // If refunded from CONFIRMED, release reserved inventory cleanly
      if (prep.previousStatus === 'CONFIRMED') {
        const [items] = await conn.query<RowDataPacket[]>(
          'SELECT listing_id, quantity FROM order_items WHERE order_id = ? ORDER BY listing_id ASC',
          [orderId],
        );
        for (const item of items) {
          const [lRows] = await conn.query<RowDataPacket[]>(
            'SELECT id, status, pickup_end, reserved_qty FROM food_listings WHERE id = ? FOR UPDATE',
            [item.listing_id],
          );
          const l = lRows[0];
          if (!l) continue;
          const qty = Math.min(Number(item.quantity), Number(l.reserved_qty));
          const pickupOpen = new Date(l.pickup_end).getTime() > Date.now();
          const nextStatus =
            l.status === 'SOLD_OUT' && pickupOpen && qty > 0
              ? 'ACTIVE'
              : String(l.status);
          await conn.execute(
            `UPDATE food_listings
             SET available_qty = available_qty + ?,
                 reserved_qty = reserved_qty - ?,
                 status = ?,
                 version = version + 1
             WHERE id = ?`,
            [qty, qty, nextStatus, l.id],
          );
        }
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
          type: 'ORDER_REFUNDED',
          title: `Refund processed for ${prep.orderNumber}`,
          body: `Refund of ₹${(prep.amountPaise / 100).toFixed(2)} completed (${reason}).`,
          metadata: { orderId, refundId: prep.refundId },
        },
        conn,
      );

      await this.audit.record(
        {
          actorUserId: actor?.id ?? null,
          actorRole: actor?.role ?? 'SYSTEM',
          action: 'ORDER_REFUNDED',
          entityType: 'order',
          entityId: orderId,
          before: { status: prep.previousStatus },
          after: { status: 'REFUNDED', refundId: prep.refundId, gatewayRefundId: gwRefund.gatewayRefundId },
        },
        conn,
      );

      return {
        orderId,
        status: 'REFUNDED',
        refundId: prep.refundId,
        gatewayRefundId: gwRefund.gatewayRefundId,
      };
    });
  }
}
