import { PoolConnection, RowDataPacket } from 'mysql2/promise';

// Gateway capture happens outside MySQL. Repeat these checks under lock before issuing a ticket.
export async function lockSettlementStock(
  conn: PoolConnection, order: RowDataPacket, held: boolean,
) {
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
      `SELECT id, status, archived_at, available_qty, reserved_qty, pickup_end, best_before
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
    if (!(new Date(order.pickup_slot_end).getTime() > nowMs)) canReclaim = false;
    for (const item of orderItems) {
      const listing = listingMap.get(String(item.listing_id));
      if (
        !listing ||
        listing.archived_at ||
        (listing.status !== 'ACTIVE' && listing.status !== 'SOLD_OUT') ||
        new Date(listing.pickup_end).getTime() <= nowMs ||
        new Date(listing.best_before).getTime() <= nowMs ||
        Number(held ? listing.reserved_qty : listing.available_qty) < Number(item.quantity)
      ) {
        canReclaim = false;
        break;
      }
    }
  }

  return { orderItems, listingMap, canReclaim };
}
