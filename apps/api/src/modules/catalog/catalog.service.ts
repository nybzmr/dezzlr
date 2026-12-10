import crypto from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import {
  ALLERGENS,
  CreateListingInput,
  DIETARY_TAGS,
  LISTING_CATEGORIES,
  LISTING_TYPES,
} from '@dezzlr/shared';
import { Errors } from '../../common/errors';
import { DatabaseService } from '../../database/database.service';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.types';
import { MerchantsService } from '../merchants/merchants.service';

export const updateListingSchema = z.object({
  title: z.string().trim().min(3).max(140).optional(),
  description: z.string().trim().min(10).max(1000).optional(),
  category: z.enum(LISTING_CATEGORIES).optional(),
  listingType: z.enum(LISTING_TYPES).optional(),
  imageUrl: z
    .string()
    .trim()
    .min(5)
    .max(500)
    .refine((v) => v.startsWith('/assets/') || /^https?:\/\//.test(v), {
      message: 'imageUrl must be an http(s) URL or /assets/ path',
    })
    .optional(),
  originalPricePaise: z.number().int().positive().max(100_000_00).optional(),
  discountedPricePaise: z.number().int().positive().max(100_000_00).optional(),
  totalQty: z.number().int().min(1).max(1000).optional(),
  maxPerOrder: z.number().int().min(1).max(20).optional(),
  pickupStart: z.string().datetime().optional(),
  pickupEnd: z.string().datetime().optional(),
  preparedAt: z.string().datetime().optional(),
  bestBefore: z.string().datetime().optional(),
  allergens: z.array(z.enum(ALLERGENS)).min(1).optional(),
  dietaryTags: z.array(z.enum(DIETARY_TAGS)).min(1).optional(),
  storageInstructions: z.string().trim().min(5).max(300).optional(),
  collectionInstructions: z.string().trim().min(5).max(300).optional(),
  batchCode: z.string().trim().max(80).optional(),
});

