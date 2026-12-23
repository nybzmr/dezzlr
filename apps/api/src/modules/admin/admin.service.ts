import {
  Inject,
  Injectable,
} from '@nestjs/common';
import { ReservationsService } from '../reservations/reservations.service';
import { lockPilot, checkShopLimit } from '../platform/pilot';
import { RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import {
  resolveIncidentSchema,
  resolveOrderDisplayMeta,
  ReviewProfileRequestInput,
} from '@dezzlr/shared';
import { smsDay, smsUsage } from '../../common/sms/daily-usage';
import { Errors } from '../../common/errors';
import { PrivateStorageService } from '../../common/storage.service';
import { DatabaseService } from '../../database/database.service';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.types';
import { NotificationsService } from '../notifications/notifications.service';

export const verifyMerchantSchema = z.object({
  status: z.enum(['VERIFIED', 'REJECTED', 'SUSPENDED']),
  notes: z.string().trim().min(3).max(400),
  fssaiValidUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export const moderateListingSchema = z.object({
  action: z.enum(['BLOCK', 'RESTORE']),
  reason: z.string().trim().min(3).max(300),
});

export const resolveTicketSchema = z.object({
  status: z.enum(['IN_REVIEW', 'RESOLVED', 'CLOSED']),
  resolutionNotes: z.string().trim().min(3).max(600),
});

export const updateUserStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'SUSPENDED']).optional(),
  pilotInvited: z.boolean().optional(),
});

