import crypto from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { DOCUMENT_TYPES } from '@dezzlr/shared';
import { hashPassword } from '../../common/crypto';
import { Errors } from '../../common/errors';
import { PrivateStorageService } from '../../common/storage.service';
import { DatabaseService, pointWkt } from '../../database/database.service';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.types';
import { createLocationSchema } from '@dezzlr/shared';

export const createStaffSchema = z.object({
  email: z.string().email().max(190),
  password: z.string().min(8).max(128),
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(8).max(20).optional(),
  locationId: z.string().uuid().nullable().optional(),
  staffRole: z.enum(['MANAGER', 'COUNTER_STAFF']).default('COUNTER_STAFF'),
});

export const updateMerchantSchema = z.object({
  businessName: z.string().trim().min(2).max(160).optional(),
  legalName: z.string().trim().min(2).max(180).optional(),
  contactPhone: z.string().trim().min(8).max(20).optional(),
  fssaiValidUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export const uploadDocFieldsSchema = z.object({
  docType: z.enum(DOCUMENT_TYPES),
  documentNumber: z.string().trim().min(3).max(80),
});

@Injectable()
export class MerchantsService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(PrivateStorageService) private readonly storage: PrivateStorageService,
  ) {}

  async resolveMerchantIdForUser(user: AuthUser): Promise<string> {
    if (user.merchantId) return user.merchantId;
    throw Errors.forbidden('NOT_A_MERCHANT', 'User is not associated with a merchant');
  }

  async assertLocationBelongsToMerchant(
    merchantId: string,
    locationId: string,
  ): Promise<RowDataPacket> {
    const rows = await this.db.query<RowDataPacket[]>(
      'SELECT * FROM merchant_locations WHERE id = ? AND merchant_id = ? LIMIT 1',
      [locationId, merchantId],
    );
    const loc = rows[0];
    if (!loc) {
      throw Errors.forbidden(
        'LOCATION_ACCESS_DENIED',
        'Location does not belong to this merchant',
      );
    }
    return loc;
  }

  async assertStaffCanOperateLocation(
    user: AuthUser,
    merchantId: string,
    locationId: string,
  ): Promise<void> {
    if (user.merchantId !== merchantId) {
      throw Errors.forbidden(
        'MERCHANT_ACCESS_DENIED',
        'Cannot operate on another merchant’s order or location',
      );
    }
    if (user.role === 'MERCHANT_OWNER') return;

    const rows = await this.db.query<RowDataPacket[]>(
      `SELECT location_id FROM merchant_staff
       WHERE user_id = ? AND merchant_id = ? AND is_active = 1
       LIMIT 1`,
      [user.id, merchantId],
    );
    const staff = rows[0];
    if (!staff) {
      throw Errors.forbidden('STAFF_ACCESS_DENIED', 'Inactive or missing staff membership');
    }
    if (staff.location_id && String(staff.location_id) !== locationId) {
      throw Errors.forbidden(
        'LOCATION_SCOPE_DENIED',
        'Staff member is not assigned to this pickup location',
      );
    }
  }

  async getMerchantDashboardProfile(user: AuthUser) {
    const merchantId = await this.resolveMerchantIdForUser(user);
    const [merchantRows, locations, documents, staff] = await Promise.all([
      this.db.query<RowDataPacket[]>(
        'SELECT * FROM merchants WHERE id = ? LIMIT 1',
        [merchantId],
      ),
      this.db.query<RowDataPacket[]>(
        `SELECT id, merchant_id, name, address_line1, neighborhood, city, postal_code,
                CAST(lat AS DOUBLE) AS lat, CAST(lng AS DOUBLE) AS lng,
                phone, pickup_instructions, is_active, CAST(avg_rating AS DOUBLE) AS avg_rating, review_count, created_at
         FROM merchant_locations WHERE merchant_id = ? ORDER BY created_at ASC`,
        [merchantId],
      ),
      this.db.query<RowDataPacket[]>(
        'SELECT * FROM merchant_documents WHERE merchant_id = ? ORDER BY created_at DESC',
        [merchantId],
      ),
      this.db.query<RowDataPacket[]>(
        `SELECT ms.id, ms.user_id, ms.location_id, ms.staff_role, ms.is_active, ms.created_at,
                u.email, u.full_name, u.phone, ml.name AS location_name
         FROM merchant_staff ms
         JOIN users u ON u.id = ms.user_id
         LEFT JOIN merchant_locations ml ON ml.id = ms.location_id
         WHERE ms.merchant_id = ?
         ORDER BY ms.created_at ASC`,
        [merchantId],
      ),
    ]);

    const m = merchantRows[0];
    if (!m) throw Errors.notFound('MERCHANT_NOT_FOUND', 'Merchant profile not found');

    return {
      merchant: {
        id: m.id,
        businessName: m.business_name,
        legalName: m.legal_name,
        businessType: m.business_type,
        fssaiLicenseNo: m.fssai_license_no,
        fssaiValidUntil: m.fssai_valid_until,
        fssaiStatus: m.fssai_status,
        gstNo: m.gst_no,
        contactPhone: m.contact_phone,
        verificationStatus: m.verification_status,
        verificationNotes: m.verification_notes,
        verifiedAt: m.verified_at,
        createdAt: m.created_at,
      },
      locations: locations.map((l) => ({
        id: l.id,
        name: l.name,
        addressLine1: l.address_line1,
        neighborhood: l.neighborhood,
        city: l.city,
        postalCode: l.postal_code,
        lat: Number(l.lat),
        lng: Number(l.lng),
        phone: l.phone,
        pickupInstructions: l.pickup_instructions,
        isActive: Boolean(l.is_active),
        avgRating: Number(l.avg_rating),
        reviewCount: Number(l.review_count),
      })),
      documents: documents.map((d) => ({
        id: d.id,
        docType: d.doc_type,
        documentNumber: d.document_number,
        fileName: d.file_name,
        mimeType: d.mime_type,
        fileSizeBytes: d.file_size_bytes ? Number(d.file_size_bytes) : null,
        hasPrivateFile: Boolean(d.storage_key),
        status: d.status,
        notes: d.notes,
        reviewedAt: d.reviewed_at,
        createdAt: d.created_at,
      })),
      staff: staff.map((s) => ({
        id: s.id,
        userId: s.user_id,
        fullName: s.full_name,
        email: s.email,
        phone: s.phone,
        staffRole: s.staff_role,
        locationId: s.location_id,
        locationName: s.location_name,
        isActive: Boolean(s.is_active),
      })),
    };
  }

  async updateMerchant(
    user: AuthUser,
    input: z.infer<typeof updateMerchantSchema>,
    meta?: { ip?: string; requestId?: string },
  ) {
    const merchantId = await this.resolveMerchantIdForUser(user);
    const fields: string[] = [];
    const params: unknown[] = [];

    if (input.businessName !== undefined) {
      fields.push('business_name = ?');
      params.push(input.businessName);
    }
    if (input.legalName !== undefined) {
      fields.push('legal_name = ?');
      params.push(input.legalName);
    }
    if (input.contactPhone !== undefined) {
      fields.push('contact_phone = ?');
      params.push(input.contactPhone);
    }
    if (input.fssaiValidUntil !== undefined) {
      fields.push('fssai_valid_until = ?');
      params.push(input.fssaiValidUntil);
    }

    if (fields.length > 0) {
      params.push(merchantId);
      await this.db.execute(
        `UPDATE merchants SET ${fields.join(', ')} WHERE id = ?`,
        params,
      );
      await this.audit.record({
        actorUserId: user.id,
        actorRole: user.role,
        action: 'MERCHANT_UPDATED',
        entityType: 'merchant',
        entityId: merchantId,
        after: input,
        ipAddress: meta?.ip,
        requestId: meta?.requestId,
      });
    }
    return this.getMerchantDashboardProfile(user);
  }

  async uploadPrivateDocument(
    user: AuthUser,
    fields: z.infer<typeof uploadDocFieldsSchema>,
    file: { originalname: string; mimetype: string; buffer: Buffer },
    meta?: { ip?: string; requestId?: string },
  ) {
    const merchantId = await this.resolveMerchantIdForUser(user);
    const saved = await this.storage.savePrivateDocument({
      merchantId,
      originalName: file.originalname,
      declaredMimeType: file.mimetype,
      buffer: file.buffer,
    });

    const docId = crypto.randomUUID();
    await this.db.withTransaction(async (conn) => {
      await conn.execute(
        `INSERT INTO merchant_documents
          (id, merchant_id, doc_type, document_number, file_name, storage_key, mime_type, file_size_bytes, sha256_hex, file_url, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'PENDING')`,
        [
          docId,
          merchantId,
          fields.docType,
          fields.documentNumber,
          file.originalname.slice(0, 180),
          saved.storageKey,
          saved.mimeType,
          saved.fileSizeBytes,
          saved.sha256Hex,
        ],
      );

      await conn.execute(
        `UPDATE merchants
         SET verification_status = CASE
           WHEN verification_status IN ('PENDING', 'REJECTED') THEN 'UNDER_REVIEW'
           ELSE verification_status
         END
         WHERE id = ?`,
        [merchantId],
      );

      await this.audit.record(
        {
          actorUserId: user.id,
          actorRole: user.role,
          action: 'MERCHANT_DOCUMENT_UPLOADED',
          entityType: 'merchant_document',
          entityId: docId,
          after: {
            merchantId,
            docType: fields.docType,
            mimeType: saved.mimeType,
            fileSizeBytes: saved.fileSizeBytes,
          },
          ipAddress: meta?.ip,
          requestId: meta?.requestId,
        },
        conn,
      );
    });

    return {
      id: docId,
      docType: fields.docType,
      documentNumber: fields.documentNumber,
      mimeType: saved.mimeType,
      fileSizeBytes: saved.fileSizeBytes,
      status: 'PENDING',
    };
  }

  async readMerchantDocumentBinary(user: AuthUser, docId: string) {
    const merchantId = await this.resolveMerchantIdForUser(user);
    const rows = await this.db.query<RowDataPacket[]>(
      'SELECT * FROM merchant_documents WHERE id = ? AND merchant_id = ? LIMIT 1',
      [docId, merchantId],
    );
    const doc = rows[0];
    if (!doc || !doc.storage_key) {
      throw Errors.notFound('DOCUMENT_NOT_FOUND', 'Document file not found');
    }
    const buffer = await this.storage.readPrivateDocument(String(doc.storage_key));
    return {
      buffer,
      mimeType: String(doc.mime_type || 'application/octet-stream'),
      fileName: String(doc.file_name || 'document'),
    };
  }

  async createLocation(
    user: AuthUser,
    input: z.infer<typeof createLocationSchema>,
    meta?: { ip?: string; requestId?: string },
  ) {
    const merchantId = await this.resolveMerchantIdForUser(user);
    const locationId = crypto.randomUUID();
    await this.db.execute(
      `INSERT INTO merchant_locations
        (id, merchant_id, name, address_line1, neighborhood, city, postal_code, lat, lng, location, phone, pickup_instructions, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ST_GeomFromText(?, 4326, 'axis-order=long-lat'), ?, ?, 1)`,
      [
        locationId,
        merchantId,
        input.name,
        input.addressLine1,
        input.neighborhood,
        input.city,
        input.postalCode,
        input.lat,
        input.lng,
        pointWkt(input.lng, input.lat),
        input.phone ?? null,
        input.pickupInstructions,
      ],
    );

    await this.audit.record({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'LOCATION_CREATED',
      entityType: 'merchant_location',
      entityId: locationId,
      after: { merchantId, name: input.name, city: input.city },
      ipAddress: meta?.ip,
      requestId: meta?.requestId,
    });

    return { id: locationId };
  }

  async toggleLocationActive(
    user: AuthUser,
    locationId: string,
    isActive: boolean,
  ) {
    const merchantId = await this.resolveMerchantIdForUser(user);
    await this.assertLocationBelongsToMerchant(merchantId, locationId);
    await this.db.execute(
      'UPDATE merchant_locations SET is_active = ? WHERE id = ? AND merchant_id = ?',
      [isActive ? 1 : 0, locationId, merchantId],
    );
    return { id: locationId, isActive };
  }

  async createStaffMember(
    user: AuthUser,
    input: z.infer<typeof createStaffSchema>,
    meta?: { ip?: string; requestId?: string },
  ) {
    const merchantId = await this.resolveMerchantIdForUser(user);
    if (input.locationId) {
      await this.assertLocationBelongsToMerchant(merchantId, input.locationId);
    }

    const email = input.email.toLowerCase().trim();
    const existing = await this.db.query<RowDataPacket[]>(
      'SELECT id FROM users WHERE email = ? LIMIT 1',
      [email],
    );
    if (existing.length > 0) {
      throw Errors.conflict('EMAIL_EXISTS', 'A user with this email already exists');
    }

    const staffUserId = crypto.randomUUID();
    const membershipId = crypto.randomUUID();

    await this.db.withTransaction(async (conn) => {
      await conn.execute(
        `INSERT INTO users (id, email, phone, password_hash, full_name, role, status)
         VALUES (?, ?, ?, ?, ?, 'MERCHANT_STAFF', 'ACTIVE')`,
        [
          staffUserId,
          email,
          input.phone ?? null,
          hashPassword(input.password),
          input.fullName,
        ],
      );
      await conn.execute(
        `INSERT INTO merchant_staff (id, merchant_id, location_id, user_id, staff_role, is_active)
         VALUES (?, ?, ?, ?, ?, 1)`,
        [
          membershipId,
          merchantId,
          input.locationId ?? null,
          staffUserId,
          input.staffRole,
        ],
      );
      await this.audit.record(
        {
          actorUserId: user.id,
          actorRole: user.role,
          action: 'MERCHANT_STAFF_CREATED',
          entityType: 'merchant_staff',
          entityId: membershipId,
          after: { email, staffRole: input.staffRole, locationId: input.locationId ?? null },
          ipAddress: meta?.ip,
          requestId: meta?.requestId,
        },
        conn,
      );
    });

    return { id: membershipId, userId: staffUserId, email, staffRole: input.staffRole };
  }

  async getAnalytics(user: AuthUser) {
    const merchantId = await this.resolveMerchantIdForUser(user);
    const [orderStatsRows, inventoryRows, topListings] = await Promise.all([
      this.db.query<RowDataPacket[]>(
        `SELECT
           COUNT(*) AS total_orders,
           SUM(CASE WHEN status = 'COLLECTED' THEN 1 ELSE 0 END) AS collected_orders,
           SUM(CASE WHEN status = 'CONFIRMED' THEN 1 ELSE 0 END) AS pending_pickup_orders,
           SUM(CASE WHEN status IN ('FEE_PENDING', 'RESERVED', 'PAYMENT_PENDING') THEN 1 ELSE 0 END) AS active_holds,
           SUM(CASE WHEN status = 'EXPIRED' THEN 1 ELSE 0 END) AS expired_orders,
           SUM(CASE WHEN status = 'MERCHANT_CANCELLED' THEN 1 ELSE 0 END) AS merchant_cancelled_orders,
           SUM(CASE WHEN status = 'REFUNDED' THEN 1 ELSE 0 END) AS refunded_orders,
           SUM(CASE WHEN status = 'NO_SHOW' THEN 1 ELSE 0 END) AS no_show_pending_orders,
           SUM(CASE WHEN status = 'NO_SHOW_FORFEITED' THEN 1 ELSE 0 END) AS no_show_forfeited_orders,
           COALESCE(SUM(CASE WHEN status = 'COLLECTED' THEN COALESCE(merchant_confirmed_amount_paise, food_subtotal_paise) ELSE 0 END), 0) AS direct_food_collected_paise,
           COALESCE(SUM(CASE WHEN status = 'COLLECTED' AND merchant_confirmed_payment_method = 'UPI' THEN COALESCE(merchant_confirmed_amount_paise, food_subtotal_paise) ELSE 0 END), 0) AS direct_upi_paise,
           COALESCE(SUM(CASE WHEN status = 'COLLECTED' AND merchant_confirmed_payment_method = 'CASH' THEN COALESCE(merchant_confirmed_amount_paise, food_subtotal_paise) ELSE 0 END), 0) AS direct_cash_paise,
           COALESCE(SUM(CASE WHEN status = 'COLLECTED' AND merchant_confirmed_payment_method = 'CARD_OTHER' THEN COALESCE(merchant_confirmed_amount_paise, food_subtotal_paise) ELSE 0 END), 0) AS direct_card_other_paise,
           COALESCE(SUM(CASE WHEN status IN ('CONFIRMED', 'COLLECTED') THEN food_subtotal_paise ELSE 0 END), 0) AS reserved_food_value_paise,
           COALESCE(SUM(CASE WHEN status IN ('CONFIRMED', 'COLLECTED') THEN food_subtotal_paise ELSE 0 END), 0) AS prepaid_sales_paise,
           COALESCE(SUM(CASE WHEN status = 'COLLECTED' THEN food_subtotal_paise ELSE 0 END), 0) AS collected_sales_paise,
           COALESCE(SUM(CASE WHEN status = 'NO_SHOW_FORFEITED' OR settlement_outcome = 'FORFEITED_TO_MERCHANT' THEN food_subtotal_paise ELSE 0 END), 0) AS no_show_forfeits_paise,
           COALESCE(SUM(COALESCE(refunded_paise, 0)), 0) AS refunds_paise,
           COALESCE(SUM(CASE WHEN reservation_fee_payment_status IN ('PAID', 'REFUND_PENDING', 'REFUNDED') THEN COALESCE(reservation_fee_paise, 0) + COALESCE(reservation_fee_tax_paise, 0) ELSE 0 END), 0) AS platform_fees_paise
         FROM orders
         WHERE merchant_id = ?`,
        [merchantId],
      ),
      this.db.query<RowDataPacket[]>(
        `SELECT
           COUNT(*) AS total_listings,
           SUM(CASE WHEN status = 'ACTIVE' AND pickup_end > NOW(3) AND best_before > NOW(3) THEN 1 ELSE 0 END) AS active_listings,
           COALESCE(SUM(CASE WHEN status NOT IN ('EXPIRED', 'WITHDRAWN', 'MODERATED_BLOCKED') AND pickup_end > NOW(3) AND best_before > NOW(3) THEN total_qty ELSE 0 END), 0) AS total_units_listed,
           COALESCE(SUM(CASE WHEN status NOT IN ('EXPIRED', 'WITHDRAWN', 'MODERATED_BLOCKED') AND pickup_end > NOW(3) AND best_before > NOW(3) THEN available_qty ELSE 0 END), 0) AS available_units,
           COALESCE(SUM(CASE WHEN status NOT IN ('EXPIRED', 'WITHDRAWN', 'MODERATED_BLOCKED') AND pickup_end > NOW(3) AND best_before > NOW(3) THEN reserved_qty ELSE 0 END), 0) AS reserved_units,
           COALESCE(SUM(collected_qty), 0) AS rescued_units
         FROM food_listings
         WHERE merchant_id = ?`,
        [merchantId],
      ),
      this.db.query<RowDataPacket[]>(
        `SELECT fl.id, fl.title, fl.category, fl.total_qty, fl.available_qty, fl.reserved_qty, fl.collected_qty,
                fl.discounted_price_paise, fl.original_price_paise, fl.status
         FROM food_listings fl
         WHERE fl.merchant_id = ?
         ORDER BY fl.collected_qty DESC, fl.created_at DESC
         LIMIT 10`,
        [merchantId],
      ),
    ]);

    const os = (orderStatsRows[0] ?? {}) as Record<string, unknown>;
    const inv = (inventoryRows[0] ?? {}) as Record<string, unknown>;
    const rescuedUnits = Number(inv.rescued_units ?? 0);

    return {
      businessModel: 'RESERVATION_FEE_MARKETPLACE',
      orders: {
        totalOrders: Number(os.total_orders ?? 0),
        collectedOrders: Number(os.collected_orders ?? 0),
        pendingPickupOrders: Number(os.pending_pickup_orders ?? 0),
        activeReservations: Number(os.active_holds ?? 0),
        expiredOrders: Number(os.expired_orders ?? 0),
        merchantCancelledOrders: Number(os.merchant_cancelled_orders ?? 0),
        refundedOrders: Number(os.refunded_orders ?? 0),
        noShowPendingOrders: Number(os.no_show_pending_orders ?? 0),
        noShowForfeitedOrders: Number(os.no_show_forfeited_orders ?? 0),
      },
      prepaidSummary: {
        prepaidSalesPaise: Number(os.prepaid_sales_paise ?? 0),
        collectedSalesPaise: Number(os.collected_sales_paise ?? 0),
        noShowForfeitsPaise: Number(os.no_show_forfeits_paise ?? 0),
        refundsPaise: Number(os.refunds_paise ?? 0),
        platformFeesPaise: Number(os.platform_fees_paise ?? 0),
        noShowPendingOrders: Number(os.no_show_pending_orders ?? 0),
        noShowForfeitedOrders: Number(os.no_show_forfeited_orders ?? 0),
      },
      directFoodCollection: {
        merchantReportedCollectedPaise: Number(os.direct_food_collected_paise ?? 0),
        upiConfirmedPaise: Number(os.direct_upi_paise ?? 0),
        cashConfirmedPaise: Number(os.direct_cash_paise ?? 0),
        cardOtherConfirmedPaise: Number(os.direct_card_other_paise ?? 0),
        reservedFoodBasketValuePaise: Number(os.reserved_food_value_paise ?? 0),
        disclaimer:
          'Food proceeds are collected directly by your store at pickup (UPI/cash/card). Dezzlr never collects or holds food-order funds.',
      },
      inventory: {
        totalListings: Number(inv.total_listings ?? 0),
        activeListings: Number(inv.active_listings ?? 0),
        totalUnitsListed: Number(inv.total_units_listed ?? 0),
        availableUnits: Number(inv.available_units ?? 0),
        reservedUnits: Number(inv.reserved_units ?? 0),
        rescuedUnits,
        estimatedFoodSavedKg: Number((rescuedUnits * 0.65).toFixed(1)),
        estimatedCo2AvoidedKg: Number((rescuedUnits * 1.6).toFixed(1)),
      },
      topListings: topListings.map((l) => ({
        id: l.id,
        title: l.title,
        category: l.category,
        totalQty: Number(l.total_qty),
        availableQty: Number(l.available_qty),
        reservedQty: Number(l.reserved_qty),
        collectedQty: Number(l.collected_qty),
        discountedPricePaise: Number(l.discounted_price_paise),
        originalPricePaise: Number(l.original_price_paise),
        status: l.status,
      })),
    };
  }
}
