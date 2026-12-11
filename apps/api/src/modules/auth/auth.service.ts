import crypto from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import jwt from 'jsonwebtoken';
import { RowDataPacket } from 'mysql2/promise';
import {
  LoginInput,
  normalizeIndianPhone,
  RegisterCustomerInput,
  RegisterMerchantInput,
  SupportedLocale,
  UpdateProfileInput,
  UserDietPreference,
  UserRole,
} from '@dezzlr/shared';
import {
  hashPassword,
  hashPhoneOtp,
  sha256Hex,
  verifyPassword,
  verifyPhoneOtpHash,
} from '../../common/crypto';
import { Errors } from '../../common/errors';
import { SMS_PROVIDER, SmsProvider } from '../../common/sms/sms-provider.interface';
import { AppConfig } from '../../config/env';
import {
  APP_CONFIG,
  DatabaseService,
  pointWkt,
  SqlExecutor,
} from '../../database/database.service';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { ObservabilityService } from '../observability/observability.service';
import { GoogleTokenVerifier } from './google-token.verifier';
import { JwtAccessClaims, JwtRefreshClaims } from './auth.types';

export interface AuthTokenResponse {
  accessToken: string;
  refreshToken: string;
  expiresInSeconds: number;
  user: {
    id: string;
    email: string;
    fullName: string;
    phone: string | null;
    phoneVerified: boolean;
    preferredLocale: SupportedLocale;
    dietPreference: UserDietPreference;
    preferredCity: string | null;
    preferredLocalityId: string | null;
    notificationsEnabled: boolean;
    referralCode: string | null;
    role: UserRole;
    merchantId: string | null;
    merchantVerificationStatus: string | null;
    createdAt?: string | Date;
  };
}

