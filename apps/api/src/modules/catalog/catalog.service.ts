import { insertId } from '../../database/identifiers';
import { Inject, Injectable } from '@nestjs/common';
import { PoolConnection, RowDataPacket } from 'mysql2/promise';
import {
  Allergen,
  CreateListingInput,
  CreateProductInput,
  DietaryTag,
  DietaryType,
  formatIstDate,
  formatIstTimeRange,
  resolveListingDietary,
  UpdateProductInput,
  updateListingSchema,
  UpdateListingInput,
  validateFoodSafetyConsistency,
  validatePickupSlot,
} from '@dezzlr/shared';
import { Errors } from '../../common/errors';
import { DatabaseService } from '../../database/database.service';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.types';
import { MerchantsService } from '../merchants/merchants.service';
import { NotificationsService } from '../notifications/notifications.service';

export { updateListingSchema };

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

function assertValidFoodSafetyOrThrow(input: {
  dietaryType?: DietaryType;
  allergens?: Allergen[];
  dietaryTags?: DietaryTag[];
}): void {
  const issues = validateFoodSafetyConsistency(input);
  if (issues.length > 0) {
    throw Errors.badRequest('INVALID_FOOD_SAFETY', issues[0]!.message, { issues });
  }
}

function assertValidSlotOrThrow(
  pickupStart: Date | string,
  pickupEnd: Date | string,
  options?: { nowMs?: number; requireFuture?: boolean },
): void {
  const issues = validatePickupSlot(pickupStart, pickupEnd, options);
  if (issues.length > 0) {
    throw Errors.badRequest('INVALID_PICKUP_SLOT', issues[0]!.message, { issues });
  }
}

function normalizedSetEq(a: string[], b: string[]): boolean {
  const sa = [...a].map((x) => x.trim()).sort();
  const sb = [...b].map((x) => x.trim()).sort();
  return sa.length === sb.length && sa.every((v, idx) => v === sb[idx]);
}

