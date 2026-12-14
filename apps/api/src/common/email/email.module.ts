import { Injectable, Module } from '@nestjs/common';
import { AppConfig } from '../../config/env';
import { APP_CONFIG } from '../../database/database.service';
import { ConsoleEmailProvider } from './console-email.provider';
import { EMAIL_PROVIDER, EmailProvider } from './email-provider.interface';
import { ResendEmailProvider } from './resend-email.provider';
import { SmtpEmailProvider } from './smtp-email.provider';

@Injectable()
export class DisabledEmailProvider implements EmailProvider {
  async sendPasswordResetOtp(): Promise<void> {
    throw new Error(
      'Email OTP delivery is not configured for production (set EMAIL_PROVIDER=resend or smtp)',
    );
  }
}

export function resolveEmailProvider(
  config: AppConfig,
  providers: {
    console: ConsoleEmailProvider;
    resend: ResendEmailProvider;
    smtp: SmtpEmailProvider;
    disabled: DisabledEmailProvider;
  },
): EmailProvider {
  if (config.EMAIL_PROVIDER === 'disabled') return providers.disabled;
  if (config.EMAIL_PROVIDER === 'resend') return providers.resend;
  if (config.EMAIL_PROVIDER === 'smtp') return providers.smtp;
  if (config.EMAIL_PROVIDER === 'console') return providers.console;

  // auto mode: prefer configured live email providers, fallback to console in non-prod
  if (config.RESEND_API_KEY) return providers.resend;
  if (config.SMTP_HOST && config.SMTP_USER && config.SMTP_PASS) return providers.smtp;
  if (config.NODE_ENV !== 'production') return providers.console;
  return providers.disabled;
}

@Module({
  providers: [
    ConsoleEmailProvider,
    ResendEmailProvider,
    SmtpEmailProvider,
    DisabledEmailProvider,
    {
      provide: EMAIL_PROVIDER,
      inject: [
        APP_CONFIG,
        ConsoleEmailProvider,
        ResendEmailProvider,
        SmtpEmailProvider,
        DisabledEmailProvider,
      ],
      useFactory: (
        config: AppConfig,
        consoleProvider: ConsoleEmailProvider,
        resendProvider: ResendEmailProvider,
        smtpProvider: SmtpEmailProvider,
        disabledProvider: DisabledEmailProvider,
      ): EmailProvider =>
        resolveEmailProvider(config, {
          console: consoleProvider,
          resend: resendProvider,
          smtp: smtpProvider,
          disabled: disabledProvider,
        }),
    },
  ],
  exports: [
    EMAIL_PROVIDER,
    ConsoleEmailProvider,
    ResendEmailProvider,
    SmtpEmailProvider,
    DisabledEmailProvider,
  ],
})
export class EmailModule {}
