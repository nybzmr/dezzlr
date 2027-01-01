import { insertId, insertOnce, retryUnique } from '../../database/identifiers';
import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { RowDataPacket } from 'mysql2/promise';
import { Errors } from '../../common/errors';
import { AppConfig } from '../../config/env';
import { APP_CONFIG, DatabaseService, SqlExecutor } from '../../database/database.service';
import { ObservabilityService } from '../observability/observability.service';

const receiptJob = z.object({
  tickets: z.array(z.object({
    ticketId: z.string().min(1),
    tokenId: z.string().min(1),
    registeredAt: z.string().datetime(),
  })).min(1).max(100),
});
type TicketRef = z.infer<typeof receiptJob>['tickets'][number];
type ExpoResult = { status?: string; id?: string; details?: { error?: string } };

@Injectable()
export class NotificationsService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(ObservabilityService) private readonly obs: ObservabilityService,
  ) {}

  async create(
    input: {
      userId: string;
      type: string;
      title: string;
      body: string;
      metadata?: Record<string, unknown>;
    },
    executor?: SqlExecutor,
  ): Promise<string> {
    const exec = executor ?? this.db.getPool();
    const orderIdMeta =
      typeof input.metadata?.orderId === 'string' ? input.metadata.orderId : null;
    if (orderIdMeta) {
      const [existing] = await exec.query<RowDataPacket[]>(
        `SELECT id FROM notifications
         WHERE user_id = ?
           AND type = ?
           AND JSON_UNQUOTE(JSON_EXTRACT(metadata_json, '$.orderId')) = ?
           AND created_at >= DATE_SUB(NOW(3), INTERVAL 120 SECOND)
         LIMIT 1`,
        [input.userId, input.type, orderIdMeta],
      );
      if (existing[0]?.id) {
        return String(existing[0].id);
      }
    }

    const id = await insertId('notifications', id => exec.execute(
      `INSERT INTO notifications (id, user_id, type, title, body, metadata_json)
       SELECT ?, ?, ?, ?, ?, ? FROM users WHERE id=? AND deleted_at IS NULL`,
      [
        id,
        input.userId,
        input.type,
        input.title,
        input.body,
        input.metadata ? JSON.stringify(input.metadata) : null, input.userId,
      ],
    ));
    return id;
  }

  async enqueueNotifyUserJob(
    input: {
      userId: string;
      type: string;
      title: string;
      body: string;
      metadata?: Record<string, unknown>;
      dedupeKey?: string;
      notificationId?: string;
    },
    executor?: SqlExecutor,
  ): Promise<void> {
    const exec = executor ?? this.db.getPool();
    const write = (rowId: string) => exec.execute(
      `INSERT INTO background_jobs (id, job_type, dedupe_key, payload_json, status, run_at)
       VALUES (?, 'NOTIFY_USER', ?, ?, 'PENDING', NOW(3))`,
      [
        rowId,
        input.dedupeKey ?? `notify:${input.userId}:${input.type}:${rowId}`,
        JSON.stringify({
          userId: input.userId,
          type: input.type,
          title: input.title,
          body: input.body,
          metadata: input.metadata ?? {},
          ...(input.notificationId ? { notificationId: input.notificationId } : {}),
        }),
      ],
    );
    if (input.dedupeKey === undefined) {
      await retryUnique(['background_jobs.dedupe_key'], () => insertId('background_jobs', write));
    } else {
      await insertOnce('background_jobs', 'dedupe_key', write);
    }
  }

  async registerPushToken(
    userId: string,
    input: { expoPushToken: string; platform: 'ios' | 'android' | 'web'; deviceName?: string },
  ) {
    return this.db.withTransaction(async conn=>{
      const [[account]] = await conn.query<RowDataPacket[]>(
        "SELECT role,notifications_enabled FROM users WHERE id=? AND deleted_at IS NULL AND status='ACTIVE' FOR UPDATE",[userId]);
      if (!account || (account.role==='CUSTOMER' && !account.notifications_enabled)) {
        throw Errors.forbidden('ALERTS_DISABLED','Enable optional alerts before registering a device.');
      }
      const [existing] = await conn.query<RowDataPacket[]>(
        'SELECT id FROM push_tokens WHERE expo_push_token = ? LIMIT 1',
        [input.expoPushToken],
      );
      if (existing[0]) {
        await conn.execute(
          `UPDATE push_tokens
           SET user_id = ?, platform = ?, device_name = ?, is_active = 1, failed_count = 0, last_error = NULL, last_seen_at = NOW(3)
           WHERE id = ?`,
          [userId, input.platform, input.deviceName ?? null, existing[0].id],
        );
        return { id: String(existing[0].id), registered: true };
      }
      const id = await insertId('push_tokens', id => conn.execute(
        `INSERT INTO push_tokens (id, user_id, expo_push_token, platform, device_name, is_active)
         VALUES (?, ?, ?, ?, ?, 1)`,
        [id, userId, input.expoPushToken, input.platform, input.deviceName ?? null],
      ));
      return { id, registered: true };
    });
  }

  async deactivatePushToken(userId: string, expoPushToken: string) {
    await this.db.execute(
      'UPDATE push_tokens SET is_active = 0 WHERE user_id = ? AND expo_push_token = ?',
      [userId, expoPushToken],
    );
    return { deactivated: true };
  }

  /**
   * Executes reliable notification delivery:
   * 1) Ensures persistent in-app notification row exists (fallback inbox).
   * 2) Dispatches Expo Push messages to all active device tokens for the user.
   */
  async deliverNotificationJob(payload: {
    userId: string;
    type: string;
    title: string;
    body: string;
    metadata?: Record<string, unknown>;
    notificationId?: string;
  }) {
    // Ensure fallback in-app notification is stored idempotently if not already inserted in-tx
    if (!payload.notificationId) {
      await this.create({
        userId: payload.userId,
        type: payload.type,
        title: payload.title,
        body: payload.body,
        metadata: payload.metadata,
      });
    }

    const result = {
      inboxStored: true, pushAttempted: 0, pushAccepted: 0, pushUnknown: 0,
      pushRejected: 0, pushReceiptUntracked: 0,
    };
    if (!this.config.PUSH_DELIVERY_ENABLED || this.config.NODE_ENV === 'test') return result;
    const tokens = await this.db.query<RowDataPacket[]>(
      `SELECT id, expo_push_token, last_seen_at FROM push_tokens WHERE user_id = ? AND is_active = 1
       AND EXISTS (SELECT 1 FROM users WHERE users.id=push_tokens.user_id AND status='ACTIVE'
         AND deleted_at IS NULL AND (role<>'CUSTOMER' OR notifications_enabled=1))`,
      [payload.userId],
    );

    for (let start = 0; start < tokens.length; start += 100) {
      const batch = tokens.slice(start, start + 100);
      result.pushAttempted += batch.length;
      const messages = batch.map(t => ({
        to: String(t.expo_push_token), sound: 'default', title: payload.title,
        body: payload.body, data: payload.metadata ?? {},
      }));
      const tickets: TicketRef[] = [];
      let response: ExpoResult[] = [];
      try {
        const data = await this.postExpo(this.config.EXPO_PUSH_ENDPOINT, messages);
        if (Array.isArray(data)) response = data;
      } catch {
        this.obs.log('warn', 'expo_push_network_fallback');
      }

      for (const [index, token] of batch.entries()) {
        const ticket = response[index];
        const registration = {
          tokenId: String(token.id), registeredAt: new Date(token.last_seen_at).toISOString(),
        };
        if (ticket?.status === 'ok' && typeof ticket.id === 'string' && ticket.id) {
          result.pushAccepted++;
          tickets.push({ ...registration, ticketId: ticket.id });
        } else if (ticket?.status === 'error') {
          result.pushRejected++;
          try {
            await this.recordPushResult(registration, ticket);
          } catch {
            this.obs.log('error', 'expo_device_update_failed');
          }
        } else {
          result.pushUnknown++;
        }
      }

      if (tickets.length) {
        // Separate receipt checks from send retries. No phone, message or device token in this job.
        try {
          await insertId('background_jobs', rowId => this.db.execute(
            `INSERT INTO background_jobs (id, job_type, payload_json, status, run_at)
             VALUES (?, 'CHECK_PUSH_RECEIPTS', ?, 'PENDING', DATE_ADD(NOW(3), INTERVAL 15 MINUTE))`,
            [rowId, JSON.stringify({ tickets })],
          ));
        } catch {
          result.pushReceiptUntracked += tickets.length;
          this.obs.inc('dezzlr_push_untracked_total', undefined, tickets.length);
          this.obs.log('error', 'expo_receipt_schedule_failed');
        }
      }
    }
    for (const [outcome, count] of Object.entries({
      accepted: result.pushAccepted, rejected: result.pushRejected, unknown: result.pushUnknown,
    })) {
      if (count) this.obs.inc('dezzlr_push_tickets_total', { outcome }, count);
    }
    return result;
  }

  private async postExpo(endpoint: string, body: unknown): Promise<unknown> {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
      redirect: 'error',
    });
    if (!res.ok) {
      this.obs.log('warn', 'expo_push_http_error', { status: res.status });
      throw new Error('Expo request failed');
    }
    return (await res.json())?.data;
  }

  async checkPushReceipts(payload: unknown): Promise<void> {
    if (!this.config.PUSH_DELIVERY_ENABLED || this.config.NODE_ENV === 'test') return;
    const { tickets } = receiptJob.parse(payload);
    const url = new URL('getReceipts', this.config.EXPO_PUSH_ENDPOINT);
    let data: unknown;
    try {
      data = await this.postExpo(url.href, { ids: tickets.map(t => t.ticketId) });
    } catch {
      throw new Error('Expo receipt lookup failed');
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new Error('Invalid Expo receipt response');
    }
    for (const ticket of tickets) {
      const receipt = (data as Record<string, ExpoResult>)[ticket.ticketId];
      const outcome = receipt?.status === 'ok' ? 'accepted'
        : receipt?.status === 'error' ? 'rejected' : 'unknown';
      this.obs.inc('dezzlr_push_receipts_total', { outcome });
      if (receipt && outcome !== 'unknown') await this.recordPushResult(ticket, receipt);
    }
  }

  private async recordPushResult(
    registration: Pick<TicketRef, 'tokenId' | 'registeredAt'>,
    result: ExpoResult,
  ): Promise<void> {
    // Do not deactivate a device that registered again after the original request.
    const failed = result.status === 'error';
    const unregistered = result.details?.error === 'DeviceNotRegistered';
    await this.db.execute(
      `UPDATE push_tokens SET is_active = IF(? OR (? AND failed_count >= 4), 0, is_active),
        failed_count = IF(?, failed_count + 1, 0), last_error = ?
       WHERE id = ? AND last_seen_at = ? AND is_active = 1`,
      [
        failed && unregistered, failed, failed,
        failed ? (unregistered ? 'DeviceNotRegistered' : 'PUSH_ERROR') : null,
        registration.tokenId, new Date(registration.registeredAt),
      ],
    );
  }

  async listForUser(userId: string) {
    const rows = await this.db.query<RowDataPacket[]>(
      `SELECT id, type, title, body, metadata_json, is_read, created_at
       FROM notifications
       WHERE user_id = ? AND type <> 'REFERRAL_ACCEPTED'
       ORDER BY created_at DESC, id DESC
       LIMIT 50`,
      [userId],
    );
    return rows.map((r) => ({
      id: String(r.id),
      type: String(r.type),
      title: String(r.title),
      body: String(r.body),
      metadata:
        typeof r.metadata_json === 'string'
          ? JSON.parse(r.metadata_json)
          : r.metadata_json ?? null,
      isRead: Boolean(r.is_read),
      createdAt: r.created_at,
    }));
  }

  async markRead(userId: string, notificationId: string) {
    await this.db.execute(
      'UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?',
      [notificationId, userId],
    );
    return { id: notificationId, isRead: true };
  }

  async markAllRead(userId: string) {
    await this.db.execute(
      'UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0',
      [userId],
    );
    return { markedAllRead: true };
  }
}
