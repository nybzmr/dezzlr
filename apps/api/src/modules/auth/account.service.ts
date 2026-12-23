import crypto from 'node:crypto';
import { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { PRIVACY_NOTICE_VERSION, SupportedLocale, UpdateProfileInput, UserDietPreference } from '@dezzlr/shared';
import { Errors } from '../../common/errors';
import { retryUnique } from '../../database/identifiers';
import { DatabaseService, SqlExecutor } from '../../database/database.service';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';

export async function assignReferral(conn: SqlExecutor, userId: string): Promise<string> {
  return retryUnique(['users.uq_users_referral_code'], async () => {
    const code = `DZ${crypto.randomBytes(8).toString('hex').toUpperCase()}`;
    const [result] = await conn.execute<ResultSetHeader>(
      'UPDATE users SET referral_code = ? WHERE id = ? AND referral_code IS NULL',
      [code, userId],
    );
    if (result.affectedRows) return code;
    // A concurrent profile read may have won the conditional update.
    const [rows] = await conn.query<RowDataPacket[]>('SELECT referral_code FROM users WHERE id = ?', [userId]);
    if (!rows[0]?.referral_code) throw Errors.notFound('USER_NOT_FOUND', 'User not found');
    return String(rows[0].referral_code);
  });
}

export class AccountService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService | undefined,
    private readonly sendSecurityNoticeBestEffort: (email: string, fullName: string, title: string, body: string) => void,
  ) {}

  async updatePreferences(userId: string, preferredLocale: SupportedLocale) {
    await this.db.execute('UPDATE users SET preferred_locale = ? WHERE id = ?', [
      preferredLocale,
      userId,
    ]);
    return { preferredLocale };
  }

  async deleteCustomerAccount(
    userId: string,
    meta?: { ip?: string; requestId?: string },
  ): Promise<{ deleted: true; userId: string }> {
    return this.db.withTransaction(async (conn) => {
      const [userRows] = await conn.query<RowDataPacket[]>(
        'SELECT id, role, status FROM users WHERE id = ? LIMIT 1 FOR UPDATE',
        [userId],
      );
      const user = userRows[0];
      if (!user) {
        throw Errors.notFound('USER_NOT_FOUND', 'User not found');
      }
      if (String(user.role) !== 'CUSTOMER') {
        throw Errors.forbidden(
          'FORBIDDEN',
          'Only customer accounts can be deleted via this endpoint',
        );
      }

      const [blockingOrderRows] = await conn.query<RowDataPacket[]>(
        `SELECT id, status, dispute_status
         FROM orders
         WHERE customer_id = ?
           AND (
             status IN ('RESERVED', 'FEE_PENDING', 'PAYMENT_PENDING', 'CONFIRMED')
             OR dispute_status = 'OPEN'
           )
         LIMIT 1
         FOR UPDATE`,
        [userId],
      );
      if (blockingOrderRows.length > 0) {
        throw Errors.conflict(
          'ACCOUNT_DELETE_BLOCKED',
          'Cannot delete your account while you have active holds, confirmed pickups, or an open dispute.',
        );
      }

      const [openDisputeRows] = await conn.query<RowDataPacket[]>(
        `SELECT id FROM order_disputes
         WHERE customer_id = ? AND status = 'OPEN'
         LIMIT 1
         FOR UPDATE`,
        [userId],
      );
      if (openDisputeRows.length > 0) {
        throw Errors.conflict(
          'ACCOUNT_DELETE_BLOCKED',
          'Cannot delete your account while you have an open dispute.',
        );
      }

      const anonymizedEmail = `deleted+${userId}@invalid`;
      await conn.execute(
        `UPDATE users
         SET full_name = 'Deleted user',
             email = ?,
             email_verified_at = NULL,
             google_sub = NULL,
             avatar_url = NULL,
             phone = NULL,
             verified_phone = NULL,
             phone_verified_at = NULL,
             preferred_city = NULL,
             preferred_locality_id = NULL,
             preferred_address = NULL,
             preferred_lat = NULL,
             preferred_lng = NULL,
             notifications_enabled = 0, deleted_at = NOW(3), pilot_invited=0,
             referral_code=NULL, referred_by_user_id=NULL, referred_at=NULL,
             diet_preference='ALL', preferred_locale='en',
             password_hash = '!DELETED_ACCOUNT',
             status = 'SUSPENDED'
         WHERE id = ?`,
        [anonymizedEmail, userId],
      );

      await conn.execute('UPDATE users SET referred_by_user_id=NULL,referred_at=NULL WHERE referred_by_user_id=?',[userId]);
      await conn.execute('DELETE FROM notifications WHERE user_id=?',[userId]);
      await conn.execute(`DELETE FROM background_jobs WHERE job_type='NOTIFY_USER'
        AND JSON_UNQUOTE(JSON_EXTRACT(payload_json,'$.userId'))=?`,[userId]);
      await conn.execute(`UPDATE audit_logs SET before_json=NULL,after_json=NULL,ip_address=NULL
        WHERE actor_user_id=? OR (entity_type='user' AND entity_id=?)`,[userId,userId]);
      await conn.execute("UPDATE reviews SET comment='' WHERE customer_id=?",[userId]);
      await conn.execute(`UPDATE support_tickets SET subject='Deleted',description='Deleted',resolution_notes=NULL
        WHERE user_id=? AND status IN ('RESOLVED','CLOSED')`,[userId]);
      await conn.execute("UPDATE order_disputes SET description='Deleted' WHERE customer_id=?",[userId]);
      // Keep normalized ledger fields, provider references, claim/dedupe keys and retry state.
      await conn.execute(`UPDATE payment_webhook_events e JOIN payment_attempts p
        ON e.gateway_order_id=p.gateway_order_id OR e.gateway_payment_id=p.gateway_payment_id
        JOIN orders o ON o.id=p.order_id SET e.payload_json=JSON_OBJECT() WHERE o.customer_id=?`,[userId]);
      await conn.execute(`UPDATE payment_attempts p JOIN orders o ON o.id=p.order_id
        SET p.raw_response_json=NULL WHERE o.customer_id=? AND p.provider='RAZORPAY'`,[userId]);
      await conn.execute('DELETE FROM user_favorites WHERE user_id = ?', [userId]);
      await conn.execute('DELETE FROM push_tokens WHERE user_id = ?', [userId]);
      await conn.execute(
        'DELETE FROM phone_verification_otps WHERE user_id = ?',
        [userId],
      );
      await conn.execute(
        'DELETE FROM email_verification_otps WHERE user_id = ?',
        [userId],
      );
      await conn.execute(
        'DELETE FROM password_reset_otps WHERE user_id = ?',
        [userId],
      );
      await conn.execute(
        'DELETE FROM password_reset_tokens WHERE user_id = ?',
        [userId],
      );
      await conn.execute(
        'UPDATE refresh_tokens SET revoked_at = NOW(3) WHERE user_id = ? AND revoked_at IS NULL',
        [userId],
      );

      await this.audit.record(
        {
          actorUserId: userId,
          actorRole: 'CUSTOMER',
          action: 'CUSTOMER_ACCOUNT_DELETED',
          entityType: 'user',
          entityId: userId,
          requestId: meta?.requestId,
        },
        conn,
      );

      return { deleted: true as const, userId };
    });
  }

  async updateProfile(
    userId: string,
    input: UpdateProfileInput,
    meta?: { ip?: string; requestId?: string },
  ) {
    let previousVerifiedEmail: { email: string; fullName: string; nextEmail: string } | null = null;

    await this.db.withTransaction(async (conn) => {
      const [rows] = await conn.query<RowDataPacket[]>(
        'SELECT id, email, email_verified_at, full_name, role, preferred_locale, diet_preference, preferred_city, preferred_locality_id, preferred_address, preferred_lat, preferred_lng, notifications_enabled FROM users WHERE id = ? AND deleted_at IS NULL LIMIT 1 FOR UPDATE',
        [userId],
      );
      const current = rows[0];
      if (!current) {
        throw Errors.notFound('USER_NOT_FOUND', 'User not found');
      }

      if (input.noticeVersion) await conn.execute(
        "INSERT INTO consent_events (user_id,purpose,version,granted) VALUES (?,'PRIVACY_NOTICE',?,1)",[userId,input.noticeVersion]);
      if (input.notificationsEnabled !== undefined) {
        await conn.execute("INSERT INTO consent_events (user_id,purpose,version,granted) VALUES (?,'ALERTS',?,?)",
          [userId,PRIVACY_NOTICE_VERSION,input.notificationsEnabled]);
        if (!input.notificationsEnabled) await conn.execute('DELETE FROM push_tokens WHERE user_id=?',[userId]);
      }
      const prevEmail = String(current.email);
      const nextEmail =
        input.email !== undefined
          ? input.email.toLowerCase().trim()
          : prevEmail;
      const emailChanged = nextEmail !== prevEmail;

      if (emailChanged) {
        const [dup] = await conn.query<RowDataPacket[]>(
          'SELECT id FROM users WHERE email = ? AND id <> ? LIMIT 1 FOR UPDATE',
          [nextEmail, userId],
        );
        if (dup.length > 0) {
          throw Errors.conflict('EMAIL_EXISTS', 'An account with this email already exists');
        }
      }

      const nextFullName =
        input.fullName !== undefined ? input.fullName.trim() : String(current.full_name);
      const nextLocale =
        input.preferredLocale !== undefined
          ? input.preferredLocale
          : String(current.preferred_locale || 'en');
      const nextDiet =
        input.dietPreference !== undefined
          ? input.dietPreference
          : String(current.diet_preference || 'ALL');
      const nextCity =
        input.preferredCity !== undefined
          ? input.preferredCity
          : current.preferred_city
            ? String(current.preferred_city)
            : null;
      const nextLocalityId =
        input.preferredLocalityId !== undefined
          ? input.preferredLocalityId
          : current.preferred_locality_id
            ? String(current.preferred_locality_id)
            : null;
      const nextAddress =
        input.preferredAddress !== undefined
          ? input.preferredAddress
          : current.preferred_address
            ? String(current.preferred_address)
            : null;
      const nextLat =
        input.preferredLat !== undefined
          ? input.preferredLat
          : current.preferred_lat !== null && current.preferred_lat !== undefined
            ? Number(current.preferred_lat)
            : null;
      const nextLng =
        input.preferredLng !== undefined
          ? input.preferredLng
          : current.preferred_lng !== null && current.preferred_lng !== undefined
            ? Number(current.preferred_lng)
            : null;
      const nextNotifications =
        input.notificationsEnabled !== undefined
          ? input.notificationsEnabled
            ? 1
            : 0
          : Number(current.notifications_enabled ?? 0);

      await conn.execute(
        `UPDATE users
         SET full_name = ?,
             email = ?,
             email_verified_at = CASE WHEN ? = 1 THEN NULL ELSE email_verified_at END,
             preferred_locale = ?,
             diet_preference = ?,
             preferred_city = ?,
             preferred_locality_id = ?,
             preferred_address = ?,
             preferred_lat = ?,
             preferred_lng = ?,
             notifications_enabled = ?
         WHERE id = ?`,
        [
          nextFullName,
          nextEmail,
          emailChanged ? 1 : 0,
          nextLocale,
          nextDiet,
          nextCity,
          nextLocalityId,
          nextAddress,
          nextLat,
          nextLng,
          nextNotifications,
          userId,
        ],
      );

      if (emailChanged && current.email_verified_at !== null) {
        previousVerifiedEmail = {
          email: prevEmail,
          fullName: nextFullName,
          nextEmail,
        };
      }

      await this.audit.record(
        {
          actorUserId: userId,
          actorRole: String(current.role || 'CUSTOMER'),
          action: 'USER_PROFILE_UPDATED',
          entityType: 'user',
          entityId: userId,
          after: {
            fullName: nextFullName,
            email: nextEmail,
            emailChanged,
            preferredLocale: nextLocale,
            dietPreference: nextDiet,
            preferredCity: nextCity,
            preferredLocalityId: nextLocalityId,
            notificationsEnabled: Boolean(nextNotifications),
          },
          ipAddress: meta?.ip,
          requestId: meta?.requestId,
        },
        conn,
      );
    });

    if (previousVerifiedEmail) {
      const info = previousVerifiedEmail as { email: string; fullName: string; nextEmail: string };
      this.sendSecurityNoticeBestEffort(
        info.email,
        info.fullName,
        'Account email address updated',
        `Your Dezzlr account email was changed from ${info.email} to ${info.nextEmail}. Please verify the new email address.`,
      );
    }

    return this.getProfile(userId);
  }

  async redeemReferralCode(
    userId: string,
    code: string,
    meta?: { ip?: string; requestId?: string },
  ) {
    const cleanCode = code.trim().toUpperCase();
    return this.db.withTransaction(async (conn) => {
      const [userRows] = await conn.query<RowDataPacket[]>(
        'SELECT id, full_name, referred_by_user_id FROM users WHERE id = ? LIMIT 1 FOR UPDATE',
        [userId],
      );
      const user = userRows[0];
      if (!user) {
        throw Errors.notFound('USER_NOT_FOUND', 'User not found');
      }
      if (user.referred_by_user_id) {
        throw Errors.conflict(
          'REFERRAL_ALREADY_APPLIED',
          'You have already applied an invite code to your account',
        );
      }

      const [orderRows] = await conn.query<RowDataPacket[]>(
        `SELECT COUNT(*) AS cnt
         FROM orders
         WHERE customer_id = ?
           AND status IN ('CONFIRMED', 'COLLECTED', 'NO_SHOW_FORFEITED')`,
        [userId],
      );
      if (Number(orderRows[0]?.cnt ?? 0) > 0) {
        throw Errors.conflict(
          'REFERRAL_BEFORE_FIRST_ORDER_ONLY',
          'Invite codes can only be added before your first confirmed order',
        );
      }

      const [referrerRows] = await conn.query<RowDataPacket[]>(
        `SELECT id, full_name, status
         FROM users
         WHERE UPPER(referral_code) = ?
         LIMIT 1`,
        [cleanCode],
      );
      const referrer = referrerRows[0];
      if (!referrer || referrer.status !== 'ACTIVE') {
        throw Errors.notFound('REFERRAL_NOT_FOUND', 'Invite code not found');
      }
      if (String(referrer.id) === userId) {
        throw Errors.badRequest(
          'SELF_REFERRAL_FORBIDDEN',
          'You cannot redeem your own invite code',
        );
      }

      const now = new Date();
      await conn.execute(
        'UPDATE users SET referred_by_user_id = ?, referred_at = ? WHERE id = ?',
        [referrer.id, now, userId],
      );

      const userFirstName = String(user.full_name).trim().split(/\s+/)[0] || 'A friend';
      const referrerFirstName =
        String(referrer.full_name).trim().split(/\s+/)[0] || 'Friend';

      await this.notifications?.create(
        {
          userId: String(referrer.id),
          type: 'REFERRAL_ACCEPTED',
          title: `${userFirstName} accepted your Dezzlr invite`,
          body: `${userFirstName} joined Dezzlr using your invite code ${cleanCode}.`,
          metadata: { referredUserId: userId },
        },
        conn,
      );

      await this.audit.record(
        {
          actorUserId: userId,
          actorRole: 'CUSTOMER',
          action: 'REFERRAL_REDEEMED',
          entityType: 'user',
          entityId: userId,
          after: { code: cleanCode, referrerUserId: referrer.id },
          ipAddress: meta?.ip,
          requestId: meta?.requestId,
        },
        conn,
      );

      return {
        redeemed: true as const,
        code: cleanCode,
        referrerFirstName,
        referredAt: now.toISOString(),
      };
    });
  }

  async getProfile(userId: string) {
    const rows = await this.db.query<RowDataPacket[]>(
      `SELECT u.id, u.email, u.email_verified_at, u.google_sub, u.phone, u.verified_phone, u.phone_verified_at, u.preferred_locale,
              u.diet_preference, u.preferred_city, u.preferred_locality_id, u.preferred_address, u.preferred_lat, u.preferred_lng, u.notifications_enabled,
              u.referral_code, u.referred_by_user_id, u.referred_at, u.has_password_set,
              u.full_name, u.role, u.status, u.created_at,
              ref_u.full_name AS referred_by_name,
              COALESCE(m.id, ms.merchant_id) AS merchant_id,
              COALESCE(m.business_name, m2.business_name) AS business_name,
              COALESCE(m.verification_status, m2.verification_status) AS merchant_verification_status
       FROM users u
       LEFT JOIN users ref_u ON ref_u.id = u.referred_by_user_id
       LEFT JOIN merchants m ON m.owner_user_id = u.id
       LEFT JOIN merchant_staff ms ON ms.user_id = u.id AND ms.is_active = 1
       LEFT JOIN merchants m2 ON m2.id = ms.merchant_id
       WHERE u.id = ?
       LIMIT 1`,
      [userId],
    );
    const r = rows[0];
    if (!r) throw Errors.notFound('USER_NOT_FOUND', 'User not found');

    const referralCode = r.referral_code
      ? String(r.referral_code)
      : await assignReferral(this.db.getPool(), userId);

    const [referralCountRows, orderStatRows, itemStatRows] = await Promise.all([
      this.db.query<RowDataPacket[]>(
        'SELECT COUNT(*) AS cnt FROM users WHERE referred_by_user_id = ?',
        [userId],
      ),
      this.db.query<RowDataPacket[]>(
        `SELECT COUNT(*) AS total_orders,
                SUM(CASE WHEN status = 'COLLECTED' THEN 1 ELSE 0 END) AS collected_orders
         FROM orders
         WHERE customer_id = ?`,
        [userId],
      ),
      this.db.query<RowDataPacket[]>(
        `SELECT COALESCE(SUM(oi.quantity), 0) AS rescued_units,
                COALESCE(SUM(GREATEST(0, (oi.unit_original_price_paise * oi.quantity) - oi.line_total_paise)), 0) AS saved_paise
         FROM order_items oi
         JOIN orders o ON o.id = oi.order_id
         WHERE o.customer_id = ? AND o.status = 'COLLECTED'`,
        [userId],
      ),
    ]);

    const rescuedUnits = Number(itemStatRows[0]?.rescued_units ?? 0);

    return {
      id: String(r.id),
      email: String(r.email),
      emailVerified: r.email_verified_at !== null && r.email_verified_at !== undefined,
      phone: r.verified_phone ?? r.phone,
      verifiedPhone: r.verified_phone ?? null,
      phoneVerified: r.verified_phone !== null || r.phone_verified_at !== null,
      preferredLocale: (r.preferred_locale as SupportedLocale) || 'en',
      dietPreference: (r.diet_preference as UserDietPreference) || 'ALL',
      preferredCity: r.preferred_city ? String(r.preferred_city) : null,
      preferredLocalityId: r.preferred_locality_id
        ? String(r.preferred_locality_id)
        : null,
      preferredAddress: r.preferred_address ? String(r.preferred_address) : null,
      preferredLat:
        r.preferred_lat !== null && r.preferred_lat !== undefined
          ? Number(r.preferred_lat)
          : null,
      preferredLng:
        r.preferred_lng !== null && r.preferred_lng !== undefined
          ? Number(r.preferred_lng)
          : null,
      notificationsEnabled:
        r.notifications_enabled === undefined
          ? true
          : Boolean(Number(r.notifications_enabled)),
      referralCode,
      hasPasswordSet:
        r.has_password_set === undefined
          ? true
          : Boolean(Number(r.has_password_set)),
      hasGoogleLinked: Boolean(r.google_sub),
      hasRedeemedReferral: Boolean(r.referred_by_user_id),
      referredByFirstName: r.referred_by_name
        ? String(r.referred_by_name).trim().split(/\s+/)[0] || null
        : null,
      referralCount: Number(referralCountRows[0]?.cnt ?? 0),
      stats: {
        totalOrders: Number(orderStatRows[0]?.total_orders ?? 0),
        collectedOrders: Number(orderStatRows[0]?.collected_orders ?? 0),
        rescuedUnits,
        moneySavedPaise: Number(itemStatRows[0]?.saved_paise ?? 0),
        foodSavedKg: Number((rescuedUnits * 0.65).toFixed(1)),
        co2AvoidedKg: Number((rescuedUnits * 1.6).toFixed(1)),
      },
      fullName: String(r.full_name),
      role: String(r.role),
      status: String(r.status),
      merchantId: r.merchant_id ?? null,
      businessName: r.business_name ?? null,
      merchantVerificationStatus: r.merchant_verification_status ?? null,
      createdAt: r.created_at,
    };
  }
}
