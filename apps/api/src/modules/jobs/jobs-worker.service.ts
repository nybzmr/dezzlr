import crypto from 'node:crypto';
import {
  Inject,
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { RowDataPacket } from 'mysql2/promise';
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

@Injectable()
export class JobsWorkerService implements OnModuleInit, OnModuleDestroy {
  private readonly workerId = `worker-${process.pid}-${crypto.randomBytes(3).toString('hex')}`;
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
    await this.ensureReconcileGatewayJobScheduled().catch((err) => {
      this.obs.log('error', 'reconcile_gateway_seed_error', {
        workerId: this.workerId,
        error: err instanceof Error ? err.message : String(err),
      });
    });
    await this.ensureDetectNoShowsJobScheduled().catch((err) => {
      this.obs.log('error', 'detect_no_shows_seed_error', {
        workerId: this.workerId,
        error: err instanceof Error ? err.message : String(err),
      });
    });
    await this.ensurePayoutEligibilityJobScheduled().catch((err) => {
      this.obs.log('error', 'payout_eligibility_seed_error', {
        workerId: this.workerId,
        error: err instanceof Error ? err.message : String(err),
      });
    });
    this.timer = setInterval(() => {
      this.runOnce().catch((err) => {
        this.obs.log('error', 'job_worker_tick_error', {
          workerId: this.workerId,
          error: err instanceof Error ? err.message : String(err),
        });
      });
    }, this.config.JOB_POLL_INTERVAL_MS);
    this.timer.unref();
  }

  async ensureReconcileGatewayJobScheduled(): Promise<void> {
    const existing = await this.db.query<RowDataPacket[]>(
      `SELECT id FROM background_jobs
       WHERE job_type = 'RECONCILE_GATEWAY'
         AND status IN ('PENDING', 'PROCESSING')
       LIMIT 1`,
    );
    if (existing.length > 0) {
      return;
    }
    await this.db.execute(
      `UPDATE background_jobs
       SET dedupe_key = NULL
       WHERE dedupe_key = 'reconcile-gateway'
         AND status NOT IN ('PENDING', 'PROCESSING')`,
    );
    await this.db.execute(
      `INSERT IGNORE INTO background_jobs (id, job_type, dedupe_key, payload_json, status, run_at)
       VALUES (?, 'RECONCILE_GATEWAY', 'reconcile-gateway', '{}', 'PENDING', NOW(3))`,
      [crypto.randomUUID()],
    );
  }

  async ensureDetectNoShowsJobScheduled(): Promise<void> {
    const existing = await this.db.query<RowDataPacket[]>(
      `SELECT id FROM background_jobs
       WHERE job_type = 'DETECT_NO_SHOWS'
         AND status IN ('PENDING', 'PROCESSING')
       LIMIT 1`,
    );
    if (existing.length > 0) {
      return;
    }
    await this.db.execute(
      `UPDATE background_jobs
       SET dedupe_key = NULL
       WHERE dedupe_key = ?
         AND status NOT IN ('PENDING', 'PROCESSING')`,
      [DETECT_NO_SHOWS_DEDUPE_KEY],
    );
    await this.db.execute(
      `INSERT IGNORE INTO background_jobs (id, job_type, dedupe_key, payload_json, status, run_at)
       VALUES (?, 'DETECT_NO_SHOWS', ?, '{}', 'PENDING', NOW(3))`,
      [crypto.randomUUID(), DETECT_NO_SHOWS_DEDUPE_KEY],
    );
  }

  async ensurePayoutEligibilityJobScheduled(): Promise<void> {
    const existing = await this.db.query<RowDataPacket[]>(
      `SELECT id FROM background_jobs
       WHERE job_type = 'PAYOUT_ELIGIBILITY'
         AND status IN ('PENDING', 'PROCESSING')
       LIMIT 1`,
    );
    if (existing.length > 0) {
      return;
    }
    await this.db.execute(
      `UPDATE background_jobs
       SET dedupe_key = NULL
       WHERE dedupe_key = ?
         AND status NOT IN ('PENDING', 'PROCESSING')`,
      [PAYOUT_ELIGIBILITY_DEDUPE_KEY],
    );
    await this.db.execute(
      `INSERT IGNORE INTO background_jobs (id, job_type, dedupe_key, payload_json, status, run_at)
       VALUES (?, 'PAYOUT_ELIGIBILITY', ?, '{}', 'PENDING', NOW(3))`,
      [crypto.randomUUID(), PAYOUT_ELIGIBILITY_DEDUPE_KEY],
    );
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
          `SELECT id, job_type, payload_json, attempts, max_attempts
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
        const jobId = String(job.id);
        const attempts = Number(job.attempts) + 1;
        const maxAttempts = Number(job.max_attempts);
        const payload =
          typeof job.payload_json === 'string'
            ? JSON.parse(job.payload_json)
            : job.payload_json;

        try {
          await this.executeJob(String(job.job_type), payload);
          await this.db.execute(
            `UPDATE background_jobs
             SET status = 'COMPLETED', completed_at = NOW(3), locked_by = NULL, last_error = NULL
             WHERE id = ?`,
            [jobId],
          );
          this.obs.inc('dezzlr_jobs_completed_total', {
            jobType: String(job.job_type),
          });
          processedCount++;
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          const dead = attempts >= maxAttempts;
          const backoffSeconds = Math.min(300, Math.pow(2, attempts) * 5);
          await this.db.execute(
            `UPDATE background_jobs
             SET status = ?,
                 last_error = ?,
                 locked_by = NULL,
                 locked_at = NULL,
                 run_at = DATE_ADD(NOW(3), INTERVAL ? SECOND)
             WHERE id = ?`,
            [
              dead ? 'DEAD_LETTER' : 'PENDING',
              message.slice(0, 1000),
              backoffSeconds,
              jobId,
            ],
          );
          this.obs.inc('dezzlr_jobs_failed_total', {
            jobType: String(job.job_type),
            dead: String(dead),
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
      if (!payload.refundId) throw new Error('AUTO_REFUND missing refundId');
      await this.refunds.processRefund(String(payload.refundId));
      return;
    }
    if (jobType === 'NOTIFY_USER') {
      if (!payload.userId || !payload.title || !payload.body) {
        throw new Error('NOTIFY_USER payload incomplete');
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
      await this.db.execute(
        `UPDATE background_jobs
         SET dedupe_key = NULL
         WHERE dedupe_key = 'reconcile-gateway'`,
      );
      await this.db.execute(
        `INSERT IGNORE INTO background_jobs (id, job_type, dedupe_key, payload_json, status, run_at)
         VALUES (?, 'RECONCILE_GATEWAY', 'reconcile-gateway', '{}', 'PENDING', DATE_ADD(NOW(3), INTERVAL 5 MINUTE))`,
        [crypto.randomUUID()],
      );
      return;
    }
    if (jobType === 'PICKUP_REMINDER') {
      if (!payload.orderId || !payload.userId) {
        throw new Error('PICKUP_REMINDER payload incomplete');
      }
      const rows = await this.db.query<RowDataPacket[]>(
        'SELECT status, order_number, pickup_code FROM orders WHERE id = ? LIMIT 1',
        [String(payload.orderId)],
      );
      const order = rows[0];
      if (!order || order.status !== 'CONFIRMED') {
        return; // Order already collected, cancelled, or expired; reminder no longer needed
      }
      await this.notifications.deliverNotificationJob({
        userId: String(payload.userId),
        type: 'PICKUP_REMINDER',
        title: `Pickup reminder: ${order.order_number}`,
        body: `Your pickup window ends soon! Show QR/code ${order.pickup_code} at the store counter.`,
        metadata: { orderId: String(payload.orderId), pickupCode: order.pickup_code },
      });
      return;
    }
    if (jobType === 'DETECT_NO_SHOWS') {
      await this.noShows.detectAndMarkNoShows(50);
      await this.db.execute(
        `UPDATE background_jobs
         SET dedupe_key = NULL
         WHERE dedupe_key = ?`,
        [DETECT_NO_SHOWS_DEDUPE_KEY],
      );
      await this.db.execute(
        `INSERT IGNORE INTO background_jobs (id, job_type, dedupe_key, payload_json, status, run_at)
         VALUES (?, 'DETECT_NO_SHOWS', ?, '{}', 'PENDING', DATE_ADD(NOW(3), INTERVAL 60 SECOND))`,
        [crypto.randomUUID(), DETECT_NO_SHOWS_DEDUPE_KEY],
      );
      return;
    }
    if (jobType === 'SELLER_DECISION_REMINDER') {
      if (!payload.orderId) {
        throw new Error('SELLER_DECISION_REMINDER missing orderId');
      }
      await this.noShows.processDecisionReminder(String(payload.orderId));
      return;
    }
    if (jobType === 'SELLER_DECISION_TIMEOUT') {
      if (!payload.orderId) {
        throw new Error('SELLER_DECISION_TIMEOUT missing orderId');
      }
      await this.noShows.processDecisionTimeout(String(payload.orderId));
      return;
    }
    if (jobType === 'PAYOUT_ELIGIBILITY') {
      await this.payouts.processPayoutEligibilityPass();
      await this.db.execute(
        `UPDATE background_jobs
         SET dedupe_key = NULL
         WHERE dedupe_key = ?`,
        [PAYOUT_ELIGIBILITY_DEDUPE_KEY],
      );
      await this.db.execute(
        `INSERT IGNORE INTO background_jobs (id, job_type, dedupe_key, payload_json, status, run_at)
         VALUES (?, 'PAYOUT_ELIGIBILITY', ?, '{}', 'PENDING', DATE_ADD(NOW(3), INTERVAL 10 MINUTE))`,
        [crypto.randomUUID(), PAYOUT_ELIGIBILITY_DEDUPE_KEY],
      );
      return;
    }

    throw new Error(`Unsupported job type: ${jobType}`);
  }
}
