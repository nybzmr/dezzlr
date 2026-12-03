import crypto from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { RowDataPacket } from 'mysql2/promise';
import { DatabaseService, SqlExecutor } from '../../database/database.service';

@Injectable()
export class NotificationsService {
  constructor(@Inject(DatabaseService) private readonly db: DatabaseService) {}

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
    const id = crypto.randomUUID();
    const exec = executor ?? this.db.getPool();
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
}
