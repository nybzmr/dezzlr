import { checkShopLimit } from './pilot';
import { Inject, Injectable } from '@nestjs/common';
import { RowDataPacket } from 'mysql2/promise';
import {
  DEFAULT_RESERVATION_FEE_CONFIG,
  LAKHIMPUR_LOCALITIES,
  CANCELLATION_POLICY, MISSED_PICKUP_POLICY,
  ReservationFeeConfig,
  TaxMode,
} from '@dezzlr/shared';
import { z } from 'zod';
import { updatePlatformSettingsSchema } from '@dezzlr/shared';
import { effectiveEmailProvider } from '../../common/email/email.module';
import { AppConfig } from '../../config/env';
import { APP_CONFIG, DatabaseService } from '../../database/database.service';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.types';

export interface PlatformSettingsView extends ReservationFeeConfig {
  maxOrderValuePaise: number;
  maxDailyOrders: number;
  maxActiveShops: number;
  reservationsPaused: boolean;
  inviteOnly: boolean;
  payoutHoldHours: number;
  maxOpenHoldsPerUser: number;
  cancellationPolicyText: string;
  noShowPolicyText: string;
  grievanceOfficerName: string;
  grievanceOfficerEmail: string;
  grievanceOfficerPhone: string;
  defaultCity: string;
  defaultState: string;
  defaultLat: number;
  defaultLng: number;
  defaultRadiusKm: number;
  updatedAt: string | Date;
}

@Injectable()
export class PlatformSettingsService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async getSettings(): Promise<PlatformSettingsView> {
    const rows = await this.db.query<RowDataPacket[]>(
      "SELECT * FROM platform_settings WHERE id = 'default' LIMIT 1",
    );
    const r = rows[0];
    if (!r) {
      return {
        ...DEFAULT_RESERVATION_FEE_CONFIG,
        maxOrderValuePaise: 30000, maxDailyOrders: 15, maxActiveShops: 5,
        reservationsPaused: true, inviteOnly: true,
        payoutHoldHours: 24,
        maxOpenHoldsPerUser: 1,
        cancellationPolicyText: CANCELLATION_POLICY,
        noShowPolicyText: MISSED_PICKUP_POLICY,
        grievanceOfficerName: 'Dezzlr Grievance Desk (Pending Legal Appointment)',
        grievanceOfficerEmail: 'grievance@dezzlr.local',
        grievanceOfficerPhone: '+91-0000000000',
        defaultCity: this.config.DEFAULT_CITY,
        defaultState: this.config.DEFAULT_STATE,
        defaultLat: this.config.DEFAULT_LAT,
        defaultLng: this.config.DEFAULT_LNG,
        defaultRadiusKm: this.config.DEFAULT_RADIUS_KM,
        updatedAt: new Date().toISOString(),
      };
    }

