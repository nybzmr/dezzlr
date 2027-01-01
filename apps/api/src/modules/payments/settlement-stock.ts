import { canConfirm } from '@dezzlr/shared';
import { insertId } from '../../database/identifiers';
import type { SettlementInput } from './settlement';
import { PoolConnection, RowDataPacket } from 'mysql2/promise';

// Gateway capture happens outside MySQL. Repeat these checks under lock before issuing a ticket.
export async function ensureSettlementStock(
  conn: PoolConnection, order: RowDataPacket, input: SettlementInput,
) {
  const held = order.status !== 'EXPIRED';
  const orderId = String(order.id);
  // Lock user before food_listings to preserve global lock order:
  // orders -> payment_attempts -> users -> food_listings.
  await conn.query<RowDataPacket[]>(
    'SELECT expired_holds_24h_count FROM users WHERE id = ? FOR UPDATE',
    [String(order.customer_id)],
  );
  const [orderItems] = await conn.query<RowDataPacket[]>(
    'SELECT listing_id, quantity FROM order_items WHERE order_id = ? ORDER BY listing_id ASC',
    [orderId],
  );
  const listingIds = orderItems.map((i) => String(i.listing_id));
  let canReclaim = orderItems.length > 0;
  const listingMap = new Map<string, RowDataPacket>();

  if (listingIds.length > 0) {
    const placeholders = listingIds.map(() => '?').join(',');
    const [listingRows] = await conn.query<RowDataPacket[]>(
      `SELECT id, status, safety_blocked_at, archived_at, available_qty, reserved_qty, pickup_end, best_before
       FROM food_listings
       WHERE id IN (${placeholders})
       ORDER BY id ASC
       FOR UPDATE`,
      listingIds,
    );
    for (const r of listingRows) {
      listingMap.set(String(r.id), r);
    }
    const nowMs = Date.now();
    if (!canConfirm(new Date(order.pickup_slot_end).getTime(), nowMs)) canReclaim = false;
    for (const item of orderItems) {
      const listing = listingMap.get(String(item.listing_id));
      if (
        !listing ||
        listing.archived_at || listing.safety_blocked_at ||
        (listing.status !== 'ACTIVE' && listing.status !== 'SOLD_OUT') ||
        !canConfirm(new Date(listing.pickup_end).getTime(), nowMs) ||
        new Date(listing.best_before).getTime() <= nowMs ||
        Number(held ? listing.reserved_qty : listing.available_qty) < Number(item.quantity)
      ) {
        canReclaim = false;
        break;
      }
    }
  }

  // Only an expired order may reclaim inventory. The caller already holds the order lock.
  if (!canReclaim || held) return canReclaim;

  for (const item of orderItems) {
    const lid = String(item.listing_id);
    const qty = Number(item.quantity);
    const listing = listingMap.get(lid)!;
    const nextAvail = Number(listing.available_qty) - qty;
    const nextListingStatus = nextAvail === 0 ? 'SOLD_OUT' : 'ACTIVE';
    await conn.execute(
      `UPDATE food_listings
       SET available_qty = available_qty - ?,
           reserved_qty = reserved_qty + ?,
           status = ?,
           version = version + 1
       WHERE id = ?`,
      [qty, qty, nextListingStatus, lid],
    );
  }

  await conn.execute(
    `UPDATE users
     SET expired_holds_24h_count = GREATEST(0, expired_holds_24h_count - 1)
     WHERE id = ?`,
    [String(order.customer_id)],
  );

  await conn.execute(
    `UPDATE orders
     SET status = 'PAYMENT_PENDING',
         reservation_fee_payment_status = 'PENDING',
         cancellation_reason = NULL
     WHERE id = ?`,
    [orderId],
  );

  await insertId('order_events', rowId => conn.execute(
    `INSERT INTO order_events (id, order_id, from_status, to_status, actor_type, actor_id, reason)
     VALUES (?, ?, 'EXPIRED', 'PAYMENT_PENDING', ?, ?, 'Late payment arrived while items still available; stock reclaimed to avoid refund')`,
    [rowId, orderId, input.actorType, input.actorId],
  ));

  return true;
}