@Injectable()
export class AuthService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(SMS_PROVIDER) private readonly smsProvider: SmsProvider,
    @Optional() @Inject(ObservabilityService) private readonly obs?: ObservabilityService,
    @Optional() @Inject(NotificationsService) private readonly notifications?: NotificationsService,
    @Optional() @Inject(GoogleTokenVerifier) private readonly googleVerifier?: GoogleTokenVerifier,
  ) {}

  private generateReferralCode(userId: string): string {
    return `DZ${crypto.createHash('sha256').update(userId).digest('hex').slice(0, 8).toUpperCase()}`;
  }

  private mapSessionUser(row: RowDataPacket): AuthTokenResponse['user'] {
    return {
      id: String(row.id),
      email: String(row.email),
      fullName: String(row.full_name),
      phone: row.verified_phone
        ? String(row.verified_phone)
        : row.phone
          ? String(row.phone)
          : null,
      phoneVerified: row.verified_phone !== null || row.phone_verified_at !== null,
      preferredLocale: (row.preferred_locale as SupportedLocale) || 'en',
      dietPreference: (row.diet_preference as UserDietPreference) || 'ALL',
      preferredCity: row.preferred_city ? String(row.preferred_city) : null,
      preferredLocalityId: row.preferred_locality_id
        ? String(row.preferred_locality_id)
        : null,
      notificationsEnabled:
        row.notifications_enabled === undefined
          ? true
          : Boolean(Number(row.notifications_enabled)),
      referralCode: row.referral_code
        ? String(row.referral_code)
        : this.generateReferralCode(String(row.id)),
      role: row.role as UserRole,
      merchantId: row.merchant_id ? String(row.merchant_id) : null,
      merchantVerificationStatus: row.verification_status
        ? String(row.verification_status)
        : null,
      createdAt: row.created_at,
    };
  }

  private normalizeCustomerPhoneOrThrow(phone: string): string {
    try {
      return normalizeIndianPhone(phone);
    } catch (err) {
      throw Errors.badRequest(
        'INVALID_PHONE',
        err instanceof Error ? err.message : 'Invalid Indian mobile phone number',
      );
    }
  }

  private getOtpHmacSecret(): string {
    return this.config.OTP_HMAC_SECRET ?? this.config.JWT_ACCESS_SECRET;
  }

  async registerCustomer(
    input: RegisterCustomerInput,
    meta?: { ip?: string; requestId?: string },
  ): Promise<AuthTokenResponse> {
    const email = input.email.toLowerCase().trim();
    const existing = await this.db.query<RowDataPacket[]>(
      'SELECT id FROM users WHERE email = ? LIMIT 1',
      [email],
    );
    if (existing.length > 0) {
      throw Errors.conflict('EMAIL_EXISTS', 'An account with this email already exists');
    }

    const userId = crypto.randomUUID();
    const referralCode = this.generateReferralCode(userId);
    const passwordHash = hashPassword(input.password);
    const preferredLocale: SupportedLocale = input.preferredLocale ?? 'en';
    const normalizedPhone = input.phone
      ? this.normalizeCustomerPhoneOrThrow(input.phone)
      : null;

    return this.db.withTransaction(async (conn) => {
      await conn.execute(
        `INSERT INTO users (id, email, phone, password_hash, full_name, role, status, preferred_locale, diet_preference, preferred_city, preferred_locality_id, notifications_enabled, referral_code)
         VALUES (?, ?, ?, ?, ?, 'CUSTOMER', 'ACTIVE', ?, 'ALL', ?, 'lakhimpur-sadar', 1, ?)`,
        [
          userId,
          email,
          normalizedPhone,
          passwordHash,
          input.fullName,
          preferredLocale,
          this.config.DEFAULT_CITY,
          referralCode,
        ],
      );

      await this.audit.record(
        {
          actorUserId: userId,
          actorRole: 'CUSTOMER',
          action: 'USER_REGISTERED',
          entityType: 'user',
          entityId: userId,
          after: { email, role: 'CUSTOMER', preferredLocale },
          ipAddress: meta?.ip,
          requestId: meta?.requestId,
        },
        conn,
      );

      return this.issueTokenPair(conn, {
        id: userId,
        email,
        fullName: input.fullName,
        phone: normalizedPhone,
        phoneVerified: false,
        preferredLocale,
        dietPreference: 'ALL',
        preferredCity: this.config.DEFAULT_CITY,
        preferredLocalityId: 'lakhimpur-sadar',
        notificationsEnabled: true,
        referralCode,
        role: 'CUSTOMER',
        merchantId: null,
        merchantVerificationStatus: null,
        createdAt: new Date().toISOString(),
      });
    });
  }

  async registerMerchant(
    input: RegisterMerchantInput,
    meta?: { ip?: string; requestId?: string },
  ): Promise<AuthTokenResponse> {
    const email = input.email.toLowerCase().trim();
    const existing = await this.db.query<RowDataPacket[]>(
      'SELECT id FROM users WHERE email = ? LIMIT 1',
      [email],
    );
    if (existing.length > 0) {
      throw Errors.conflict('EMAIL_EXISTS', 'An account with this email already exists');
    }

    const userId = crypto.randomUUID();
    const merchantId = crypto.randomUUID();
    const locationId = crypto.randomUUID();
    const staffId = crypto.randomUUID();
    const passwordHash = hashPassword(input.password);

    return this.db.withTransaction(async (conn) => {
      await conn.execute(
        `INSERT INTO users (id, email, phone, password_hash, full_name, role, status, preferred_locale)
         VALUES (?, ?, ?, ?, ?, 'MERCHANT_OWNER', 'ACTIVE', 'en')`,
        [userId, email, input.phone, passwordHash, input.fullName],
      );

      await conn.execute(
        `INSERT INTO merchants
          (id, owner_user_id, business_name, legal_name, business_type, fssai_license_no, fssai_valid_until, fssai_status, gst_no, contact_phone, verification_status, commission_bps)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?, 'PENDING', 0)`,
        [
          merchantId,
          userId,
          input.businessName,
          input.legalName ?? input.businessName,
          input.businessType,
          input.fssaiLicenseNo,
          input.fssaiValidUntil ?? null,
          input.gstNo ?? null,
          input.contactPhone ?? input.phone,
        ],
      );

      await conn.execute(
        `INSERT INTO merchant_locations
          (id, merchant_id, name, address_line1, neighborhood, city, postal_code, lat, lng, location, phone, pickup_instructions, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ST_GeomFromText(?, 4326, 'axis-order=long-lat'), ?, ?, 1)`,
        [
          locationId,
          merchantId,
          input.location.name,
          input.location.addressLine1,
          input.location.neighborhood,
          input.location.city,
          input.location.postalCode,
          input.location.lat,
          input.location.lng,
          pointWkt(input.location.lng, input.location.lat),
          input.location.phone ?? input.phone,
          input.location.pickupInstructions,
        ],
      );

      await conn.execute(
        `INSERT INTO merchant_staff (id, merchant_id, location_id, user_id, staff_role, is_active)
         VALUES (?, ?, NULL, ?, 'MANAGER', 1)`,
        [staffId, merchantId, userId],
      );

      await this.audit.record(
        {
          actorUserId: userId,
          actorRole: 'MERCHANT_OWNER',
          action: 'MERCHANT_REGISTERED',
          entityType: 'merchant',
          entityId: merchantId,
          after: {
            businessName: input.businessName,
            city: input.location.city,
            verificationStatus: 'PENDING',
          },
          ipAddress: meta?.ip,
          requestId: meta?.requestId,
        },
        conn,
      );

      return this.issueTokenPair(conn, {
        id: userId,
        email,
        fullName: input.fullName,
        phone: input.phone,
        phoneVerified: false,
        preferredLocale: 'en',
        dietPreference: 'ALL',
        preferredCity: input.location.city,
        preferredLocalityId: null,
        notificationsEnabled: true,
        referralCode: this.generateReferralCode(userId),
        role: 'MERCHANT_OWNER',
        merchantId,
        merchantVerificationStatus: 'PENDING',
        createdAt: new Date().toISOString(),
      });
    });
  }

  async login(input: LoginInput): Promise<AuthTokenResponse> {
    const email = input.email.toLowerCase().trim();
    const rows = await this.db.query<RowDataPacket[]>(
      `SELECT u.id, u.email, u.phone, u.verified_phone, u.phone_verified_at, u.preferred_locale,
              u.diet_preference, u.preferred_city, u.preferred_locality_id, u.notifications_enabled, u.referral_code,
              u.password_hash, u.full_name, u.role, u.status, u.created_at,
              COALESCE(m.id, ms.merchant_id) AS merchant_id,
              COALESCE(m.verification_status, m2.verification_status) AS verification_status
       FROM users u
       LEFT JOIN merchants m ON m.owner_user_id = u.id
       LEFT JOIN merchant_staff ms ON ms.user_id = u.id AND ms.is_active = 1
       LEFT JOIN merchants m2 ON m2.id = ms.merchant_id
       WHERE u.email = ?
       LIMIT 1`,
      [email],
    );

    const row = rows[0];
    if (!row || !verifyPassword(input.password, String(row.password_hash))) {
      throw Errors.unauthorized('INVALID_CREDENTIALS', 'Invalid email or password');
    }
    if (row.status !== 'ACTIVE') {
      throw Errors.forbidden('ACCOUNT_SUSPENDED', 'Account has been suspended');
    }

    return this.db.withTransaction((conn) =>
      this.issueTokenPair(conn, this.mapSessionUser(row)),
    );
  }

  async refresh(refreshToken: string): Promise<AuthTokenResponse> {
    if (!refreshToken) {
      throw Errors.unauthorized('MISSING_REFRESH_TOKEN', 'Refresh token is required');
    }

    let claims: JwtRefreshClaims;
    try {
      claims = jwt.verify(
        refreshToken,
        this.config.JWT_REFRESH_SECRET,
      ) as JwtRefreshClaims;
    } catch {
      throw Errors.unauthorized('INVALID_REFRESH_TOKEN', 'Refresh token invalid or expired');
    }

    if (claims.type !== 'refresh' || !claims.jti || !claims.familyId) {
      throw Errors.unauthorized('INVALID_REFRESH_TOKEN', 'Malformed refresh token');
    }

    const tokenHash = sha256Hex(refreshToken);

    const result = await this.db.withTransaction(async (conn) => {
      const [rows] = await conn.query<RowDataPacket[]>(
        'SELECT * FROM refresh_tokens WHERE token_hash = ? FOR UPDATE',
        [tokenHash],
      );
      const tokenRow = rows[0];
      if (!tokenRow) {
        throw Errors.unauthorized('INVALID_REFRESH_TOKEN', 'Refresh token not recognized');
      }

      if (tokenRow.revoked_at !== null) {
        await conn.execute(
          'UPDATE refresh_tokens SET revoked_at = NOW(3) WHERE token_family_id = ? AND revoked_at IS NULL',
          [tokenRow.token_family_id],
        );
        return { reused: true as const };
      }

      if (new Date(tokenRow.expires_at).getTime() <= Date.now()) {
        throw Errors.unauthorized('REFRESH_TOKEN_EXPIRED', 'Refresh token expired');
      }

      const [userRows] = await conn.query<RowDataPacket[]>(
        `SELECT u.id, u.email, u.phone, u.verified_phone, u.phone_verified_at, u.preferred_locale,
                u.diet_preference, u.preferred_city, u.preferred_locality_id, u.notifications_enabled, u.referral_code,
                u.full_name, u.role, u.status, u.created_at,
                COALESCE(m.id, ms.merchant_id) AS merchant_id,
                COALESCE(m.verification_status, m2.verification_status) AS verification_status
         FROM users u
         LEFT JOIN merchants m ON m.owner_user_id = u.id
         LEFT JOIN merchant_staff ms ON ms.user_id = u.id AND ms.is_active = 1
         LEFT JOIN merchants m2 ON m2.id = ms.merchant_id
         WHERE u.id = ?
         LIMIT 1`,
        [tokenRow.user_id],
      );
      const user = userRows[0];
      if (!user || user.status !== 'ACTIVE') {
        throw Errors.unauthorized('ACCOUNT_INACTIVE', 'User is inactive');
      }

      const nextPair = await this.issueTokenPair(
        conn,
        this.mapSessionUser(user),
        String(tokenRow.token_family_id),
      );

      await conn.execute(
        'UPDATE refresh_tokens SET revoked_at = NOW(3) WHERE id = ?',
        [tokenRow.id],
      );

      return { reused: false as const, tokens: nextPair };
    });

    if (result.reused) {
      throw Errors.unauthorized(
        'REFRESH_TOKEN_REUSED',
        'Refresh token reuse detected; session revoked',
      );
    }
    return result.tokens;
  }

  async logout(refreshToken?: string): Promise<void> {
    if (!refreshToken) return;
    const tokenHash = sha256Hex(refreshToken);
    const rows = await this.db.query<RowDataPacket[]>(
      'SELECT token_family_id FROM refresh_tokens WHERE token_hash = ? LIMIT 1',
      [tokenHash],
    );
    const row = rows[0];
    if (row) {
      await this.db.execute(
        'UPDATE refresh_tokens SET revoked_at = NOW(3) WHERE token_family_id = ? AND revoked_at IS NULL',
        [row.token_family_id],
      );
    }
  }

  async requestPhoneOtp(userId: string, phone: string) {
    const normalizedPhone = this.normalizeCustomerPhoneOrThrow(phone);

    const rateRows = await this.db.query<RowDataPacket[]>(
      `SELECT
         SUM(CASE WHEN created_at > DATE_SUB(NOW(3), INTERVAL 30 SECOND) THEN 1 ELSE 0 END) AS cooldown_count,
         SUM(CASE WHEN created_at > DATE_SUB(NOW(3), INTERVAL 1 HOUR) THEN 1 ELSE 0 END) AS hour_count,
         COUNT(*) AS day_count
       FROM phone_verification_otps
       WHERE phone = ?
         AND created_at > DATE_SUB(NOW(3), INTERVAL 24 HOUR)`,
      [normalizedPhone],
    );
    const rate = rateRows[0];
    if (Number(rate?.cooldown_count ?? 0) > 0) {
      throw Errors.tooManyRequests(
        'OTP_COOLDOWN',
        'Please wait 30 seconds before requesting another OTP',
      );
    }
    if (Number(rate?.hour_count ?? 0) >= 3) {
      throw Errors.tooManyRequests(
        'OTP_HOURLY_LIMIT_EXCEEDED',
        'Maximum 3 OTP requests per hour exceeded for this phone number',
      );
    }
    if (Number(rate?.day_count ?? 0) >= 8) {
      throw Errors.tooManyRequests(
        'OTP_DAILY_LIMIT_EXCEEDED',
        'Maximum 8 OTP requests per day exceeded for this phone number',
      );
    }

    const otp = String(crypto.randomInt(100000, 1000000));
    const otpHash = hashPhoneOtp(
      this.getOtpHmacSecret(),
      userId,
      normalizedPhone,
      otp,
    );
    const expiresAt = new Date(Date.now() + 10 * 60_000);

    try {
      await this.smsProvider.sendOtp(normalizedPhone, otp);
    } catch (err) {
      this.obs?.log('error', 'sms_otp_delivery_failed', {
        userId,
        error: err instanceof Error ? err.message : String(err),
      });
      throw Errors.badGateway(
        'SMS_DELIVERY_FAILED',
        'Unable to send verification OTP via SMS; please try again shortly',
      );
    }

    await this.db.execute(
      `UPDATE phone_verification_otps
       SET expires_at = NOW(3)
       WHERE user_id = ? AND phone = ? AND verified_at IS NULL AND expires_at > NOW(3)`,
      [userId, normalizedPhone],
    );
    await this.db.execute(
      `INSERT INTO phone_verification_otps (id, user_id, phone, otp_hash, expires_at)
       VALUES (?, ?, ?, ?, ?)`,
      [crypto.randomUUID(), userId, normalizedPhone, otpHash, expiresAt],
    );

    return {
      sent: true,
      phone: normalizedPhone,
      expiresAt: expiresAt.toISOString(),
      // Only return OTP preview outside production; production dispatches via SMS gateway
      devOtpPreview: this.config.NODE_ENV === 'production' ? undefined : otp,
    };
  }

  async verifyPhoneOtp(userId: string, phone: string, otp: string) {
    const normalizedPhone = this.normalizeCustomerPhoneOrThrow(phone);
    const cleanOtp = otp.trim();
    const secret = this.getOtpHmacSecret();

    const outcome = await this.db.withTransaction(async (conn) => {
      const [rows] = await conn.query<RowDataPacket[]>(
        `SELECT * FROM phone_verification_otps
         WHERE user_id = ? AND phone = ? AND verified_at IS NULL
         ORDER BY expires_at DESC, created_at DESC LIMIT 1 FOR UPDATE`,
        [userId, normalizedPhone],
      );
      const record = rows[0];
      if (!record) {
        throw Errors.badRequest('OTP_NOT_FOUND', 'No pending phone OTP found');
      }
      if (Number(record.attempts) >= 5) {
        throw Errors.badRequest('OTP_ATTEMPTS_EXCEEDED', 'Maximum OTP attempts exceeded');
      }
      if (new Date(record.expires_at).getTime() <= Date.now()) {
        throw Errors.badRequest('OTP_EXPIRED', 'OTP has expired; request a new code');
      }
      if (
        !verifyPhoneOtpHash(
          secret,
          userId,
          normalizedPhone,
          cleanOtp,
          String(record.otp_hash),
        )
      ) {
        await conn.execute(
          'UPDATE phone_verification_otps SET attempts = attempts + 1 WHERE id = ?',
          [record.id],
        );
        // Return instead of throwing inside the transaction so the incremented attempts counter commits.
        return { invalidOtp: true as const };
      }

      const [existingOwner] = await conn.query<RowDataPacket[]>(
        `SELECT id FROM users
         WHERE verified_phone = ? AND id <> ?
         LIMIT 1 FOR UPDATE`,
        [normalizedPhone, userId],
      );
      if (existingOwner.length > 0) {
        throw Errors.conflict(
          'PHONE_ALREADY_VERIFIED',
          'This phone number is already verified on another account',
        );
      }

      await conn.execute(
        'UPDATE phone_verification_otps SET verified_at = NOW(3) WHERE id = ?',
        [record.id],
      );

      try {
        await conn.execute(
          'UPDATE users SET phone = ?, verified_phone = ?, phone_verified_at = NOW(3) WHERE id = ?',
          [normalizedPhone, normalizedPhone, userId],
        );
      } catch (err: any) {
        if (err?.code === 'ER_DUP_ENTRY') {
          throw Errors.conflict(
            'PHONE_ALREADY_VERIFIED',
            'This phone number is already verified on another account',
          );
        }
        throw err;
      }

      return { invalidOtp: false as const, phone: normalizedPhone, phoneVerified: true as const };
    });

    if (outcome.invalidOtp) {
      throw Errors.badRequest('OTP_INVALID', 'Incorrect verification code');
    }

    return { phone: outcome.phone, phoneVerified: outcome.phoneVerified };
  }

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
             status IN ('FEE_PENDING', 'PAYMENT_PENDING', 'CONFIRMED', 'NO_SHOW')
             OR dispute_status = 'OPEN'
           )
         LIMIT 1
         FOR UPDATE`,
        [userId],
      );
      if (blockingOrderRows.length > 0) {
        throw Errors.conflict(
          'ACCOUNT_DELETE_BLOCKED',
          'Cannot delete your account while you have active holds, confirmed pickups, pending no-show decisions, or an open dispute.',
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
             google_sub = NULL,
             avatar_url = NULL,
             phone = NULL,
             verified_phone = NULL,
             phone_verified_at = NULL,
             preferred_city = NULL,
             preferred_locality_id = NULL,
             notifications_enabled = 0,
             password_hash = '!DELETED_ACCOUNT',
             status = 'SUSPENDED'
         WHERE id = ?`,
        [anonymizedEmail, userId],
      );

      await conn.execute('DELETE FROM user_favorites WHERE user_id = ?', [userId]);
      await conn.execute('DELETE FROM push_tokens WHERE user_id = ?', [userId]);
      await conn.execute(
        'DELETE FROM phone_verification_otps WHERE user_id = ?',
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
          ipAddress: meta?.ip,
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
    await this.db.withTransaction(async (conn) => {
      const [rows] = await conn.query<RowDataPacket[]>(
        'SELECT id, email, full_name, preferred_locale, diet_preference, preferred_city, preferred_locality_id, notifications_enabled FROM users WHERE id = ? LIMIT 1 FOR UPDATE',
        [userId],
      );
      const current = rows[0];
      if (!current) {
        throw Errors.notFound('USER_NOT_FOUND', 'User not found');
      }

      const nextEmail =
        input.email !== undefined
          ? input.email.toLowerCase().trim()
          : String(current.email);
      if (nextEmail !== String(current.email)) {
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
      const nextNotifications =
        input.notificationsEnabled !== undefined
          ? input.notificationsEnabled
            ? 1
            : 0
          : Number(current.notifications_enabled ?? 1);

      await conn.execute(
        `UPDATE users
         SET full_name = ?,
             email = ?,
             preferred_locale = ?,
             diet_preference = ?,
             preferred_city = ?,
             preferred_locality_id = ?,
             notifications_enabled = ?
         WHERE id = ?`,
        [
          nextFullName,
          nextEmail,
          nextLocale,
          nextDiet,
          nextCity,
          nextLocalityId,
          nextNotifications,
          userId,
        ],
      );

      await this.audit.record(
        {
          actorUserId: userId,
          actorRole: 'CUSTOMER',
          action: 'USER_PROFILE_UPDATED',
          entityType: 'user',
          entityId: userId,
          after: {
            fullName: nextFullName,
            email: nextEmail,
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
           AND status IN ('CONFIRMED', 'COLLECTED', 'NO_SHOW', 'NO_SHOW_FORFEITED')`,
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
      `SELECT u.id, u.email, u.phone, u.verified_phone, u.phone_verified_at, u.preferred_locale,
              u.diet_preference, u.preferred_city, u.preferred_locality_id, u.notifications_enabled,
              u.referral_code, u.referred_by_user_id, u.referred_at,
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

    let referralCode = r.referral_code ? String(r.referral_code) : null;
    if (!referralCode) {
      referralCode = this.generateReferralCode(userId);
      await this.db.execute(
        'UPDATE users SET referral_code = ? WHERE id = ? AND referral_code IS NULL',
        [referralCode, userId],
      );
    }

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
      phone: r.verified_phone ?? r.phone,
      verifiedPhone: r.verified_phone ?? null,
      phoneVerified: r.verified_phone !== null || r.phone_verified_at !== null,
      preferredLocale: (r.preferred_locale as SupportedLocale) || 'en',
      dietPreference: (r.diet_preference as UserDietPreference) || 'ALL',
      preferredCity: r.preferred_city ? String(r.preferred_city) : null,
      preferredLocalityId: r.preferred_locality_id
        ? String(r.preferred_locality_id)
        : null,
      notificationsEnabled:
        r.notifications_enabled === undefined
          ? true
          : Boolean(Number(r.notifications_enabled)),
      referralCode,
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

  async signInWithGoogle(
    idToken: string,
    meta?: { ip?: string; requestId?: string },
  ): Promise<AuthTokenResponse> {
    const verifier =
      this.googleVerifier ?? new GoogleTokenVerifier(this.config);
    const identity = await verifier.verifyIdToken(idToken);

    return this.db.withTransaction(async (conn) => {
      const [rows] = await conn.query<RowDataPacket[]>(
        `SELECT u.id, u.email, u.google_sub, u.avatar_url, u.phone, u.verified_phone, u.phone_verified_at,
                u.preferred_locale, u.diet_preference, u.preferred_city, u.preferred_locality_id,
                u.notifications_enabled, u.referral_code, u.full_name, u.role, u.status, u.created_at,
                COALESCE(m.id, ms.merchant_id) AS merchant_id,
                COALESCE(m.verification_status, m2.verification_status) AS verification_status
         FROM users u
         LEFT JOIN merchants m ON m.owner_user_id = u.id
         LEFT JOIN merchant_staff ms ON ms.user_id = u.id AND ms.is_active = 1
         LEFT JOIN merchants m2 ON m2.id = ms.merchant_id
         WHERE u.google_sub = ? OR LOWER(u.email) = ?
         ORDER BY CASE WHEN u.google_sub = ? THEN 0 ELSE 1 END
         LIMIT 1
         FOR UPDATE`,
        [identity.sub, identity.email, identity.sub],
      );

      const existing = rows[0];
      if (existing) {
        if (String(existing.status) !== 'ACTIVE') {
          throw Errors.forbidden(
            'ACCOUNT_INACTIVE',
            'Account is suspended or inactive',
          );
        }
        if (String(existing.role) !== 'CUSTOMER') {
          throw Errors.conflict(
            'ACCOUNT_ROLE_MISMATCH',
            'This email is registered as a Merchant or Admin account. Please sign in with your portal password.',
          );
        }

        const userId = String(existing.id);
        const referralCode = existing.referral_code
          ? String(existing.referral_code)
          : this.generateReferralCode(userId);
        await conn.execute(
          `UPDATE users
           SET google_sub = COALESCE(google_sub, ?),
               avatar_url = COALESCE(?, avatar_url),
               referral_code = COALESCE(referral_code, ?)
           WHERE id = ?`,
          [identity.sub, identity.avatarUrl, referralCode, userId],
        );

        await this.audit.record(
          {
            actorUserId: userId,
            actorRole: 'CUSTOMER',
            action: 'USER_GOOGLE_LOGIN',
            entityType: 'user',
            entityId: userId,
            after: { email: identity.email },
            ipAddress: meta?.ip,
            requestId: meta?.requestId,
          },
          conn,
        );

        const sessionUser = this.mapSessionUser(existing);
        sessionUser.referralCode = referralCode;
        return this.issueTokenPair(conn, sessionUser);
      }

      const userId = crypto.randomUUID();
      const referralCode = this.generateReferralCode(userId);
      const unguessableHash = hashPassword(crypto.randomBytes(32).toString('hex'));

      await conn.execute(
        `INSERT INTO users
          (id, email, google_sub, avatar_url, password_hash, full_name, role, status, preferred_locale, diet_preference, preferred_city, preferred_locality_id, notifications_enabled, referral_code)
         VALUES (?, ?, ?, ?, ?, ?, 'CUSTOMER', 'ACTIVE', 'en', 'ALL', ?, 'lakhimpur-sadar', 1, ?)`,
        [
          userId,
          identity.email,
          identity.sub,
          identity.avatarUrl,
          unguessableHash,
          identity.fullName,
          this.config.DEFAULT_CITY,
          referralCode,
        ],
      );

      await this.audit.record(
        {
          actorUserId: userId,
          actorRole: 'CUSTOMER',
          action: 'USER_GOOGLE_REGISTERED',
          entityType: 'user',
          entityId: userId,
          after: { email: identity.email, role: 'CUSTOMER' },
          ipAddress: meta?.ip,
          requestId: meta?.requestId,
        },
        conn,
      );

      return this.issueTokenPair(conn, {
        id: userId,
        email: identity.email,
        fullName: identity.fullName,
        phone: null,
        phoneVerified: false,
        preferredLocale: 'en',
        dietPreference: 'ALL',
        preferredCity: this.config.DEFAULT_CITY,
        preferredLocalityId: 'lakhimpur-sadar',
        notificationsEnabled: true,
        referralCode,
        role: 'CUSTOMER',
        merchantId: null,
        merchantVerificationStatus: null,
        createdAt: new Date().toISOString(),
      });
    });
  }

  private async issueTokenPair(
    conn: SqlExecutor,
    user: AuthTokenResponse['user'],
    existingFamilyId?: string,
  ): Promise<AuthTokenResponse> {
    const accessClaims: JwtAccessClaims = {
      sub: user.id,
      email: user.email,
      fullName: user.fullName,
      role: user.role,
      type: 'access',
    };
    const accessToken = jwt.sign(accessClaims, this.config.JWT_ACCESS_SECRET, {
      expiresIn: this.config.JWT_ACCESS_TTL_SECONDS,
    });

    const refreshId = crypto.randomUUID();
    const familyId = existingFamilyId ?? crypto.randomUUID();
    const refreshClaims: JwtRefreshClaims = {
      sub: user.id,
      jti: refreshId,
      familyId,
      type: 'refresh',
    };
    const refreshToken = jwt.sign(refreshClaims, this.config.JWT_REFRESH_SECRET, {
      expiresIn: this.config.JWT_REFRESH_TTL_SECONDS,
    });

    const expiresAt = new Date(
      Date.now() + this.config.JWT_REFRESH_TTL_SECONDS * 1000,
    );
    await conn.execute(
      `INSERT INTO refresh_tokens (id, user_id, token_family_id, token_hash, expires_at)
       VALUES (?, ?, ?, ?, ?)`,
      [refreshId, user.id, familyId, sha256Hex(refreshToken), expiresAt],
    );

    return {
      accessToken,
      refreshToken,
      expiresInSeconds: this.config.JWT_ACCESS_TTL_SECONDS,
      user,
    };
  }
}
