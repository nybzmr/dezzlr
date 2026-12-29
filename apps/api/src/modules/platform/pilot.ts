import { PoolConnection, RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import { Errors } from '../../common/errors';

// Admissions take a shared lock first. Activation, settings and recall serialize
// on this same row before touching a merchant, order or listing.
export async function lockPilot(conn: PoolConnection, exclusive = false) {
  const [rows] = await conn.query<RowDataPacket[]>(
    "SELECT * FROM platform_settings WHERE id='default' FOR " + (exclusive ? 'UPDATE' : 'SHARE'),
  );
  if (!rows[0]) throw Errors.conflict('PILOT_UNAVAILABLE', 'Shop admission is temporarily unavailable.');
  return rows[0];
}

export async function checkShopLimit(conn: PoolConnection, maximum: number) {
  const [rows] = await conn.query<RowDataPacket[]>(`SELECT COUNT(*) n
    FROM merchant_locations l JOIN merchants m ON m.id=l.merchant_id
    WHERE m.verification_status='VERIFIED' AND l.is_active=1`);
  if (Number(rows[0]!.n) > maximum) {
    throw Errors.conflict('ACTIVE_SHOP_LIMIT',
      'The pilot allows '+maximum+' active shop locations. Deactivate another location or contact support.');
  }
}

// Count every committed hold once, even if later released. Derive the day
// from the inserted row, including when a request spans IST midnight.
export async function countReservation(conn: PoolConnection, id: string, limit: number) {
  const [result] = await conn.execute<ResultSetHeader>(`INSERT INTO pilot_daily_usage (ist_day,reservations)
    SELECT DATE(created_at + INTERVAL 330 MINUTE),1 FROM orders WHERE id=?
    ON DUPLICATE KEY UPDATE reservations=LAST_INSERT_ID(reservations+1)`,[id]);
  if (!result.affectedRows || Number(result.insertId) > limit) {
    throw Errors.conflict('DAILY_ORDER_LIMIT', 'Today’s pilot order limit is reached. Try again after midnight IST.');
  }
}
