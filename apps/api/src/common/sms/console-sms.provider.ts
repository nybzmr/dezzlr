import { Inject, Injectable, Optional } from '@nestjs/common';
import { AppConfig } from '../../config/env';
import { APP_CONFIG } from '../../database/database.service';
import { ObservabilityService } from '../../modules/observability/observability.service';
import { SmsProvider } from './sms-provider.interface';

function maskPhone(phoneE164: string): string {
  if (phoneE164.length <= 4) return '****';
  return `${phoneE164.slice(0, 3)}******${phoneE164.slice(-4)}`;
}

@Injectable()
export class ConsoleSmsProvider implements SmsProvider {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Optional() @Inject(ObservabilityService) private readonly obs?: ObservabilityService,
  ) {}

  async sendOtp(phoneE164: string, code: string): Promise<void> {
    if (this.config.NODE_ENV === 'production') {
      throw new Error('ConsoleSmsProvider is forbidden in production');
    }
    if (this.obs) {
      this.obs.log('info', 'sms_otp_console', {
        phone: maskPhone(phoneE164),
        otpPreview: code,
      });
      return;
    }
    if (this.config.NODE_ENV !== 'test') {
      console.log(
        JSON.stringify({
          ts: new Date().toISOString(),
          level: 'info',
          event: 'sms_otp_console',
          phone: maskPhone(phoneE164),
          otpPreview: code,
        }),
      );
    }
  }
}
