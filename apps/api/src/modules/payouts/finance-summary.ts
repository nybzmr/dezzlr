import type { FinanceSummaryResponse } from '@dezzlr/shared';
import { RowDataPacket } from 'mysql2/promise';
import { parseDateRange } from '../../common/date-range';
import { DatabaseService } from '../../database/database.service';

export async function getFinanceSummary(
  db: DatabaseService,
  query: { from?: string; to?: string },
): Promise<FinanceSummaryResponse> {
  const { start: fromDate, end: toDate } = parseDateRange(query.from, query.to);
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
    db.query<RowDataPacket[]>(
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
    db.query<RowDataPacket[]>(
      `SELECT mp.status, COALESCE(SUM(mp.amount_paise), 0) AS total_paise
       FROM merchant_payables mp
       JOIN orders o ON o.id = mp.order_id
       WHERE o.settlement_outcome IS NOT NULL${dateFilterSql}
       GROUP BY mp.status`,
      dateParams,
    ),
    db.query<RowDataPacket[]>(
      `SELECT
         COUNT(*) AS order_count,
         COALESCE(SUM(o.amount_charged_paise), 0) AS amount_paise
       FROM orders o
       WHERE o.settlement_outcome IS NULL
         AND o.reservation_fee_payment_status IN ('PAID', 'REFUND_PENDING')${dateFilterSql}`,
      dateParams,
    ),
    db.query<RowDataPacket[]>(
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
