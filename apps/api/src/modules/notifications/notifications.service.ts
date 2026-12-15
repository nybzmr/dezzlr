import crypto from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { RowDataPacket } from 'mysql2/promise';
import { AppConfig } from '../../config/env';
import { APP_CONFIG, DatabaseService, SqlExecutor } from '../../database/database.service';
import { ObservabilityService } from '../observability/observability.service';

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

    const id = crypto.randomUUID();
    await exec.execute(
      `INSERT INTO notifications (id, user_id, type, title, body, metadata_json)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.userId,
        input.type,
        input.title,
        input.body,
        input.metadata ? JSON.stringify(input.metadata) : null,
      ],
    );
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
    const key =
      input.dedupeKey ?? `notify:${input.userId}:${input.type}:${crypto.randomUUID()}`;
    await exec.execute(
      `INSERT IGNORE INTO background_jobs (id, job_type, dedupe_key, payload_json, status, run_at)
       VALUES (?, 'NOTIFY_USER', ?, ?, 'PENDING', NOW(3))`,
      [
        crypto.randomUUID(),
        key,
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
  }

  async registerPushToken(
    userId: string,
    input: { expoPushToken: string; platform: 'ios' | 'android' | 'web'; deviceName?: string },
  ) {
    const existing = await this.db.query<RowDataPacket[]>(
      'SELECT id FROM push_tokens WHERE expo_push_token = ? LIMIT 1',
      [input.expoPushToken],
    );
    if (existing[0]) {
      await this.db.execute(
        `UPDATE push_tokens
         SET user_id = ?, platform = ?, device_name = ?, is_active = 1, failed_count = 0, last_error = NULL, last_seen_at = NOW(3)
         WHERE id = ?`,
        [userId, input.platform, input.deviceName ?? null, existing[0].id],
      );
      return { id: String(existing[0].id), registered: true };
    }
    const id = crypto.randomUUID();
    await this.db.execute(
      `INSERT INTO push_tokens (id, user_id, expo_push_token, platform, device_name, is_active)
       VALUES (?, ?, ?, ?, ?, 1)`,
      [id, userId, input.expoPushToken, input.platform, input.deviceName ?? null],
    );
    return { id, registered: true };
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
  }): Promise<{ inboxStored: boolean; pushAttempted: number; pushSucceeded: number }> {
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

    const tokens = await this.db.query<RowDataPacket[]>(
      'SELECT id, expo_push_token FROM push_tokens WHERE user_id = ? AND is_active = 1',
      [payload.userId],
    );
    if (tokens.length === 0) {
      return { inboxStored: true, pushAttempted: 0, pushSucceeded: 0 };
    }

    if (!this.config.PUSH_DELIVERY_ENABLED || this.config.NODE_ENV === 'test') {
      return {
        inboxStored: true,
        pushAttempted: tokens.length,
        pushSucceeded: tokens.length,
      };
    }

    const messages = tokens.map((t) => ({
      to: String(t.expo_push_token),
      sound: 'default',
      title: payload.title,
      body: payload.body,
      data: payload.metadata ?? {},
    }));

    try {
      const res = await fetch(this.config.EXPO_PUSH_ENDPOINT, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(messages),
      });

      if (!res.ok) {
        const errText = await res.text();
        this.obs.log('warn', 'expo_push_http_error', {
          userId: payload.userId,
          status: res.status,
          body: errText.slice(0, 300),
        });
        return { inboxStored: true, pushAttempted: tokens.length, pushSucceeded: 0 };
      }

      const body = (await res.json()) as {
        data?: Array<{ status: string; details?: { error?: string }; message?: string }>;
      };
      const tickets = body.data ?? [];
      let succeeded = 0;

      for (let i = 0; i < tokens.length; i++) {
        const tokenRow = tokens[i]!;
        const ticket = tickets[i];
        if (!ticket || ticket.status === 'ok') {
          succeeded++;
          await this.db.execute(
            'UPDATE push_tokens SET failed_count = 0, last_error = NULL, last_seen_at = NOW(3) WHERE id = ?',
            [tokenRow.id],
          );
        } else {
          const errCode = ticket.details?.error ?? ticket.message ?? 'PUSH_ERROR';
          const disable = errCode === 'DeviceNotRegistered';
          await this.db.execute(
            `UPDATE push_tokens
             SET failed_count = failed_count + 1,
                 last_error = ?,
                 is_active = CASE WHEN ? = 1 OR failed_count + 1 >= 5 THEN 0 ELSE is_active END
             WHERE id = ?`,
            [errCode.slice(0, 280), disable ? 1 : 0, tokenRow.id],
          );
        }
      }

      return {
        inboxStored: true,
        pushAttempted: tokens.length,
        pushSucceeded: succeeded,
      };
    } catch (err) {
      // Fallback inbox already persisted; log warning without losing message
      this.obs.log('warn', 'expo_push_network_fallback', {
        userId: payload.userId,
        error: err instanceof Error ? err.message : String(err),
      });
      return { inboxStored: true, pushAttempted: tokens.length, pushSucceeded: 0 };
    }
  }

  async listForUser(userId: string) {
    const rows = await this.db.query<RowDataPacket[]>(
      `SELECT id, type, title, body, metadata_json, is_read, created_at
       FROM notifications
       WHERE user_id = ?
       ORDER BY created_at DESC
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
