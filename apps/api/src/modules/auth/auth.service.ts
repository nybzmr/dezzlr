import crypto from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import jwt from 'jsonwebtoken';
import { RowDataPacket } from 'mysql2/promise';
import {
  LoginInput,
  RegisterCustomerInput,
  RegisterMerchantInput,
  UserRole,
} from '@dezzlr/shared';
import { hashPassword, sha256Hex, verifyPassword } from '../../common/crypto';
import { Errors } from '../../common/errors';
import { AppConfig } from '../../config/env';
import { APP_CONFIG, DatabaseService, pointWkt, SqlExecutor } from '../../database/database.service';
import { AuditService } from '../audit/audit.service';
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
    role: UserRole;
    merchantId: string | null;
    merchantVerificationStatus: string | null;
  };
}

@Injectable()
export class AuthService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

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
    const passwordHash = hashPassword(input.password);

    const tokens = await this.db.withTransaction(async (conn) => {
      await conn.execute(
        `INSERT INTO users (id, email, phone, password_hash, full_name, role, status)
         VALUES (?, ?, ?, ?, ?, 'CUSTOMER', 'ACTIVE')`,
        [userId, email, input.phone ?? null, passwordHash, input.fullName],
      );

      await this.audit.record(
        {
          actorUserId: userId,
          actorRole: 'CUSTOMER',
          action: 'USER_REGISTERED',
          entityType: 'user',
          entityId: userId,
          after: { email, role: 'CUSTOMER' },
          ipAddress: meta?.ip,
          requestId: meta?.requestId,
        },
        conn,
      );

      return this.issueTokenPair(conn, {
        id: userId,
        email,
        fullName: input.fullName,
        phone: input.phone ?? null,
        role: 'CUSTOMER',
        merchantId: null,
        merchantVerificationStatus: null,
      });
    });

    return tokens;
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
        `INSERT INTO users (id, email, phone, password_hash, full_name, role, status)
         VALUES (?, ?, ?, ?, ?, 'MERCHANT_OWNER', 'ACTIVE')`,
        [userId, email, input.phone, passwordHash, input.fullName],
      );

      await conn.execute(
        `INSERT INTO merchants
          (id, owner_user_id, business_name, legal_name, business_type, fssai_license_no, gst_no, verification_status, commission_bps)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING', ?)`,
        [
          merchantId,
          userId,
          input.businessName,
          input.legalName ?? input.businessName,
          input.businessType,
          input.fssaiLicenseNo,
          input.gstNo ?? null,
          this.config.PLATFORM_COMMISSION_BPS,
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
          after: { businessName: input.businessName, verificationStatus: 'PENDING' },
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
        role: 'MERCHANT_OWNER',
        merchantId,
        merchantVerificationStatus: 'PENDING',
      });
    });
  }

  async login(input: LoginInput): Promise<AuthTokenResponse> {
    const email = input.email.toLowerCase().trim();
    const rows = await this.db.query<RowDataPacket[]>(
      `SELECT u.id, u.email, u.phone, u.password_hash, u.full_name, u.role, u.status,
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
      this.issueTokenPair(conn, {
        id: String(row.id),
        email: String(row.email),
        fullName: String(row.full_name),
        phone: row.phone ? String(row.phone) : null,
        role: row.role as UserRole,
        merchantId: row.merchant_id ? String(row.merchant_id) : null,
        merchantVerificationStatus: row.verification_status
          ? String(row.verification_status)
          : null,
      }),
    );
  }

  async refresh(refreshToken: string): Promise<AuthTokenResponse> {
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

      // Token reuse detection: revoke entire token family and commit before throwing 401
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
        `SELECT u.id, u.email, u.phone, u.full_name, u.role, u.status,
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
        {
          id: String(user.id),
          email: String(user.email),
          fullName: String(user.full_name),
          phone: user.phone ? String(user.phone) : null,
          role: user.role as UserRole,
          merchantId: user.merchant_id ? String(user.merchant_id) : null,
          merchantVerificationStatus: user.verification_status
            ? String(user.verification_status)
            : null,
        },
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

  async logout(refreshToken: string): Promise<void> {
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

  async getProfile(userId: string) {
    const rows = await this.db.query<RowDataPacket[]>(
      `SELECT u.id, u.email, u.phone, u.full_name, u.role, u.status, u.created_at,
              COALESCE(m.id, ms.merchant_id) AS merchant_id,
              COALESCE(m.business_name, m2.business_name) AS business_name,
              COALESCE(m.verification_status, m2.verification_status) AS merchant_verification_status
       FROM users u
       LEFT JOIN merchants m ON m.owner_user_id = u.id
       LEFT JOIN merchant_staff ms ON ms.user_id = u.id AND ms.is_active = 1
       LEFT JOIN merchants m2 ON m2.id = ms.merchant_id
       WHERE u.id = ?
       LIMIT 1`,
      [userId],
    );
    const r = rows[0];
    if (!r) throw Errors.notFound('USER_NOT_FOUND', 'User not found');
    return {
      id: r.id,
      email: r.email,
      phone: r.phone,
      fullName: r.full_name,
      role: r.role,
      status: r.status,
      merchantId: r.merchant_id ?? null,
      businessName: r.business_name ?? null,
      merchantVerificationStatus: r.merchant_verification_status ?? null,
      createdAt: r.created_at,
    };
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
