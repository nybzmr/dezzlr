import { Inject, Injectable, Optional } from '@nestjs/common';
import { AppConfig } from '../../config/env';
import { APP_CONFIG } from '../../database/database.service';
import { ObservabilityService } from '../../modules/observability/observability.service';
import {
  EmailOtpMeta,
  EmailProvider,
  EmailSecurityNotice,
} from './email-provider.interface';

export function maskEmailAddress(email: string): string {
  const trimmed = email.trim().toLowerCase();
  const atIndex = trimmed.indexOf('@');
  if (atIndex <= 0) return '***';
  const local = trimmed.slice(0, atIndex);
  const domain = trimmed.slice(atIndex + 1);
  if (local.length <= 2) {
    return `${local[0] ?? '*'}*@${domain}`;
  }
  return `${local[0]}***${local[local.length - 1]}@${domain}`;
}

@Injectable()
export class ConsoleEmailProvider implements EmailProvider {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Optional() @Inject(ObservabilityService) private readonly obs?: ObservabilityService,
  ) {}

  async sendPasswordResetOtp(
    email: string,
    code: string,
    meta?: EmailOtpMeta,
  ): Promise<void> {
    if (this.config.NODE_ENV === 'production') {
      throw new Error('ConsoleEmailProvider is forbidden in production');
    }
    const payload = {
      email: maskEmailAddress(email),
      purpose: meta?.purpose ?? 'PASSWORD_RESET',
      otpPreview: code,
      expiresInMinutes: meta?.expiresInMinutes ?? 10,
    };
    if (this.obs) {
      this.obs.log('info', 'email_otp_console', payload);
      return;
    }
    if (this.config.NODE_ENV !== 'test') {
      console.log(
        JSON.stringify({
          ts: new Date().toISOString(),
          level: 'info',
          event: 'email_otp_console',
          ...payload,
        }),
      );
    }
  }

  async sendSecurityNotice(
    email: string,
    notice: EmailSecurityNotice,
  ): Promise<void> {
    if (this.config.NODE_ENV === 'production') {
      return;
    }
    this.obs?.log('info', 'email_security_notice_console', {
      email: maskEmailAddress(email),
      title: notice.title,
    });
  }
}
