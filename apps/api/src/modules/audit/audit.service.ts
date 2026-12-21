import { insertId } from '../../database/identifiers';
import { Inject, Injectable } from '@nestjs/common';
import { DatabaseService, SqlExecutor } from '../../database/database.service';

interface AuditEntryInput {
  actorUserId?: string | null;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  before?: unknown;
  after?: unknown;
  ipAddress?: string | null;
  requestId?: string | null;
}

@Injectable()
export class AuditService {
  constructor(@Inject(DatabaseService) private readonly db: DatabaseService) {}

  async record(
    entry: AuditEntryInput,
    executor?: SqlExecutor,
  ): Promise<void> {
    const exec = executor ?? this.db.getPool();
    await insertId('audit_logs', rowId => exec.execute(
      `INSERT INTO audit_logs
        (id, actor_user_id, actor_role, action, entity_type, entity_id, before_json, after_json, ip_address, request_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        rowId,
        entry.actorUserId ?? null,
        entry.actorRole,
        entry.action,
        entry.entityType,
        entry.entityId,
        entry.before !== undefined ? JSON.stringify(entry.before) : null,
        entry.after !== undefined ? JSON.stringify(entry.after) : null,
        entry.ipAddress ?? null,
        entry.requestId ?? null,
      ],
    ));
  }
}
