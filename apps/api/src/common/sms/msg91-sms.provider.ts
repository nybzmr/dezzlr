import { Inject, Injectable, Optional } from '@nestjs/common';
import { AppConfig } from '../../config/env';
import { APP_CONFIG } from '../../database/database.service';
import { ObservabilityService } from '../../modules/observability/observability.service';
import { SmsProvider } from './sms-provider.interface';

const MSG91_FLOW_URL = 'https://control.msg91.com/api/v5/flow';

function maskPhone(phoneE164: string): string {
  if (phoneE164.length <= 4) return '****';
  return `${phoneE164.slice(0, 3)}******${phoneE164.slice(-4)}`;
}

/**
 * MSG91 Flow / OTP HTTP API provider.
 * Uses SMS_AUTH_KEY, SMS_TEMPLATE_ID, and SMS_SENDER_ID from AppConfig.
 */
@Injectable()
export class Msg91Provider implements SmsProvider {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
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
    const res = await fetch(MSG91_FLOW_URL, {
      method: 'POST',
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
      const body = await res.text().catch(() => '');
      throw new Error(`MSG91 API HTTP ${res.status}: ${body.slice(0, 200)}`);
    }

    const payload = (await res.json().catch(() => null)) as
      | { type?: string; message?: string }
      | null;
    if (payload && payload.type && payload.type !== 'success') {
      throw new Error(`MSG91 API rejected request: ${payload.message ?? payload.type}`);
    }

    this.obs?.log('info', 'sms_otp_msg91_sent', {
      phone: maskPhone(phoneE164),
    });
  }
}