function parseJsonArray(val: unknown): string[] {
  if (Array.isArray(val)) return val.map(String);
  if (typeof val === 'string') {
    try {
      const parsed = JSON.parse(val);
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  }
  return [];
}

export function mapListingRow(row: RowDataPacket) {
  return {
    id: String(row.id),
    merchantId: String(row.merchant_id),
    locationId: String(row.location_id),
    locationName: row.location_name ? String(row.location_name) : undefined,
    title: String(row.title),
    description: String(row.description),
    category: String(row.category),
    listingType: String(row.listing_type),
    imageUrl: String(row.image_url),
    originalPricePaise: Number(row.original_price_paise),
    discountedPricePaise: Number(row.discounted_price_paise),
    currency: String(row.currency),
    totalQty: Number(row.total_qty),
    availableQty: Number(row.available_qty),
    reservedQty: Number(row.reserved_qty),
    collectedQty: Number(row.collected_qty),
    maxPerOrder: Number(row.max_per_order),
    pickupStart: row.pickup_start,
    pickupEnd: row.pickup_end,
    preparedAt: row.prepared_at,
    bestBefore: row.best_before,
    allergens: parseJsonArray(row.allergens_json),
    dietaryTags: parseJsonArray(row.dietary_tags_json),
    storageInstructions: String(row.storage_instructions),
    collectionInstructions: String(row.collection_instructions),
    batchCode: row.batch_code ? String(row.batch_code) : null,
    status: String(row.status),
    moderationReason: row.moderation_reason ? String(row.moderation_reason) : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

@Injectable()
export class CatalogService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(MerchantsService) private readonly merchants: MerchantsService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async listMerchantListings(user: AuthUser) {
    const merchantId = await this.merchants.resolveMerchantIdForUser(user);
    const rows = await this.db.query<RowDataPacket[]>(
      `SELECT fl.*, ml.name AS location_name
       FROM food_listings fl
       JOIN merchant_locations ml ON ml.id = fl.location_id
       WHERE fl.merchant_id = ?
       ORDER BY fl.created_at DESC`,
      [merchantId],
    );
    return rows.map(mapListingRow);
  }

  private assertMerchantComplianceForActive(m: RowDataPacket): void {
    if (m.verification_status !== 'VERIFIED') {
      throw Errors.forbidden(
        'MERCHANT_NOT_VERIFIED',
        `Merchant status is ${m.verification_status}. Only VERIFIED merchants can publish ACTIVE listings (you may save as DRAFT).`,
      );
    }
    if (m.fssai_status !== 'VERIFIED') {
      throw Errors.forbidden(
        'FSSAI_NOT_VERIFIED',
        `FSSAI licence status is ${m.fssai_status}. Verified FSSAI registration is required to publish active food offers.`,
      );
    }
    if (m.fssai_valid_until && new Date(m.fssai_valid_until).getTime() < Date.now() - 86400_000) {
      throw Errors.forbidden(
        'FSSAI_EXPIRED',
        'Merchant FSSAI licence validity date has expired.',
      );
    }
  }

  async createListing(
    user: AuthUser,
    input: CreateListingInput,
    meta?: { ip?: string; requestId?: string },
  ) {
    const merchantId = await this.merchants.resolveMerchantIdForUser(user);
    await this.merchants.assertStaffCanOperateLocation(
      user,
      merchantId,
      input.locationId,
    );
    await this.merchants.assertLocationBelongsToMerchant(
      merchantId,
      input.locationId,
    );

    const merchantRows = await this.db.query<RowDataPacket[]>(
      'SELECT verification_status, fssai_status, fssai_valid_until FROM merchants WHERE id = ? LIMIT 1',
      [merchantId],
    );
    if (input.publishImmediately && merchantRows[0]) {
      this.assertMerchantComplianceForActive(merchantRows[0]);
    }

    const listingId = crypto.randomUUID();
    const status = input.publishImmediately ? 'ACTIVE' : 'DRAFT';

    await this.db.execute(
      `INSERT INTO food_listings
        (id, merchant_id, location_id, title, description, category, listing_type, image_url,
         original_price_paise, discounted_price_paise, total_qty, available_qty, reserved_qty, collected_qty,
         max_per_order, pickup_start, pickup_end, prepared_at, best_before,
         allergens_json, dietary_tags_json, storage_instructions, collection_instructions, batch_code, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        listingId,
        merchantId,
        input.locationId,
        input.title,
        input.description,
        input.category,
        input.listingType,
        input.imageUrl,
        input.originalPricePaise,
        input.discountedPricePaise,
        input.totalQty,
        input.totalQty,
        input.maxPerOrder,
        new Date(input.pickupStart),
        new Date(input.pickupEnd),
        new Date(input.preparedAt),
        new Date(input.bestBefore),
        JSON.stringify(input.allergens),
        JSON.stringify(input.dietaryTags),
        input.storageInstructions,
        input.collectionInstructions,
        input.batchCode ?? null,
        status,
      ],
    );

    await this.audit.record({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'LISTING_CREATED',
      entityType: 'food_listing',
      entityId: listingId,
      after: { title: input.title, status, totalQty: input.totalQty },
      ipAddress: meta?.ip,
      requestId: meta?.requestId,
    });

    const created = await this.db.query<RowDataPacket[]>(
      `SELECT fl.*, ml.name AS location_name
       FROM food_listings fl
       JOIN merchant_locations ml ON ml.id = fl.location_id
       WHERE fl.id = ? LIMIT 1`,
      [listingId],
    );
    return mapListingRow(created[0]!);
  }

  async updateListing(
    user: AuthUser,
    listingId: string,
    input: z.infer<typeof updateListingSchema>,
    meta?: { ip?: string; requestId?: string },
  ) {
    const merchantId = await this.merchants.resolveMerchantIdForUser(user);

    return this.db.withTransaction(async (conn) => {
      const [rows] = await conn.query<RowDataPacket[]>(
        'SELECT * FROM food_listings WHERE id = ? AND merchant_id = ? FOR UPDATE',
        [listingId, merchantId],
      );
      const existing = rows[0];
      if (!existing) {
        throw Errors.notFound('LISTING_NOT_FOUND', 'Listing not found for this merchant');
      }
      if (existing.status === 'MODERATED_BLOCKED') {
        throw Errors.forbidden(
          'LISTING_MODERATED',
          'Listing was blocked by platform moderation and cannot be edited',
        );
      }

      await this.merchants.assertStaffCanOperateLocation(
        user,
        merchantId,
        String(existing.location_id),
      );

      const newOriginal =
        input.originalPricePaise ?? Number(existing.original_price_paise);
      const newDiscounted =
        input.discountedPricePaise ?? Number(existing.discounted_price_paise);
      if (newDiscounted >= newOriginal) {
        throw Errors.badRequest(
          'INVALID_PRICE',
          'Discounted price must be strictly lower than original price',
        );
      }

      const pickupStart = input.pickupStart
        ? new Date(input.pickupStart)
        : new Date(existing.pickup_start);
      const pickupEnd = input.pickupEnd
        ? new Date(input.pickupEnd)
        : new Date(existing.pickup_end);
      const bestBefore = input.bestBefore
        ? new Date(input.bestBefore)
        : new Date(existing.best_before);
      if (pickupEnd.getTime() <= pickupStart.getTime()) {
        throw Errors.badRequest('INVALID_WINDOW', 'pickupEnd must be after pickupStart');
      }
      if (bestBefore.getTime() < pickupEnd.getTime()) {
        throw Errors.badRequest('INVALID_EXPIRY', 'bestBefore cannot precede pickupEnd');
      }

      const reservedQty = Number(existing.reserved_qty);
      const collectedQty = Number(existing.collected_qty);
      const totalQty = input.totalQty ?? Number(existing.total_qty);

      const [paidOrderRows] = await conn.query<RowDataPacket[]>(
        `SELECT COUNT(*) AS cnt
         FROM order_items oi
         JOIN orders o ON o.id = oi.order_id
         WHERE oi.listing_id = ? AND o.status = 'CONFIRMED'`,
        [listingId],
      );
      const hasPaidOrders = Number(paidOrderRows[0]?.cnt ?? 0) > 0;
      if (hasPaidOrders) {
        const existingPickupStartMs = new Date(existing.pickup_start).getTime();
        const existingPickupEndMs = new Date(existing.pickup_end).getTime();
        const existingBestBeforeMs = new Date(existing.best_before).getTime();
        const normalizedEq = (a: string[], b: string[]) => {
          const sa = [...a].map((x) => x.trim()).sort();
          const sb = [...b].map((x) => x.trim()).sort();
          return sa.length === sb.length && sa.every((v, idx) => v === sb[idx]);
        };
        const allergensChanged =
          input.allergens !== undefined &&
          !normalizedEq(input.allergens, parseJsonArray(existing.allergens_json));
        const dietaryTagsChanged =
          input.dietaryTags !== undefined &&
          !normalizedEq(input.dietaryTags, parseJsonArray(existing.dietary_tags_json));

        if (
          pickupEnd.getTime() < existingPickupEndMs ||
          pickupStart.getTime() > existingPickupStartMs ||
          bestBefore.getTime() < existingBestBeforeMs ||
          allergensChanged ||
          dietaryTagsChanged ||
          totalQty < reservedQty + collectedQty
        ) {
          throw Errors.conflict(
            'LISTING_HAS_PAID_ORDERS',
            'Cannot shorten pickup window, move best-before earlier, alter allergens/dietary tags, or reduce totalQty below committed units while CONFIRMED orders exist',
          );
        }
      }

      if (totalQty < reservedQty + collectedQty) {
        throw Errors.conflict(
          'INVALID_INVENTORY_TOTAL',
          `totalQty (${totalQty}) cannot be less than reserved + collected (${reservedQty + collectedQty})`,
        );
      }
      const availableQty = totalQty - reservedQty - collectedQty;

      let nextStatus = String(existing.status);
      if (nextStatus === 'ACTIVE' && availableQty === 0) nextStatus = 'SOLD_OUT';
      if (nextStatus === 'SOLD_OUT' && availableQty > 0) nextStatus = 'ACTIVE';

      await conn.execute(
        `UPDATE food_listings
         SET title = ?, description = ?, category = ?, listing_type = ?, image_url = ?,
             original_price_paise = ?, discounted_price_paise = ?,
             total_qty = ?, available_qty = ?, max_per_order = ?,
             pickup_start = ?, pickup_end = ?, prepared_at = ?, best_before = ?,
             allergens_json = ?, dietary_tags_json = ?,
             storage_instructions = ?, collection_instructions = ?, batch_code = ?,
             status = ?, version = version + 1
         WHERE id = ?`,
        [
          input.title ?? existing.title,
          input.description ?? existing.description,
          input.category ?? existing.category,
          input.listingType ?? existing.listing_type,
          input.imageUrl ?? existing.image_url,
          newOriginal,
          newDiscounted,
          totalQty,
          availableQty,
          input.maxPerOrder ?? Number(existing.max_per_order),
          pickupStart,
          pickupEnd,
          input.preparedAt ? new Date(input.preparedAt) : new Date(existing.prepared_at),
          bestBefore,
          input.allergens ? JSON.stringify(input.allergens) : existing.allergens_json,
          input.dietaryTags ? JSON.stringify(input.dietaryTags) : existing.dietary_tags_json,
          input.storageInstructions ?? existing.storage_instructions,
          input.collectionInstructions ?? existing.collection_instructions,
          input.batchCode ?? existing.batch_code,
          nextStatus,
          listingId,
        ],
      );

      await this.audit.record(
        {
          actorUserId: user.id,
          actorRole: user.role,
          action: 'LISTING_UPDATED',
          entityType: 'food_listing',
          entityId: listingId,
          before: { totalQty: existing.total_qty, availableQty: existing.available_qty, status: existing.status },
          after: { totalQty, availableQty, status: nextStatus },
          ipAddress: meta?.ip,
          requestId: meta?.requestId,
        },
        conn,
      );

      const [updated] = await conn.query<RowDataPacket[]>(
        `SELECT fl.*, ml.name AS location_name
         FROM food_listings fl
         JOIN merchant_locations ml ON ml.id = fl.location_id
         WHERE fl.id = ? LIMIT 1`,
        [listingId],
      );
      return mapListingRow(updated[0]!);
    });
  }

  async changeStatus(
    user: AuthUser,
    listingId: string,
    targetStatus: 'ACTIVE' | 'PAUSED' | 'WITHDRAWN',
    meta?: { ip?: string; requestId?: string },
  ) {
    const merchantId = await this.merchants.resolveMerchantIdForUser(user);
    return this.db.withTransaction(async (conn) => {
      const [rows] = await conn.query<RowDataPacket[]>(
        `SELECT fl.*, m.verification_status, m.fssai_status, m.fssai_valid_until
         FROM food_listings fl
         JOIN merchants m ON m.id = fl.merchant_id
         WHERE fl.id = ? AND fl.merchant_id = ? FOR UPDATE`,
        [listingId, merchantId],
      );
      const existing = rows[0];
      if (!existing) {
        throw Errors.notFound('LISTING_NOT_FOUND', 'Listing not found');
      }
      if (existing.status === 'MODERATED_BLOCKED') {
        throw Errors.forbidden(
          'LISTING_MODERATED',
          'Blocked listings cannot be activated by merchants',
        );
      }
      if (targetStatus === 'ACTIVE') {
        this.assertMerchantComplianceForActive(existing);
      }
      if (targetStatus === 'WITHDRAWN') {
        const [paidOrderRows] = await conn.query<RowDataPacket[]>(
          `SELECT COUNT(*) AS cnt
           FROM order_items oi
           JOIN orders o ON o.id = oi.order_id
           WHERE oi.listing_id = ? AND o.status = 'CONFIRMED'`,
          [listingId],
        );
        if (Number(paidOrderRows[0]?.cnt ?? 0) > 0) {
          throw Errors.conflict(
            'LISTING_HAS_PAID_ORDERS',
            'Cannot withdraw a listing with active CONFIRMED orders. Please cancel those orders first so customers receive a full refund.',
          );
        }
      }

      const finalStatus =
        targetStatus === 'ACTIVE' && Number(existing.available_qty) === 0
          ? 'SOLD_OUT'
          : targetStatus;

      await conn.execute(
        'UPDATE food_listings SET status = ?, version = version + 1 WHERE id = ?',
        [finalStatus, listingId],
      );

      await this.audit.record(
        {
          actorUserId: user.id,
          actorRole: user.role,
          action: `LISTING_STATUS_${finalStatus}`,
          entityType: 'food_listing',
          entityId: listingId,
          before: { status: existing.status },
          after: { status: finalStatus },
          ipAddress: meta?.ip,
          requestId: meta?.requestId,
        },
        conn,
      );

      return { id: listingId, status: finalStatus };
    });
  }
}