function mapProductRow(row: RowDataPacket) {
  return {
    id: String(row.id),
    merchantId: String(row.merchant_id),
    title: String(row.title),
    description: String(row.description),
    category: String(row.category),
    listingType: String(row.listing_type),
    dietaryType: String(row.dietary_type || 'VEG') as DietaryType,
    portionLabel: row.portion_label ? String(row.portion_label) : null,
    imageUrl: String(row.image_url),
    allergens: parseJsonArray(row.allergens_json),
    dietaryTags: parseJsonArray(row.dietary_tags_json),
    storageInstructions: String(row.storage_instructions),
    collectionInstructions: String(row.collection_instructions),
    activeListingCount:
      row.active_listing_count !== undefined
        ? Number(row.active_listing_count)
        : undefined,
    archivedAt: row.archived_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapListingRow(row: RowDataPacket) {
  return {
    id: String(row.id),
    merchantId: String(row.merchant_id),
    productId: row.product_id ? String(row.product_id) : null,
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
    dietaryType: String(row.dietary_type || 'VEG') as DietaryType,
    storageInstructions: String(row.storage_instructions),
    collectionInstructions: String(row.collection_instructions),
    batchCode: row.batch_code ? String(row.batch_code) : null,
    portionLabel: row.portion_label ? String(row.portion_label) : null,
    status: String(row.status),
    moderationReason: row.moderation_reason ? String(row.moderation_reason) : null,
    archivedAt: row.archived_at ?? null,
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
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  private async notifyUsualSubscribers(
    listingId: string,
    locationId: string,
    listingTitle: string,
  ): Promise<void> {
    try {
      const subscribers = await this.db.query<RowDataPacket[]>(
        `SELECT uf.user_id, m.business_name, ml.name AS location_name
         FROM user_favorites uf
         JOIN users u ON u.id = uf.user_id
         JOIN merchant_locations ml ON ml.id = uf.location_id
         JOIN merchants m ON m.id = ml.merchant_id
         WHERE uf.location_id = ?
           AND u.status = 'ACTIVE'
           AND u.notifications_enabled = 1`,
        [locationId],
      );
      if (subscribers.length === 0) return;
      const storeName = String(subscribers[0]!.business_name);
      const locName = String(subscribers[0]!.location_name);
      for (const sub of subscribers) {
        const userId = String(sub.user_id);
        const favNotifId = await this.notifications.create({
          userId,
          type: 'FAVORITE_COUNTER_LISTED',
          title: `${storeName} just listed tonight`,
          body: `${listingTitle} is now live at ${locName}. Tap Tonight to reserve before it sells out.`,
          metadata: { listingId, locationId },
        });
        await this.notifications.enqueueNotifyUserJob({
          userId,
          type: 'FAVORITE_COUNTER_LISTED',
          title: `${storeName} just listed tonight`,
          body: `${listingTitle} is now available at ${locName}.`,
          metadata: { listingId, locationId },
          dedupeKey: `notify:fav:${listingId}:${userId}:${favNotifId}`,
          notificationId: favNotifId,
        });
      }
    } catch {
      // Non-blocking fan-out so listing publication never fails on push lookup
    }
  }

  async listMerchantProducts(
    user: AuthUser,
    options?: { includeArchived?: boolean },
  ) {
    const merchantId = await this.merchants.resolveMerchantIdForUser(user);
    const archiveClause = options?.includeArchived ? '' : 'AND p.archived_at IS NULL';
    const rows = await this.db.query<RowDataPacket[]>(
      `SELECT p.*,
              (SELECT COUNT(*)
               FROM food_listings fl
               WHERE fl.product_id = p.id
                 AND fl.archived_at IS NULL
                 AND fl.status IN ('ACTIVE', 'PAUSED', 'SOLD_OUT')
                 AND fl.pickup_end > NOW(3)) AS active_listing_count
       FROM products p
       WHERE p.merchant_id = ?
         ${archiveClause}
       ORDER BY p.created_at DESC`,
      [merchantId],
    );
    return rows.map(mapProductRow);
  }

  async getMerchantProduct(user: AuthUser, productId: string) {
    const merchantId = await this.merchants.resolveMerchantIdForUser(user);
    const rows = await this.db.query<RowDataPacket[]>(
      `SELECT p.*,
              (SELECT COUNT(*)
               FROM food_listings fl
               WHERE fl.product_id = p.id
                 AND fl.archived_at IS NULL
                 AND fl.status IN ('ACTIVE', 'PAUSED', 'SOLD_OUT')
                 AND fl.pickup_end > NOW(3)) AS active_listing_count
       FROM products p
       WHERE p.id = ? AND p.merchant_id = ?
       LIMIT 1`,
      [productId, merchantId],
    );
    if (!rows[0]) {
      throw Errors.notFound('PRODUCT_NOT_FOUND', 'Product not found for this merchant');
    }
    return mapProductRow(rows[0]);
  }

  async createProduct(
    user: AuthUser,
    input: CreateProductInput,
    meta?: { ip?: string; requestId?: string },
  ) {
    const merchantId = await this.merchants.resolveMerchantIdForUser(user);
    assertValidFoodSafetyOrThrow({
      dietaryType: input.dietaryType,
      allergens: input.allergens,
      dietaryTags: input.dietaryTags,
    });
    const resolvedDiet = resolveListingDietary({
      dietaryType: input.dietaryType,
      allergens: input.allergens,
      dietaryTags: input.dietaryTags,
    });
    const listingType = input.listingType ?? 'ITEM';

    return this.db.withTransaction(async (conn) => {
      const productId = await insertId('products', productId => conn.execute(
        `INSERT INTO products
          (id, merchant_id, title, description, category, listing_type, dietary_type,
           portion_label, image_url, allergens_json, dietary_tags_json,
           storage_instructions, collection_instructions)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          productId,
          merchantId,
          input.title,
          input.description,
          input.category,
          listingType,
          resolvedDiet.dietaryType,
          input.portionLabel ?? null,
          input.imageUrl,
          JSON.stringify(resolvedDiet.allergens),
          JSON.stringify(resolvedDiet.dietaryTags),
          input.storageInstructions,
          input.collectionInstructions,
        ],
      ));

      await this.audit.record(
        {
          actorUserId: user.id,
          actorRole: user.role,
          action: 'PRODUCT_CREATED',
          entityType: 'product',
          entityId: productId,
          after: { title: input.title, category: input.category, dietaryType: resolvedDiet.dietaryType },
          ipAddress: meta?.ip,
          requestId: meta?.requestId,
        },
        conn,
      );

      const [rows] = await conn.query<RowDataPacket[]>(
        'SELECT * FROM products WHERE id = ? LIMIT 1',
        [productId],
      );
      return mapProductRow(rows[0]!);
    });
  }

  async updateProduct(
    user: AuthUser,
    productId: string,
    input: UpdateProductInput,
    meta?: { ip?: string; requestId?: string },
  ) {
    const merchantId = await this.merchants.resolveMerchantIdForUser(user);

    return this.db.withTransaction(async (conn) => {
      const [rows] = await conn.query<RowDataPacket[]>(
        'SELECT * FROM products WHERE id = ? AND merchant_id = ? FOR UPDATE',
        [productId, merchantId],
      );
      const existing = rows[0];
      if (!existing) {
        throw Errors.notFound('PRODUCT_NOT_FOUND', 'Product not found for this merchant');
      }
      if (existing.archived_at) {
        throw Errors.conflict('PRODUCT_ARCHIVED', 'Archived products cannot be edited');
      }

      const existingAllergens = parseJsonArray(existing.allergens_json) as Allergen[];
      const existingTags = parseJsonArray(existing.dietary_tags_json) as DietaryTag[];
      const existingDietaryType = String(existing.dietary_type || 'VEG') as DietaryType;

      const mergedDietaryType = input.dietaryType ?? existingDietaryType;
      const mergedAllergens = (input.allergens ?? existingAllergens) as Allergen[];
      const mergedTags = (input.dietaryTags ?? existingTags) as DietaryTag[];

      if (
        input.dietaryType !== undefined ||
        input.allergens !== undefined ||
        input.dietaryTags !== undefined
      ) {
        assertValidFoodSafetyOrThrow({
          dietaryType: mergedDietaryType,
          allergens: mergedAllergens,
          dietaryTags: mergedTags,
        });
      }

      const resolvedDiet = resolveListingDietary({
        dietaryType: mergedDietaryType,
        allergens: mergedAllergens,
        dietaryTags: mergedTags,
      });

      const allergensChanged =
        input.allergens !== undefined &&
        !normalizedSetEq(resolvedDiet.allergens, existingAllergens);
      const dietaryChanged =
        (input.dietaryTags !== undefined || input.dietaryType !== undefined) &&
        (!normalizedSetEq(resolvedDiet.dietaryTags, existingTags) ||
          resolvedDiet.dietaryType !== existingDietaryType);

      if (allergensChanged || dietaryChanged) {
        const [activeOrderRows] = await conn.query<RowDataPacket[]>(
          `SELECT COUNT(*) AS cnt
           FROM food_listings fl
           JOIN order_items oi ON oi.listing_id = fl.id
           JOIN orders o ON o.id = oi.order_id
           WHERE fl.product_id = ?
             AND o.status IN ('FEE_PENDING', 'PAYMENT_PENDING', 'CONFIRMED')`,
          [productId],
        );
        if (Number(activeOrderRows[0]?.cnt ?? 0) > 0) {
          throw Errors.conflict(
            'PRODUCT_HAS_ACTIVE_ORDERS',
            'Allergens and dietary attributes cannot be changed while a listing for this product has active or confirmed orders',
          );
        }
      }

      const nextTitle = input.title ?? String(existing.title);
      const nextDescription = input.description ?? String(existing.description);
      const nextCategory = input.category ?? String(existing.category);
      const nextListingType = input.listingType ?? String(existing.listing_type);
      const nextPortionLabel =
        input.portionLabel !== undefined
          ? input.portionLabel
          : existing.portion_label
            ? String(existing.portion_label)
            : null;
      const nextImageUrl = input.imageUrl ?? String(existing.image_url);
      const nextStorage =
        input.storageInstructions ?? String(existing.storage_instructions);
      const nextCollection =
        input.collectionInstructions ?? String(existing.collection_instructions);

      await conn.execute(
        `UPDATE products
         SET title = ?, description = ?, category = ?, listing_type = ?, dietary_type = ?,
             portion_label = ?, image_url = ?, allergens_json = ?, dietary_tags_json = ?,
             storage_instructions = ?, collection_instructions = ?
         WHERE id = ?`,
        [
          nextTitle,
          nextDescription,
          nextCategory,
          nextListingType,
          resolvedDiet.dietaryType,
          nextPortionLabel,
          nextImageUrl,
          JSON.stringify(resolvedDiet.allergens),
          JSON.stringify(resolvedDiet.dietaryTags),
          nextStorage,
          nextCollection,
          productId,
        ],
      );

      // Keep active/upcoming unsold listing copies synchronized without mutating order snapshots
      await conn.execute(
        `UPDATE food_listings
         SET title = ?, description = ?, category = ?, listing_type = ?, dietary_type = ?,
             portion_label = ?, image_url = ?, allergens_json = ?, dietary_tags_json = ?,
             storage_instructions = ?, collection_instructions = ?, version = version + 1
         WHERE product_id = ?
           AND archived_at IS NULL
           AND status IN ('DRAFT', 'ACTIVE', 'PAUSED', 'SOLD_OUT')
           AND pickup_end > NOW(3)`,
        [
          nextTitle,
          nextDescription,
          nextCategory,
          nextListingType,
          resolvedDiet.dietaryType,
          nextPortionLabel,
          nextImageUrl,
          JSON.stringify(resolvedDiet.allergens),
          JSON.stringify(resolvedDiet.dietaryTags),
          nextStorage,
          nextCollection,
          productId,
        ],
      );

      await this.audit.record(
        {
          actorUserId: user.id,
          actorRole: user.role,
          action: 'PRODUCT_UPDATED',
          entityType: 'product',
          entityId: productId,
          before: { title: existing.title, imageUrl: existing.image_url },
          after: { title: nextTitle, imageUrl: nextImageUrl },
          ipAddress: meta?.ip,
          requestId: meta?.requestId,
        },
        conn,
      );

      const [updatedRows] = await conn.query<RowDataPacket[]>(
        'SELECT * FROM products WHERE id = ? LIMIT 1',
        [productId],
      );
      return mapProductRow(updatedRows[0]!);
    });
  }

  async archiveProduct(
    user: AuthUser,
    productId: string,
    meta?: { ip?: string; requestId?: string },
  ) {
    const merchantId = await this.merchants.resolveMerchantIdForUser(user);

    return this.db.withTransaction(async (conn) => {
      const [rows] = await conn.query<RowDataPacket[]>(
        'SELECT * FROM products WHERE id = ? AND merchant_id = ? FOR UPDATE',
        [productId, merchantId],
      );
      const existing = rows[0];
      if (!existing) {
        throw Errors.notFound('PRODUCT_NOT_FOUND', 'Product not found for this merchant');
      }

      if (!existing.archived_at) {
        await conn.execute(
          'UPDATE products SET archived_at = NOW(3) WHERE id = ?',
          [productId],
        );
        await this.audit.record(
          {
            actorUserId: user.id,
            actorRole: user.role,
            action: 'PRODUCT_ARCHIVED',
            entityType: 'product',
            entityId: productId,
            before: { archivedAt: null },
            after: { archived: true },
            ipAddress: meta?.ip,
            requestId: meta?.requestId,
          },
          conn,
        );
      }

      const [updated] = await conn.query<RowDataPacket[]>(
        'SELECT id, archived_at FROM products WHERE id = ? LIMIT 1',
        [productId],
      );
      return {
        id: productId,
        archived: true,
        archivedAt: updated[0]!.archived_at,
      };
    });
  }

  async listMerchantListings(
    user: AuthUser,
    options?: { includeArchived?: boolean },
  ) {
    const merchantId = await this.merchants.resolveMerchantIdForUser(user);
    const archiveClause = options?.includeArchived ? '' : 'AND fl.archived_at IS NULL';
    const rows = await this.db.query<RowDataPacket[]>(
      `SELECT fl.*, ml.name AS location_name
       FROM food_listings fl
       JOIN merchant_locations ml ON ml.id = fl.location_id
       WHERE fl.merchant_id = ?
         AND (? = 'MERCHANT_OWNER' OR EXISTS(SELECT 1 FROM merchant_staff ms
           WHERE ms.merchant_id=fl.merchant_id AND ms.user_id=? AND ms.is_active=1
             AND (ms.location_id IS NULL OR ms.location_id=fl.location_id)))
         ${archiveClause}
       ORDER BY fl.created_at DESC`,
      [merchantId,user.role,user.id],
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
    if (input.discountedPricePaise >= input.originalPricePaise) {
      throw Errors.badRequest(
        'INVALID_PRICE',
        'Discounted price must be strictly lower than original price',
      );
    }
    assertValidSlotOrThrow(input.pickupStart, input.pickupEnd, {
      requireFuture: true,
    });
    if (new Date(input.bestBefore).getTime() < new Date(input.pickupEnd).getTime()) {
      throw Errors.badRequest('INVALID_EXPIRY', 'bestBefore cannot precede pickupEnd');
    }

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

    const publishImmediately = input.publishImmediately ?? true;
    const merchantRows = await this.db.query<RowDataPacket[]>(
      'SELECT verification_status, fssai_status, fssai_valid_until FROM merchants WHERE id = ? LIMIT 1',
      [merchantId],
    );
    if (publishImmediately && merchantRows[0]) {
      this.assertMerchantComplianceForActive(merchantRows[0]);
    }

    let targetListingId: string;
    const status = publishImmediately ? 'ACTIVE' : 'DRAFT';
    const maxPerOrder = input.maxPerOrder ?? 5;

    const createdResult = await this.db.withTransaction(async (conn) => {
      let replacedSourceRow: RowDataPacket | null = null;
      let updateExistingInPlace = false;

      if (input.replacesListingId) {
        const [sourceRows] = await conn.query<RowDataPacket[]>(
          'SELECT * FROM food_listings WHERE id = ? AND merchant_id = ? FOR UPDATE',
          [input.replacesListingId, merchantId],
        );
        const source = sourceRows[0];
        if (!source) {
          throw Errors.notFound('LISTING_NOT_FOUND', 'Expired listing to republish was not found');
        }
        if (String(source.status) === 'MODERATED_BLOCKED') {
          throw Errors.forbidden(
            'LISTING_MODERATED',
            'Blocked listings cannot be republished without admin restoration',
          );
        }
        await this.merchants.assertStaffCanOperateLocation(
          user,
          merchantId,
          String(source.location_id),
        );

        const [activeOrderRows] = await conn.query<RowDataPacket[]>(
          `SELECT COUNT(*) AS cnt
           FROM order_items oi
           JOIN orders o ON o.id = oi.order_id
           WHERE oi.listing_id = ?
             AND o.status IN ('FEE_PENDING', 'RESERVED', 'PAYMENT_PENDING', 'CONFIRMED')`,
          [input.replacesListingId],
        );
        if (Number(activeOrderRows[0]?.cnt ?? 0) > 0) {
          throw Errors.conflict(
            'LISTING_HAS_ACTIVE_ORDERS',
            'Cannot replace a listing that still has active or confirmed orders awaiting pickup',
          );
        }

        const [orderRefRows] = await conn.query<RowDataPacket[]>(
          'SELECT COUNT(*) AS cnt FROM order_items WHERE listing_id = ?',
          [input.replacesListingId],
        );
        replacedSourceRow = source;
        updateExistingInPlace = Number(orderRefRows[0]?.cnt ?? 0) === 0;
        if (updateExistingInPlace) {
          targetListingId = String(source.id);
        }
      }
      let productId: string;
      let details: {
        title: string;
        description: string;
        category: string;
        listingType: string;
        imageUrl: string;
        portionLabel: string | null;
        storageInstructions: string;
        collectionInstructions: string;
      };
      let resolvedDiet: ReturnType<typeof resolveListingDietary>;

      if (input.productId) {
        const [productRows] = await conn.query<RowDataPacket[]>(
          'SELECT * FROM products WHERE id = ? AND merchant_id = ? FOR UPDATE',
          [input.productId, merchantId],
        );
        const product = productRows[0];
        if (!product) {
          throw Errors.notFound('PRODUCT_NOT_FOUND', 'Product not found for this merchant');
        }
        if (product.archived_at) {
          throw Errors.conflict(
            'PRODUCT_ARCHIVED',
            'Cannot publish a listing from an archived product',
          );
        }

        const mergedDietaryType =
          input.dietaryType ?? (String(product.dietary_type) as DietaryType);
        const mergedAllergens = (input.allergens ??
          parseJsonArray(product.allergens_json)) as Allergen[];
        const mergedTags = (input.dietaryTags ??
          parseJsonArray(product.dietary_tags_json)) as DietaryTag[];

        if (
          input.dietaryType !== undefined ||
          input.allergens !== undefined ||
          input.dietaryTags !== undefined
        ) {
          assertValidFoodSafetyOrThrow({
            dietaryType: mergedDietaryType,
            allergens: mergedAllergens,
            dietaryTags: mergedTags,
          });
        }

        resolvedDiet = resolveListingDietary({
          dietaryType: mergedDietaryType,
          allergens: mergedAllergens,
          dietaryTags: mergedTags,
        });
        productId = String(product.id);
        details = {
          title: input.title ?? String(product.title),
          description: input.description ?? String(product.description),
          category: input.category ?? String(product.category),
          listingType: input.listingType ?? String(product.listing_type),
          imageUrl: input.imageUrl ?? String(product.image_url),
          portionLabel:
            input.portionLabel !== undefined
              ? input.portionLabel ?? null
              : product.portion_label
                ? String(product.portion_label)
                : null,
          storageInstructions:
            input.storageInstructions ?? String(product.storage_instructions),
          collectionInstructions:
            input.collectionInstructions ?? String(product.collection_instructions),
        };
      } else {
        if (
          !input.title ||
          !input.description ||
          !input.category ||
          !input.imageUrl ||
          !input.allergens ||
          !input.dietaryTags ||
          !input.storageInstructions ||
          !input.collectionInstructions
        ) {
          throw Errors.badRequest(
            'PRODUCT_FIELDS_REQUIRED',
            'Product details are required when productId is not provided',
          );
        }
        assertValidFoodSafetyOrThrow({
          dietaryType: input.dietaryType,
          allergens: input.allergens,
          dietaryTags: input.dietaryTags,
        });
        resolvedDiet = resolveListingDietary({
          dietaryType: input.dietaryType,
          allergens: input.allergens,
          dietaryTags: input.dietaryTags,
        });
        const listingType = input.listingType ?? 'ITEM';

        const [existingProduct] = await conn.query<RowDataPacket[]>(
          `SELECT id
           FROM products
           WHERE merchant_id = ?
             AND archived_at IS NULL
             AND title = ?
             AND image_url = ?
             AND category = ?
             AND listing_type = ?
             AND dietary_type = ?
           ORDER BY created_at DESC
           LIMIT 1`,
          [
            merchantId,
            input.title,
            input.imageUrl,
            input.category,
            listingType,
            resolvedDiet.dietaryType,
          ],
        );

        if (existingProduct[0]) {
          productId = String(existingProduct[0].id);
        } else {
          const { title, description, category, imageUrl, storageInstructions, collectionInstructions } = input;
          productId = await insertId('products', productId => conn.execute(
            `INSERT INTO products
              (id, merchant_id, title, description, category, listing_type, dietary_type,
               portion_label, image_url, allergens_json, dietary_tags_json,
               storage_instructions, collection_instructions)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              productId,
              merchantId,
              title,
              description,
              category,
              listingType,
              resolvedDiet.dietaryType,
              input.portionLabel ?? null,
              imageUrl,
              JSON.stringify(resolvedDiet.allergens),
              JSON.stringify(resolvedDiet.dietaryTags),
              storageInstructions,
              collectionInstructions,
            ],
          ));
        }

        details = {
          title: input.title,
          description: input.description,
          category: input.category,
          listingType,
          imageUrl: input.imageUrl,
          portionLabel: input.portionLabel ?? null,
          storageInstructions: input.storageInstructions,
          collectionInstructions: input.collectionInstructions,
        };
      }

      await this.assertNoOverlappingListingSlot(conn, {
        merchantId,
        locationId: input.locationId,
        productId,
        title: details.title,
        pickupStart: new Date(input.pickupStart),
        pickupEnd: new Date(input.pickupEnd),
        excludeListingIds: input.replacesListingId
          ? [input.replacesListingId]
          : [],
      });

      if (updateExistingInPlace) {
        await conn.execute(
          `UPDATE food_listings
           SET product_id = ?,
               location_id = ?,
               title = ?,
               description = ?,
               category = ?,
               listing_type = ?,
               image_url = ?,
               original_price_paise = ?,
               discounted_price_paise = ?,
               total_qty = ?,
               available_qty = ?,
               reserved_qty = 0,
               collected_qty = 0,
               max_per_order = ?,
               pickup_start = ?,
               pickup_end = ?,
               prepared_at = ?,
               best_before = ?,
               allergens_json = ?,
               dietary_tags_json = ?,
               dietary_type = ?,
               storage_instructions = ?,
               collection_instructions = ?,
               batch_code = ?,
               portion_label = ?,
               status = ?,
               archived_at = NULL,
               version = version + 1,
               updated_at = NOW(3)
           WHERE id = ?`,
          [
            productId,
            input.locationId,
            details.title,
            details.description,
            details.category,
            details.listingType,
            details.imageUrl,
            input.originalPricePaise,
            input.discountedPricePaise,
            input.totalQty,
            input.totalQty,
            maxPerOrder,
            new Date(input.pickupStart),
            new Date(input.pickupEnd),
            new Date(input.preparedAt),
            new Date(input.bestBefore),
            JSON.stringify(resolvedDiet.allergens),
            JSON.stringify(resolvedDiet.dietaryTags),
            resolvedDiet.dietaryType,
            details.storageInstructions,
            details.collectionInstructions,
            input.batchCode ?? null,
            details.portionLabel,
            status,
            targetListingId,
          ],
        );
      } else {
        targetListingId = await insertId('food_listings', targetListingId => conn.execute(
          `INSERT INTO food_listings
            (id, merchant_id, product_id, location_id, title, description, category, listing_type, image_url,
             original_price_paise, discounted_price_paise, total_qty, available_qty, reserved_qty, collected_qty,
             max_per_order, pickup_start, pickup_end, prepared_at, best_before,
             allergens_json, dietary_tags_json, dietary_type, storage_instructions, collection_instructions, batch_code, portion_label, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            targetListingId,
            merchantId,
            productId,
            input.locationId,
            details.title,
            details.description,
            details.category,
            details.listingType,
            details.imageUrl,
            input.originalPricePaise,
            input.discountedPricePaise,
            input.totalQty,
            input.totalQty,
            maxPerOrder,
            new Date(input.pickupStart),
            new Date(input.pickupEnd),
            new Date(input.preparedAt),
            new Date(input.bestBefore),
            JSON.stringify(resolvedDiet.allergens),
            JSON.stringify(resolvedDiet.dietaryTags),
            resolvedDiet.dietaryType,
            details.storageInstructions,
            details.collectionInstructions,
            input.batchCode ?? null,
            details.portionLabel,
            status,
          ],
        ));

        if (replacedSourceRow && !replacedSourceRow.archived_at) {
          const prevStatus = String(replacedSourceRow.status);
          const nextOldStatus =
            prevStatus === 'ACTIVE' || prevStatus === 'PAUSED'
              ? 'WITHDRAWN'
              : prevStatus;
          await conn.execute(
            `UPDATE food_listings
             SET archived_at = NOW(3),
                 status = ?,
                 version = version + 1
             WHERE id = ?`,
            [nextOldStatus, String(replacedSourceRow.id)],
          );
          await this.audit.record(
            {
              actorUserId: user.id,
              actorRole: user.role,
              action: 'LISTING_ARCHIVED',
              entityType: 'food_listing',
              entityId: String(replacedSourceRow.id),
              before: { status: prevStatus, archivedAt: null },
              after: {
                status: nextOldStatus,
                archived: true,
                supersededByListingId: targetListingId,
              },
              ipAddress: meta?.ip,
              requestId: meta?.requestId,
            },
            conn,
          );
        }
      }

      await this.audit.record(
        {
          actorUserId: user.id,
          actorRole: user.role,
          action: replacedSourceRow ? 'LISTING_REPUBLISHED' : 'LISTING_CREATED',
          entityType: 'food_listing',
          entityId: targetListingId,
          after: {
            productId,
            title: details.title,
            status,
            totalQty: input.totalQty,
            replacesListingId: input.replacesListingId ?? null,
            inPlaceUpdate: updateExistingInPlace,
          },
          ipAddress: meta?.ip,
          requestId: meta?.requestId,
        },
        conn,
      );

      const [created] = await conn.query<RowDataPacket[]>(
        `SELECT fl.*, ml.name AS location_name
         FROM food_listings fl
         JOIN merchant_locations ml ON ml.id = fl.location_id
         WHERE fl.id = ? LIMIT 1`,
        [targetListingId],
      );
      return {
        mapped: mapListingRow(created[0]!),
        title: details.title,
      };
    });

    if (status === 'ACTIVE') {
      await this.notifyUsualSubscribers(
        createdResult.mapped.id,
        input.locationId,
        createdResult.title,
      );
    }

    return createdResult.mapped;
  }

  private assertListingMutable(
    existing: RowDataPacket,
    blockedMessage: string,
  ): void {
    if (existing.archived_at) {
      throw Errors.conflict(
        'LISTING_ARCHIVED',
        'Archived listings cannot be modified',
      );
    }
    if (existing.status === 'MODERATED_BLOCKED') {
      throw Errors.forbidden('LISTING_MODERATED', blockedMessage);
    }
    const status = String(existing.status ?? '');
    if (status === 'EXPIRED') {
      throw Errors.conflict(
        'LISTING_EXPIRED',
        'Expired listings cannot be modified or reopened',
      );
    }
    if (status === 'WITHDRAWN') {
      throw Errors.conflict(
        'LISTING_WITHDRAWN',
        'Withdrawn listings cannot be modified',
      );
    }
    const nowMs = Date.now();
    const pickupEndMs = existing.pickup_end
      ? new Date(existing.pickup_end).getTime()
      : NaN;
    const bestBeforeMs = existing.best_before
      ? new Date(existing.best_before).getTime()
      : NaN;
    if (
      (Number.isFinite(pickupEndMs) && pickupEndMs <= nowMs) ||
      (Number.isFinite(bestBeforeMs) && bestBeforeMs <= nowMs)
    ) {
      throw Errors.conflict(
        'LISTING_EXPIRED',
        'Listing pickup window or best-before time has passed and it can no longer be changed',
      );
    }
  }

  async updateListing(
    user: AuthUser,
    listingId: string,
    input: UpdateListingInput,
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
      this.assertListingMutable(
        existing,
        'Listing was blocked by platform moderation and cannot be edited',
      );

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

      const existingPickupStartMs = new Date(existing.pickup_start).getTime();
      const existingPickupEndMs = new Date(existing.pickup_end).getTime();
      const pickupStart = input.pickupStart
        ? new Date(input.pickupStart)
        : new Date(existing.pickup_start);
      const pickupEnd = input.pickupEnd
        ? new Date(input.pickupEnd)
        : new Date(existing.pickup_end);
      const bestBefore = input.bestBefore
        ? new Date(input.bestBefore)
        : new Date(existing.best_before);
      const slotChanged =
        pickupStart.getTime() !== existingPickupStartMs ||
        pickupEnd.getTime() !== existingPickupEndMs;

      if (bestBefore.getTime() < pickupEnd.getTime()) {
        throw Errors.badRequest('INVALID_EXPIRY', 'bestBefore cannot precede pickupEnd');
      }

      const [paidOrderRows] = await conn.query<RowDataPacket[]>(
        `SELECT COUNT(*) AS cnt
         FROM order_items oi
         JOIN orders o ON o.id = oi.order_id
         WHERE oi.listing_id = ? AND o.status = 'CONFIRMED'`,
        [listingId],
      );
      const hasPaidOrders = Number(paidOrderRows[0]?.cnt ?? 0) > 0;

      if (slotChanged) {
        if (hasPaidOrders) {
          throw Errors.conflict(
            'SLOT_LOCKED',
            'Pickup slot is locked and cannot be changed once the listing has a confirmed order',
          );
        }
        assertValidSlotOrThrow(pickupStart, pickupEnd, { requireFuture: true });
      }

      const reservedQty = Number(existing.reserved_qty);
      const collectedQty = Number(existing.collected_qty);
      const totalQty = input.totalQty ?? Number(existing.total_qty);

      if (totalQty < reservedQty + collectedQty) {
        throw Errors.conflict(
          'INVALID_INVENTORY_TOTAL',
          `totalQty (${totalQty}) cannot be less than reserved + collected (${reservedQty + collectedQty})`,
        );
      }

      const existingDietaryType = existing.dietary_type
        ? (String(existing.dietary_type) as DietaryType)
        : undefined;
      const existingAllergens = parseJsonArray(existing.allergens_json) as Allergen[];
      const existingTags = parseJsonArray(existing.dietary_tags_json) as DietaryTag[];

      const mergedDietaryType = input.dietaryType ?? existingDietaryType;
      const mergedAllergens = (input.allergens ?? existingAllergens) as Allergen[];
      const mergedTags = (input.dietaryTags ?? existingTags) as DietaryTag[];

      if (
        input.dietaryType !== undefined ||
        input.allergens !== undefined ||
        input.dietaryTags !== undefined
      ) {
        assertValidFoodSafetyOrThrow({
          dietaryType: mergedDietaryType,
          allergens: mergedAllergens,
          dietaryTags: mergedTags,
        });
      }

      const resolvedDiet = resolveListingDietary({
        dietaryType: mergedDietaryType,
        allergens: mergedAllergens,
        dietaryTags: mergedTags,
      });

      if (hasPaidOrders) {
        const existingBestBeforeMs = new Date(existing.best_before).getTime();
        const allergensChanged =
          input.allergens !== undefined &&
          !normalizedSetEq(resolvedDiet.allergens, existingAllergens);
        const dietaryTagsChanged =
          (input.dietaryTags !== undefined || input.dietaryType !== undefined) &&
          (!normalizedSetEq(resolvedDiet.dietaryTags, existingTags) ||
            resolvedDiet.dietaryType !== String(existing.dietary_type || 'VEG'));

        if (
          bestBefore.getTime() < existingBestBeforeMs ||
          allergensChanged ||
          dietaryTagsChanged
        ) {
          throw Errors.conflict(
            'LISTING_HAS_PAID_ORDERS',
            'Cannot move best-before earlier or alter allergens/dietary tags while CONFIRMED orders exist',
          );
        }
      }

      const availableQty = totalQty - reservedQty - collectedQty;

      await this.assertNoOverlappingListingSlot(conn, {
        merchantId,
        locationId: String(existing.location_id),
        productId: String(existing.product_id),
        title: String(input.title ?? existing.title),
        pickupStart,
        pickupEnd,
        excludeListingIds: [listingId],
      });

      let nextStatus = String(existing.status);
      if (nextStatus === 'ACTIVE' && availableQty === 0) nextStatus = 'SOLD_OUT';
      if (nextStatus === 'SOLD_OUT' && availableQty > 0) nextStatus = 'ACTIVE';

      await conn.execute(
        `UPDATE food_listings
         SET title = ?, description = ?, category = ?, listing_type = ?, image_url = ?,
             original_price_paise = ?, discounted_price_paise = ?,
             total_qty = ?, available_qty = ?, max_per_order = ?,
             pickup_start = ?, pickup_end = ?, prepared_at = ?, best_before = ?,
             allergens_json = ?, dietary_tags_json = ?, dietary_type = ?,
             storage_instructions = ?, collection_instructions = ?, batch_code = ?, portion_label = ?,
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
          JSON.stringify(resolvedDiet.allergens),
          JSON.stringify(resolvedDiet.dietaryTags),
          resolvedDiet.dietaryType,
          input.storageInstructions ?? existing.storage_instructions,
          input.collectionInstructions ?? existing.collection_instructions,
          input.batchCode ?? existing.batch_code,
          input.portionLabel !== undefined ? input.portionLabel : existing.portion_label,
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
    const result = await this.db.withTransaction(async (conn) => {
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
      await this.merchants.assertStaffCanOperateLocation(user, merchantId, String(existing.location_id));
      this.assertListingMutable(
        existing,
        'Blocked listings cannot be activated by merchants',
      );
      if (targetStatus === 'ACTIVE') {
        this.assertMerchantComplianceForActive(existing);
        await this.assertNoOverlappingListingSlot(conn, {
          merchantId,
          locationId: String(existing.location_id),
          productId: String(existing.product_id),
          title: String(existing.title),
          pickupStart: new Date(existing.pickup_start),
          pickupEnd: new Date(existing.pickup_end),
          excludeListingIds: [listingId],
        });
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

      return {
        id: listingId,
        status: finalStatus,
        wasInactive: String(existing.status) !== 'ACTIVE',
        locationId: String(existing.location_id),
        title: String(existing.title),
      };
    });

    if (result.status === 'ACTIVE' && result.wasInactive) {
      await this.notifyUsualSubscribers(result.id, result.locationId, result.title);
    }

    return { id: result.id, status: result.status };
  }

  private async assertNoOverlappingListingSlot(
    conn: PoolConnection,
    params: {
      merchantId: string;
      locationId: string;
      productId: string;
      title: string;
      pickupStart: Date;
      pickupEnd: Date;
      excludeListingIds?: string[];
    },
  ): Promise<void> {
    const excludeClause =
      params.excludeListingIds && params.excludeListingIds.length > 0
        ? `AND fl.id NOT IN (${params.excludeListingIds.map(() => '?').join(', ')})`
        : '';
    const sqlParams: Array<string | Date> = [
      params.merchantId,
      params.locationId,
      params.productId,
      params.title,
      params.pickupEnd,
      params.pickupStart,
      ...(params.excludeListingIds ?? []),
    ];

    const [conflicts] = await conn.query<RowDataPacket[]>(
      `SELECT fl.id, fl.title, fl.status, fl.pickup_start, fl.pickup_end, ml.name AS location_name
       FROM food_listings fl
       JOIN merchant_locations ml ON ml.id = fl.location_id
       WHERE fl.merchant_id = ?
         AND fl.location_id = ?
         AND fl.archived_at IS NULL
         AND fl.status IN ('DRAFT', 'ACTIVE', 'PAUSED', 'SOLD_OUT')
         AND fl.pickup_end > NOW(3)
         AND (fl.product_id = ? OR LOWER(TRIM(fl.title)) = LOWER(TRIM(?)))
         AND fl.pickup_start < ?
         AND fl.pickup_end > ?
         ${excludeClause}
       ORDER BY fl.pickup_start ASC
       LIMIT 1
       FOR UPDATE`,
      sqlParams,
    );

    const conflict = conflicts[0];
    if (conflict) {
      const slotStr = `${formatIstDate(conflict.pickup_start)}, ${formatIstTimeRange(
        conflict.pickup_start,
        conflict.pickup_end,
      )}`;
      throw Errors.conflict(
        'LISTING_SLOT_OVERLAP',
        `"${String(conflict.title)}" already has a listing (${slotStr}) at ${String(conflict.location_name)}. Edit that existing listing to adjust stock or price instead of creating a duplicate slot.`,
      );
    }
  }

  async archiveListing(
    user: AuthUser,
    listingId: string,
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

      await this.merchants.assertStaffCanOperateLocation(
        user,
        merchantId,
        String(existing.location_id),
      );

      const [activeOrderRows] = await conn.query<RowDataPacket[]>(
        `SELECT COUNT(*) AS cnt
         FROM order_items oi
         JOIN orders o ON o.id = oi.order_id
         WHERE oi.listing_id = ?
           AND o.status IN ('FEE_PENDING', 'PAYMENT_PENDING', 'CONFIRMED')`,
        [listingId],
      );
      if (Number(activeOrderRows[0]?.cnt ?? 0) > 0) {
        throw Errors.conflict(
          'LISTING_HAS_ACTIVE_ORDERS',
          'Cannot archive a listing with active or confirmed orders awaiting pickup',
        );
      }

      if (!existing.archived_at) {
        const currentStatus = String(existing.status);
        const archivedStatus =
          currentStatus === 'ACTIVE' || currentStatus === 'PAUSED'
            ? 'WITHDRAWN'
            : currentStatus;

        await conn.execute(
          `UPDATE food_listings
           SET archived_at = NOW(3),
               status = ?,
               version = version + 1
           WHERE id = ?`,
          [archivedStatus, listingId],
        );

        await this.audit.record(
          {
            actorUserId: user.id,
            actorRole: user.role,
            action: 'LISTING_ARCHIVED',
            entityType: 'food_listing',
            entityId: listingId,
            before: { status: existing.status, archivedAt: null },
            after: { status: archivedStatus, archived: true },
            ipAddress: meta?.ip,
            requestId: meta?.requestId,
          },
          conn,
        );
      }

      const [updated] = await conn.query<RowDataPacket[]>(
        'SELECT id, status, archived_at FROM food_listings WHERE id = ? LIMIT 1',
        [listingId],
      );
      return {
        id: listingId,
        status: String(updated[0]!.status),
        archived: true,
        archivedAt: updated[0]!.archived_at,
      };
    });
  }
}
