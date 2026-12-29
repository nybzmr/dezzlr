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
  return providers[effectiveEmailProvider(config)];
}

export function effectiveEmailProvider(config: AppConfig) {
  if (config.EMAIL_PROVIDER !== 'auto') return config.EMAIL_PROVIDER;
  if (config.RESEND_API_KEY) return 'resend';
  if (config.SMTP_HOST && config.SMTP_USER && config.SMTP_PASS) return 'smtp';
  return config.NODE_ENV === 'production' ? 'disabled' : 'console';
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
