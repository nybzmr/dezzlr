import { checkPayoutLedger } from './payout-ledger';
import crypto from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import {
  CreatePayoutBatchInput,
  formatMaskedPayoutDestination,
  MarkPayoutBatchPaidInput,
  UpsertPayoutAccountInput,
} from '@dezzlr/shared';
import { decryptField, encryptField } from '../../common/crypto';
import { Errors } from '../../common/errors';
import { AppConfig } from '../../config/env';
import { APP_CONFIG, DatabaseService, SqlExecutor } from '../../database/database.service';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.types';
import { MerchantsService } from '../merchants/merchants.service';

export interface CreatePayableInput {
  orderId: string;
  merchantId: string;
  amountPaise: number;
  refundedPaise: number;
  disputeStatus?: string;
  payoutHoldHours: number;
  now?: Date;
}

function parseIstDateBoundary(dateStr: string | undefined, endOfDay: boolean): Date | null {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr.trim())) return null;
  const parsed = new Date(
    `${dateStr.trim()}${endOfDay ? 'T23:59:59.999+05:30' : 'T00:00:00.000+05:30'}`,
  );
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function formatPaiseToRupeesString(paise: number): string {
  const sign = paise < 0 ? '-' : '';
  const abs = Math.abs(paise);
  const whole = Math.trunc(abs / 100);
  const rem = String(abs % 100).padStart(2, '0');
  return `${sign}${whole}.${rem}`;
}