@Injectable()
export class AdminService {
  @Inject(ReservationsService) private readonly reservations!: ReservationsService;
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(PrivateStorageService) private readonly storage: PrivateStorageService,
  ) {}

  async getSmsUsage() {
    const day = smsDay();
    const [usage] = await this.db.query<RowDataPacket[]>(
      'SELECT requests FROM sms_daily_usage WHERE ist_day = ?', [day],
    );
    return smsUsage(day, Number(usage?.requests ?? 0));
  }

  async getPlatformAnalytics() {
    const [
      userStats,
      merchantStats,
      listingStats,
      orderStats,
      ticketStats,
      incidentStats,
      jobStats,
      opsQueueStats,
    ] = await Promise.all([
      this.db.query<RowDataPacket[]>(
        `SELECT
           COUNT(*) AS total_users,
           SUM(CASE WHEN role = 'CUSTOMER' THEN 1 ELSE 0 END) AS customers
         FROM users`,
      ),
      this.db.query<RowDataPacket[]>(
        `SELECT
           COUNT(*) AS total_merchants,
           SUM(CASE WHEN verification_status = 'VERIFIED' THEN 1 ELSE 0 END) AS verified_merchants,
           SUM(CASE WHEN verification_status IN ('PENDING', 'UNDER_REVIEW') THEN 1 ELSE 0 END) AS pending_merchants,
           SUM(CASE WHEN fssai_status != 'VERIFIED' OR (fssai_valid_until IS NOT NULL AND fssai_valid_until < CURDATE()) THEN 1 ELSE 0 END) AS fssai_attention
         FROM merchants`,
      ),
      this.db.query<RowDataPacket[]>(
        `SELECT
           SUM(CASE WHEN archived_at IS NULL THEN 1 ELSE 0 END) AS total_listings,
           SUM(CASE WHEN archived_at IS NULL AND status = 'ACTIVE' THEN 1 ELSE 0 END) AS active_listings,
           COALESCE(SUM(collected_qty), 0) AS total_rescued_units
         FROM food_listings`,
      ),
      this.db.query<RowDataPacket[]>(
        `SELECT
           COUNT(*) AS total_orders,
           SUM(CASE WHEN status = 'COLLECTED' THEN 1 ELSE 0 END) AS collected_orders,
           SUM(CASE WHEN status = 'CONFIRMED' THEN 1 ELSE 0 END) AS confirmed_orders,
           SUM(CASE WHEN status = 'EXPIRED' THEN 1 ELSE 0 END) AS expired_orders,
           SUM(CASE WHEN status IN ('REFUNDED', 'REFUND_REQUIRED') THEN 1 ELSE 0 END) AS refunded_orders,
           SUM(CASE WHEN status = 'REFUND_REQUIRED' THEN 1 ELSE 0 END) AS refund_required_orders,
           SUM(CASE WHEN status = 'NO_SHOW_FORFEITED' THEN 1 ELSE 0 END) AS missed_pickups,
           COALESCE(SUM(CASE WHEN reservation_fee_payment_status = 'PAID' THEN reservation_fee_paise ELSE 0 END), 0) AS reservation_fee_revenue_paise,
           COALESCE(SUM(CASE WHEN reservation_fee_payment_status = 'PAID' THEN reservation_fee_tax_paise ELSE 0 END), 0) AS reservation_fee_tax_paise,
           COALESCE(SUM(CASE WHEN reservation_fee_payment_status = 'REFUNDED' THEN reservation_fee_paise + reservation_fee_tax_paise ELSE 0 END), 0) AS refunded_fee_paise,
           COALESCE(SUM(CASE WHEN status = 'COLLECTED' THEN COALESCE(merchant_confirmed_amount_paise, food_subtotal_paise) ELSE 0 END), 0) AS merchant_reported_food_paise,
           COALESCE(SUM(CASE WHEN status IN ('CONFIRMED', 'COLLECTED') THEN food_subtotal_paise ELSE 0 END), 0) AS reserved_food_value_paise
         FROM orders`,
      ),
      this.db.query<RowDataPacket[]>(
        `SELECT COUNT(*) AS open_tickets FROM support_tickets WHERE status IN ('OPEN', 'IN_REVIEW')`,
      ),
      this.db.query<RowDataPacket[]>(
        `SELECT COUNT(*) AS open_incidents FROM food_safety_incidents WHERE status IN ('OPEN', 'INVESTIGATING')`,
      ),
      this.db.query<RowDataPacket[]>(
        `SELECT
           SUM(CASE WHEN status = 'PENDING' THEN 1 ELSE 0 END) AS pending_jobs,
           SUM(CASE WHEN status = 'DEAD_LETTER' THEN 1 ELSE 0 END) AS dead_letter_jobs
         FROM background_jobs`,
      ),
      this.db.query<RowDataPacket[]>(
        `SELECT
           (SELECT COUNT(*) FROM merchant_profile_requests WHERE status = 'PENDING') AS pending_profile_requests,
           (SELECT COUNT(*) FROM order_disputes WHERE status = 'OPEN') AS open_disputes,
           (SELECT COUNT(*) FROM merchant_payables WHERE status = 'ELIGIBLE' AND batch_id IS NULL) AS eligible_payables_count,
           (SELECT COALESCE(SUM(amount_paise), 0) FROM merchant_payables WHERE status = 'ELIGIBLE' AND batch_id IS NULL) AS eligible_payables_paise,
           (SELECT COALESCE(SUM(amount_paise), 0) FROM merchant_payables WHERE status = 'PENDING_HOLD') AS pending_hold_paise,
           (SELECT COUNT(*) FROM merchant_payout_accounts WHERE verified_at IS NULL) AS unverified_payout_accounts,
           (SELECT COUNT(*) FROM payout_batches WHERE status IN ('DRAFT', 'EXPORTED')) AS open_payout_batches`,
      ),
    ]);

    const rescuedUnits = Number(listingStats[0]?.total_rescued_units ?? 0);

    return {
      businessModel: 'RESERVATION_FEE_MARKETPLACE',
      users: {
        total: Number(userStats[0]?.total_users ?? 0),
        customers: Number(userStats[0]?.customers ?? 0),
      },
      merchants: {
        total: Number(merchantStats[0]?.total_merchants ?? 0),
        verified: Number(merchantStats[0]?.verified_merchants ?? 0),
        pendingReview: Number(merchantStats[0]?.pending_merchants ?? 0),
        fssaiAttentionNeeded: Number(merchantStats[0]?.fssai_attention ?? 0),
      },
      listings: {
        total: Number(listingStats[0]?.total_listings ?? 0),
        active: Number(listingStats[0]?.active_listings ?? 0),
        rescuedUnits,
        estimatedFoodSavedKg: Number((rescuedUnits * 0.65).toFixed(1)),
        estimatedCo2AvoidedKg: Number((rescuedUnits * 1.6).toFixed(1)),
      },
      dezzlrRevenue: {
        reservationFeeRevenuePaise: Number(orderStats[0]?.reservation_fee_revenue_paise ?? 0),
        reservationFeeTaxPaise: Number(orderStats[0]?.reservation_fee_tax_paise ?? 0),
        refundedFeePaise: Number(orderStats[0]?.refunded_fee_paise ?? 0),
        label: 'Platform Reservation Fees Collected by Dezzlr',
      },
      merchantDirectFoodMetrics: {
        merchantReportedCollectedPaise: Number(orderStats[0]?.merchant_reported_food_paise ?? 0),
        reservedFoodBasketValuePaise: Number(orderStats[0]?.reserved_food_value_paise ?? 0),
        disclaimer:
          'Merchant-reported direct food value paid offline at pickup; never collected or held by Dezzlr.',
      },
      orders: {
        total: Number(orderStats[0]?.total_orders ?? 0),
        collected: Number(orderStats[0]?.collected_orders ?? 0),
        confirmedPendingPickup: Number(orderStats[0]?.confirmed_orders ?? 0),
        expired: Number(orderStats[0]?.expired_orders ?? 0),
        refunded: Number(orderStats[0]?.refunded_orders ?? 0),
        refundRequired: Number(orderStats[0]?.refund_required_orders ?? 0),
        missedPickups: Number(orderStats[0]?.missed_pickups ?? 0),
      },
      operations: {
        openTickets: Number(ticketStats[0]?.open_tickets ?? 0),
        openIncidents: Number(incidentStats[0]?.open_incidents ?? 0),
        pendingJobs: Number(jobStats[0]?.pending_jobs ?? 0),
        deadLetterJobs: Number(jobStats[0]?.dead_letter_jobs ?? 0),
        pendingProfileRequests: Number(opsQueueStats[0]?.pending_profile_requests ?? 0),
        openDisputes: Number(opsQueueStats[0]?.open_disputes ?? 0),
        refundRequiredOrders: Number(orderStats[0]?.refund_required_orders ?? 0),
        missedPickups: Number(orderStats[0]?.missed_pickups ?? 0),
        eligiblePayablesCount: Number(opsQueueStats[0]?.eligible_payables_count ?? 0),
        eligiblePayablesPaise: Number(opsQueueStats[0]?.eligible_payables_paise ?? 0),
        pendingHoldPayablesPaise: Number(opsQueueStats[0]?.pending_hold_paise ?? 0),
        unverifiedPayoutAccounts: Number(opsQueueStats[0]?.unverified_payout_accounts ?? 0),
        openPayoutBatches: Number(opsQueueStats[0]?.open_payout_batches ?? 0),
      },
    };
  }

  async listMerchants() {
    const [merchants, docs, locations, payoutAccounts] = await Promise.all([
      this.db.query<RowDataPacket[]>(
        `SELECT m.*, u.email AS owner_email, u.full_name AS owner_name, u.phone AS owner_phone
         FROM merchants m
         JOIN users u ON u.id = m.owner_user_id
         ORDER BY FIELD(m.verification_status, 'UNDER_REVIEW', 'PENDING', 'VERIFIED', 'REJECTED', 'SUSPENDED'), m.created_at DESC`,
      ),
      this.db.query<RowDataPacket[]>(
        'SELECT * FROM merchant_documents ORDER BY created_at DESC',
      ),
      this.db.query<RowDataPacket[]>(
        `SELECT id, merchant_id, name, neighborhood, city, is_active FROM merchant_locations`,
      ),
      this.db.query<RowDataPacket[]>(
        `SELECT id, merchant_id, account_holder_name, upi_vpa, bank_ifsc, bank_account_last4,
                verified_at, updated_at
         FROM merchant_payout_accounts`,
      ),
    ]);

    const payoutByMerchant = new Map<string, RowDataPacket>();
    for (const acc of payoutAccounts) {
      payoutByMerchant.set(String(acc.merchant_id), acc);
    }

    return merchants.map((m) => {
      const acc = payoutByMerchant.get(String(m.id));
      return {
        id: String(m.id),
        businessName: String(m.business_name),
        legalName: m.legal_name,
        businessType: String(m.business_type),
        fssaiLicenseNo: String(m.fssai_license_no),
        fssaiValidUntil: m.fssai_valid_until,
        fssaiStatus: String(m.fssai_status ?? 'PENDING'),
        gstNo: m.gst_no,
        contactPhone: m.contact_phone,
        verificationStatus: String(m.verification_status),
        verificationNotes: m.verification_notes,
        ownerName: String(m.owner_name),
        ownerEmail: String(m.owner_email),
        ownerPhone: m.owner_phone,
        reviewFlag: Boolean(m.review_flag),
        reviewFlagReason: m.review_flag_reason ? String(m.review_flag_reason) : null,
        isDemoFixture: Boolean(m.is_demo_fixture),
        verifiedAt: m.verified_at,
        createdAt: m.created_at,
        payoutAccount: acc
          ? {
              id: String(acc.id),
              accountHolderName: String(acc.account_holder_name),
              method: acc.upi_vpa ? ('UPI' as const) : ('BANK' as const),
              upiVpa: acc.upi_vpa ? String(acc.upi_vpa) : null,
              bankIfsc: acc.bank_ifsc ? String(acc.bank_ifsc) : null,
              bankAccountLast4: acc.bank_account_last4
                ? String(acc.bank_account_last4)
                : null,
              verified: Boolean(acc.verified_at),
              verifiedAt: acc.verified_at
                ? new Date(acc.verified_at).toISOString()
                : null,
              updatedAt: new Date(acc.updated_at).toISOString(),
            }
          : null,
        documents: docs
          .filter((d) => String(d.merchant_id) === String(m.id))
          .map((d) => ({
            id: String(d.id),
            docType: String(d.doc_type),
            documentNumber: String(d.document_number),
            fileName: String(d.file_name),
            mimeType: d.mime_type,
            fileSizeBytes: d.file_size_bytes ? Number(d.file_size_bytes) : null,
            hasPrivateFile: Boolean(d.storage_key),
            status: String(d.status),
          })),
        locations: locations
          .filter((l) => String(l.merchant_id) === String(m.id))
          .map((l) => ({
            id: String(l.id),
            name: String(l.name),
            neighborhood: String(l.neighborhood),
            city: String(l.city),
            isActive: Boolean(l.is_active),
          })),
      };
    });
  }

  async readAdminDocumentBinary(docId: string) {
    const rows = await this.db.query<RowDataPacket[]>(
      'SELECT * FROM merchant_documents WHERE id = ? LIMIT 1',
      [docId],
    );
    const doc = rows[0];
    if (!doc || !doc.storage_key) {
      throw Errors.notFound('DOCUMENT_NOT_FOUND', 'Private KYC document binary not found');
    }
    const buffer = await this.storage.readPrivateDocument(String(doc.storage_key));
    return {
      buffer,
      mimeType: String(doc.mime_type || 'application/octet-stream'),
      fileName: String(doc.file_name || 'document'),
    };
  }

  async listProfileRequests(statusFilter?: string) {
    const normalized = statusFilter ? statusFilter.trim().toUpperCase() : '';
    const hasFilter = ['PENDING', 'APPROVED', 'REJECTED'].includes(normalized);
    const rows = await this.db.query<RowDataPacket[]>(
      `SELECT mpr.*, m.business_name AS current_business_name, m.business_type,
              m.public_description AS current_public_description, m.logo_url AS current_logo_url,
              m.cover_image_url AS current_cover_image_url, m.opening_hours_text AS current_opening_hours_text,
              m.public_contact_phone AS current_public_contact_phone,
              u.full_name AS requester_name, u.email AS requester_email
       FROM merchant_profile_requests mpr
       JOIN merchants m ON m.id = mpr.merchant_id
       JOIN users u ON u.id = mpr.requested_by_user_id
       ${hasFilter ? 'WHERE mpr.status = ?' : ''}
       ORDER BY FIELD(mpr.status, 'PENDING', 'APPROVED', 'REJECTED'), mpr.created_at DESC
       LIMIT 100`,
      hasFilter ? [normalized] : [],
    );

    return rows.map((r) => ({
      id: String(r.id),
      merchantId: String(r.merchant_id),
      businessType: String(r.business_type),
      requesterName: String(r.requester_name),
      requesterEmail: String(r.requester_email),
      status: String(r.status),
      reviewNotes: r.review_notes ? String(r.review_notes) : null,
      reviewedAt: r.reviewed_at ?? null,
      createdAt: r.created_at,
      current: {
        businessName: String(r.current_business_name),
        publicDescription: r.current_public_description ? String(r.current_public_description) : null,
        logoUrl: r.current_logo_url ? String(r.current_logo_url) : null,
        coverImageUrl: r.current_cover_image_url ? String(r.current_cover_image_url) : null,
        openingHoursText: r.current_opening_hours_text ? String(r.current_opening_hours_text) : null,
        publicContactPhone: r.current_public_contact_phone ? String(r.current_public_contact_phone) : null,
      },
      requested: {
        businessName: r.business_name ? String(r.business_name) : null,
        publicDescription: r.public_description ? String(r.public_description) : null,
        logoUrl: r.logo_url ? String(r.logo_url) : null,
        coverImageUrl: r.cover_image_url ? String(r.cover_image_url) : null,
        openingHoursText: r.opening_hours_text ? String(r.opening_hours_text) : null,
        publicContactPhone: r.public_contact_phone ? String(r.public_contact_phone) : null,
      },
    }));
  }

  async reviewProfileRequest(
    admin: AuthUser,
    requestId: string,
    input: ReviewProfileRequestInput,
    meta?: { ip?: string; requestId?: string },
  ) {
    return this.db.withTransaction(async (conn) => {
      const [rows] = await conn.query<RowDataPacket[]>(
        `SELECT mpr.*, m.owner_user_id, m.business_name AS current_business_name
         FROM merchant_profile_requests mpr
         JOIN merchants m ON m.id = mpr.merchant_id
         WHERE mpr.id = ?
         LIMIT 1
         FOR UPDATE`,
        [requestId],
      );
      const reqRow = rows[0];
      if (!reqRow) {
        throw Errors.notFound('PROFILE_REQUEST_NOT_FOUND', 'Store profile request not found');
      }
      if (String(reqRow.status) !== 'PENDING') {
        throw Errors.conflict(
          'PROFILE_REQUEST_ALREADY_REVIEWED',
          `This request was already ${String(reqRow.status).toLowerCase()}`,
        );
      }

      const nextStatus = input.action === 'APPROVE' ? 'APPROVED' : 'REJECTED';
      const notes =
        input.notes?.trim() ||
        (input.action === 'APPROVE'
          ? 'Storefront profile changes approved and published.'
          : 'Storefront profile changes rejected.');

      if (input.action === 'APPROVE') {
        await conn.execute(
          `UPDATE merchants
           SET business_name = COALESCE(?, business_name),
               public_description = COALESCE(?, public_description),
               logo_url = COALESCE(?, logo_url),
               cover_image_url = COALESCE(?, cover_image_url),
               opening_hours_text = COALESCE(?, opening_hours_text),
               public_contact_phone = COALESCE(?, public_contact_phone)
           WHERE id = ?`,
          [
            reqRow.business_name ?? null,
            reqRow.public_description ?? null,
            reqRow.logo_url ?? null,
            reqRow.cover_image_url ?? null,
            reqRow.opening_hours_text ?? null,
            reqRow.public_contact_phone ?? null,
            reqRow.merchant_id,
          ],
        );
      }

      await conn.execute(
        `UPDATE merchant_profile_requests
         SET status = ?, reviewed_by_admin_id = ?, review_notes = ?, reviewed_at = NOW(3)
         WHERE id = ?`,
        [nextStatus, admin.id, notes, requestId],
      );

      await this.notifications.create(
        {
          userId: String(reqRow.owner_user_id),
          type: 'MERCHANT_PROFILE_REQUEST_REVIEWED',
          title:
            input.action === 'APPROVE'
              ? 'Storefront profile changes approved'
              : 'Storefront profile changes rejected',
          body: notes,
          metadata: { requestId, status: nextStatus },
        },
        conn,
      );

      await this.audit.record(
        {
          actorUserId: admin.id,
          actorRole: admin.role,
          action: `ADMIN_PROFILE_REQUEST_${nextStatus}`,
          entityType: 'merchant_profile_request',
          entityId: requestId,
          after: { merchantId: reqRow.merchant_id, status: nextStatus, notes },
          ipAddress: meta?.ip,
          requestId: meta?.requestId,
        },
        conn,
      );

      return { id: requestId, status: nextStatus, reviewNotes: notes };
    });
  }

  async verifyMerchant(
    admin: AuthUser,
    merchantId: string,
    input: z.infer<typeof verifyMerchantSchema>,
    meta?: { ip?: string; requestId?: string },
  ) {
    return this.db.withTransaction(async (conn) => {
      const limits = await lockPilot(conn, true);
      const [rows] = await conn.query<RowDataPacket[]>(
        'SELECT * FROM merchants WHERE id = ? FOR UPDATE',
        [merchantId],
      );
      const merchant = rows[0];
      if (!merchant) throw Errors.notFound('MERCHANT_NOT_FOUND', 'Merchant not found');

      const nextFssaiStatus =
        input.status === 'VERIFIED'
          ? 'VERIFIED'
          : input.status === 'SUSPENDED'
            ? 'SUSPENDED'
            : 'PENDING';

      await conn.execute(
        `UPDATE merchants
         SET verification_status = ?,
             fssai_status = ?,
             fssai_valid_until = COALESCE(?, fssai_valid_until),
             verification_notes = ?,
             verified_by_admin_id = ?,
             verified_at = CASE WHEN ? = 'VERIFIED' THEN NOW(3) ELSE verified_at END
         WHERE id = ?`,
        [
          input.status,
          nextFssaiStatus,
          input.fssaiValidUntil ?? null,
          input.notes,
          admin.id,
          input.status,
          merchantId,
        ],
      );

      if (input.status === 'VERIFIED') await checkShopLimit(conn, Number(limits.max_active_shops));
      if (input.status === 'VERIFIED' || input.status === 'REJECTED') {
        await conn.execute(
          `UPDATE merchant_documents
           SET status = ?, reviewed_by_admin_id = ?, reviewed_at = NOW(3), notes = ?
           WHERE merchant_id = ? AND status = 'PENDING'`,
          [
            input.status === 'VERIFIED' ? 'APPROVED' : 'REJECTED',
            admin.id,
            input.notes,
            merchantId,
          ],
        );
      }

      if (input.status === 'SUSPENDED') {
        await conn.execute(
          `UPDATE food_listings SET status = 'PAUSED' WHERE merchant_id = ? AND status = 'ACTIVE'`,
          [merchantId],
        );
      }

      await this.notifications.create(
        {
          userId: String(merchant.owner_user_id),
          type: 'MERCHANT_VERIFICATION_UPDATED',
          title: `Merchant verification: ${input.status}`,
          body: input.notes,
          metadata: { merchantId, status: input.status },
        },
        conn,
      );

      await this.audit.record(
        {
          actorUserId: admin.id,
          actorRole: admin.role,
          action: `MERCHANT_VERIFICATION_${input.status}`,
          entityType: 'merchant',
          entityId: merchantId,
          before: {
            verificationStatus: merchant.verification_status,
            fssaiStatus: merchant.fssai_status,
          },
          after: {
            verificationStatus: input.status,
            fssaiStatus: nextFssaiStatus,
            notes: input.notes,
          },
          ipAddress: meta?.ip,
          requestId: meta?.requestId,
        },
        conn,
      );

      return { id: merchantId, verificationStatus: input.status, fssaiStatus: nextFssaiStatus };
    });
  }

  async listAllListings() {
    const rows = await this.db.query<RowDataPacket[]>(
      `SELECT fl.*, m.business_name, ml.name AS location_name, ml.neighborhood, ml.city
       FROM food_listings fl
       JOIN merchants m ON m.id = fl.merchant_id
       JOIN merchant_locations ml ON ml.id = fl.location_id
       ORDER BY fl.created_at DESC
       LIMIT 100`,
    );
    return rows.map((r) => ({
      id: String(r.id),
      productId: r.product_id ? String(r.product_id) : null,
      title: String(r.title),
      businessName: String(r.business_name),
      locationName: String(r.location_name),
      neighborhood: String(r.neighborhood),
      city: String(r.city),
      category: String(r.category),
      listingType: String(r.listing_type ?? 'ITEM'),
      dietaryType: String(r.dietary_type ?? 'VEG'),
      portionLabel: r.portion_label ? String(r.portion_label) : null,
      originalPricePaise: Number(r.original_price_paise),
      discountedPricePaise: Number(r.discounted_price_paise),
      availableQty: Number(r.available_qty),
      reservedQty: Number(r.reserved_qty),
      collectedQty: Number(r.collected_qty),
      batchCode: r.batch_code,
      status: String(r.status),
      safetyBlocked: Boolean(r.safety_blocked_at),
      moderationReason: r.moderation_reason,
      archivedAt: r.archived_at ?? null,
      pickupEnd: r.pickup_end,
      createdAt: r.created_at,
    }));
  }

  async moderateListing(
    admin: AuthUser,
    listingId: string,
    input: z.infer<typeof moderateListingSchema>,
    meta?: { ip?: string; requestId?: string },
  ) {
    return this.db.withTransaction(async (conn) => {
      if (input.action === 'BLOCK') await this.reservations.recallListing(conn,listingId,admin,input.reason);
      const [rows] = await conn.query<RowDataPacket[]>(
        `SELECT fl.*, m.owner_user_id FROM food_listings fl
         JOIN merchants m ON m.id = fl.merchant_id
         WHERE fl.id = ? FOR UPDATE`,
        [listingId],
      );
      const listing = rows[0];
      if (!listing) throw Errors.notFound('LISTING_NOT_FOUND', 'Listing not found');

      if (input.action === 'RESTORE' && listing.safety_blocked_at) {
        throw Errors.conflict('SAFETY_RECALL','A recalled batch cannot be reopened. Publish a new, safe batch.');
      }
      const nextStatus =
        input.action === 'BLOCK'
          ? 'MODERATED_BLOCKED'
          : Number(listing.available_qty) > 0
            ? 'ACTIVE'
            : 'SOLD_OUT';

      await conn.execute(
        `UPDATE food_listings SET status = ?, moderation_reason = ?, version = version + 1 WHERE id = ?`,
        [nextStatus, input.action === 'BLOCK' ? input.reason : null, listingId],
      );

      await this.notifications.create(
        {
          userId: String(listing.owner_user_id),
          type: 'LISTING_MODERATED',
          title: `Listing "${listing.title}" ${input.action === 'BLOCK' ? 'blocked' : 'restored'}`,
          body: input.reason,
          metadata: { listingId, status: nextStatus },
        },
        conn,
      );

      await this.audit.record(
        {
          actorUserId: admin.id,
          actorRole: admin.role,
          action: `LISTING_MODERATED_${input.action}`,
          entityType: 'food_listing',
          entityId: listingId,
          before: { status: listing.status },
          after: { status: nextStatus, reason: input.reason },
          ipAddress: meta?.ip,
          requestId: meta?.requestId,
        },
        conn,
      );

      return { id: listingId, status: nextStatus };
    });
  }

  async listOrders() {
    const rows = await this.db.query<RowDataPacket[]>(
      `SELECT o.*, c.full_name AS customer_name, c.email AS customer_email,
              m.business_name, ml.name AS location_name,
              (SELECT oe.to_status
               FROM order_events oe
               WHERE oe.order_id = o.id
                 AND oe.to_status IN ('MERCHANT_CANCELLED', 'FOOD_SAFETY_BLOCKED', 'CANCELLED')
               ORDER BY oe.created_at DESC
               LIMIT 1) AS origin_status,
              (SELECT GROUP_CONCAT(CONCAT(oi.quantity, 'x ', oi.title_snapshot) SEPARATOR ', ')
               FROM order_items oi
               WHERE oi.order_id = o.id) AS items_summary
       FROM orders o
       JOIN users c ON c.id = o.customer_id
       JOIN merchants m ON m.id = o.merchant_id
       JOIN merchant_locations ml ON ml.id = o.location_id
       ORDER BY o.created_at DESC
       LIMIT 200`,
    );
    return rows.map((r) => {
      const originStatus = r.origin_status ? String(r.origin_status) : null;
      const displayMeta = resolveOrderDisplayMeta({
        status: String(r.status),
        originStatus,
        paymentStatus: r.reservation_fee_payment_status
          ? String(r.reservation_fee_payment_status)
          : null,
        refundedPaise: Number(r.refunded_paise ?? 0),
      });
      return {
        id: String(r.id),
        orderNumber: String(r.order_number),
        status: String(r.status),
        originStatus,
        displayStatus: displayMeta.displayStatus,
        displayStatusLabel: displayMeta.label,
        refundBadge: displayMeta.refundBadge,
        reservationFeePaymentStatus: String(r.reservation_fee_payment_status ?? 'UNPAID'),
        merchantPaymentStatus: String(r.merchant_payment_status ?? 'UNPAID'),
        merchantConfirmedPaymentMethod: r.merchant_confirmed_payment_method,
        merchantConfirmedAmountPaise:
          r.merchant_confirmed_amount_paise !== null
            ? Number(r.merchant_confirmed_amount_paise)
            : null,
        customerName: String(r.customer_name),
        customerEmail: String(r.customer_email),
        businessName: String(r.business_name),
        locationName: String(r.location_name),
        itemsSummary: r.items_summary ? String(r.items_summary) : null,
        foodSubtotalPaise: Number(r.food_subtotal_paise || r.subtotal_paise),
        reservationFeePaise: Number(r.reservation_fee_paise || 0),
        reservationFeeTaxPaise: Number(r.reservation_fee_tax_paise || 0),
        amountCollectedByDezzlrPaise:
          Number(r.reservation_fee_paise || 0) + Number(r.reservation_fee_tax_paise || 0),
        dezzlrReceiptNumber: r.dezzlr_receipt_number,
        pickupSlotStart: r.pickup_slot_start ?? null,
        pickupSlotEnd: r.pickup_slot_end ?? null,
        confirmedAt: r.confirmed_at,
        collectedAt: r.collected_at,
        createdAt: r.created_at,
      };
    });
  }

  async listUsers() {
    const rows = await this.db.query<RowDataPacket[]>(
      `SELECT id, email, phone, phone_verified_at, preferred_locale, full_name, role, status, pilot_invited, created_at
       FROM users ORDER BY created_at DESC LIMIT 100`,
    );
    return rows.map((r) => ({
      id: String(r.id),
      email: String(r.email),
      phone: r.phone,
      phoneVerified: r.phone_verified_at !== null,
      pilotInvited: Boolean(r.pilot_invited),
      preferredLocale: r.preferred_locale,
      fullName: String(r.full_name),
      role: String(r.role),
      status: String(r.status),
      createdAt: r.created_at,
    }));
  }

  async updateUserStatus(
    admin: AuthUser,
    userId: string,
    input: z.infer<typeof updateUserStatusSchema>,
    meta?: { ip?: string; requestId?: string },
  ) {
    if (admin.id === userId) {
      throw Errors.badRequest('CANNOT_SUSPEND_SELF', 'Admin cannot suspend own account');
    }
    const {status, pilotInvited} = input;
    if (!status && pilotInvited === undefined) throw Errors.badRequest('EMPTY_CHANGE','Select a change.');
    return this.db.withTransaction(async conn => {
      const [rows] = await conn.query<RowDataPacket[]>(
        'SELECT status, role, pilot_invited FROM users WHERE id=? AND deleted_at IS NULL FOR UPDATE',[userId]);
      const current = rows[0];
      if (!current) throw Errors.notFound('USER_NOT_FOUND','User not found');
      if (pilotInvited !== undefined && current.role !== 'CUSTOMER') throw Errors.forbidden();
      const after = {status:status ?? current.status, pilotInvited:pilotInvited ?? Boolean(current.pilot_invited)};
      await conn.execute('UPDATE users SET status=?, pilot_invited=? WHERE id=?',[after.status,after.pilotInvited,userId]);
      await this.audit.record({actorUserId:admin.id,actorRole:admin.role,
        action:status ? 'USER_STATUS_'+status : 'PILOT_INVITATION', entityType:'user',entityId:userId,
        before:current,after,ipAddress:meta?.ip,requestId:meta?.requestId},conn);
      return {id:userId,...after};
    });
  }

  async listTickets() {
    const rows = await this.db.query<RowDataPacket[]>(
      `SELECT t.*, u.full_name AS user_name, u.email AS user_email, o.order_number
       FROM support_tickets t
       JOIN users u ON u.id = t.user_id
       LEFT JOIN orders o ON o.id = t.order_id
       ORDER BY FIELD(t.status, 'OPEN', 'IN_REVIEW', 'RESOLVED', 'CLOSED'), t.created_at DESC
       LIMIT 100`,
    );
    return rows.map((r) => ({
      id: String(r.id),
      userName: String(r.user_name),
      userEmail: String(r.user_email),
      orderId: r.order_id,
      orderNumber: r.order_number,
      category: String(r.category),
      subject: String(r.subject),
      description: String(r.description),
      status: String(r.status),
      resolutionNotes: r.resolution_notes,
      createdAt: r.created_at,
    }));
  }

  async resolveTicket(
    admin: AuthUser,
    ticketId: string,
    input: z.infer<typeof resolveTicketSchema>,
    meta?: { ip?: string; requestId?: string },
  ) {
    const rows = await this.db.query<RowDataPacket[]>(
      'SELECT * FROM support_tickets WHERE id = ? LIMIT 1',
      [ticketId],
    );
    const ticket = rows[0];
    if (!ticket) throw Errors.notFound('TICKET_NOT_FOUND', 'Ticket not found');

    await this.db.execute(
      `UPDATE support_tickets
       SET status = ?, resolution_notes = ?, resolved_by_admin_id = ?
       WHERE id = ?`,
      [input.status, input.resolutionNotes, admin.id, ticketId],
    );

    await this.notifications.create({
      userId: String(ticket.user_id),
      type: 'SUPPORT_TICKET_UPDATED',
      title: `Support ticket "${ticket.subject}" updated (${input.status})`,
      body: input.resolutionNotes,
      metadata: { ticketId, status: input.status },
    });

    await this.audit.record({
      actorUserId: admin.id,
      actorRole: admin.role,
      action: 'SUPPORT_TICKET_UPDATED',
      entityType: 'support_ticket',
      entityId: ticketId,
      before: { status: ticket.status },
      after: input,
      ipAddress: meta?.ip,
      requestId: meta?.requestId,
    });

    return { id: ticketId, ...input };
  }

  async listIncidents() {
    const rows = await this.db.query<RowDataPacket[]>(
      `SELECT fsi.*, m.business_name, u.full_name AS reporter_name, fl.title AS listing_title, o.order_number
       FROM food_safety_incidents fsi
       JOIN merchants m ON m.id = fsi.merchant_id
       JOIN users u ON u.id = fsi.reported_by_user_id
       LEFT JOIN food_listings fl ON fl.id = fsi.listing_id
       LEFT JOIN orders o ON o.id = fsi.order_id
       ORDER BY FIELD(fsi.status, 'OPEN', 'INVESTIGATING', 'ACTION_TAKEN', 'CLOSED'), fsi.created_at DESC
       LIMIT 100`,
    );
    return rows.map((r) => ({
      id: String(r.id),
      orderId: r.order_id,
      orderNumber: r.order_number,
      listingId: r.listing_id,
      listingTitle: r.listing_title,
      merchantId: String(r.merchant_id),
      businessName: String(r.business_name),
      reporterName: String(r.reporter_name),
      severity: String(r.severity),
      summary: String(r.summary),
      status: String(r.status),
      actionTaken: r.action_taken,
      createdAt: r.created_at,
    }));
  }

  async resolveIncident(
    admin: AuthUser,
    incidentId: string,
    input: z.infer<typeof resolveIncidentSchema>,
    meta?: { ip?: string; requestId?: string },
  ) {
    return this.db.withTransaction(async (conn) => {
      const [rows] = await conn.query<RowDataPacket[]>(
        'SELECT * FROM food_safety_incidents WHERE id = ? FOR UPDATE',
        [incidentId],
      );
      const incident = rows[0];
      if (!incident) throw Errors.notFound('INCIDENT_NOT_FOUND', 'Incident not found');

      await conn.execute(
        `UPDATE food_safety_incidents
         SET status = ?, action_taken = ?, resolved_by_admin_id = ?
         WHERE id = ?`,
        [input.status, input.actionTaken, admin.id, incidentId],
      );

      if (input.blockListing) {
        const [links] = await conn.query<RowDataPacket[]>(
          `SELECT id FROM food_listings WHERE id=? AND merchant_id=? AND
            (? IS NULL OR EXISTS(SELECT 1 FROM order_items WHERE order_id=? AND listing_id=?))`,
          [incident.listing_id,incident.merchant_id,incident.order_id,incident.order_id,incident.listing_id]);
        if (!links.length) throw Errors.conflict('INCIDENT_SCOPE','Verify the affected listing before blocking.');
        await this.reservations.recallListing(conn,String(incident.listing_id),admin,input.actionTaken.slice(0,300));
      }

      await this.audit.record(
        {
          actorUserId: admin.id,
          actorRole: admin.role,
          action: 'FOOD_SAFETY_INCIDENT_UPDATED',
          entityType: 'food_safety_incident',
          entityId: incidentId,
          before: { status: incident.status },
          after: input,
          ipAddress: meta?.ip,
          requestId: meta?.requestId,
        },
        conn,
      );

      return { id: incidentId, ...input };
    });
  }

  async listJobs() {
    const rows = await this.db.query<RowDataPacket[]>(
      'SELECT * FROM background_jobs ORDER BY created_at DESC LIMIT 100',
    );
    return rows.map((r) => ({
      id: String(r.id),
      jobType: String(r.job_type),
      dedupeKey: r.dedupe_key,
      status: String(r.status),
      attempts: Number(r.attempts),
      maxAttempts: Number(r.max_attempts),
      runAt: r.run_at,
      lastError: r.last_error,
      completedAt: r.completed_at,
      createdAt: r.created_at,
    }));
  }

  async retryJob(admin: AuthUser, jobId: string) {
    const rows = await this.db.query<RowDataPacket[]>(
      'SELECT id, status FROM background_jobs WHERE id = ? LIMIT 1',
      [jobId],
    );
    if (!rows[0]) throw Errors.notFound('JOB_NOT_FOUND', 'Job not found');
    await this.db.execute(
      `UPDATE background_jobs
       SET status = 'PENDING', attempts = 0, locked_by = NULL, locked_at = NULL, run_at = NOW(3)
       WHERE id = ?`,
      [jobId],
    );
    await this.audit.record({
      actorUserId: admin.id,
      actorRole: admin.role,
      action: 'BACKGROUND_JOB_RETRIED',
      entityType: 'background_job',
      entityId: jobId,
    });
    return { id: jobId, status: 'PENDING' };
  }

  async listAuditLogs() {
    const rows = await this.db.query<RowDataPacket[]>(
      `SELECT al.*, u.email AS actor_email
       FROM audit_logs al
       LEFT JOIN users u ON u.id = al.actor_user_id
       ORDER BY al.created_at DESC
       LIMIT 150`,
    );
    return rows.map((r) => ({
      id: String(r.id),
      actorUserId: r.actor_user_id,
      actorEmail: r.actor_email,
      actorRole: String(r.actor_role),
      action: String(r.action),
      entityType: String(r.entity_type),
      entityId: String(r.entity_id),
      before:
        typeof r.before_json === 'string'
          ? JSON.parse(r.before_json)
          : r.before_json ?? null,
      after:
        typeof r.after_json === 'string'
          ? JSON.parse(r.after_json)
          : r.after_json ?? null,
      requestId: r.request_id,
      createdAt: r.created_at,
    }));
  }
}
