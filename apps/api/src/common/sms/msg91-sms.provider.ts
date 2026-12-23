import { Inject, Injectable, Optional } from '@nestjs/common';
import { AppConfig } from '../../config/env';
import { Errors } from '../errors';
import { APP_CONFIG, DatabaseService } from '../../database/database.service';
import { ObservabilityService } from '../../modules/observability/observability.service';
import { smsDay, smsUsage, SMS_LIMIT, SMS_WARNING } from './daily-usage';
import { SmsProvider } from './sms-provider.interface';

const MSG91_FLOW_URL = 'https://control.msg91.com/api/v5/flow';

/**
 * MSG91 Flow / OTP HTTP API provider.
 * Uses SMS_AUTH_KEY, SMS_TEMPLATE_ID, and SMS_SENDER_ID from AppConfig.
 */
@Injectable()
export class Msg91Provider implements SmsProvider {
  private readonly inFlight = new Set<string>();

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Optional() @Inject(ObservabilityService) private readonly obs?: ObservabilityService,
  ) {}

  async sendOtp(phoneE164: string, code: string): Promise<void> {
    const authKey = this.config.SMS_AUTH_KEY;
    const templateId = this.config.SMS_TEMPLATE_ID;
    const senderId = this.config.SMS_SENDER_ID;
    if (!authKey || !templateId || !senderId) {
      throw new Error(
        'MSG91 SMS configuration is incomplete (SMS_AUTH_KEY, SMS_TEMPLATE_ID, SMS_SENDER_ID required)',
      );
    }

    const mobiles = phoneE164.replace(/^\+/, '');
    if (this.inFlight.has(mobiles)) {
      throw Errors.tooManyRequests('SMS_IN_PROGRESS', 'An SMS request is already in progress');
    }
    this.inFlight.add(mobiles);
    try {
      // Commit before the network call. A timeout can still be billable.
      const day = smsDay();
      await this.db.execute('INSERT IGNORE INTO sms_daily_usage (ist_day) VALUES (?)', [day]);
      // LAST_INSERT_ID(expr) returns this increment in the UPDATE result packet.
      // Only one caller can own each threshold, even across concurrent API processes.
      const result = await this.db.execute(
        'UPDATE sms_daily_usage SET requests = LAST_INSERT_ID(requests + 1) WHERE ist_day = ? AND requests < ?',
        [day, SMS_LIMIT],
      );
      if (result.affectedRows !== 1) {
        this.obs?.inc('dezzlr_sms_limit_reached_total');
        throw Errors.tooManyRequests('SMS_DAILY_LIMIT', 'SMS requests resume at midnight IST');
      }
      this.obs?.inc('dezzlr_sms_dispatch_total');
      if (result.insertId === SMS_WARNING || result.insertId === SMS_LIMIT) {
        void this.notifyUsage(day, result.insertId);
      }
      await this.dispatch(mobiles, code, authKey, templateId, senderId);
      this.obs?.inc('dezzlr_sms_accepted_total');
    } finally {
      this.inFlight.delete(mobiles);
    }
  }

  private async notifyUsage(day: string, requests: number) {
    const destination = this.config.SMS_ALERT_WEBHOOK_URL;
    if (!destination) return;
    try {
      const url = new URL(destination);
      if (url.protocol !== 'https:') throw new Error('HTTPS required');
      const response = await fetch(url.href, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(5_000),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event: 'sms_daily_usage', ...smsUsage(day, requests) }),
      });
      await response.body?.cancel();
      if (!response.ok) throw new Error('Alert was not accepted');
      this.obs?.inc('dezzlr_sms_alert_sent_total');
    } catch {
      // No retries. A timeout can follow a successful delivery.
      this.obs?.inc('dezzlr_sms_alert_failed_total');
      this.obs?.log('warn', 'sms_alert_webhook_failed');
    }
  }

  private async dispatch(
    mobiles: string, code: string, authKey: string, templateId: string, senderId: string,
  ): Promise<void> {
    const res = await fetch(MSG91_FLOW_URL, {
      method: 'POST',
      redirect: 'error',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        authkey: authKey,
      },
      body: JSON.stringify({
        template_id: templateId,
        sender: senderId,
        short_url: '0',
        recipients: [
          {
            mobiles,
            otp: code,
            var: code,
            VAR1: code,
          },
        ],
      }),
      signal: AbortSignal.timeout(10_000),
    });

    if (!res.ok) {
      throw new Error(`MSG91 API HTTP ${res.status}`);
    }

    const payload = await res.json().catch(() => null);
    if (payload?.type !== 'success') {
      if (payload?.message === 'Invalid template id') throw new Error('Invalid template id');
      throw new Error('MSG91 did not confirm request acceptance');
    }
  }
}
