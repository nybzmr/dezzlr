import { getAppConfig } from '../../src/config/env';
import { DatabaseService } from '../../src/database/database.service';
import { AuditService } from '../../src/modules/audit/audit.service';
import { PlatformSettingsService } from '../../src/modules/platform/platform-settings.service';

describe('PlatformSettingsService prepay/no-show fields', () => {
  test('reads, exposes in public config, and updates new policy columns', async () => {
    const dbRow = {
      fee_percent_bps: 500,
      fee_min_paise: 500,
      fee_max_paise: 1500,
      fee_rounding_mode: 'NEAREST_RUPEE',
      tax_mode: 'UNCONFIGURED_PENDING_CA_REVIEW',
      tax_rate_bps: 0,
      cancellation_refund_cutoff_minutes: 30,
      refund_fee_on_early_cancel: 0,
      seller_decision_hours: 18,
      no_show_default_outcome: 'KEEP_FOR_MERCHANT',
      payout_hold_hours: 48,
      max_open_holds_per_user: 3,
      cancellation_policy_text: 'Cancel policy',
      no_show_policy_text: 'No-show policy',
      grievance_officer_name: 'Officer',
      grievance_officer_email: 'grievance@dezzlr.local',
      grievance_officer_phone: '+910000000000',
      default_city: 'Lakhimpur',
      default_state: 'Uttar Pradesh',
      default_lat: 27.9462,
      default_lng: 80.7787,
      default_radius_km: 8,
      updated_at: '2026-12-10T00:00:00.000Z',
    };

    const query = jest.fn().mockResolvedValue([dbRow]);
    const execute = jest.fn().mockResolvedValue({ affectedRows: 1 });
    const db = { query, execute } as unknown as DatabaseService;
    const audit = { record: jest.fn().mockResolvedValue(undefined) } as unknown as AuditService;

    const cfg = {
      ...getAppConfig(true),
      PAYMENT_PROVIDER: 'simulated_razorpay' as const,
    };
    const svc = new PlatformSettingsService(db, cfg, audit);

    const settings = await svc.getSettings();
    expect(settings.refundFeeOnEarlyCancel).toBe(false);
    expect(settings.sellerDecisionHours).toBe(18);
    expect(settings.noShowDefaultOutcome).toBe('KEEP_FOR_MERCHANT');
    expect(settings.payoutHoldHours).toBe(48);
    expect(settings.maxOpenHoldsPerUser).toBe(3);

    const pub = await svc.getPublicConfig();
    expect(pub.providerMode).toBe('simulated');
    expect(pub.policies).toMatchObject({
      cancellationRefundCutoffMinutes: 30,
      refundFeeOnEarlyCancel: false,
      sellerDecisionHours: 18,
      noShowDefaultOutcome: 'KEEP_FOR_MERCHANT',
      payoutHoldHours: 48,
      maxOpenHoldsPerUser: 3,
    });

    await svc.updateSettings(
      {
        id: 'admin-1',
        email: 'admin@dezzlr.local',
        fullName: 'Admin',
        role: 'ADMIN',
        merchantId: null,
      },
      {
        refundFeeOnEarlyCancel: true,
        sellerDecisionHours: 12,
        noShowDefaultOutcome: 'REFUND_CUSTOMER',
        payoutHoldHours: 24,
        maxOpenHoldsPerUser: 1,
      },
    );

    const [sql, params] = execute.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain('refund_fee_on_early_cancel = ?');
    expect(sql).toContain('seller_decision_hours = ?');
    expect(sql).toContain('no_show_default_outcome = ?');
    expect(sql).toContain('payout_hold_hours = ?');
    expect(sql).toContain('max_open_holds_per_user = ?');
    expect(params).toEqual([
      'admin-1',
      1,
      12,
      'REFUND_CUSTOMER',
      24,
      1,
      'default',
    ]);
  });
});
