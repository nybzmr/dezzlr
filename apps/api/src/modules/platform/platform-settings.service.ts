import { Inject, Injectable } from '@nestjs/common';
import { RowDataPacket } from 'mysql2/promise';
import {
  DEFAULT_RESERVATION_FEE_CONFIG,
  LAKHIMPUR_LOCALITIES,
  ReservationFeeConfig,
  TaxMode,
} from '@dezzlr/shared';
import { z } from 'zod';
import { updatePlatformSettingsSchema } from '@dezzlr/shared';
import { AppConfig } from '../../config/env';
import { APP_CONFIG, DatabaseService } from '../../database/database.service';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.types';

export interface PlatformSettingsView extends ReservationFeeConfig {
  cancellationRefundCutoffMinutes: number;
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
        cancellationRefundCutoffMinutes: 30,
        cancellationPolicyText:
          'Customer cancellations at least 30 minutes before pickup start are eligible for a full reservation-fee refund.',
        noShowPolicyText:
          'Uncollected reservations expire when the pickup window closes; reservation fees are non-refundable for customer no-shows.',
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
      cancellationRefundCutoffMinutes: Number(r.cancellation_refund_cutoff_minutes),
      cancellationPolicyText: String(r.cancellation_policy_text),
      noShowPolicyText: String(r.no_show_policy_text),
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
        cancellationRefundCutoffMinutes: s.cancellationRefundCutoffMinutes,
        cancellationPolicyText: s.cancellationPolicyText,
        noShowPolicyText: s.noShowPolicyText,
      },
      grievanceOfficer: {
        name: s.grievanceOfficerName,
        email: s.grievanceOfficerEmail,
        phone: s.grievanceOfficerPhone,
      },
      paymentProvider: this.config.PAYMENT_PROVIDER,
    };
  }

  async updateSettings(
    admin: AuthUser,
    input: z.infer<typeof updatePlatformSettingsSchema>,
    meta?: { ip?: string; requestId?: string },
  ) {
    const before = await this.getSettings();
    const sets: string[] = ['updated_by_admin_id = ?'];
    const params: unknown[] = [admin.id];

    const colMap: Array<[keyof typeof input, string]> = [
      ['feePercentBps', 'fee_percent_bps'],
      ['feeMinPaise', 'fee_min_paise'],
      ['feeMaxPaise', 'fee_max_paise'],
      ['taxMode', 'tax_mode'],
      ['taxRateBps', 'tax_rate_bps'],
      ['cancellationRefundCutoffMinutes', 'cancellation_refund_cutoff_minutes'],
      ['cancellationPolicyText', 'cancellation_policy_text'],
      ['noShowPolicyText', 'no_show_policy_text'],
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
      if (input[field] !== undefined) {
        sets.push(`${col} = ?`);
        params.push(input[field]);
      }
    }

    params.push('default');
    await this.db.execute(
      `UPDATE platform_settings SET ${sets.join(', ')} WHERE id = ?`,
      params,
    );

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