function csvCell(value: string, sanitizeFormula = false): string {
  let text = value;
  if (sanitizeFormula && /^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  if (/[",\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function parseDateParam(raw: string | undefined, isEndBoundary: boolean): Date | null {
  if (!raw || raw.trim().length === 0) return null;
  const trimmed = raw.trim();
  let parsed: Date;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    parsed = new Date(
      isEndBoundary ? `${trimmed}T23:59:59.999Z` : `${trimmed}T00:00:00.000Z`,
    );
  } else {
    parsed = new Date(trimmed);
  }
  if (Number.isNaN(parsed.getTime())) {
    throw Errors.badRequest('INVALID_DATE_RANGE', `Invalid date parameter: ${raw}`);
  }
  return parsed;
}

function maskPayoutAccount(row: RowDataPacket) {
  return {
    id: String(row.id),
    merchantId: String(row.merchant_id),
    accountHolderName: String(row.account_holder_name),
    method: row.upi_vpa ? ('UPI' as const) : ('BANK' as const),
    upiVpa: row.upi_vpa ? String(row.upi_vpa) : null,
    bankIfsc: row.bank_ifsc ? String(row.bank_ifsc) : null,
    bankAccountLast4: row.bank_account_last4 ? String(row.bank_account_last4) : null,
    verified: Boolean(row.verified_at),
    verifiedAt: row.verified_at ? new Date(row.verified_at).toISOString() : null,
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

@Injectable()
export class PayoutsService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(MerchantsService) private readonly merchants: MerchantsService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  /**
   * Inserts a PENDING_HOLD (or HELD_DISPUTE if dispute OPEN) merchant payable row inside an active order TX.
   * Never creates a payable if any amount has been refunded; enforces UNIQUE(order_id).
   */
  async createPayableInTx(
    conn: SqlExecutor,
    input: CreatePayableInput,
  ): Promise<{ payableId: string; status: string; amountPaise: number; eligibleAt: Date } | null> {
    if (input.refundedPaise > 0 || !Number.isInteger(input.amountPaise) || input.amountPaise <= 0) {
      return null;
    }

    const [orderRows] = await conn.query<RowDataPacket[]>(
      'SELECT refunded_paise, food_subtotal_paise, subtotal_paise, dispute_status FROM orders WHERE id = ? LIMIT 1',
      [input.orderId],
    );
    const order = orderRows[0];
    if (!order || Number(order.refunded_paise ?? 0) > 0) {
      return null;
    }

    const canonicalFoodPaise = Number(order.food_subtotal_paise || order.subtotal_paise);
    if (!Number.isInteger(canonicalFoodPaise) || canonicalFoodPaise <= 0) {
      return null;
    }

    const now = input.now ?? new Date();
    const eligibleAt = new Date(now.getTime() + input.payoutHoldHours * 3600_000);
    const disputeStatus = String(order.dispute_status ?? input.disputeStatus ?? 'NONE');
    const initialStatus =
      disputeStatus === 'OPEN'
        ? 'HELD_DISPUTE'
        : input.payoutHoldHours <= 0
          ? 'ELIGIBLE'
          : 'PENDING_HOLD';
    const payableId = crypto.randomUUID();

    await conn.execute(
      `INSERT INTO merchant_payables
        (id, order_id, kind, merchant_id, amount_paise, status, eligible_at)
       VALUES (?, ?, 'PAYABLE', ?, ?, ?, ?)`,
      [payableId, input.orderId, input.merchantId, canonicalFoodPaise, initialStatus, eligibleAt],
    );

    return {
      payableId,
      status: initialStatus,
      amountPaise: canonicalFoodPaise,
      eligibleAt,
    };
  }

  private async promoteElapsedPayablesInTx(conn: SqlExecutor): Promise<number> {
    const [eligRes] = await conn.execute<ResultSetHeader>(
      `UPDATE merchant_payables mp
       JOIN orders o ON o.id = mp.order_id
       SET mp.status = 'ELIGIBLE'
       WHERE mp.kind = 'PAYABLE'
         AND mp.status = 'PENDING_HOLD'
         AND mp.eligible_at <= NOW(3)
         AND o.dispute_status != 'OPEN'
         AND o.refunded_paise = 0`,
    );
    return eligRes.affectedRows;
  }

  private async ensureElapsedPayablesPromoted(): Promise<void> {
    const rows = await this.db.query<RowDataPacket[]>(
      `SELECT mp.id
       FROM merchant_payables mp
       JOIN orders o ON o.id = mp.order_id
       WHERE mp.kind = 'PAYABLE'
         AND mp.status = 'PENDING_HOLD'
         AND mp.eligible_at <= NOW(3)
         AND o.dispute_status != 'OPEN'
         AND o.refunded_paise = 0
       LIMIT 1`,
    );
    if (rows.length > 0) {
      await this.processPayoutEligibilityPass();
    }
  }

  /**
   * Self-rescheduling background pass: moves disputed rows to HELD_DISPUTE and
   * promotes PENDING_HOLD rows past eligible_at (without open dispute or refund) to ELIGIBLE.
   */
  async processPayoutEligibilityPass(): Promise<{
    heldForDispute: number;
    voidedRefunded: number;
    movedEligible: number;
  }> {
    return this.db.withTransaction(async (conn) => {
      const [heldRes] = await conn.execute<ResultSetHeader>(
        `UPDATE merchant_payables mp
         JOIN orders o ON o.id = mp.order_id
         SET mp.status = 'HELD_DISPUTE'
         WHERE mp.kind = 'PAYABLE'
           AND mp.status IN ('PENDING_HOLD', 'ELIGIBLE')
           AND o.dispute_status = 'OPEN'`,
      );

      const [voidRes] = await conn.execute<ResultSetHeader>(
        `UPDATE merchant_payables mp
         JOIN orders o ON o.id = mp.order_id
         SET mp.status = 'VOID'
         WHERE mp.kind = 'PAYABLE'
           AND mp.amount_paise > 0
           AND mp.status IN ('PENDING_HOLD', 'ELIGIBLE', 'HELD_DISPUTE')
           AND o.refunded_paise > 0`,
      );

      const movedEligible = await this.promoteElapsedPayablesInTx(conn);

      return {
        heldForDispute: heldRes.affectedRows,
        voidedRefunded: voidRes.affectedRows,
        movedEligible,
      };
    });
  }

  /**
   * Freezes an unreleased merchant payable while a customer dispute is OPEN (for phase 7b).
   */
  async holdForDispute(orderId: string, conn?: PoolConnection): Promise<boolean> {
    if (conn) {
      const [res] = await conn.execute<ResultSetHeader>(
        `UPDATE merchant_payables
         SET status = 'HELD_DISPUTE'
         WHERE order_id = ?
           AND kind = 'PAYABLE'
           AND status IN ('PENDING_HOLD', 'ELIGIBLE')`,
        [orderId],
      );
      return res.affectedRows > 0;
    }

    return this.db.withTransaction(async (tx) => {
      await tx.query('SELECT id FROM orders WHERE id = ? FOR UPDATE', [orderId]);
      const [res] = await tx.execute<ResultSetHeader>(
        `UPDATE merchant_payables
         SET status = 'HELD_DISPUTE'
         WHERE order_id = ?
           AND kind = 'PAYABLE'
           AND status IN ('PENDING_HOLD', 'ELIGIBLE')`,
        [orderId],
      );
      return res.affectedRows > 0;
    });
  }

  /**
   * Transitions a HELD_DISPUTE payable on dispute resolution:
   * - RESOLVED_CUSTOMER -> VOID (customer receives refund)
   * - RESOLVED_MERCHANT -> ELIGIBLE if hold elapsed else PENDING_HOLD
   */
  async releaseAfterDispute(
    orderId: string,
    outcome: 'RESOLVED_CUSTOMER' | 'RESOLVED_MERCHANT',
    conn?: SqlExecutor,
  ): Promise<boolean> {
    const run = async (exec: SqlExecutor): Promise<boolean> => {
      if (outcome === 'RESOLVED_CUSTOMER') {
        const [res] = await exec.execute<ResultSetHeader>(
          `UPDATE merchant_payables
           SET status = 'VOID'
           WHERE order_id = ?
             AND kind = 'PAYABLE'
             AND status IN ('PENDING_HOLD', 'ELIGIBLE', 'HELD_DISPUTE')`,
          [orderId],
        );
        return res.affectedRows > 0;
      }

      const [res] = await exec.execute<ResultSetHeader>(
        `UPDATE merchant_payables
         SET status = CASE
           WHEN eligible_at <= NOW(3) THEN 'ELIGIBLE'
           ELSE 'PENDING_HOLD'
         END
         WHERE order_id = ?
           AND kind = 'PAYABLE'
           AND status = 'HELD_DISPUTE'`,
        [orderId],
      );
      return res.affectedRows > 0;
    };

    if (conn) {
      return run(conn);
    }

    return this.db.withTransaction(async (tx) => {
      await tx.query('SELECT id FROM orders WHERE id = ? FOR UPDATE', [orderId]);
      return run(tx);
    });
  }

  /**
   * If a refund is issued after the order's payable was already batched/paid, inserts a negative
   * ELIGIBLE adjustment row in merchant_payables so the next payout batch recovers the amount.
   */
  async createPostPayoutAdjustmentInTx(
    conn: SqlExecutor,
    orderId: string,
  ): Promise<{ created: boolean; amountPaise: number }> {
    const [payableRows] = await conn.query<RowDataPacket[]>(
      `SELECT id, merchant_id, amount_paise, status
       FROM merchant_payables
       WHERE order_id = ? AND kind = 'PAYABLE'
       LIMIT 1
       FOR UPDATE`,
      [orderId],
    );
    const payable = payableRows[0];
    if (!payable) {
      return { created: false, amountPaise: 0 };
    }
    const status = String(payable.status);
    if (status !== 'PAID' && status !== 'BATCHED') {
      return { created: false, amountPaise: 0 };
    }

    const [existingAdj] = await conn.query<RowDataPacket[]>(
      `SELECT id FROM merchant_payables
       WHERE order_id = ? AND kind = 'ADJUSTMENT'
       LIMIT 1
       FOR UPDATE`,
      [orderId],
    );
    if (existingAdj.length > 0) {
      return { created: false, amountPaise: 0 };
    }

    const negAmount = -Math.abs(Number(payable.amount_paise));
    if (negAmount === 0) {
      return { created: false, amountPaise: 0 };
    }

    await conn.execute(
      `INSERT INTO merchant_payables
        (id, order_id, kind, merchant_id, amount_paise, status, eligible_at)
       VALUES (?, ?, 'ADJUSTMENT', ?, ?, 'ELIGIBLE', NOW(3))`,
      [crypto.randomUUID(), orderId, String(payable.merchant_id), negAmount],
    );

    return { created: true, amountPaise: negAmount };
  }

  async getMerchantPayoutAccount(user: AuthUser) {
    const merchantId = await this.merchants.resolveMerchantIdForUser(user);
    const rows = await this.db.query<RowDataPacket[]>(
      `SELECT id, merchant_id, account_holder_name, upi_vpa, bank_ifsc, bank_account_last4,
              verified_at, verified_by_admin_id, updated_at
       FROM merchant_payout_accounts
       WHERE merchant_id = ?
       LIMIT 1`,
      [merchantId],
    );
    const row = rows[0];
    if (!row) {
      return {
        configured: false,
        verified: false,
        verifiedAt: null,
        account: null,
      };
    }
    return {
      configured: true,
      verified: Boolean(row.verified_at),
      verifiedAt: row.verified_at ? new Date(row.verified_at).toISOString() : null,
      account: maskPayoutAccount(row),
    };
  }

  async upsertMerchantPayoutAccount(
    user: AuthUser,
    input: UpsertPayoutAccountInput,
    meta?: { ip?: string; requestId?: string },
  ) {
    const merchantId = await this.merchants.resolveMerchantIdForUser(user);
    const isBank = Boolean(input.bankAccountNumber && input.bankIfsc);
    const newUpiVpa = isBank ? null : input.upiVpa!.trim();
    const newBankIfsc = isBank ? input.bankIfsc!.trim().toUpperCase() : null;
    const newLast4 = isBank ? input.bankAccountNumber!.trim().slice(-4) : null;
    const newBankEnc = isBank
      ? encryptField(input.bankAccountNumber!.trim(), this.config.PAYOUT_DATA_KEY)
      : null;

    return this.db.withTransaction(async (conn) => {
      const [existingRows] = await conn.query<RowDataPacket[]>(
        'SELECT * FROM merchant_payout_accounts WHERE merchant_id = ? FOR UPDATE',
        [merchantId],
      );
      const existing = existingRows[0];

      let destinationChanged = true;
      if (existing) {
        const sameHolder =
          String(existing.account_holder_name) === input.accountHolderName;
        const sameUpi = (existing.upi_vpa ? String(existing.upi_vpa) : null) === newUpiVpa;
        const sameIfsc = (existing.bank_ifsc ? String(existing.bank_ifsc) : null) === newBankIfsc;
        let sameBankNumber = !isBank && !existing.bank_account_enc;
        if (isBank && existing.bank_account_enc) {
          try {
            const prevPlain = decryptField(
              Buffer.from(existing.bank_account_enc),
              this.config.PAYOUT_DATA_KEY,
            );
            sameBankNumber = prevPlain === input.bankAccountNumber!.trim();
          } catch {
            sameBankNumber = false;
          }
        }
        destinationChanged = !(sameHolder && sameUpi && sameIfsc && sameBankNumber);
      }

      const accountId = existing ? String(existing.id) : crypto.randomUUID();
      const verifiedAt =
        !destinationChanged && existing?.verified_at ? existing.verified_at : null;
      const verifiedByAdminId =
        !destinationChanged && existing?.verified_by_admin_id
          ? existing.verified_by_admin_id
          : null;

      if (existing) {
        await conn.execute(
          `UPDATE merchant_payout_accounts
           SET account_holder_name = ?,
               upi_vpa = ?,
               bank_account_enc = ?,
               bank_ifsc = ?,
               bank_account_last4 = ?,
               verified_at = ?,
               verified_by_admin_id = ?
           WHERE id = ?`,
          [
            input.accountHolderName,
            newUpiVpa,
            newBankEnc,
            newBankIfsc,
            newLast4,
            verifiedAt,
            verifiedByAdminId,
            accountId,
          ],
        );
      } else {
        await conn.execute(
          `INSERT INTO merchant_payout_accounts
            (id, merchant_id, account_holder_name, upi_vpa, bank_account_enc, bank_ifsc, bank_account_last4, verified_at, verified_by_admin_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL)`,
          [
            accountId,
            merchantId,
            input.accountHolderName,
            newUpiVpa,
            newBankEnc,
            newBankIfsc,
            newLast4,
          ],
        );
      }

      await this.audit.record(
        {
          actorUserId: user.id,
          actorRole: user.role,
          action: existing
            ? 'MERCHANT_PAYOUT_ACCOUNT_UPDATED'
            : 'MERCHANT_PAYOUT_ACCOUNT_CREATED',
          entityType: 'merchant_payout_account',
          entityId: accountId,
          before: existing
            ? {
                accountHolderName: String(existing.account_holder_name),
                method: existing.upi_vpa ? 'UPI' : 'BANK',
                upiVpa: existing.upi_vpa ?? null,
                bankIfsc: existing.bank_ifsc ?? null,
                bankAccountLast4: existing.bank_account_last4 ?? null,
                verifiedAt: existing.verified_at ?? null,
              }
            : null,
          after: {
            accountHolderName: input.accountHolderName,
            method: isBank ? 'BANK' : 'UPI',
            upiVpa: newUpiVpa,
            bankIfsc: newBankIfsc,
            bankAccountLast4: newLast4,
            verificationReset: destinationChanged,
          },
          ipAddress: meta?.ip,
          requestId: meta?.requestId,
        },
        conn,
      );

      const [updatedRows] = await conn.query<RowDataPacket[]>(
        `SELECT id, merchant_id, account_holder_name, upi_vpa, bank_ifsc, bank_account_last4,
                verified_at, verified_by_admin_id, updated_at
         FROM merchant_payout_accounts
         WHERE id = ? LIMIT 1`,
        [accountId],
      );
      const updated = updatedRows[0]!;
      return {
        configured: true,
        verified: Boolean(updated.verified_at),
        verifiedAt: updated.verified_at ? new Date(updated.verified_at).toISOString() : null,
        account: maskPayoutAccount(updated),
      };
    });
  }

  async getMerchantPayouts(
    user: AuthUser,
    filters?: {
      status?: string;
      q?: string;
      fromDate?: string;
      toDate?: string;
    },
  ) {
    const merchantId = await this.merchants.resolveMerchantIdForUser(user);
    await this.ensureElapsedPayablesPromoted();

    const lineWhere: string[] = ['mp.merchant_id = ?'];
    const lineParams: unknown[] = [merchantId];

    if (filters?.status) {
      const requested = filters.status
        .split(',')
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean);
      if (requested.length > 0) {
        const placeholders = requested.map(() => '?').join(',');
        lineWhere.push(`mp.status IN (${placeholders})`);
        lineParams.push(...requested);
      }
    }
    if (filters?.q && filters.q.trim()) {
      const like = `%${filters.q.trim()}%`;
      lineWhere.push('(o.order_number LIKE ? OR COALESCE(pbi.utr, \'\') LIKE ? OR mp.id LIKE ?)');
      lineParams.push(like, like, like);
    }
    const fromBoundary = parseIstDateBoundary(filters?.fromDate, false);
    if (fromBoundary) {
      lineWhere.push('mp.created_at >= ?');
      lineParams.push(fromBoundary);
    }
    const toBoundary = parseIstDateBoundary(filters?.toDate, true);
    if (toBoundary) {
      lineWhere.push('mp.created_at <= ?');
      lineParams.push(toBoundary);
    }

    const [sumRows, lineRows, accountRows] = await Promise.all([
      this.db.query<RowDataPacket[]>(
        `SELECT status, COALESCE(SUM(amount_paise), 0) AS total_paise
         FROM merchant_payables
         WHERE merchant_id = ?
         GROUP BY status`,
        [merchantId],
      ),
      this.db.query<RowDataPacket[]>(
        `SELECT mp.id, mp.order_id, mp.kind, mp.amount_paise, mp.status, mp.eligible_at, mp.batch_id, mp.created_at,
                o.order_number, o.status AS order_status, o.settlement_outcome,
                pbi.utr, pbi.paid_at
         FROM merchant_payables mp
         JOIN orders o ON o.id = mp.order_id
         LEFT JOIN payout_batch_items pbi
           ON pbi.batch_id = mp.batch_id AND pbi.merchant_id = mp.merchant_id
         WHERE ${lineWhere.join(' AND ')}
         ORDER BY mp.created_at DESC
         LIMIT 200`,
        lineParams,
      ),
      this.db.query<RowDataPacket[]>(
        `SELECT verified_at, account_holder_name, upi_vpa, bank_ifsc, bank_account_last4,
                (SELECT payout_hold_hours FROM platform_settings LIMIT 1) AS hold_hours
         FROM merchant_payout_accounts
         WHERE merchant_id = ?
         LIMIT 1`,
        [merchantId],
      ),
    ]);

    const byStatus: Record<string, number> = {
      PENDING_HOLD: 0,
      ELIGIBLE: 0,
      HELD_DISPUTE: 0,
      BATCHED: 0,
      PAID: 0,
      VOID: 0,
    };
    for (const row of sumRows) {
      byStatus[String(row.status)] = Number(row.total_paise ?? 0);
    }

    const pendingHoldPaise = byStatus.PENDING_HOLD!;
    const eligiblePaise = byStatus.ELIGIBLE!;
    const heldDisputePaise = byStatus.HELD_DISPUTE!;
    const inFlightPaise = byStatus.BATCHED!;
    const paidPaise = byStatus.PAID!;
    const acct = accountRows[0];
    const payoutMethod = acct ? (acct.upi_vpa ? ('UPI' as const) : ('BANK' as const)) : null;

    return {
      merchantId,
      accountConfigured: accountRows.length > 0,
      accountVerified: Boolean(acct?.verified_at),
      accountVerifiedAt: acct?.verified_at ? new Date(acct.verified_at).toISOString() : null,
      accountHolderName: acct?.account_holder_name ? String(acct.account_holder_name) : null,
      payoutMethod,
      accountMaskedDestination: acct
        ? formatMaskedPayoutDestination({
            method: payoutMethod,
            upiVpa: acct.upi_vpa ? String(acct.upi_vpa) : null,
            bankIfsc: acct.bank_ifsc ? String(acct.bank_ifsc) : null,
            bankAccountLast4: acct.bank_account_last4 ? String(acct.bank_account_last4) : null,
          })
        : null,
      holdHours:
        acct?.hold_hours !== undefined && acct?.hold_hours !== null
          ? Number(acct.hold_hours)
          : 24,
      payoutScheduleMode: 'MANUAL_BATCH_TRANSFER',
      totals: {
        pendingHoldPaise,
        eligiblePaise,
        heldDisputePaise,
        inFlightPaise,
        paidPaise,
        pendingHold: pendingHoldPaise,
        eligible: eligiblePaise,
        inFlight: inFlightPaise,
        paid: paidPaise,
      },
      lines: lineRows.map((r) => ({
        payableId: String(r.id),
        orderId: String(r.order_id),
        kind: String(r.kind ?? 'PAYABLE'),
        orderNumber: String(r.order_number),
        orderStatus: String(r.order_status),
        settlementOutcome: r.settlement_outcome ? String(r.settlement_outcome) : null,
        amountPaise: Number(r.amount_paise),
        status: String(r.status),
        eligibleAt: new Date(r.eligible_at).toISOString(),
        batchId: r.batch_id ? String(r.batch_id) : null,
        utr: r.utr ? String(r.utr) : null,
        paidAt: r.paid_at ? new Date(r.paid_at).toISOString() : null,
        createdAt: new Date(r.created_at).toISOString(),
      })),
    };
  }

  async verifyMerchantPayoutAccountByAdmin(
    admin: AuthUser,
    merchantId: string,
    notes?: string,
    meta?: { ip?: string; requestId?: string },
  ) {
    return this.db.withTransaction(async (conn) => {
      const [rows] = await conn.query<RowDataPacket[]>(
        'SELECT * FROM merchant_payout_accounts WHERE merchant_id = ? FOR UPDATE',
        [merchantId],
      );
      const account = rows[0];
      if (!account) {
        throw Errors.notFound(
          'PAYOUT_ACCOUNT_NOT_FOUND',
          'Merchant has not configured a payout account yet',
        );
      }

      const now = new Date();
      await conn.execute(
        `UPDATE merchant_payout_accounts
         SET verified_at = ?, verified_by_admin_id = ?
         WHERE id = ?`,
        [now, admin.id, account.id],
      );

      await this.audit.record(
        {
          actorUserId: admin.id,
          actorRole: admin.role,
          action: 'ADMIN_PAYOUT_ACCOUNT_VERIFIED',
          entityType: 'merchant_payout_account',
          entityId: String(account.id),
          before: { verifiedAt: account.verified_at ?? null },
          after: {
            verifiedAt: now.toISOString(),
            merchantId,
            method: account.upi_vpa ? 'UPI' : 'BANK',
            bankAccountLast4: account.bank_account_last4 ?? null,
            notes: notes ?? null,
          },
          ipAddress: meta?.ip,
          requestId: meta?.requestId,
        },
        conn,
      );

      const [updatedRows] = await conn.query<RowDataPacket[]>(
        `SELECT id, merchant_id, account_holder_name, upi_vpa, bank_ifsc, bank_account_last4,
                verified_at, verified_by_admin_id, updated_at
         FROM merchant_payout_accounts WHERE id = ? LIMIT 1`,
        [account.id],
      );
      return {
        verified: true,
        account: maskPayoutAccount(updatedRows[0]!),
      };
    });
  }

  private async gatherEligiblePayableGroups(
    exec: SqlExecutor,
    forUpdate: boolean,
  ) {
    const lockClause = forUpdate ? ' FOR UPDATE' : '';
    const [lockedPayables] = await exec.query<RowDataPacket[]>(
      `SELECT mp.id, mp.order_id, mp.kind, mp.merchant_id, mp.amount_paise
       FROM merchant_payables mp
       WHERE mp.status = 'ELIGIBLE' AND mp.batch_id IS NULL
       ORDER BY mp.merchant_id ASC, mp.id ASC${lockClause}`,
    );

    if (lockedPayables.length === 0) {
      return {
        hasAnyEligibleRows: false,
        hasAnyBatchableRows: false,
        merchants: [] as Array<{
          merchantId: string;
          businessName: string;
          accountHolderName: string;
          payoutMethod: 'UPI' | 'BANK';
          destinationSnapshot: string;
          amountPaise: number;
          payableCount: number;
          adjustmentCount: number;
          payableIds: string[];
        }>,
        skipped: [] as Array<{
          merchantId: string;
          businessName: string;
          reason:
            | 'PAYOUT_ACCOUNT_MISSING'
            | 'PAYOUT_ACCOUNT_UNVERIFIED'
            | 'NON_POSITIVE_NET_BALANCE'
            | 'EXCLUDED_BY_ORDER_STATE';
          amountPaise: number;
          payableCount: number;
        }>,
        totalPaise: 0,
        payableCount: 0,
      };
    }

    const merchantIds = [...new Set(lockedPayables.map((p) => String(p.merchant_id)))];
    const mPlaceholders = merchantIds.map(() => '?').join(',');
    const [[accountRows], [merchantRows]] = await Promise.all([
      exec.query<RowDataPacket[]>(
        `SELECT merchant_id, account_holder_name, upi_vpa, bank_ifsc, bank_account_last4, verified_at
         FROM merchant_payout_accounts
         WHERE merchant_id IN (${mPlaceholders})`,
        merchantIds,
      ),
      exec.query<RowDataPacket[]>(
        `SELECT id, business_name FROM merchants WHERE id IN (${mPlaceholders})`,
        merchantIds,
      ),
    ]);

    const accountByMerchant = new Map<string, RowDataPacket>();
    for (const acc of accountRows) {
      accountByMerchant.set(String(acc.merchant_id), acc);
    }
    const businessNameByMerchant = new Map<string, string>();
    for (const m of merchantRows) {
      businessNameByMerchant.set(String(m.id), String(m.business_name));
    }

    const orderIds = [...new Set(lockedPayables.map((p) => String(p.order_id)))];
    const oPlaceholders = orderIds.map(() => '?').join(',');
    const [orderRows] = await exec.query<RowDataPacket[]>(
      `SELECT id, dispute_status, refunded_paise FROM orders WHERE id IN (${oPlaceholders})`,
      orderIds,
    );
    const orderMap = new Map<string, RowDataPacket>();
    for (const o of orderRows) {
      orderMap.set(String(o.id), o);
    }

    const groupedReady = new Map<
      string,
      {
        merchantId: string;
        businessName: string;
        accountHolderName: string;
        payoutMethod: 'UPI' | 'BANK';
        destinationSnapshot: string;
        amountPaise: number;
        payableCount: number;
        adjustmentCount: number;
        payableIds: string[];
      }
    >();
    const skippedMap = new Map<
      string,
      {
        merchantId: string;
        businessName: string;
        reason:
          | 'PAYOUT_ACCOUNT_MISSING'
          | 'PAYOUT_ACCOUNT_UNVERIFIED'
          | 'NON_POSITIVE_NET_BALANCE'
          | 'EXCLUDED_BY_ORDER_STATE';
        amountPaise: number;
        payableCount: number;
      }
    >();

    let hasAnyBatchableRows = false;
    for (const p of lockedPayables) {
      const mid = String(p.merchant_id);
      const businessName = businessNameByMerchant.get(mid) ?? mid;
      const amt = Number(p.amount_paise);
      const acc = accountByMerchant.get(mid);
      const order = orderMap.get(String(p.order_id));
      const isAdjustment = String(p.kind ?? 'PAYABLE') === 'ADJUSTMENT' || amt < 0;

      let skipReason:
        | 'PAYOUT_ACCOUNT_MISSING'
        | 'PAYOUT_ACCOUNT_UNVERIFIED'
        | 'EXCLUDED_BY_ORDER_STATE'
        | null = null;
      if (!acc) {
        skipReason = 'PAYOUT_ACCOUNT_MISSING';
      } else if (!acc.verified_at) {
        skipReason = 'PAYOUT_ACCOUNT_UNVERIFIED';
      } else if (
        !order ||
        String(order.dispute_status) === 'OPEN' ||
        (!isAdjustment && Number(order.refunded_paise ?? 0) > 0)
      ) {
        skipReason = 'EXCLUDED_BY_ORDER_STATE';
      }

      if (skipReason) {
        const key = `${mid}:${skipReason}`;
        const prev = skippedMap.get(key) ?? {
          merchantId: mid,
          businessName,
          reason: skipReason,
          amountPaise: 0,
          payableCount: 0,
        };
        prev.amountPaise += amt;
        prev.payableCount += 1;
        skippedMap.set(key, prev);
        continue;
      }

      hasAnyBatchableRows = true;
      const verifiedAcc = acc!;
      const payoutMethod: 'UPI' | 'BANK' = verifiedAcc.upi_vpa ? 'UPI' : 'BANK';
      const destinationSnapshot =
        payoutMethod === 'UPI'
          ? String(verifiedAcc.upi_vpa)
          : `${String(verifiedAcc.bank_ifsc)} / ****${String(verifiedAcc.bank_account_last4)}`;

      const bucket = groupedReady.get(mid) ?? {
        merchantId: mid,
        businessName,
        accountHolderName: String(verifiedAcc.account_holder_name),
        payoutMethod,
        destinationSnapshot,
        amountPaise: 0,
        payableCount: 0,
        adjustmentCount: 0,
        payableIds: [],
      };
      bucket.amountPaise += amt;
      bucket.payableCount += 1;
      if (isAdjustment) bucket.adjustmentCount += 1;
      bucket.payableIds.push(String(p.id));
      groupedReady.set(mid, bucket);
    }

    const merchants: Array<{
      merchantId: string;
      businessName: string;
      accountHolderName: string;
      payoutMethod: 'UPI' | 'BANK';
      destinationSnapshot: string;
      amountPaise: number;
      payableCount: number;
      adjustmentCount: number;
      payableIds: string[];
    }> = [];
    let totalPaise = 0;
    let payableCount = 0;

    for (const bucket of groupedReady.values()) {
      if (bucket.amountPaise > 0) {
        merchants.push(bucket);
        totalPaise += bucket.amountPaise;
        payableCount += bucket.payableCount;
      } else {
        skippedMap.set(`${bucket.merchantId}:NON_POSITIVE_NET_BALANCE`, {
          merchantId: bucket.merchantId,
          businessName: bucket.businessName,
          reason: 'NON_POSITIVE_NET_BALANCE',
          amountPaise: bucket.amountPaise,
          payableCount: bucket.payableCount,
        });
      }
    }

    merchants.sort((a, b) => a.businessName.localeCompare(b.businessName));

    return {
      hasAnyEligibleRows: true,
      hasAnyBatchableRows,
      merchants,
      skipped: [...skippedMap.values()],
      totalPaise,
      payableCount,
    };
  }

  async previewEligiblePayouts() {
    await this.ensureElapsedPayablesPromoted();
    const conn = await this.db.getPool().getConnection();
    try {
      const grouped = await this.gatherEligiblePayableGroups(conn, false);
      return {
        totalPaise: grouped.totalPaise,
        merchantCount: grouped.merchants.length,
        payableCount: grouped.payableCount,
        merchants: grouped.merchants.map((m) => ({
          merchantId: m.merchantId,
          businessName: m.businessName,
          accountHolderName: m.accountHolderName,
          payoutMethod: m.payoutMethod,
          destinationSnapshot: m.destinationSnapshot,
          amountPaise: m.amountPaise,
          payableCount: m.payableCount,
          adjustmentCount: m.adjustmentCount,
        })),
        skipped: grouped.skipped,
      };
    } finally {
      conn.release();
    }
  }

  /**
   * Lists every individual merchant payable/adjustment line across all statuses,
   * including PENDING_HOLD with release date (eligibleAt), for Admin Payouts visibility.
   */
  async listAdminPayableLines(statusFilter?: string) {
    await this.ensureElapsedPayablesPromoted();
    const normalizedFilter = statusFilter ? statusFilter.trim().toUpperCase() : '';
    const allowedStatuses = new Set([
      'PENDING_HOLD',
      'ELIGIBLE',
      'HELD_DISPUTE',
      'BATCHED',
      'PAID',
      'VOID',
    ]);
    const hasFilter = normalizedFilter !== '' && normalizedFilter !== 'ALL' && allowedStatuses.has(normalizedFilter);
    const whereSql = hasFilter ? 'WHERE mp.status = ?' : '';
    const params = hasFilter ? [normalizedFilter] : [];

    const [sumRows, lineRows] = await Promise.all([
      this.db.query<RowDataPacket[]>(
        `SELECT status, COUNT(*) AS row_count, COALESCE(SUM(amount_paise), 0) AS total_paise
         FROM merchant_payables
         GROUP BY status`,
      ),
      this.db.query<RowDataPacket[]>(
        `SELECT mp.id, mp.order_id, mp.merchant_id, mp.kind, mp.amount_paise, mp.status,
                mp.eligible_at, mp.batch_id, mp.created_at,
                m.business_name,
                o.order_number, o.status AS order_status, o.settlement_outcome, o.dispute_status,
                mpa.id AS payout_account_id, mpa.account_holder_name, mpa.upi_vpa, mpa.bank_ifsc, mpa.bank_account_last4, mpa.verified_at AS account_verified_at,
                (SELECT payout_hold_hours FROM platform_settings LIMIT 1) AS hold_hours,
                pbi.utr, pbi.paid_at
         FROM merchant_payables mp
         JOIN merchants m ON m.id = mp.merchant_id
         JOIN orders o ON o.id = mp.order_id
         LEFT JOIN merchant_payout_accounts mpa ON mpa.merchant_id = mp.merchant_id
         LEFT JOIN payout_batch_items pbi
           ON pbi.batch_id = mp.batch_id AND pbi.merchant_id = mp.merchant_id
         ${whereSql}
         ORDER BY
           CASE mp.status
             WHEN 'ELIGIBLE' THEN 1
             WHEN 'PENDING_HOLD' THEN 2
             WHEN 'HELD_DISPUTE' THEN 3
             WHEN 'BATCHED' THEN 4
             WHEN 'PAID' THEN 5
             ELSE 6
           END,
           mp.eligible_at ASC,
           mp.created_at DESC
         LIMIT 300`,
        params,
      ),
    ]);

    const amountByStatus: Record<string, number> = {
      PENDING_HOLD: 0,
      ELIGIBLE: 0,
      HELD_DISPUTE: 0,
      BATCHED: 0,
      PAID: 0,
      VOID: 0,
    };
    const countsByStatus: Record<string, number> = {
      PENDING_HOLD: 0,
      ELIGIBLE: 0,
      HELD_DISPUTE: 0,
      BATCHED: 0,
      PAID: 0,
      VOID: 0,
    };
    let totalCount = 0;
    for (const r of sumRows) {
      const s = String(r.status);
      const c = Number(r.row_count ?? 0);
      amountByStatus[s] = Number(r.total_paise ?? 0);
      countsByStatus[s] = c;
      totalCount += c;
    }

    return {
      totals: {
        pendingHoldPaise: amountByStatus.PENDING_HOLD!,
        eligiblePaise: amountByStatus.ELIGIBLE!,
        heldDisputePaise: amountByStatus.HELD_DISPUTE!,
        batchedPaise: amountByStatus.BATCHED!,
        paidPaise: amountByStatus.PAID!,
        voidPaise: amountByStatus.VOID!,
        totalCount,
        countsByStatus,
      },
      lines: lineRows.map((r) => {
        const hasAccount = Boolean(
          r.payout_account_id || r.upi_vpa || r.bank_ifsc || r.bank_account_last4 || r.account_verified_at,
        );
        const payoutMethod = r.upi_vpa ? ('UPI' as const) : r.bank_ifsc || r.bank_account_last4 ? ('BANK' as const) : null;
        return {
          payableId: String(r.id),
          orderId: String(r.order_id),
          orderNumber: String(r.order_number),
          merchantId: String(r.merchant_id),
          merchantName: String(r.business_name),
          kind: String(r.kind ?? 'PAYABLE'),
          amountPaise: Number(r.amount_paise),
          status: String(r.status),
          holdHours:
            r.hold_hours !== undefined && r.hold_hours !== null ? Number(r.hold_hours) : 24,
          eligibleAt: new Date(r.eligible_at).toISOString(),
          orderStatus: String(r.order_status),
          settlementOutcome: r.settlement_outcome ? String(r.settlement_outcome) : null,
          disputeStatus: String(r.dispute_status ?? 'NONE'),
          accountConfigured: hasAccount,
          accountVerified: Boolean(r.account_verified_at),
          payoutMethod,
          destinationMasked: hasAccount
            ? formatMaskedPayoutDestination({
                method: payoutMethod,
                upiVpa: r.upi_vpa ? String(r.upi_vpa) : null,
                bankIfsc: r.bank_ifsc ? String(r.bank_ifsc) : null,
                bankAccountLast4: r.bank_account_last4 ? String(r.bank_account_last4) : null,
              })
            : 'Not configured',
          batchId: r.batch_id ? String(r.batch_id) : null,
          utr: r.utr ? String(r.utr) : null,
          paidAt: r.paid_at ? new Date(r.paid_at).toISOString() : null,
          createdAt: new Date(r.created_at).toISOString(),
        };
      }),
    };
  }

  async createPayoutBatch(
    admin: AuthUser,
    input: CreatePayoutBatchInput,
    meta?: { ip?: string; requestId?: string },
  ) {
    return this.db.withTransaction(async (conn) => {
      await this.promoteElapsedPayablesInTx(conn);
      const candidates = await this.gatherEligiblePayableGroups(conn, true);
      if (!candidates.hasAnyEligibleRows) {
        throw Errors.conflict(
          'NO_ELIGIBLE_PAYABLES',
          'No eligible payables are ready for payout batching',
        );
      }
      if (!candidates.hasAnyBatchableRows) {
        throw Errors.conflict(
          'NO_ELIGIBLE_PAYABLES',
          'No eligible payables belong to merchants with verified payout accounts and no open disputes',
        );
      }
      if (candidates.merchants.length === 0 || candidates.totalPaise <= 0) {
        throw Errors.conflict(
          'NO_ELIGIBLE_PAYABLES',
          'No merchants have a positive net eligible balance ready for payout batching',
        );
      }

      if (!Number.isSafeInteger(candidates.totalPaise) || candidates.totalPaise > 2_147_483_647) {
        throw Errors.conflict('PAYOUT_TOTAL_TOO_LARGE', 'Payout total exceeds the database amount limit');
      }
      const batchId = crypto.randomUUID();
      const merchantCount = candidates.merchants.length;
      const totalPaise = candidates.totalPaise;
      const batchedPayableIds = candidates.merchants.flatMap((g) => g.payableIds);

      await conn.execute(
        `INSERT INTO payout_batches
          (id, created_by_admin_id, status, total_paise, merchant_count, notes)
         VALUES (?, ?, 'DRAFT', ?, ?, ?)`,
        [batchId, admin.id, totalPaise, merchantCount, input.notes ?? null],
      );

      const createdItems: Array<{
        id: string;
        merchantId: string;
        amountPaise: number;
        payableCount: number;
        payoutMethod: 'UPI' | 'BANK';
        destinationSnapshot: string;
      }> = [];

      for (const group of candidates.merchants) {
        const itemId = crypto.randomUUID();
        await conn.execute(
          `INSERT INTO payout_batch_items
            (id, batch_id, merchant_id, amount_paise, payable_count, payout_method, destination_snapshot)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            itemId,
            batchId,
            group.merchantId,
            group.amountPaise,
            group.payableCount,
            group.payoutMethod,
            group.destinationSnapshot,
          ],
        );

        createdItems.push({
          id: itemId,
          merchantId: group.merchantId,
          amountPaise: group.amountPaise,
          payableCount: group.payableCount,
          payoutMethod: group.payoutMethod,
          destinationSnapshot: group.destinationSnapshot,
        });
      }

      const pPlaceholders = batchedPayableIds.map(() => '?').join(',');
      const [updRes] = await conn.execute<ResultSetHeader>(
        `UPDATE merchant_payables
         SET status = 'BATCHED',
             batch_id = ?
         WHERE id IN (${pPlaceholders})
           AND status = 'ELIGIBLE'
           AND batch_id IS NULL`,
        [batchId, ...batchedPayableIds],
      );
      if (updRes.affectedRows !== batchedPayableIds.length) {
        throw Errors.conflict(
          'CONCURRENT_BATCH_CONFLICT',
          'One or more payables were concurrently batched by another request',
        );
      }

      await this.audit.record(
        {
          actorUserId: admin.id,
          actorRole: admin.role,
          action: 'ADMIN_PAYOUT_BATCH_CREATED',
          entityType: 'payout_batch',
          entityId: batchId,
          after: {
            batchId,
            totalPaise,
            merchantCount,
            payableCount: batchedPayableIds.length,
            notes: input.notes ?? null,
          },
          ipAddress: meta?.ip,
          requestId: meta?.requestId,
        },
        conn,
      );

      return {
        id: batchId,
        status: 'DRAFT',
        totalPaise,
        merchantCount,
        payableCount: batchedPayableIds.length,
        notes: input.notes ?? null,
        items: createdItems,
      };
    });
  }

  async listPayoutBatches() {
    const rows = await this.db.query<RowDataPacket[]>(
      `SELECT pb.*, u.email AS created_by_email,
              (SELECT COUNT(*) FROM payout_batch_items pbi WHERE pbi.batch_id = pb.id) AS item_count,
              (SELECT COUNT(*) FROM payout_batch_items pbi WHERE pbi.batch_id = pb.id AND pbi.paid_at IS NOT NULL) AS paid_item_count
       FROM payout_batches pb
       JOIN users u ON u.id = pb.created_by_admin_id
       ORDER BY pb.created_at DESC
       LIMIT 100`,
    );

    return {
      batches: rows.map((r) => ({
        id: String(r.id),
        status: String(r.status),
        totalPaise: Number(r.total_paise),
        merchantCount: Number(r.merchant_count),
        itemCount: Number(r.item_count ?? 0),
        paidItemCount: Number(r.paid_item_count ?? 0),
        notes: r.notes ? String(r.notes) : null,
        createdByEmail: String(r.created_by_email),
        createdAt: new Date(r.created_at).toISOString(),
        paidAt: r.paid_at ? new Date(r.paid_at).toISOString() : null,
      })),
    };
  }

  async getPayoutBatch(batchId: string) {
    const batchRows = await this.db.query<RowDataPacket[]>(
      `SELECT pb.*, u.email AS created_by_email
       FROM payout_batches pb
       JOIN users u ON u.id = pb.created_by_admin_id
       WHERE pb.id = ? LIMIT 1`,
      [batchId],
    );
    const batch = batchRows[0];
    if (!batch) {
      throw Errors.notFound('PAYOUT_BATCH_NOT_FOUND', 'Payout batch not found');
    }

    const [items, payables] = await Promise.all([
      this.db.query<RowDataPacket[]>(
        `SELECT pbi.*, m.business_name, mpa.account_holder_name
         FROM payout_batch_items pbi
         JOIN merchants m ON m.id = pbi.merchant_id
         LEFT JOIN merchant_payout_accounts mpa ON mpa.merchant_id = pbi.merchant_id
         WHERE pbi.batch_id = ?
         ORDER BY m.business_name ASC`,
        [batchId],
      ),
      this.db.query<RowDataPacket[]>(
        `SELECT mp.id, mp.order_id, mp.kind, mp.merchant_id, mp.amount_paise, mp.status, mp.eligible_at,
                o.order_number
         FROM merchant_payables mp
         JOIN orders o ON o.id = mp.order_id
         WHERE mp.batch_id = ?
         ORDER BY mp.created_at ASC`,
        [batchId],
      ),
    ]);

    return {
      id: String(batch.id),
      status: String(batch.status),
      totalPaise: Number(batch.total_paise),
      merchantCount: Number(batch.merchant_count),
      notes: batch.notes ? String(batch.notes) : null,
      createdByEmail: String(batch.created_by_email),
      createdAt: new Date(batch.created_at).toISOString(),
      paidAt: batch.paid_at ? new Date(batch.paid_at).toISOString() : null,
      items: items.map((it) => ({
        id: String(it.id),
        merchantId: String(it.merchant_id),
        merchantName: String(it.business_name),
        payeeName: it.account_holder_name ? String(it.account_holder_name) : String(it.business_name),
        amountPaise: Number(it.amount_paise),
        payableCount: Number(it.payable_count),
        payoutMethod: String(it.payout_method),
        destinationSnapshot: String(it.destination_snapshot),
        utr: it.utr ? String(it.utr) : null,
        paidAt: it.paid_at ? new Date(it.paid_at).toISOString() : null,
      })),
      payables: payables.map((p) => ({
        id: String(p.id),
        orderId: String(p.order_id),
        orderNumber: String(p.order_number),
        kind: String(p.kind ?? 'PAYABLE'),
        merchantId: String(p.merchant_id),
        amountPaise: Number(p.amount_paise),
        status: String(p.status),
        eligibleAt: new Date(p.eligible_at).toISOString(),
      })),
    };
  }

  async exportPayoutBatchCsv(
    admin: AuthUser,
    batchId: string,
    meta?: { ip?: string; requestId?: string },
  ): Promise<string> {
    return this.db.withTransaction(async (conn) => {
      const [batchRows] = await conn.query<RowDataPacket[]>(
        'SELECT * FROM payout_batches WHERE id = ? FOR UPDATE',
        [batchId],
      );
      const batch = batchRows[0];
      if (!batch) {
        throw Errors.notFound('PAYOUT_BATCH_NOT_FOUND', 'Payout batch not found');
      }

      const [items] = await conn.query<RowDataPacket[]>(
        `SELECT pbi.id, pbi.merchant_id, pbi.paid_at, pbi.payable_count, pbi.payout_method, pbi.destination_snapshot, pbi.amount_paise,
                m.business_name, mpa.account_holder_name
         FROM payout_batch_items pbi
         JOIN merchants m ON m.id = pbi.merchant_id
         LEFT JOIN merchant_payout_accounts mpa ON mpa.merchant_id = pbi.merchant_id
         WHERE pbi.batch_id = ?
         ORDER BY m.business_name ASC, pbi.id ASC`,
        [batchId],
      );

      await checkPayoutLedger(conn, batch, items);
      if (String(batch.status) === 'DRAFT') {
        await conn.execute(
          `UPDATE payout_batches SET status = 'EXPORTED' WHERE id = ? AND status = 'DRAFT'`,
          [batchId],
        );
      }

      await this.audit.record(
        {
          actorUserId: admin.id,
          actorRole: admin.role,
          action: 'ADMIN_PAYOUT_BATCH_EXPORTED',
          entityType: 'payout_batch',
          entityId: batchId,
          before: { status: String(batch.status) },
          after: {
            status: String(batch.status) === 'DRAFT' ? 'EXPORTED' : String(batch.status),
            rowCount: items.length,
          },
          ipAddress: meta?.ip,
          requestId: meta?.requestId,
        },
        conn,
      );

      const header = 'merchant,payee_name,method,destination,amount_rupees,reference';
      const lines = items.map((it) => {
        const merchantName = String(it.business_name);
        const payeeName = it.account_holder_name
          ? String(it.account_holder_name)
          : merchantName;
        const method = String(it.payout_method);
        const destination = String(it.destination_snapshot);
        const amountRupees = formatPaiseToRupeesString(Number(it.amount_paise));
        const reference = String(it.id);
        return [
          csvCell(merchantName, true),
          csvCell(payeeName, true),
          csvCell(method),
          csvCell(destination, method === 'BANK'),
          csvCell(amountRupees),
          csvCell(reference),
        ].join(',');
      });

      return `${[header, ...lines].join('\n')}\n`;
    });
  }

  async markPayoutBatchPaid(
    admin: AuthUser,
    batchId: string,
    input: MarkPayoutBatchPaidInput,
    meta?: { ip?: string; requestId?: string },
  ) {
    return this.db.withTransaction(async (conn) => {
      const [batchRows] = await conn.query<RowDataPacket[]>(
        'SELECT * FROM payout_batches WHERE id = ? FOR UPDATE',
        [batchId],
      );
      const batch = batchRows[0];
      if (!batch) {
        throw Errors.notFound('PAYOUT_BATCH_NOT_FOUND', 'Payout batch not found');
      }

      const [itemRows] = await conn.query<RowDataPacket[]>(
        'SELECT * FROM payout_batch_items WHERE batch_id = ? ORDER BY id ASC FOR UPDATE',
        [batchId],
      );
      await checkPayoutLedger(conn, batch, itemRows);
      const itemMap = new Map<string, RowDataPacket>();
      for (const row of itemRows) {
        itemMap.set(String(row.id), row);
      }

      const now = new Date();
      const updatedItems: Array<{ itemId: string; merchantId: string; utr: string }> = [];

      for (const reqItem of input.items) {
        const existingItem = itemMap.get(reqItem.itemId);
        if (!existingItem) {
          throw Errors.notFound(
            'PAYOUT_BATCH_ITEM_NOT_FOUND',
            `Batch item ${reqItem.itemId} does not belong to batch ${batchId}`,
          );
        }
        if (existingItem.paid_at && String(existingItem.utr ?? '') !== reqItem.utr) {
          throw Errors.conflict(
            'BATCH_ITEM_ALREADY_PAID',
            `Batch item ${reqItem.itemId} was already marked paid with UTR ${existingItem.utr}`,
          );
        }

        if (!existingItem.paid_at) {
          await conn.execute(
            `UPDATE payout_batch_items
             SET utr = ?, paid_at = ?
             WHERE id = ? AND batch_id = ?`,
            [reqItem.utr, now, reqItem.itemId, batchId],
          );

          await conn.execute(
            `UPDATE merchant_payables
             SET status = 'PAID'
             WHERE batch_id = ? AND merchant_id = ? AND status = 'BATCHED'`,
            [batchId, String(existingItem.merchant_id)],
          );
          existingItem.paid_at = now;
          existingItem.utr = reqItem.utr;
        }

        updatedItems.push({
          itemId: reqItem.itemId,
          merchantId: String(existingItem.merchant_id),
          utr: reqItem.utr,
        });
      }

      const paidCount = itemRows.filter((r) => Boolean(r.paid_at)).length;
      const allPaid = itemRows.length > 0 && paidCount === itemRows.length;
      const nextBatchStatus = allPaid ? 'PAID' : String(batch.status);
      const batchPaidAt = batch.paid_at ?? (allPaid ? now : null);

      if (allPaid && String(batch.status) !== 'PAID') {
        await conn.execute(
          `UPDATE payout_batches SET status = 'PAID', paid_at = ? WHERE id = ?`,
          [now, batchId],
        );
      }

      await this.audit.record(
        {
          actorUserId: admin.id,
          actorRole: admin.role,
          action: 'ADMIN_PAYOUT_BATCH_MARKED_PAID',
          entityType: 'payout_batch',
          entityId: batchId,
          before: { status: String(batch.status) },
          after: {
            status: nextBatchStatus,
            paidItemCount: paidCount,
            totalItemCount: itemRows.length,
            items: updatedItems,
          },
          ipAddress: meta?.ip,
          requestId: meta?.requestId,
        },
        conn,
      );

      return {
        id: batchId,
        status: nextBatchStatus,
        paidItemCount: paidCount,
        totalItemCount: itemRows.length,
        paidAt: batchPaidAt ? new Date(batchPaidAt).toISOString() : null,
      };
    });
  }

  async getFinanceSummary(query: { from?: string; to?: string }) {
    const fromDate = parseDateParam(query.from, false);
    const toDate = parseDateParam(query.to, true);
    if (fromDate && toDate && fromDate.getTime() > toDate.getTime()) {
      throw Errors.badRequest('INVALID_DATE_RANGE', 'from cannot be after to');
    }

    const dateConditions: string[] = [];
    const dateParams: unknown[] = [];
    if (fromDate) {
      dateConditions.push('o.created_at >= ?');
      dateParams.push(fromDate);
    }
    if (toDate) {
      dateConditions.push('o.created_at <= ?');
      dateParams.push(toDate);
    }
    const dateFilterSql =
      dateConditions.length > 0 ? ` AND ${dateConditions.join(' AND ')}` : '';

    const [orderRows, payableStatusRows, unsettledRows, duplicateRows] = await Promise.all([
      this.db.query<RowDataPacket[]>(
        `SELECT
           COUNT(*) AS order_count,
           COALESCE(SUM(o.amount_charged_paise), 0) AS gross_charged_paise,
           COALESCE(SUM(o.refunded_paise), 0) AS refunded_paise,
           COALESCE(SUM(
             CASE
               WHEN o.settlement_outcome = 'REFUNDED_FULL' THEN 0
               ELSE LEAST(
                 o.reservation_fee_paise + o.reservation_fee_tax_paise,
                 GREATEST(0, o.amount_charged_paise - o.refunded_paise)
               )
             END
           ), 0) AS platform_fee_retained_paise
         FROM orders o
         WHERE o.settlement_outcome IS NOT NULL
           AND EXISTS (
             SELECT 1 FROM payment_attempts pa
             WHERE pa.order_id = o.id
               AND pa.status IN ('CAPTURED', 'PARTIALLY_REFUNDED', 'REFUNDED')
           )${dateFilterSql}`,
        dateParams,
      ),
      this.db.query<RowDataPacket[]>(
        `SELECT mp.status, COALESCE(SUM(mp.amount_paise), 0) AS total_paise
         FROM merchant_payables mp
         JOIN orders o ON o.id = mp.order_id
         WHERE o.settlement_outcome IS NOT NULL${dateFilterSql}
         GROUP BY mp.status`,
        dateParams,
      ),
      this.db.query<RowDataPacket[]>(
        `SELECT
           COUNT(*) AS order_count,
           COALESCE(SUM(o.amount_charged_paise), 0) AS amount_paise
         FROM orders o
         WHERE o.settlement_outcome IS NULL
           AND o.reservation_fee_payment_status IN ('PAID', 'REFUND_PENDING')${dateFilterSql}`,
        dateParams,
      ),
      this.db.query<RowDataPacket[]>(
        `SELECT COALESCE(SUM(IF(d.status = 'PROCESSED', d.amount_paise, 0)), 0) AS refunded,
                COALESCE(SUM(IF(d.status <> 'PROCESSED', d.amount_paise, 0)), 0) AS outstanding
         FROM duplicate_payment_refunds d JOIN orders o ON o.id = d.order_id
         WHERE 1 = 1${dateFilterSql}`, dateParams,
      ),
    ]);

    const agg = orderRows[0];
    const orderCount = Number(agg?.order_count ?? 0);
    const grossChargedPaise = Number(agg?.gross_charged_paise ?? 0);
    const refundedPaise = Number(agg?.refunded_paise ?? 0);
    const platformFeeRetainedPaise = Number(agg?.platform_fee_retained_paise ?? 0);

    const merchantPayableByStatus: Record<string, number> = {
      PENDING_HOLD: 0,
      ELIGIBLE: 0,
      HELD_DISPUTE: 0,
      BATCHED: 0,
      PAID: 0,
      VOID: 0,
    };
    for (const row of payableStatusRows) {
      merchantPayableByStatus[String(row.status)] = Number(row.total_paise ?? 0);
    }

    const paidOutPaise = merchantPayableByStatus.PAID!;
    const merchantSharePaise =
      merchantPayableByStatus.PENDING_HOLD! +
      merchantPayableByStatus.ELIGIBLE! +
      merchantPayableByStatus.HELD_DISPUTE! +
      merchantPayableByStatus.BATCHED! +
      merchantPayableByStatus.PAID!;

    const checkPaise =
      grossChargedPaise -
      refundedPaise -
      platformFeeRetainedPaise -
      merchantSharePaise;

    const unsettled = unsettledRows[0];

    return {
      from: fromDate ? fromDate.toISOString() : null,
      to: toDate ? toDate.toISOString() : null,
      orderCount,
      grossChargedPaise,
      refundedPaise,
      platformFeeRetainedPaise,
      merchantSharePaise,
      merchantPayableByStatus,
      paidOutPaise,
      checkPaise,
      duplicateCharges: {
        refundedPaise: Number(duplicateRows[0]?.refunded ?? 0),
        outstandingPaise: Number(duplicateRows[0]?.outstanding ?? 0),
      },
      unsettledCaptured: {
        orderCount: Number(unsettled?.order_count ?? 0),
        amountPaise: Number(unsettled?.amount_paise ?? 0),
      },
    };
  }
}
