import { Inject, Injectable, Optional } from '@nestjs/common';
import { AppConfig } from '../../config/env';
import { Errors } from '../errors';
import { APP_CONFIG, DatabaseService } from '../../database/database.service';
import { ObservabilityService } from '../../modules/observability/observability.service';
import { SmsProvider } from './sms-provider.interface';

const MSG91_FLOW_URL = 'https://control.msg91.com/api/v5/flow';

const DAILY_REQUEST_LIMIT = 200;
const IST_OFFSET_MS = 330 * 60_000;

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
      const day = new Date(Date.now() + IST_OFFSET_MS).toISOString().slice(0, 10);
      await this.db.execute('INSERT IGNORE INTO sms_daily_usage (ist_day) VALUES (?)', [day]);
      const result = await this.db.execute(
        'UPDATE sms_daily_usage SET requests = requests + 1 WHERE ist_day = ? AND requests < ?',
        [day, DAILY_REQUEST_LIMIT],
      );
      if (result.affectedRows !== 1) {
        this.obs?.inc('dezzlr_sms_limit_reached_total');
        throw Errors.tooManyRequests('SMS_DAILY_LIMIT', 'SMS requests resume at midnight IST');
      }
      this.obs?.inc('dezzlr_sms_dispatch_total');
      await this.dispatch(mobiles, code, authKey, templateId, senderId);
      this.obs?.inc('dezzlr_sms_accepted_total');
    } finally {
      this.inFlight.delete(mobiles);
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
