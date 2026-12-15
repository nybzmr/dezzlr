import crypto from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import jwt from 'jsonwebtoken';
import { RowDataPacket } from 'mysql2/promise';
import {
  ChangePasswordInput,
  ConfirmEmailChangeInput,
  ConfirmPhoneChangeInput,
  LoginInput,
  normalizeIndianPhone,
  PasswordRecoveryMethod,
  RegisterCustomerInput,
  RegisterMerchantInput,
  RequestEmailChangeOtpInput,
  RequestPasswordOtpInput,
  RequestPhoneChangeOtpInput,
  ResetPasswordInput,
  SupportedLocale,
  UpdateProfileInput,
  UserDietPreference,
  UserRole,
  VerifyPasswordOtpInput,
} from '@dezzlr/shared';
import {
  hashEmailVerificationOtp,
  hashPassword,
  hashPasswordResetOtp,
  hashPhoneOtp,
  sha256Hex,
  verifyEmailVerificationOtpHash,
  verifyPassword,
  verifyPasswordResetOtpHash,
  verifyPhoneOtpHash,
} from '../../common/crypto';
import { ConsoleEmailProvider, maskEmailAddress } from '../../common/email/console-email.provider';
import { EMAIL_PROVIDER, EmailProvider } from '../../common/email/email-provider.interface';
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
    emailVerified: boolean;
    fullName: string;
    phone: string | null;
    phoneVerified: boolean;
    preferredLocale: SupportedLocale;
    dietPreference: UserDietPreference;
    preferredCity: string | null;
    preferredLocalityId: string | null;
    preferredAddress?: string | null;
    preferredLat?: number | null;
    preferredLng?: number | null;
    notificationsEnabled: boolean;
    referralCode: string | null;
    hasPasswordSet?: boolean;
    hasGoogleLinked?: boolean;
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
    @Optional() @Inject(EMAIL_PROVIDER) private readonly emailProvider?: EmailProvider,
  ) {}

  private resolveEmailProvider(): EmailProvider {
    return this.emailProvider ?? new ConsoleEmailProvider(this.config, this.obs);
  }

  private maskPhone(phoneE164: string): string {
    if (phoneE164.length <= 4) return '****';
    return `${phoneE164.slice(0, 3)}******${phoneE164.slice(-4)}`;
  }

  private assertCurrentPasswordIfSet(
    user: RowDataPacket,
    currentPassword: string | undefined,
  ): void {
    const hasPasswordSet =
      user.has_password_set === undefined
        ? true
        : Boolean(Number(user.has_password_set));
    if (!hasPasswordSet) return;
    if (
      !currentPassword ||
      !verifyPassword(currentPassword, String(user.password_hash ?? ''))
    ) {
      throw Errors.unauthorized(
        'INVALID_CURRENT_PASSWORD',
        'Current password is incorrect',
      );
    }
  }

  private assertOtpRateLimits(
    rate: RowDataPacket | undefined,
    label: string,
  ): void {
    if (Number(rate?.cooldown_count ?? 0) > 0) {
      throw Errors.tooManyRequests(
        'OTP_COOLDOWN',
        'Please wait 30 seconds before requesting another OTP',
      );
    }
    if (Number(rate?.hour_count ?? 0) >= 3) {
      throw Errors.tooManyRequests(
        'OTP_HOURLY_LIMIT_EXCEEDED',
        `Maximum 3 ${label} OTP requests per hour exceeded`,
      );
    }
    if (Number(rate?.day_count ?? 0) >= 8) {
      throw Errors.tooManyRequests(
        'OTP_DAILY_LIMIT_EXCEEDED',
        `Maximum 8 ${label} OTP requests per day exceeded`,
      );
    }
  }

  private sendSecurityNoticeBestEffort(
    email: string,
    fullName: string,
    title: string,
    body: string,
  ): void {
    const provider = this.resolveEmailProvider();
    if (!provider.sendSecurityNotice) return;
    void provider
      .sendSecurityNotice(email, { fullName, title, body })
      .catch((err) => {
        this.obs?.log('warn', 'security_notice_email_failed', {
          email: maskEmailAddress(email),
          error: err instanceof Error ? err.message : String(err),
        });
      });
  }

  private generateReferralCode(userId: string): string {
    return `DZ${crypto.createHash('sha256').update(userId).digest('hex').slice(0, 8).toUpperCase()}`;
  }

  private mapSessionUser(row: RowDataPacket): AuthTokenResponse['user'] {
    return {
      id: String(row.id),
      email: String(row.email),
      emailVerified:
        row.email_verified_at !== null && row.email_verified_at !== undefined,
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
      preferredAddress: row.preferred_address ? String(row.preferred_address) : null,
      preferredLat:
        row.preferred_lat !== null && row.preferred_lat !== undefined
          ? Number(row.preferred_lat)
          : null,
      preferredLng:
        row.preferred_lng !== null && row.preferred_lng !== undefined
          ? Number(row.preferred_lng)
          : null,
      notificationsEnabled:
        row.notifications_enabled === undefined
          ? true
          : Boolean(Number(row.notifications_enabled)),
      referralCode: row.referral_code
        ? String(row.referral_code)
        : this.generateReferralCode(String(row.id)),
      hasPasswordSet:
        row.has_password_set === undefined
          ? true
          : Boolean(Number(row.has_password_set)),
      hasGoogleLinked: Boolean(row.google_sub),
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
        emailVerified: false,
        fullName: input.fullName,
        phone: normalizedPhone,
        phoneVerified: false,
        preferredLocale,
        dietPreference: 'ALL',
        preferredCity: this.config.DEFAULT_CITY,
        preferredLocalityId: 'lakhimpur-sadar',
        notificationsEnabled: true,
        referralCode,
        hasPasswordSet: true,
        hasGoogleLinked: false,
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
        emailVerified: false,
        fullName: input.fullName,
        phone: input.phone,
        phoneVerified: false,
        preferredLocale: 'en',
        dietPreference: 'ALL',
        preferredCity: input.location.city,
        preferredLocalityId: null,
        notificationsEnabled: true,
        referralCode: this.generateReferralCode(userId),
        hasPasswordSet: true,
        hasGoogleLinked: false,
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
      `SELECT u.id, u.email, u.email_verified_at, u.google_sub, u.phone, u.verified_phone, u.phone_verified_at, u.preferred_locale,
              u.diet_preference, u.preferred_city, u.preferred_locality_id, u.preferred_address, u.preferred_lat, u.preferred_lng, u.notifications_enabled, u.referral_code,
              u.password_hash, u.has_password_set, u.full_name, u.role, u.status, u.created_at,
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
        `SELECT u.id, u.email, u.email_verified_at, u.google_sub, u.phone, u.verified_phone, u.phone_verified_at, u.preferred_locale,
                u.diet_preference, u.preferred_city, u.preferred_locality_id, u.preferred_address, u.preferred_lat, u.preferred_lng, u.notifications_enabled, u.referral_code,
                u.has_password_set, u.full_name, u.role, u.status, u.created_at,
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

  private async issuePhoneVerificationOtp(
    userId: string,
    normalizedPhone: string,
  ) {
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

  private async consumeAndBindVerifiedPhoneInTx(
    conn: SqlExecutor,
    userId: string,
    normalizedPhone: string,
    otp: string,
  ): Promise<{ invalidOtp: true } | { invalidOtp: false }> {
    const cleanOtp = otp.trim();
    const secret = this.getOtpHmacSecret();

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
      return { invalidOtp: true };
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

    return { invalidOtp: false };
  }

  async requestPhoneOtp(userId: string, phone: string) {
    const normalizedPhone = this.normalizeCustomerPhoneOrThrow(phone);
    return this.issuePhoneVerificationOtp(userId, normalizedPhone);
  }

  async verifyPhoneOtp(userId: string, phone: string, otp: string) {
    const normalizedPhone = this.normalizeCustomerPhoneOrThrow(phone);

    const outcome = await this.db.withTransaction(async (conn) => {
      const consumed = await this.consumeAndBindVerifiedPhoneInTx(
        conn,
        userId,
        normalizedPhone,
        otp,
      );
      if (consumed.invalidOtp) {
        return { invalidOtp: true as const };
      }
      return { invalidOtp: false as const, phone: normalizedPhone, phoneVerified: true as const };
    });

    if (outcome.invalidOtp) {
      throw Errors.badRequest('OTP_INVALID', 'Incorrect verification code');
    }

    return { phone: outcome.phone, phoneVerified: outcome.phoneVerified };
  }

  async requestPhoneChangeOtp(
    userId: string,
    input: RequestPhoneChangeOtpInput,
    meta?: { ip?: string; requestId?: string },
  ) {
    const normalizedPhone = this.normalizeCustomerPhoneOrThrow(input.phone);

    const rows = await this.db.query<RowDataPacket[]>(
      `SELECT id, verified_phone, password_hash, has_password_set, role, status
       FROM users WHERE id = ? LIMIT 1`,
      [userId],
    );
    const user = rows[0];
    if (!user) {
      throw Errors.notFound('USER_NOT_FOUND', 'User not found');
    }
    if (String(user.status) !== 'ACTIVE') {
      throw Errors.forbidden('ACCOUNT_INACTIVE', 'Account is suspended or inactive');
    }

    this.assertCurrentPasswordIfSet(user, input.currentPassword);

    if (user.verified_phone && String(user.verified_phone) === normalizedPhone) {
      throw Errors.conflict(
        'PHONE_UNCHANGED',
        'This mobile number is already verified on your account',
      );
    }

    const existingOwner = await this.db.query<RowDataPacket[]>(
      'SELECT id FROM users WHERE verified_phone = ? AND id <> ? LIMIT 1',
      [normalizedPhone, userId],
    );
    if (existingOwner.length > 0) {
      throw Errors.conflict(
        'PHONE_ALREADY_VERIFIED',
        'This phone number is already verified on another account',
      );
    }

    const res = await this.issuePhoneVerificationOtp(userId, normalizedPhone);

    await this.audit.record({
      actorUserId: userId,
      actorRole: String(user.role),
      action: 'USER_PHONE_CHANGE_OTP_REQUESTED',
      entityType: 'user',
      entityId: userId,
      after: { phone: this.maskPhone(normalizedPhone) },
      ipAddress: meta?.ip,
      requestId: meta?.requestId,
    });

    return res;
  }

  async confirmPhoneChange(
    userId: string,
    input: ConfirmPhoneChangeInput,
    meta?: { ip?: string; requestId?: string },
  ) {
    const normalizedPhone = this.normalizeCustomerPhoneOrThrow(input.phone);

    const outcome = await this.db.withTransaction(async (conn) => {
      const [rows] = await conn.query<RowDataPacket[]>(
        `SELECT id, email, email_verified_at, phone, verified_phone, full_name, role, status
         FROM users WHERE id = ? LIMIT 1 FOR UPDATE`,
        [userId],
      );
      const user = rows[0];
      if (!user) {
        throw Errors.notFound('USER_NOT_FOUND', 'User not found');
      }
      if (String(user.status) !== 'ACTIVE') {
        throw Errors.forbidden('ACCOUNT_INACTIVE', 'Account is suspended or inactive');
      }

      if (user.verified_phone && String(user.verified_phone) === normalizedPhone) {
        throw Errors.conflict(
          'PHONE_UNCHANGED',
          'This mobile number is already verified on your account',
        );
      }

      const prevPhone = user.verified_phone
        ? String(user.verified_phone)
        : user.phone
          ? String(user.phone)
          : null;

      const consumed = await this.consumeAndBindVerifiedPhoneInTx(
        conn,
        userId,
        normalizedPhone,
        input.otp,
      );
      if (consumed.invalidOtp) {
        return { invalidOtp: true as const };
      }

      await this.notifications?.enqueueNotifyUserJob(
        {
          userId,
          type: 'SECURITY_PHONE_CHANGED',
          title: 'Account mobile number updated',
          body: `Your verified mobile number was updated to ${this.maskPhone(normalizedPhone)}.`,
          metadata: { phone: this.maskPhone(normalizedPhone) },
        },
        conn,
      );

      await this.audit.record(
        {
          actorUserId: userId,
          actorRole: String(user.role),
          action: 'USER_PHONE_CHANGED',
          entityType: 'user',
          entityId: userId,
          before: { phone: prevPhone ? this.maskPhone(prevPhone) : null },
          after: { phone: this.maskPhone(normalizedPhone) },
          ipAddress: meta?.ip,
          requestId: meta?.requestId,
        },
        conn,
      );

      return {
        invalidOtp: false as const,
        phone: normalizedPhone,
        email: String(user.email),
        emailVerified: user.email_verified_at !== null && user.email_verified_at !== undefined,
        fullName: String(user.full_name),
      };
    });

    if (outcome.invalidOtp) {
      throw Errors.badRequest('OTP_INVALID', 'Incorrect verification code');
    }

    if (outcome.emailVerified) {
      this.sendSecurityNoticeBestEffort(
        outcome.email,
        outcome.fullName,
        'Account mobile number updated',
        `Your Dezzlr account mobile number was updated to ${this.maskPhone(outcome.phone)}. If you did not make this change, change your password immediately.`,
      );
    }

    return { phone: outcome.phone, phoneVerified: true as const };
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
    let previousVerifiedEmail: { email: string; fullName: string; nextEmail: string } | null = null;

    await this.db.withTransaction(async (conn) => {
      const [rows] = await conn.query<RowDataPacket[]>(
        'SELECT id, email, email_verified_at, full_name, role, preferred_locale, diet_preference, preferred_city, preferred_locality_id, preferred_address, preferred_lat, preferred_lng, notifications_enabled FROM users WHERE id = ? LIMIT 1 FOR UPDATE',
        [userId],
      );
      const current = rows[0];
      if (!current) {
        throw Errors.notFound('USER_NOT_FOUND', 'User not found');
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
          : Number(current.notifications_enabled ?? 1);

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

  async signInWithGoogle(
    idToken: string,
    meta?: { ip?: string; requestId?: string },
  ): Promise<AuthTokenResponse> {
    const verifier =
      this.googleVerifier ?? new GoogleTokenVerifier(this.config);
    const identity = await verifier.verifyIdToken(idToken);

    return this.db.withTransaction(async (conn) => {
      const [rows] = await conn.query<RowDataPacket[]>(
        `SELECT u.id, u.email, u.email_verified_at, u.google_sub, u.avatar_url, u.phone, u.verified_phone, u.phone_verified_at,
                u.preferred_locale, u.diet_preference, u.preferred_city, u.preferred_locality_id, u.preferred_address, u.preferred_lat, u.preferred_lng,
                u.notifications_enabled, u.referral_code, u.has_password_set, u.full_name, u.role, u.status, u.created_at,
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
        const emailMatchesGoogle =
          String(existing.email).toLowerCase().trim() === identity.email;
        await conn.execute(
          `UPDATE users
           SET google_sub = COALESCE(google_sub, ?),
               avatar_url = COALESCE(?, avatar_url),
               referral_code = COALESCE(referral_code, ?),
               email_verified_at = CASE WHEN ? = 1 THEN COALESCE(email_verified_at, NOW(3)) ELSE email_verified_at END
           WHERE id = ?`,
          [identity.sub, identity.avatarUrl, referralCode, emailMatchesGoogle ? 1 : 0, userId],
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
        sessionUser.hasGoogleLinked = true;
        if (emailMatchesGoogle) {
          sessionUser.emailVerified = true;
        }
        return this.issueTokenPair(conn, sessionUser);
      }

      const userId = crypto.randomUUID();
      const referralCode = this.generateReferralCode(userId);
      const unguessableHash = hashPassword(crypto.randomBytes(32).toString('hex'));

      await conn.execute(
        `INSERT INTO users
          (id, email, email_verified_at, google_sub, avatar_url, password_hash, has_password_set, full_name, role, status, preferred_locale, diet_preference, preferred_city, preferred_locality_id, notifications_enabled, referral_code)
         VALUES (?, ?, NOW(3), ?, ?, ?, 0, ?, 'CUSTOMER', 'ACTIVE', 'en', 'ALL', ?, 'lakhimpur-sadar', 1, ?)`,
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
        emailVerified: true,
        fullName: identity.fullName,
        phone: null,
        phoneVerified: false,
        preferredLocale: 'en',
        dietPreference: 'ALL',
        preferredCity: this.config.DEFAULT_CITY,
        preferredLocalityId: 'lakhimpur-sadar',
        notificationsEnabled: true,
        referralCode,
        hasPasswordSet: false,
        hasGoogleLinked: true,
        role: 'CUSTOMER',
        merchantId: null,
        merchantVerificationStatus: null,
        createdAt: new Date().toISOString(),
      });
    });
  }

  private normalizeRecoveryTarget(
    channel: 'EMAIL' | 'SMS',
    identifier: string,
  ): string {
    if (channel === 'EMAIL') {
      return identifier.toLowerCase().trim();
    }
    return this.normalizeCustomerPhoneOrThrow(identifier);
  }

  private async issuePasswordResetToken(
    conn: SqlExecutor,
    userId: string,
    method: PasswordRecoveryMethod,
  ): Promise<{ resetToken: string; expiresAt: Date }> {
    const rawToken = crypto.randomBytes(32).toString('base64url');
    const tokenHash = sha256Hex(rawToken);
    const expiresAt = new Date(Date.now() + 10 * 60_000);

    await conn.execute(
      'UPDATE password_reset_tokens SET used_at = NOW(3) WHERE user_id = ? AND used_at IS NULL',
      [userId],
    );
    await conn.execute(
      `INSERT INTO password_reset_tokens (id, user_id, method, token_hash, expires_at)
       VALUES (?, ?, ?, ?, ?)`,
      [crypto.randomUUID(), userId, method, tokenHash, expiresAt],
    );

    return { resetToken: rawToken, expiresAt };
  }

  private async issueEmailVerificationOtp(params: {
    userId: string;
    fullName: string;
    role: string;
    targetEmail: string;
    auditAction: string;
    meta?: { ip?: string; requestId?: string };
  }) {
    const { userId, fullName, role, targetEmail, auditAction, meta } = params;
    const rateRows = await this.db.query<RowDataPacket[]>(
      `SELECT
         SUM(CASE WHEN email = ? AND created_at > DATE_SUB(NOW(3), INTERVAL 30 SECOND) THEN 1 ELSE 0 END) AS cooldown_count,
         SUM(CASE WHEN created_at > DATE_SUB(NOW(3), INTERVAL 1 HOUR) THEN 1 ELSE 0 END) AS hour_count,
         COUNT(*) AS day_count
       FROM email_verification_otps
       WHERE (user_id = ? OR email = ?)
         AND created_at > DATE_SUB(NOW(3), INTERVAL 24 HOUR)`,
      [targetEmail, userId, targetEmail],
    );
    this.assertOtpRateLimits(rateRows[0], 'email verification');

    const otpId = crypto.randomUUID();
    const otp = String(crypto.randomInt(100000, 1000000));
    const otpHash = hashEmailVerificationOtp(
      this.getOtpHmacSecret(),
      otpId,
      userId,
      targetEmail,
      otp,
    );
    const expiresAt = new Date(Date.now() + 10 * 60_000);

    try {
      await this.resolveEmailProvider().sendPasswordResetOtp(targetEmail, otp, {
        fullName,
        expiresInMinutes: 10,
        purpose: 'EMAIL_VERIFICATION',
      });
    } catch (err) {
      this.obs?.log('error', 'email_verification_otp_failed', {
        userId,
        error: err instanceof Error ? err.message : String(err),
      });
      throw Errors.badGateway(
        'EMAIL_DELIVERY_FAILED',
        'Unable to send verification code via email; please try again shortly',
      );
    }

    await this.db.execute(
      `UPDATE email_verification_otps
       SET expires_at = NOW(3)
       WHERE user_id = ? AND email = ? AND verified_at IS NULL AND expires_at > NOW(3)`,
      [userId, targetEmail],
    );
    await this.db.execute(
      `INSERT INTO email_verification_otps (id, user_id, email, otp_hash, expires_at)
       VALUES (?, ?, ?, ?, ?)`,
      [otpId, userId, targetEmail, otpHash, expiresAt],
    );

    await this.audit.record({
      actorUserId: userId,
      actorRole: role,
      action: auditAction,
      entityType: 'user',
      entityId: userId,
      after: { email: maskEmailAddress(targetEmail) },
      ipAddress: meta?.ip,
      requestId: meta?.requestId,
    });

    return {
      sent: true,
      email: targetEmail,
      expiresAt: expiresAt.toISOString(),
      devOtpPreview: this.config.NODE_ENV === 'production' ? undefined : otp,
    };
  }

  private async consumeEmailVerificationOtpInTx(
    conn: SqlExecutor,
    userId: string,
    targetEmail: string,
    otp: string,
  ): Promise<{ invalidOtp: true } | { invalidOtp: false }> {
    const cleanOtp = otp.trim();
    const secret = this.getOtpHmacSecret();

    const [otpRows] = await conn.query<RowDataPacket[]>(
      `SELECT * FROM email_verification_otps
       WHERE user_id = ? AND email = ? AND verified_at IS NULL
       ORDER BY expires_at DESC, created_at DESC LIMIT 1 FOR UPDATE`,
      [userId, targetEmail],
    );
    const record = otpRows[0];
    if (!record) {
      throw Errors.badRequest('OTP_NOT_FOUND', 'No pending email verification OTP found');
    }
    if (Number(record.attempts) >= 5) {
      throw Errors.badRequest('OTP_ATTEMPTS_EXCEEDED', 'Maximum OTP attempts exceeded');
    }
    if (new Date(record.expires_at).getTime() <= Date.now()) {
      throw Errors.badRequest('OTP_EXPIRED', 'OTP has expired; request a new code');
    }

    if (
      !verifyEmailVerificationOtpHash(
        secret,
        String(record.id),
        userId,
        targetEmail,
        cleanOtp,
        String(record.otp_hash),
      )
    ) {
      await conn.execute(
        'UPDATE email_verification_otps SET attempts = attempts + 1 WHERE id = ?',
        [record.id],
      );
      return { invalidOtp: true };
    }

    await conn.execute(
      'UPDATE email_verification_otps SET verified_at = NOW(3) WHERE id = ?',
      [record.id],
    );
    return { invalidOtp: false };
  }

  async requestEmailOtp(
    userId: string,
    requestedEmail?: string,
    meta?: { ip?: string; requestId?: string },
  ) {
    const userRows = await this.db.query<RowDataPacket[]>(
      'SELECT id, email, email_verified_at, full_name, role, status FROM users WHERE id = ? LIMIT 1',
      [userId],
    );
    const user = userRows[0];
    if (!user) {
      throw Errors.notFound('USER_NOT_FOUND', 'User not found');
    }
    if (String(user.status) !== 'ACTIVE') {
      throw Errors.forbidden('ACCOUNT_INACTIVE', 'Account is suspended or inactive');
    }

    const currentEmail = String(user.email).toLowerCase().trim();
    const targetEmail = requestedEmail
      ? requestedEmail.toLowerCase().trim()
      : currentEmail;

    if (targetEmail !== currentEmail) {
      if (user.email_verified_at !== null) {
        throw Errors.conflict(
          'EMAIL_CHANGE_REQUIRES_PROFILE',
          'Your current email is verified. Update your email from Name & Email before verifying a new address.',
        );
      }
      const dup = await this.db.query<RowDataPacket[]>(
        'SELECT id FROM users WHERE LOWER(email) = ? AND id <> ? LIMIT 1',
        [targetEmail, userId],
      );
      if (dup.length > 0) {
        throw Errors.conflict('EMAIL_EXISTS', 'An account with this email already exists');
      }
      await this.db.execute(
        'UPDATE users SET email = ?, email_verified_at = NULL WHERE id = ?',
        [targetEmail, userId],
      );
    } else if (user.email_verified_at !== null) {
      throw Errors.conflict(
        'EMAIL_ALREADY_VERIFIED',
        'Your email address is already verified',
      );
    }

    return this.issueEmailVerificationOtp({
      userId,
      fullName: String(user.full_name),
      role: String(user.role),
      targetEmail,
      auditAction: 'USER_EMAIL_OTP_REQUESTED',
      meta,
    });
  }

  async verifyEmailOtp(
    userId: string,
    otp: string,
    requestedEmail?: string,
    meta?: { ip?: string; requestId?: string },
  ) {
    const outcome = await this.db.withTransaction(async (conn) => {
      const [userRows] = await conn.query<RowDataPacket[]>(
        'SELECT id, email, email_verified_at, role, status FROM users WHERE id = ? LIMIT 1 FOR UPDATE',
        [userId],
      );
      const user = userRows[0];
      if (!user) {
        throw Errors.notFound('USER_NOT_FOUND', 'User not found');
      }
      if (String(user.status) !== 'ACTIVE') {
        throw Errors.forbidden('ACCOUNT_INACTIVE', 'Account is suspended or inactive');
      }

      const currentEmail = String(user.email).toLowerCase().trim();
      const targetEmail = requestedEmail
        ? requestedEmail.toLowerCase().trim()
        : currentEmail;
      if (targetEmail !== currentEmail) {
        throw Errors.badRequest(
          'EMAIL_MISMATCH',
          'This verification code does not match your current account email',
        );
      }

      const consumed = await this.consumeEmailVerificationOtpInTx(
        conn,
        userId,
        targetEmail,
        otp,
      );
      if (consumed.invalidOtp) {
        return { invalidOtp: true as const };
      }

      await conn.execute(
        'UPDATE users SET email_verified_at = COALESCE(email_verified_at, NOW(3)) WHERE id = ?',
        [userId],
      );

      await this.audit.record(
        {
          actorUserId: userId,
          actorRole: String(user.role),
          action: 'USER_EMAIL_VERIFIED',
          entityType: 'user',
          entityId: userId,
          after: { email: maskEmailAddress(targetEmail) },
          ipAddress: meta?.ip,
          requestId: meta?.requestId,
        },
        conn,
      );

      return { invalidOtp: false as const, email: targetEmail, emailVerified: true as const };
    });

    if (outcome.invalidOtp) {
      throw Errors.badRequest('OTP_INVALID', 'Incorrect verification code');
    }

    return { email: outcome.email, emailVerified: outcome.emailVerified };
  }

  async requestEmailChangeOtp(
    userId: string,
    input: RequestEmailChangeOtpInput,
    meta?: { ip?: string; requestId?: string },
  ) {
    const userRows = await this.db.query<RowDataPacket[]>(
      `SELECT id, email, email_verified_at, password_hash, has_password_set, full_name, role, status
       FROM users WHERE id = ? LIMIT 1`,
      [userId],
    );
    const user = userRows[0];
    if (!user) {
      throw Errors.notFound('USER_NOT_FOUND', 'User not found');
    }
    if (String(user.status) !== 'ACTIVE') {
      throw Errors.forbidden('ACCOUNT_INACTIVE', 'Account is suspended or inactive');
    }

    const currentEmail = String(user.email).toLowerCase().trim();
    const targetEmail = input.email.toLowerCase().trim();
    if (targetEmail === currentEmail) {
      throw Errors.conflict(
        'EMAIL_UNCHANGED',
        'Enter a different email address from your current account email',
      );
    }

    this.assertCurrentPasswordIfSet(user, input.currentPassword);

    const dup = await this.db.query<RowDataPacket[]>(
      'SELECT id FROM users WHERE LOWER(email) = ? AND id <> ? LIMIT 1',
      [targetEmail, userId],
    );
    if (dup.length > 0) {
      throw Errors.conflict('EMAIL_EXISTS', 'An account with this email already exists');
    }

    return this.issueEmailVerificationOtp({
      userId,
      fullName: String(user.full_name),
      role: String(user.role),
      targetEmail,
      auditAction: 'USER_EMAIL_CHANGE_OTP_REQUESTED',
      meta,
    });
  }

  async confirmEmailChange(
    userId: string,
    input: ConfirmEmailChangeInput,
    meta?: { ip?: string; requestId?: string },
  ): Promise<AuthTokenResponse> {
    const targetEmail = input.email.toLowerCase().trim();

    const outcome = await this.db.withTransaction(async (conn) => {
      const [rows] = await conn.query<RowDataPacket[]>(
        `SELECT u.id, u.email, u.email_verified_at, u.google_sub, u.avatar_url, u.phone, u.verified_phone, u.phone_verified_at,
                u.preferred_locale, u.diet_preference, u.preferred_city, u.preferred_locality_id, u.preferred_address, u.preferred_lat, u.preferred_lng,
                u.notifications_enabled, u.referral_code, u.has_password_set,
                u.full_name, u.role, u.status, u.created_at,
                COALESCE(m.id, ms.merchant_id) AS merchant_id,
                COALESCE(m.verification_status, m2.verification_status) AS verification_status
         FROM users u
         LEFT JOIN merchants m ON m.owner_user_id = u.id
         LEFT JOIN merchant_staff ms ON ms.user_id = u.id AND ms.is_active = 1
         LEFT JOIN merchants m2 ON m2.id = ms.merchant_id
         WHERE u.id = ?
         LIMIT 1
         FOR UPDATE`,
        [userId],
      );
      const user = rows[0];
      if (!user) {
        throw Errors.notFound('USER_NOT_FOUND', 'User not found');
      }
      if (String(user.status) !== 'ACTIVE') {
        throw Errors.forbidden('ACCOUNT_INACTIVE', 'Account is suspended or inactive');
      }

      const prevEmail = String(user.email).toLowerCase().trim();
      const prevVerified =
        user.email_verified_at !== null && user.email_verified_at !== undefined;
      if (targetEmail === prevEmail) {
        throw Errors.conflict(
          'EMAIL_UNCHANGED',
          'Enter a different email address from your current account email',
        );
      }

      const consumed = await this.consumeEmailVerificationOtpInTx(
        conn,
        userId,
        targetEmail,
        input.otp,
      );
      if (consumed.invalidOtp) {
        return { invalidOtp: true as const };
      }

      const [dup] = await conn.query<RowDataPacket[]>(
        'SELECT id FROM users WHERE LOWER(email) = ? AND id <> ? LIMIT 1 FOR UPDATE',
        [targetEmail, userId],
      );
      if (dup.length > 0) {
        throw Errors.conflict('EMAIL_EXISTS', 'An account with this email already exists');
      }

      try {
        await conn.execute(
          'UPDATE users SET email = ?, email_verified_at = NOW(3) WHERE id = ?',
          [targetEmail, userId],
        );
      } catch (err: any) {
        if (err?.code === 'ER_DUP_ENTRY') {
          throw Errors.conflict('EMAIL_EXISTS', 'An account with this email already exists');
        }
        throw err;
      }

      await conn.execute(
        'UPDATE refresh_tokens SET revoked_at = NOW(3) WHERE user_id = ? AND revoked_at IS NULL',
        [userId],
      );

      await this.notifications?.enqueueNotifyUserJob(
        {
          userId,
          type: 'SECURITY_EMAIL_CHANGED',
          title: 'Account login email updated',
          body: `Your login email was updated to ${maskEmailAddress(targetEmail)} and other active sessions were signed out.`,
          metadata: { email: maskEmailAddress(targetEmail) },
        },
        conn,
      );

      await this.audit.record(
        {
          actorUserId: userId,
          actorRole: String(user.role),
          action: 'USER_EMAIL_CHANGED',
          entityType: 'user',
          entityId: userId,
          before: { email: maskEmailAddress(prevEmail) },
          after: { email: maskEmailAddress(targetEmail) },
          ipAddress: meta?.ip,
          requestId: meta?.requestId,
        },
        conn,
      );

      user.email = targetEmail;
      user.email_verified_at = new Date();
      const sessionUser = this.mapSessionUser(user);
      sessionUser.hasGoogleLinked = Boolean(user.google_sub);
      const tokens = await this.issueTokenPair(conn, sessionUser);

      return {
        invalidOtp: false as const,
        tokens,
        prevEmail,
        prevVerified,
        fullName: String(user.full_name),
        nextEmail: targetEmail,
      };
    });

    if (outcome.invalidOtp) {
      throw Errors.badRequest('OTP_INVALID', 'Incorrect verification code');
    }

    if (outcome.prevVerified) {
      this.sendSecurityNoticeBestEffort(
        outcome.prevEmail,
        outcome.fullName,
        'Account login email updated',
        `Your Dezzlr login email was changed from ${outcome.prevEmail} to ${outcome.nextEmail}. Other active sessions were signed out. If you did not make this change, contact support immediately.`,
      );
    }

    return outcome.tokens;
  }

  async requestChangePasswordOtp(
    userId: string,
    channel: 'EMAIL' | 'SMS',
    meta?: { ip?: string; requestId?: string },
  ) {
    const rows = await this.db.query<RowDataPacket[]>(
      `SELECT id, email, email_verified_at, verified_phone, phone_verified_at, full_name, role, status
       FROM users
       WHERE id = ?
       LIMIT 1`,
      [userId],
    );
    const user = rows[0];
    if (!user) {
      throw Errors.notFound('USER_NOT_FOUND', 'User not found');
    }
    if (String(user.status) !== 'ACTIVE') {
      throw Errors.forbidden('ACCOUNT_INACTIVE', 'Account is suspended or inactive');
    }

    let target: string;
    let maskedTarget: string;
    if (channel === 'EMAIL') {
      if (!user.email_verified_at) {
        throw Errors.forbidden(
          'EMAIL_NOT_VERIFIED',
          'Verify your email address first before using Email OTP to change your password.',
        );
      }
      target = String(user.email).toLowerCase().trim();
      maskedTarget = maskEmailAddress(target);
    } else {
      if (!user.verified_phone || !user.phone_verified_at) {
        throw Errors.forbidden(
          'PHONE_NOT_VERIFIED',
          'Verify your phone number first before using Phone OTP to change your password.',
        );
      }
      target = String(user.verified_phone);
      maskedTarget = this.maskPhone(target);
    }

    const rateRows = await this.db.query<RowDataPacket[]>(
      `SELECT
         SUM(CASE WHEN created_at > DATE_SUB(NOW(3), INTERVAL 30 SECOND) THEN 1 ELSE 0 END) AS cooldown_count,
         SUM(CASE WHEN created_at > DATE_SUB(NOW(3), INTERVAL 1 HOUR) THEN 1 ELSE 0 END) AS hour_count,
         COUNT(*) AS day_count
       FROM password_reset_otps
       WHERE user_id = ? AND purpose = 'PASSWORD_CHANGE' AND channel = ?
         AND created_at > DATE_SUB(NOW(3), INTERVAL 24 HOUR)`,
      [userId, channel],
    );
    this.assertOtpRateLimits(rateRows[0], 'password change');

    const otpId = crypto.randomUUID();
    const otp = String(crypto.randomInt(100000, 1000000));
    const otpHash = hashPasswordResetOtp(
      this.getOtpHmacSecret(),
      otpId,
      userId,
      channel,
      target,
      otp,
      'PASSWORD_CHANGE',
    );
    const expiresAt = new Date(Date.now() + 10 * 60_000);

    if (channel === 'EMAIL') {
      try {
        await this.resolveEmailProvider().sendPasswordResetOtp(target, otp, {
          fullName: String(user.full_name),
          expiresInMinutes: 10,
          purpose: 'PASSWORD_CHANGE',
        });
      } catch (err) {
        this.obs?.log('error', 'email_password_change_otp_failed', {
          userId,
          error: err instanceof Error ? err.message : String(err),
        });
        throw Errors.badGateway(
          'EMAIL_DELIVERY_FAILED',
          'Unable to send password change code via email; please try again shortly',
        );
      }
    } else {
      try {
        await this.smsProvider.sendOtp(target, otp);
      } catch (err) {
        this.obs?.log('error', 'sms_password_change_otp_failed', {
          userId,
          error: err instanceof Error ? err.message : String(err),
        });
        throw Errors.badGateway(
          'SMS_DELIVERY_FAILED',
          'Unable to send password change OTP via SMS; please try again shortly',
        );
      }
    }

    await this.db.execute(
      `UPDATE password_reset_otps
       SET expires_at = NOW(3)
       WHERE user_id = ? AND purpose = 'PASSWORD_CHANGE' AND channel = ? AND verified_at IS NULL AND expires_at > NOW(3)`,
      [userId, channel],
    );
    await this.db.execute(
      `INSERT INTO password_reset_otps (id, user_id, purpose, channel, target, otp_hash, expires_at)
       VALUES (?, ?, 'PASSWORD_CHANGE', ?, ?, ?, ?)`,
      [otpId, userId, channel, target, otpHash, expiresAt],
    );

    await this.audit.record({
      actorUserId: userId,
      actorRole: String(user.role),
      action: 'PASSWORD_CHANGE_OTP_REQUESTED',
      entityType: 'user',
      entityId: userId,
      after: { channel },
      ipAddress: meta?.ip,
      requestId: meta?.requestId,
    });

    return {
      sent: true as const,
      channel,
      maskedTarget,
      expiresAt: expiresAt.toISOString(),
      devOtpPreview: this.config.NODE_ENV === 'production' ? undefined : otp,
    };
  }

  async requestPasswordResetOtp(
    input: RequestPasswordOtpInput,
    meta?: { ip?: string; requestId?: string },
  ) {
    const target = this.normalizeRecoveryTarget(input.channel, input.identifier);
    const expiresAt = new Date(Date.now() + 10 * 60_000);
    const genericResponse = {
      accepted: true as const,
      channel: input.channel,
      expiresAt: expiresAt.toISOString(),
      message:
        'If a matching active account exists, a 6-digit verification code has been sent.',
    };

    const rateRows = await this.db.query<RowDataPacket[]>(
      `SELECT
         SUM(CASE WHEN created_at > DATE_SUB(NOW(3), INTERVAL 30 SECOND) THEN 1 ELSE 0 END) AS cooldown_count,
         SUM(CASE WHEN created_at > DATE_SUB(NOW(3), INTERVAL 1 HOUR) THEN 1 ELSE 0 END) AS hour_count,
         COUNT(*) AS day_count
       FROM password_reset_otps
       WHERE target = ? AND channel = ? AND purpose = 'PASSWORD_RESET'
         AND created_at > DATE_SUB(NOW(3), INTERVAL 24 HOUR)`,
      [target, input.channel],
    );
    this.assertOtpRateLimits(rateRows[0], 'password reset');

    const userRows =
      input.channel === 'EMAIL'
        ? await this.db.query<RowDataPacket[]>(
            'SELECT id, email, full_name, role, status FROM users WHERE LOWER(email) = ? LIMIT 1',
            [target],
          )
        : await this.db.query<RowDataPacket[]>(
            `SELECT id, email, full_name, role, status
             FROM users
             WHERE verified_phone = ? AND phone_verified_at IS NOT NULL
             LIMIT 1`,
            [target],
          );

    const user = userRows[0];
    if (!user || String(user.status) !== 'ACTIVE') {
      return genericResponse;
    }

    const userId = String(user.id);
    if (String(user.role) === 'ADMIN') {
      await this.audit.record({
        actorUserId: null,
        actorRole: 'SYSTEM',
        action: 'ADMIN_PASSWORD_RESET_BLOCKED',
        entityType: 'user',
        entityId: userId,
        after: { channel: input.channel },
        ipAddress: meta?.ip,
        requestId: meta?.requestId,
      });
      return genericResponse;
    }

    const otpId = crypto.randomUUID();
    const otp = String(crypto.randomInt(100000, 1000000));
    const otpHash = hashPasswordResetOtp(
      this.getOtpHmacSecret(),
      otpId,
      userId,
      input.channel,
      target,
      otp,
      'PASSWORD_RESET',
    );

    if (input.channel === 'EMAIL') {
      try {
        await this.resolveEmailProvider().sendPasswordResetOtp(String(user.email), otp, {
          fullName: String(user.full_name),
          expiresInMinutes: 10,
          purpose: 'PASSWORD_RESET',
        });
      } catch (err) {
        this.obs?.log('error', 'email_password_reset_otp_failed', {
          userId,
          error: err instanceof Error ? err.message : String(err),
        });
        throw Errors.badGateway(
          'EMAIL_DELIVERY_FAILED',
          'Unable to send password reset code via email; please try SMS OTP or Google recovery',
        );
      }
    } else {
      try {
        await this.smsProvider.sendOtp(target, otp);
      } catch (err) {
        this.obs?.log('error', 'sms_password_reset_otp_failed', {
          userId,
          error: err instanceof Error ? err.message : String(err),
        });
        throw Errors.badGateway(
          'SMS_DELIVERY_FAILED',
          'Unable to send password reset OTP via SMS; please try again shortly',
        );
      }
    }

    await this.db.execute(
      `UPDATE password_reset_otps
       SET expires_at = NOW(3)
       WHERE user_id = ? AND purpose = 'PASSWORD_RESET' AND channel = ? AND verified_at IS NULL AND expires_at > NOW(3)`,
      [userId, input.channel],
    );
    await this.db.execute(
      `INSERT INTO password_reset_otps (id, user_id, purpose, channel, target, otp_hash, expires_at)
       VALUES (?, ?, 'PASSWORD_RESET', ?, ?, ?, ?)`,
      [otpId, userId, input.channel, target, otpHash, expiresAt],
    );

    await this.audit.record({
      actorUserId: userId,
      actorRole: String(user.role),
      action: 'PASSWORD_RESET_OTP_REQUESTED',
      entityType: 'user',
      entityId: userId,
      after: { channel: input.channel },
      ipAddress: meta?.ip,
      requestId: meta?.requestId,
    });

    return {
      ...genericResponse,
      devOtpPreview: this.config.NODE_ENV === 'production' ? undefined : otp,
    };
  }

  async verifyPasswordResetOtp(
    input: VerifyPasswordOtpInput,
    meta?: { ip?: string; requestId?: string },
  ) {
    const target = this.normalizeRecoveryTarget(input.channel, input.identifier);
    const cleanOtp = input.otp.trim();
    const secret = this.getOtpHmacSecret();

    const outcome = await this.db.withTransaction(async (conn) => {
      const [userRows] =
        input.channel === 'EMAIL'
          ? await conn.query<RowDataPacket[]>(
              'SELECT id, email, role, status FROM users WHERE LOWER(email) = ? LIMIT 1 FOR UPDATE',
              [target],
            )
          : await conn.query<RowDataPacket[]>(
              `SELECT id, email, role, status
               FROM users
               WHERE verified_phone = ? AND phone_verified_at IS NOT NULL
               LIMIT 1 FOR UPDATE`,
              [target],
            );

      const user = userRows[0];
      if (!user || String(user.status) !== 'ACTIVE' || String(user.role) === 'ADMIN') {
        throw Errors.badRequest('OTP_INVALID', 'Invalid or expired verification code');
      }

      const userId = String(user.id);
      const [otpRows] = await conn.query<RowDataPacket[]>(
        `SELECT * FROM password_reset_otps
         WHERE user_id = ? AND purpose = 'PASSWORD_RESET' AND channel = ? AND target = ? AND verified_at IS NULL
         ORDER BY expires_at DESC, created_at DESC LIMIT 1 FOR UPDATE`,
        [userId, input.channel, target],
      );
      const record = otpRows[0];
      if (!record) {
        throw Errors.badRequest('OTP_NOT_FOUND', 'No pending password reset OTP found');
      }
      if (Number(record.attempts) >= 5) {
        throw Errors.badRequest('OTP_ATTEMPTS_EXCEEDED', 'Maximum OTP attempts exceeded');
      }
      if (new Date(record.expires_at).getTime() <= Date.now()) {
        throw Errors.badRequest('OTP_EXPIRED', 'OTP has expired; request a new code');
      }

      if (
        !verifyPasswordResetOtpHash(
          secret,
          String(record.id),
          userId,
          input.channel,
          target,
          cleanOtp,
          String(record.otp_hash),
          'PASSWORD_RESET',
        )
      ) {
        await conn.execute(
          'UPDATE password_reset_otps SET attempts = attempts + 1 WHERE id = ?',
          [record.id],
        );
        return { invalidOtp: true as const };
      }

      await conn.execute(
        'UPDATE password_reset_otps SET verified_at = NOW(3) WHERE id = ?',
        [record.id],
      );

      if (input.channel === 'EMAIL') {
        await conn.execute(
          'UPDATE users SET email_verified_at = COALESCE(email_verified_at, NOW(3)) WHERE id = ?',
          [userId],
        );
      }

      const method: PasswordRecoveryMethod =
        input.channel === 'EMAIL' ? 'EMAIL_OTP' : 'SMS_OTP';
      const { resetToken, expiresAt } = await this.issuePasswordResetToken(
        conn,
        userId,
        method,
      );

      await this.audit.record(
        {
          actorUserId: userId,
          actorRole: String(user.role),
          action: 'PASSWORD_RESET_OTP_VERIFIED',
          entityType: 'user',
          entityId: userId,
          after: { method },
          ipAddress: meta?.ip,
          requestId: meta?.requestId,
        },
        conn,
      );

      return {
        invalidOtp: false as const,
        resetToken,
        expiresAt: expiresAt.toISOString(),
        method,
        maskedEmail: maskEmailAddress(String(user.email)),
      };
    });

    if (outcome.invalidOtp) {
      throw Errors.badRequest('OTP_INVALID', 'Incorrect verification code');
    }

    return {
      resetToken: outcome.resetToken,
      expiresAt: outcome.expiresAt,
      method: outcome.method,
      maskedEmail: outcome.maskedEmail,
    };
  }

  async verifyGoogleForPasswordReset(
    idToken: string,
    meta?: { ip?: string; requestId?: string },
  ) {
    const verifier =
      this.googleVerifier ?? new GoogleTokenVerifier(this.config);
    const identity = await verifier.verifyIdToken(idToken);

    return this.db.withTransaction(async (conn) => {
      const [rows] = await conn.query<RowDataPacket[]>(
        `SELECT id, email, google_sub, avatar_url, role, status
         FROM users
         WHERE google_sub = ? OR LOWER(email) = ?
         ORDER BY CASE WHEN google_sub = ? THEN 0 ELSE 1 END
         LIMIT 1
         FOR UPDATE`,
        [identity.sub, identity.email, identity.sub],
      );
      const existing = rows[0];
      if (!existing) {
        throw Errors.notFound(
          'USER_NOT_FOUND',
          'No Dezzlr customer account was found for this Google account. Use Continue with Google to sign up.',
        );
      }
      if (String(existing.status) !== 'ACTIVE') {
        throw Errors.forbidden('ACCOUNT_INACTIVE', 'Account is suspended or inactive');
      }
      if (String(existing.role) !== 'CUSTOMER') {
        throw Errors.conflict(
          'ACCOUNT_ROLE_MISMATCH',
          'Merchant and Admin accounts must recover passwords using Email OTP or platform ops.',
        );
      }
      if (existing.google_sub && String(existing.google_sub) !== identity.sub) {
        throw Errors.conflict(
          'GOOGLE_ACCOUNT_MISMATCH',
          'This Dezzlr account is linked to a different Google account.',
        );
      }

      const userId = String(existing.id);
      const emailMatchesGoogle =
        String(existing.email).toLowerCase().trim() === identity.email;
      await conn.execute(
        `UPDATE users
         SET google_sub = COALESCE(google_sub, ?),
             avatar_url = COALESCE(?, avatar_url),
             email_verified_at = CASE WHEN ? = 1 THEN COALESCE(email_verified_at, NOW(3)) ELSE email_verified_at END
         WHERE id = ?`,
        [identity.sub, identity.avatarUrl, emailMatchesGoogle ? 1 : 0, userId],
      );

      const { resetToken, expiresAt } = await this.issuePasswordResetToken(
        conn,
        userId,
        'GOOGLE',
      );

      await this.audit.record(
        {
          actorUserId: userId,
          actorRole: 'CUSTOMER',
          action: 'PASSWORD_RESET_GOOGLE_VERIFIED',
          entityType: 'user',
          entityId: userId,
          after: { email: String(existing.email) },
          ipAddress: meta?.ip,
          requestId: meta?.requestId,
        },
        conn,
      );

      return {
        resetToken,
        expiresAt: expiresAt.toISOString(),
        method: 'GOOGLE' as const,
        email: String(existing.email),
        maskedEmail: maskEmailAddress(String(existing.email)),
      };
    });
  }

  async resetPasswordWithToken(
    input: ResetPasswordInput,
    meta?: { ip?: string; requestId?: string },
  ) {
    const tokenHash = sha256Hex(input.resetToken);

    const res = await this.db.withTransaction(async (conn) => {
      const [rows] = await conn.query<RowDataPacket[]>(
        `SELECT t.id, t.user_id, t.method, t.expires_at, t.used_at,
                u.email, u.full_name, u.role, u.status
         FROM password_reset_tokens t
         JOIN users u ON u.id = t.user_id
         WHERE t.token_hash = ?
         LIMIT 1
         FOR UPDATE`,
        [tokenHash],
      );
      const record = rows[0];
      if (!record) {
        throw Errors.badRequest(
          'RESET_TOKEN_INVALID',
          'Password reset session is invalid',
        );
      }
      if (record.used_at !== null) {
        throw Errors.badRequest(
          'RESET_TOKEN_USED',
          'This password reset session has already been used',
        );
      }
      if (new Date(record.expires_at).getTime() <= Date.now()) {
        throw Errors.badRequest(
          'RESET_TOKEN_EXPIRED',
          'Password reset session has expired; please verify again',
        );
      }
      if (String(record.status) !== 'ACTIVE') {
        throw Errors.forbidden('ACCOUNT_INACTIVE', 'Account is suspended or inactive');
      }
      if (String(record.role) === 'ADMIN') {
        throw Errors.forbidden(
          'ADMIN_RESET_FORBIDDEN',
          'Admin passwords cannot be reset via self-service',
        );
      }

      const userId = String(record.user_id);
      const passwordHash = hashPassword(input.newPassword);

      await conn.execute(
        `UPDATE users
         SET password_hash = ?,
             has_password_set = 1,
             password_updated_at = NOW(3)
         WHERE id = ?`,
        [passwordHash, userId],
      );
      await conn.execute(
        'UPDATE password_reset_tokens SET used_at = NOW(3) WHERE id = ?',
        [record.id],
      );
      await conn.execute(
        'UPDATE refresh_tokens SET revoked_at = NOW(3) WHERE user_id = ? AND revoked_at IS NULL',
        [userId],
      );

      await this.notifications?.enqueueNotifyUserJob(
        {
          userId,
          type: 'SECURITY_PASSWORD_CHANGED',
          title: 'Your Dezzlr password was reset',
          body: 'Your password was updated via account recovery and all active sessions were signed out.',
          metadata: { method: String(record.method) },
        },
        conn,
      );

      await this.audit.record(
        {
          actorUserId: userId,
          actorRole: String(record.role),
          action: 'PASSWORD_RESET_COMPLETED',
          entityType: 'user',
          entityId: userId,
          after: { method: String(record.method) },
          ipAddress: meta?.ip,
          requestId: meta?.requestId,
        },
        conn,
      );

      return {
        reset: true as const,
        email: String(record.email),
        fullName: String(record.full_name),
      };
    });

    this.sendSecurityNoticeBestEffort(
      res.email,
      res.fullName,
      'Your Dezzlr password was reset',
      'Your Dezzlr account password was just reset and all previous active sessions were signed out.',
    );

    return { reset: res.reset, email: res.email };
  }

  async changePassword(
    userId: string,
    input: ChangePasswordInput,
    meta?: { ip?: string; requestId?: string },
  ): Promise<AuthTokenResponse> {
    const secret = this.getOtpHmacSecret();

    const outcome = await this.db.withTransaction(async (conn) => {
      const [rows] = await conn.query<RowDataPacket[]>(
        `SELECT u.id, u.email, u.email_verified_at, u.google_sub, u.avatar_url, u.phone, u.verified_phone, u.phone_verified_at,
                u.preferred_locale, u.diet_preference, u.preferred_city, u.preferred_locality_id, u.preferred_address, u.preferred_lat, u.preferred_lng,
                u.notifications_enabled, u.referral_code, u.password_hash, u.has_password_set,
                u.full_name, u.role, u.status, u.created_at,
                COALESCE(m.id, ms.merchant_id) AS merchant_id,
                COALESCE(m.verification_status, m2.verification_status) AS verification_status
         FROM users u
         LEFT JOIN merchants m ON m.owner_user_id = u.id
         LEFT JOIN merchant_staff ms ON ms.user_id = u.id AND ms.is_active = 1
         LEFT JOIN merchants m2 ON m2.id = ms.merchant_id
         WHERE u.id = ?
         LIMIT 1
         FOR UPDATE`,
        [userId],
      );
      const user = rows[0];
      if (!user) {
        throw Errors.notFound('USER_NOT_FOUND', 'User not found');
      }
      if (String(user.status) !== 'ACTIVE') {
        throw Errors.forbidden('ACCOUNT_INACTIVE', 'Account is suspended or inactive');
      }

      const hasPasswordSet =
        user.has_password_set === undefined
          ? true
          : Boolean(Number(user.has_password_set));

      let verifiedVia:
        | 'CURRENT_PASSWORD'
        | 'EMAIL_OTP'
        | 'SMS_OTP'
        | 'GOOGLE'
        | 'INITIAL_SETUP';

      if (input.otpChannel && input.otp) {
        let target: string;
        if (input.otpChannel === 'EMAIL') {
          if (!user.email_verified_at) {
            throw Errors.forbidden(
              'EMAIL_NOT_VERIFIED',
              'Verify your email address first before using Email OTP to change your password.',
            );
          }
          target = String(user.email).toLowerCase().trim();
        } else {
          if (!user.verified_phone || !user.phone_verified_at) {
            throw Errors.forbidden(
              'PHONE_NOT_VERIFIED',
              'Verify your phone number first before using Phone OTP to change your password.',
            );
          }
          target = String(user.verified_phone);
        }

        const [otpRows] = await conn.query<RowDataPacket[]>(
          `SELECT * FROM password_reset_otps
           WHERE user_id = ? AND purpose = 'PASSWORD_CHANGE' AND channel = ? AND target = ? AND verified_at IS NULL
           ORDER BY expires_at DESC, created_at DESC LIMIT 1 FOR UPDATE`,
          [userId, input.otpChannel, target],
        );
        const record = otpRows[0];
        if (!record) {
          throw Errors.badRequest(
            'OTP_NOT_FOUND',
            'No pending password change OTP found; please request a new code',
          );
        }
        if (Number(record.attempts) >= 5) {
          throw Errors.badRequest(
            'OTP_ATTEMPTS_EXCEEDED',
            'Maximum OTP attempts exceeded; request a new code',
          );
        }
        if (new Date(record.expires_at).getTime() <= Date.now()) {
          throw Errors.badRequest('OTP_EXPIRED', 'OTP has expired; request a new code');
        }

        if (
          !verifyPasswordResetOtpHash(
            secret,
            String(record.id),
            userId,
            input.otpChannel,
            target,
            input.otp.trim(),
            String(record.otp_hash),
            'PASSWORD_CHANGE',
          )
        ) {
          await conn.execute(
            'UPDATE password_reset_otps SET attempts = attempts + 1 WHERE id = ?',
            [record.id],
          );
          return { invalidOtp: true as const };
        }

        await conn.execute(
          'UPDATE password_reset_otps SET verified_at = NOW(3) WHERE id = ?',
          [record.id],
        );
        verifiedVia = input.otpChannel === 'EMAIL' ? 'EMAIL_OTP' : 'SMS_OTP';
      } else if (input.googleIdToken) {
        if (String(user.role) !== 'CUSTOMER') {
          throw Errors.conflict(
            'ACCOUNT_ROLE_MISMATCH',
            'Only customer accounts can verify password changes with Google.',
          );
        }
        const verifier =
          this.googleVerifier ?? new GoogleTokenVerifier(this.config);
        const identity = await verifier.verifyIdToken(input.googleIdToken);
        if (user.google_sub && String(user.google_sub) !== identity.sub) {
          throw Errors.conflict(
            'GOOGLE_ACCOUNT_MISMATCH',
            'Signed-in Google account does not match the linked Google account.',
          );
        }
        if (!user.google_sub && String(user.email).toLowerCase() !== identity.email) {
          throw Errors.conflict(
            'GOOGLE_ACCOUNT_MISMATCH',
            'Google email does not match your account email.',
          );
        }
        const emailMatchesGoogle =
          String(user.email).toLowerCase().trim() === identity.email;
        await conn.execute(
          `UPDATE users
           SET google_sub = COALESCE(google_sub, ?),
               avatar_url = COALESCE(?, avatar_url),
               email_verified_at = CASE WHEN ? = 1 THEN COALESCE(email_verified_at, NOW(3)) ELSE email_verified_at END
           WHERE id = ?`,
          [identity.sub, identity.avatarUrl, emailMatchesGoogle ? 1 : 0, userId],
        );
        user.google_sub = user.google_sub ?? identity.sub;
        if (emailMatchesGoogle && !user.email_verified_at) {
          user.email_verified_at = new Date();
        }
        verifiedVia = 'GOOGLE';
      } else if (hasPasswordSet) {
        if (
          !input.currentPassword ||
          !verifyPassword(input.currentPassword, String(user.password_hash))
        ) {
          throw Errors.unauthorized(
            'INVALID_CURRENT_PASSWORD',
            'Current password is incorrect',
          );
        }
        verifiedVia = 'CURRENT_PASSWORD';
      } else {
        verifiedVia = 'INITIAL_SETUP';
      }

      const nextHash = hashPassword(input.newPassword);
      await conn.execute(
        `UPDATE users
         SET password_hash = ?,
             has_password_set = 1,
             password_updated_at = NOW(3)
         WHERE id = ?`,
        [nextHash, userId],
      );
      await conn.execute(
        'UPDATE refresh_tokens SET revoked_at = NOW(3) WHERE user_id = ? AND revoked_at IS NULL',
        [userId],
      );

      await this.notifications?.enqueueNotifyUserJob(
        {
          userId,
          type: 'SECURITY_PASSWORD_CHANGED',
          title: 'Your Dezzlr password was updated',
          body: 'Your account password was changed and other active sessions were signed out.',
          metadata: { verifiedVia },
        },
        conn,
      );

      await this.audit.record(
        {
          actorUserId: userId,
          actorRole: String(user.role),
          action: 'PASSWORD_CHANGED',
          entityType: 'user',
          entityId: userId,
          after: { verifiedVia },
          ipAddress: meta?.ip,
          requestId: meta?.requestId,
        },
        conn,
      );

      const sessionUser = this.mapSessionUser(user);
      sessionUser.hasPasswordSet = true;
      sessionUser.hasGoogleLinked = Boolean(user.google_sub);
      const tokens = await this.issueTokenPair(conn, sessionUser);
      return {
        invalidOtp: false as const,
        tokens,
        email: String(user.email),
        fullName: String(user.full_name),
      };
    });

    if (outcome.invalidOtp) {
      throw Errors.badRequest('OTP_INVALID', 'Incorrect verification code');
    }

    this.sendSecurityNoticeBestEffort(
      outcome.email,
      outcome.fullName,
      'Your Dezzlr password was changed',
      'Your Dezzlr account password was updated from account settings and other active sessions were signed out.',
    );

    return outcome.tokens;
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