    return {
      feePercentBps: Number(r.fee_percent_bps),
      feeMinPaise: Number(r.fee_min_paise),
      feeMaxPaise: Number(r.fee_max_paise),
      feeRoundingMode: 'NEAREST_RUPEE',
      taxMode: String(r.tax_mode) as TaxMode,
      taxRateBps: Number(r.tax_rate_bps),
      maxOrderValuePaise: Number(r.max_order_value_paise),
      maxDailyOrders: Number(r.max_daily_orders),
      maxActiveShops: Number(r.max_active_shops),
      reservationsPaused: Boolean(r.reservations_paused),
      inviteOnly: Boolean(r.invite_only),
      payoutHoldHours: Number(r.payout_hold_hours ?? 24),
      maxOpenHoldsPerUser: Number(r.max_open_holds_per_user ?? 1),
      cancellationPolicyText: CANCELLATION_POLICY,
      noShowPolicyText: MISSED_PICKUP_POLICY,
      grievanceOfficerName: String(r.grievance_officer_name),
      grievanceOfficerEmail: String(r.grievance_officer_email),
      grievanceOfficerPhone: String(r.grievance_officer_phone),
      defaultCity: String(r.default_city || this.config.DEFAULT_CITY),
      defaultState: String(r.default_state || this.config.DEFAULT_STATE),
      defaultLat: Number(r.default_lat ?? this.config.DEFAULT_LAT),
      defaultLng: Number(r.default_lng ?? this.config.DEFAULT_LNG),
      defaultRadiusKm: Number(r.default_radius_km ?? this.config.DEFAULT_RADIUS_KM),
      updatedAt: r.updated_at,
    };
  }

  async getPublicConfig() {
    const s = await this.getSettings();
    return {
      businessModel: 'RESERVATION_FEE_MARKETPLACE',
      feeRule: {
        feePercentBps: s.feePercentBps,
        feeMinPaise: s.feeMinPaise,
        feeMaxPaise: s.feeMaxPaise,
        feeRoundingMode: s.feeRoundingMode,
        taxMode: s.taxMode,
        taxRateBps: s.taxRateBps,
      },
      launchLocation: {
        city: this.config.DEFAULT_CITY || s.defaultCity,
        state: this.config.DEFAULT_STATE || s.defaultState,
        lat: this.config.DEFAULT_LAT || s.defaultLat,
        lng: this.config.DEFAULT_LNG || s.defaultLng,
        defaultRadiusKm: this.config.DEFAULT_RADIUS_KM || s.defaultRadiusKm,
        localities: LAKHIMPUR_LOCALITIES,
      },
      policies: {
        payoutHoldHours: s.payoutHoldHours,
        maxOpenHoldsPerUser: s.maxOpenHoldsPerUser,
        cancellationPolicyText: s.cancellationPolicyText,
        noShowPolicyText: s.noShowPolicyText,
      },
      grievanceOfficer: !s.grievanceOfficerEmail || /\.(local|invalid|test|example)$/i.test(s.grievanceOfficerEmail)
        || !s.grievanceOfficerName || /pending/i.test(s.grievanceOfficerName)
        || !/^(?:91)?[6-9]\d{9}$/.test(s.grievanceOfficerPhone?.replace(/\D/g,'') ?? '')
        ? null : {
        name: s.grievanceOfficerName,
        email: s.grievanceOfficerEmail,
        phone: s.grievanceOfficerPhone,
      },
      paymentProvider: this.config.PAYMENT_PROVIDER,
      providerMode:
        this.config.PAYMENT_PROVIDER === 'simulated_razorpay'
          ? ('simulated' as const)
          : ('razorpay' as const),
      smsOtpEnabled: this.config.SMS_PROVIDER !== 'disabled',
      emailOtpEnabled: effectiveEmailProvider(this.config) !== 'disabled',
      googleAuth: (() => {
        const hasClientId = Boolean(
          this.config.GOOGLE_CLIENT_ID ||
            this.config.GOOGLE_IOS_CLIENT_ID ||
            this.config.GOOGLE_ANDROID_CLIENT_ID,
        );
        const mode: 'google' | 'simulated' | 'disabled' =
          this.config.GOOGLE_AUTH_MODE === 'google' ||
          (this.config.GOOGLE_AUTH_MODE === 'auto' && hasClientId)
            ? 'google'
            : this.config.NODE_ENV !== 'production'
              ? 'simulated'
              : 'disabled';
        return {
          enabled: mode !== 'disabled',
          mode,
          clientId: this.config.GOOGLE_CLIENT_ID ?? null,
          iosClientId: this.config.GOOGLE_IOS_CLIENT_ID ?? null,
          androidClientId: this.config.GOOGLE_ANDROID_CLIENT_ID ?? null,
        };
      })(),
    };
  }

  async updateSettings(
    admin: AuthUser,
    input: z.infer<typeof updatePlatformSettingsSchema>,
    meta?: { ip?: string; requestId?: string },
  ) {
    const before = await this.getSettings();
    const sets: string[] = ['updated_by_admin_id = ?'];
    const params: (string | number | null)[] = [admin.id];

    const colMap: Array<[keyof typeof input, string]> = [
      ['maxOrderValuePaise','max_order_value_paise'],
      ['maxDailyOrders','max_daily_orders'],
      ['maxActiveShops','max_active_shops'],
      ['reservationsPaused','reservations_paused'],
      ['inviteOnly','invite_only'],
      ['feePercentBps', 'fee_percent_bps'],
      ['feeMinPaise', 'fee_min_paise'],
      ['feeMaxPaise', 'fee_max_paise'],
      ['taxMode', 'tax_mode'],
      ['taxRateBps', 'tax_rate_bps'],
      ['payoutHoldHours', 'payout_hold_hours'],
      ['maxOpenHoldsPerUser', 'max_open_holds_per_user'],
      ['grievanceOfficerName', 'grievance_officer_name'],
      ['grievanceOfficerEmail', 'grievance_officer_email'],
      ['grievanceOfficerPhone', 'grievance_officer_phone'],
      ['defaultCity', 'default_city'],
      ['defaultState', 'default_state'],
      ['defaultLat', 'default_lat'],
      ['defaultLng', 'default_lng'],
      ['defaultRadiusKm', 'default_radius_km'],
    ];

    for (const [field, col] of colMap) {
      const value = input[field];
      if (value !== undefined) {
        sets.push(`${col} = ?`);
        params.push(typeof value === 'boolean' ? (value ? 1 : 0) : value);
      }
    }

    params.push('default');
    const sql = `UPDATE platform_settings SET ${sets.join(', ')} WHERE id = ?`;
    if (input.maxActiveShops !== undefined) {
      await this.db.withTransaction(async conn => {
        await conn.execute(sql, params);
        await checkShopLimit(conn, input.maxActiveShops!);
      });
    } else {
      await this.db.execute(sql, params);
    }

    const after = await this.getSettings();
    await this.audit.record({
      actorUserId: admin.id,
      actorRole: admin.role,
      action: 'PLATFORM_SETTINGS_UPDATED',
      entityType: 'platform_settings',
      entityId: 'default',
      before,
      after,
      ipAddress: meta?.ip,
      requestId: meta?.requestId,
    });

    return after;
  }
}
