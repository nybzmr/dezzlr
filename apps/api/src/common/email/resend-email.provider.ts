import { Inject, Injectable, Optional } from '@nestjs/common';
import { AppConfig } from '../../config/env';
import { APP_CONFIG } from '../../database/database.service';
import { ObservabilityService } from '../../modules/observability/observability.service';
import { maskEmailAddress } from './console-email.provider';
import {
  EmailOtpMeta,
  EmailProvider,
  EmailSecurityNotice,
  formatOtpEmailContent,
  formatSecurityNoticeContent,
} from './email-provider.interface';

const RESEND_EMAILS_URL = 'https://api.resend.com/emails';

@Injectable()
export class ResendEmailProvider implements EmailProvider {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Optional() @Inject(ObservabilityService) private readonly obs?: ObservabilityService,
  ) {}

  private async dispatchEmail(
    to: string,
    content: { subject: string; text: string; html: string },
    logEvent: string,
    logExtra?: Record<string, unknown>,
  ): Promise<void> {
    const apiKey = this.config.RESEND_API_KEY;
    if (!apiKey) {
      throw new Error('RESEND_API_KEY is required for ResendEmailProvider');
    }

    const res = await fetch(RESEND_EMAILS_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        from: this.config.EMAIL_FROM,
        to: [to],
        subject: content.subject,
        text: content.text,
        html: content.html,
      }),
      signal: AbortSignal.timeout(10_000),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`Resend API HTTP ${res.status}: ${body.slice(0, 200)}`);
    }

    this.obs?.log('info', logEvent, {
      email: maskEmailAddress(to),
      ...logExtra,
    });
  }

  async sendPasswordResetOtp(
    email: string,
    code: string,
    meta?: EmailOtpMeta,
  ): Promise<void> {
    const content = formatOtpEmailContent(code, meta);
    await this.dispatchEmail(email, content, 'email_otp_resend_sent', {
      purpose: content.purpose,
    });
  }

  async sendSecurityNotice(
    email: string,
    notice: EmailSecurityNotice,
  ): Promise<void> {
    const content = formatSecurityNoticeContent(notice);
    await this.dispatchEmail(email, content, 'email_security_notice_resend_sent', {
      title: notice.title,
    });
  }
}
