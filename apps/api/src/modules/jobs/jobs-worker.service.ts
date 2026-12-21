import { insertId, insertOnce } from '../../database/identifiers';
import crypto from 'node:crypto';
import {
  Inject,
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { AppConfig } from '../../config/env';
import { APP_CONFIG, DatabaseService } from '../../database/database.service';
import { NotificationsService } from '../notifications/notifications.service';
import { DETECT_NO_SHOWS_DEDUPE_KEY } from '../no-show/no-show.jobs';
import { NoShowService } from '../no-show/no-show.service';
import { ObservabilityService } from '../observability/observability.service';
import { PaymentsService } from '../payments/payments.service';
import { RefundsService } from '../payments/refunds.service';
import { PAYOUT_ELIGIBILITY_DEDUPE_KEY } from '../payouts/payouts.jobs';
import { PayoutsService } from '../payouts/payouts.service';
import { ReservationsService } from '../reservations/reservations.service';

const recurring = {
  RECONCILE_GATEWAY: { key: 'reconcile-gateway', seconds: 300 },
  DETECT_NO_SHOWS: { key: DETECT_NO_SHOWS_DEDUPE_KEY, seconds: 60 },
  PAYOUT_ELIGIBILITY: { key: PAYOUT_ELIGIBILITY_DEDUPE_KEY, seconds: 600 },
};

@Injectable()
export class JobsWorkerService implements OnModuleInit, OnModuleDestroy {
  private readonly workerId = `worker-${process.pid}-${crypto.randomUUID()}`;
  private timer: NodeJS.Timeout | null = null;
  private isTicking = false;

  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(ReservationsService) private readonly reservations: ReservationsService,
    @Inject(PaymentsService) private readonly payments: PaymentsService,
    @Inject(RefundsService) private readonly refunds: RefundsService,
    @Inject(NoShowService) private readonly noShows: NoShowService,
    @Inject(PayoutsService) private readonly payouts: PayoutsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(ObservabilityService) private readonly obs: ObservabilityService,
  ) {}

  async onModuleInit(): Promise<void> {
    if (!this.config.JOB_WORKER_ENABLED || process.env.NODE_ENV === 'test') {
      return;
    }
    await this.ensureReconcileGatewayJobScheduled().catch(() => {
      this.obs.log('error', 'reconcile_gateway_seed_error');
    });
    await this.ensureDetectNoShowsJobScheduled().catch(() => {
      this.obs.log('error', 'detect_no_shows_seed_error');
    });
    await this.ensurePayoutEligibilityJobScheduled().catch(() => {
      this.obs.log('error', 'payout_eligibility_seed_error');
    });
    this.timer = setInterval(() => {
      this.runOnce().catch(() => {
        this.obs.log('error', 'job_worker_tick_error');
      });
    }, this.config.JOB_POLL_INTERVAL_MS);
    this.timer.unref();
  }

  ensureReconcileGatewayJobScheduled() {
    return this.ensureRecurring('RECONCILE_GATEWAY');
  }

  ensureDetectNoShowsJobScheduled() {
    return this.ensureRecurring('DETECT_NO_SHOWS');
  }

  ensurePayoutEligibilityJobScheduled() {
    return this.ensureRecurring('PAYOUT_ELIGIBILITY');
  }

  private async ensureRecurring(type: keyof typeof recurring): Promise<void> {
    const { key } = recurring[type];
    await this.db.withTransaction(async conn => {
      await conn.execute(
        `UPDATE background_jobs SET dedupe_key = NULL
         WHERE dedupe_key = ? AND status NOT IN ('PENDING', 'PROCESSING')`,
        [key],
      );
      await insertOnce('background_jobs', 'dedupe_key', rowId => conn.execute(
        `INSERT INTO background_jobs (id, job_type, dedupe_key, payload_json, run_at)
         VALUES (?, ?, ?, '{}', NOW(3))`,
        [rowId, type, key],
      ));
    });
  }

  // Only the current lease can publish the result or hand off a recurring schedule.
  private async finish(job: RowDataPacket, error: string | null): Promise<boolean> {
    const attempts = Number(job.attempts) + 1;
    const retry = error !== null && attempts < Number(job.max_attempts);
    const status = error === null ? 'COMPLETED' : retry ? 'PENDING' : 'DEAD_LETTER';
    const schedule = recurring[job.job_type as keyof typeof recurring];
    const reschedule = !retry && schedule && schedule.key === job.dedupe_key;
    const backoff = retry ? Math.min(300, 2 ** attempts * 5) : 0;
    return this.db.withTransaction(async conn => {
      const [result] = await conn.execute<ResultSetHeader>(
        `UPDATE background_jobs
         SET status = ?, last_error = ?, locked_by = NULL, locked_at = NULL,
             completed_at = IF(? = 'COMPLETED', NOW(3), NULL),
             run_at = IF(? > 0, DATE_ADD(NOW(3), INTERVAL ? SECOND), run_at),
             dedupe_key = IF(?, NULL, dedupe_key)
         WHERE id = ? AND status = 'PROCESSING' AND locked_by = ? AND attempts = ?`,
        [status, error, status, backoff, backoff, Boolean(reschedule), job.id, this.workerId, attempts],
      );
      if (!result.affectedRows) return false;
      if (reschedule) {
        await insertId('background_jobs', rowId => conn.execute(
          `INSERT INTO background_jobs (id, job_type, dedupe_key, payload_json, run_at)
           VALUES (?, ?, ?, '{}', DATE_ADD(NOW(3), INTERVAL ? SECOND))`,
          [rowId, job.job_type, schedule.key, schedule.seconds],
        ));
      }
      return true;
    });
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /**
   * Executes one deterministic polling pass using SKIP LOCKED + stale lease recovery.
   */
  async runOnce(batchSize = 20): Promise<number> {
    if (this.isTicking) return 0;
    this.isTicking = true;
    let processedCount = 0;

    try {
      await this.db.execute(
        `UPDATE background_jobs
         SET status = 'PENDING', locked_by = NULL, locked_at = NULL
         WHERE status = 'PROCESSING'
           AND locked_at < DATE_SUB(NOW(3), INTERVAL ? SECOND)`,
        [this.config.JOB_LEASE_TIMEOUT_SECONDS],
      );

      // Reap expired listings cleanly
      await this.db.execute(
        `UPDATE food_listings
         SET status = 'EXPIRED'
         WHERE status IN ('ACTIVE', 'SOLD_OUT') AND (pickup_end <= NOW(3) OR best_before <= NOW(3))`,
      );

      // Daily reset of 24h expired-hold counts (atomic across workers via last_hold_reset_at)
      const resetClaim = await this.db.execute(
        `UPDATE platform_settings
         SET last_hold_reset_at = NOW(3)
         WHERE id = 'default'
           AND last_hold_reset_at <= DATE_SUB(NOW(3), INTERVAL 24 HOUR)`,
      );
      if (resetClaim.affectedRows > 0) {
        await this.db.execute(
          `UPDATE users
           SET expired_holds_24h_count = 0
           WHERE expired_holds_24h_count > 0
             AND (reservation_blocked_until IS NULL OR reservation_blocked_until <= NOW(3))`,
        );
      }

      const claimedJobs = await this.db.withTransaction(async (conn) => {
        const [rows] = await conn.query<RowDataPacket[]>(
          `SELECT id, job_type, dedupe_key, payload_json, attempts, max_attempts
           FROM background_jobs
           WHERE status = 'PENDING' AND run_at <= NOW(3)
           ORDER BY run_at ASC
           LIMIT ?
           FOR UPDATE SKIP LOCKED`,
          [batchSize],
        );
        if (rows.length === 0) return [];

        const ids = rows.map((r) => String(r.id));
        const placeholders = ids.map(() => '?').join(',');
        await conn.execute(
          `UPDATE background_jobs
           SET status = 'PROCESSING',
               locked_by = ?,
               locked_at = NOW(3),
               attempts = attempts + 1
           WHERE id IN (${placeholders})`,
          [this.workerId, ...ids],
        );
        return rows;
      });

      for (const job of claimedJobs) {
        const jobType = String(job.job_type);
        // A slow earlier job may have let another worker reclaim this batch entry.
        const lease = await this.db.execute(
          `UPDATE background_jobs SET locked_at = NOW(3)
           WHERE id = ? AND status = 'PROCESSING' AND locked_by = ? AND attempts = ?`,
          [job.id, this.workerId, Number(job.attempts) + 1],
        );
        if (!lease.affectedRows) continue;
        let error: string | null = null;
        try {
          const payload = typeof job.payload_json === 'string'
            ? JSON.parse(job.payload_json)
            : job.payload_json;
          await this.executeJob(jobType, payload);
        } catch (err) {
          error = (err instanceof Error ? err.message : String(err)).slice(0, 1000);
        }

        if (!await this.finish(job, error)) continue;
        if (error === null) {
          this.obs.inc('dezzlr_jobs_completed_total', { jobType });
          processedCount++;
        } else {
          this.obs.inc('dezzlr_jobs_failed_total', {
            jobType,
            dead: String(Number(job.attempts) + 1 >= Number(job.max_attempts)),
          });
        }
      }

      return processedCount;
    } finally {
      this.isTicking = false;
    }
  }

  async executeJob(
    jobType: string,
    payload: Record<string, any>,
  ): Promise<void> {
    if (jobType === 'EXPIRE_RESERVATION') {
      if (!payload.orderId) throw new Error('EXPIRE_RESERVATION missing orderId');
      await this.reservations.expireOrderIfPastDeadline(String(payload.orderId));
      return;
    }
    if (jobType === 'AUTO_REFUND') {
      if (!payload.refundId && !payload.duplicateRefundId) throw new Error('AUTO_REFUND missing refundId');
      const result = payload.duplicateRefundId
        ? await this.refunds.processDuplicateRefund(String(payload.duplicateRefundId))
        : await this.refunds.processRefund(String(payload.refundId));
      if (result.status === 'PENDING') throw new Error('Gateway refund still pending');
      return;
    }
    if (jobType === 'CHECK_PUSH_RECEIPTS') {
      await this.notifications.checkPushReceipts(payload);
      return;
    }
    if (jobType === 'NOTIFY_USER') {
      if (!payload.userId || !payload.title || !payload.body) {
        throw new Error('NOTIFY_USER payload incomplete');
      }
      if (payload.type === 'PICKUP_REMINDER') {
        const [active] = await this.db.query<RowDataPacket[]>(
          `SELECT id FROM orders WHERE id = ? AND customer_id = ?
           AND status = 'CONFIRMED' AND pickup_slot_end > NOW(3)`,
          [payload.metadata?.orderId ?? null, payload.userId],
        );
        if (!active) return;
      }
      await this.notifications.deliverNotificationJob({
        userId: String(payload.userId),
        type: String(payload.type ?? 'GENERAL'),
        title: String(payload.title),
        body: String(payload.body),
        metadata: payload.metadata ?? {},
        notificationId: payload.notificationId
          ? String(payload.notificationId)
          : undefined,
      });
      return;
    }
    if (jobType === 'RECONCILE_PAYMENT') {
      if (!payload.orderId) throw new Error('RECONCILE_PAYMENT missing orderId');
      await this.payments.reconcileOrderPayment(String(payload.orderId));
      return;
    }
    if (jobType === 'RECONCILE_GATEWAY') {
      await this.payments.reconcileStaleGatewayAttempts(50);
      return;
    }
    if (jobType === 'PICKUP_REMINDER') {
      if (!payload.orderId || !payload.userId) {
        throw new Error('PICKUP_REMINDER payload incomplete');
      }
      // Serialize the inbox write with collection and competing deliveries.
      await this.db.withTransaction(async conn => {
        const [rows] = await conn.query<RowDataPacket[]>(
          `SELECT customer_id, order_number, pickup_code FROM orders
           WHERE id = ? AND status = 'CONFIRMED' AND pickup_slot_end > NOW(3) FOR UPDATE`,
          [payload.orderId],
        );
        const order = rows[0];
        if (!order || order.customer_id !== payload.userId) return null;
        const [sent] = await conn.query<RowDataPacket[]>(
          `SELECT id FROM notifications WHERE user_id = ? AND type = 'PICKUP_REMINDER'
           AND metadata_json->>'$.orderId' = ? LIMIT 1`, [order.customer_id, payload.orderId],
        );
        if (sent.length) return null;
        const message = {
          userId: String(order.customer_id),
          type: 'PICKUP_REMINDER',
          title: `Pickup reminder: ${order.order_number}`,
          body: `Your pickup window ends soon! Show QR/code ${order.pickup_code} at the store counter.`,
          metadata: { orderId: String(payload.orderId), pickupCode: order.pickup_code },
        };
        const notificationId = await this.notifications.create(message, conn);
        await this.notifications.enqueueNotifyUserJob({
          ...message, notificationId, dedupeKey: `notify:pickup:${payload.orderId}`,
        }, conn);
      });
      return;
    }
    if (jobType === 'DETECT_NO_SHOWS') {
      await this.noShows.detectAndMarkNoShows(50);
      return;
    }
    if (jobType === 'PAYOUT_ELIGIBILITY') {
      await this.payouts.processPayoutEligibilityPass();
      return;
    }

    throw new Error(`Unsupported job type: ${jobType}`);
  }
}
