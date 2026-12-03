import crypto from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { hashPassword } from '../../common/crypto';
import { Errors } from '../../common/errors';
import { DatabaseService, pointWkt } from '../../database/database.service';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.types';
import { createLocationSchema, submitDocumentSchema } from '@dezzlr/shared';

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
  payoutAccountMasked: z.string().trim().min(4).max(80).optional(),
});

@Injectable()
export class MerchantsService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuditService) private readonly audit: AuditService,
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
        gstNo: m.gst_no,
        verificationStatus: m.verification_status,
        verificationNotes: m.verification_notes,
        commissionBps: Number(m.commission_bps),
        payoutAccountMasked: m.payout_account_masked,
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
        fileUrl: d.file_url,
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
    if (input.payoutAccountMasked !== undefined) {
      fields.push('payout_account_masked = ?');
      params.push(input.payoutAccountMasked);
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

  async submitDocument(
    user: AuthUser,
    input: z.infer<typeof submitDocumentSchema>,
    meta?: { ip?: string; requestId?: string },
  ) {
    const merchantId = await this.resolveMerchantIdForUser(user);
    const docId = crypto.randomUUID();

    await this.db.withTransaction(async (conn) => {
      await conn.execute(
        `INSERT INTO merchant_documents
          (id, merchant_id, doc_type, document_number, file_name, file_url, status)
         VALUES (?, ?, ?, ?, ?, ?, 'PENDING')`,
        [
          docId,
          merchantId,
          input.docType,
          input.documentNumber,
          input.fileName,
          input.fileUrl,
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
          action: 'MERCHANT_DOCUMENT_SUBMITTED',
          entityType: 'merchant_document',
          entityId: docId,
          after: { merchantId, docType: input.docType, documentNumber: input.documentNumber },
          ipAddress: meta?.ip,
          requestId: meta?.requestId,
        },
        conn,
      );
    });

    return { id: docId, status: 'PENDING' };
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
           SUM(CASE WHEN status IN ('RESERVED', 'PAYMENT_PENDING') THEN 1 ELSE 0 END) AS active_reservations,
           SUM(CASE WHEN status = 'EXPIRED' THEN 1 ELSE 0 END) AS expired_orders,
           SUM(CASE WHEN status = 'REFUNDED' THEN 1 ELSE 0 END) AS refunded_orders,
           COALESCE(SUM(CASE WHEN status IN ('CONFIRMED', 'COLLECTED') THEN subtotal_paise ELSE 0 END), 0) AS gross_revenue_paise,
           COALESCE(SUM(CASE WHEN status IN ('CONFIRMED', 'COLLECTED') THEN platform_fee_paise ELSE 0 END), 0) AS commission_paise,
           COALESCE(SUM(CASE WHEN status IN ('CONFIRMED', 'COLLECTED') THEN merchant_payout_paise ELSE 0 END), 0) AS net_payout_paise
         FROM orders
         WHERE merchant_id = ?`,
        [merchantId],
      ),
      this.db.query<RowDataPacket[]>(
        `SELECT
           COUNT(*) AS total_listings,
           SUM(CASE WHEN status = 'ACTIVE' THEN 1 ELSE 0 END) AS active_listings,
           COALESCE(SUM(total_qty), 0) AS total_units_listed,
           COALESCE(SUM(available_qty), 0) AS available_units,
           COALESCE(SUM(reserved_qty), 0) AS reserved_units,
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
      orders: {
        totalOrders: Number(os.total_orders ?? 0),
        collectedOrders: Number(os.collected_orders ?? 0),
        pendingPickupOrders: Number(os.pending_pickup_orders ?? 0),
        activeReservations: Number(os.active_reservations ?? 0),
        expiredOrders: Number(os.expired_orders ?? 0),
        refundedOrders: Number(os.refunded_orders ?? 0),
      },
      financials: {
        grossRevenuePaise: Number(os.gross_revenue_paise ?? 0),
        commissionPaise: Number(os.commission_paise ?? 0),
        netPayoutPaise: Number(os.net_payout_paise ?? 0),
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

  async getSettlements(user: AuthUser) {
    const merchantId = await this.resolveMerchantIdForUser(user);
    const [settlementRows, pendingRows] = await Promise.all([
      this.db.query<RowDataPacket[]>(
        'SELECT * FROM merchant_settlements WHERE merchant_id = ? ORDER BY created_at DESC',
        [merchantId],
      ),
      this.db.query<RowDataPacket[]>(
        `SELECT
           COUNT(*) AS order_count,
           COALESCE(SUM(subtotal_paise), 0) AS gross_sales_paise,
           COALESCE(SUM(platform_fee_paise), 0) AS commission_paise,
           COALESCE(SUM(merchant_payout_paise), 0) AS net_payout_paise
         FROM orders
         WHERE merchant_id = ? AND status = 'COLLECTED'`,
        [merchantId],
      ),
    ]);

    const unsettled = (pendingRows[0] ?? {}) as Record<string, unknown>;
    const settledSum = settlementRows.reduce(
      (acc, r) => acc + Number(r.net_payout_paise),
      0,
    );

    return {
      summary: {
        totalCollectedGrossPaise: Number(unsettled.gross_sales_paise ?? 0),
        totalCommissionPaise: Number(unsettled.commission_paise ?? 0),
        totalEarnedNetPaise: Number(unsettled.net_payout_paise ?? 0),
        settledNetPaise: settledSum,
        unsettledNetPaise: Math.max(
          0,
          Number(unsettled.net_payout_paise ?? 0) - settledSum,
        ),
        collectedOrderCount: Number(unsettled.order_count ?? 0),
      },
      settlements: settlementRows.map((s) => ({
        id: s.id,
        periodStart: s.period_start,
        periodEnd: s.period_end,
        grossSalesPaise: Number(s.gross_sales_paise),
        platformCommissionPaise: Number(s.platform_commission_paise),
        refundsPaise: Number(s.refunds_paise),
        netPayoutPaise: Number(s.net_payout_paise),
        orderCount: Number(s.order_count),
        status: s.status,
        payoutReference: s.payout_reference,
        settledAt: s.settled_at,
        createdAt: s.created_at,
      })),
    };
  }
}
