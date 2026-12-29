import { Module } from '@nestjs/common';
import { AppConfig } from '../../config/env';
import { APP_CONFIG } from '../../database/database.service';
import { ConsoleSmsProvider } from './console-sms.provider';
import { Msg91Provider } from './msg91-sms.provider';
import { SMS_PROVIDER, SmsProvider } from './sms-provider.interface';

@Module({
  providers: [
    ConsoleSmsProvider,
    Msg91Provider,
    {
      provide: SMS_PROVIDER,
      inject: [APP_CONFIG, ConsoleSmsProvider, Msg91Provider],
      useFactory: (
        config: AppConfig,
        consoleProvider: ConsoleSmsProvider,
        msg91Provider: Msg91Provider,
      ): SmsProvider => {
        if (config.SMS_PROVIDER === 'disabled') {
          return {
            async sendOtp() {
              throw new Error('SMS delivery disabled');
            },
          };
        }
        return config.SMS_PROVIDER === 'msg91' ? msg91Provider : consoleProvider;
      },
    },
  ],
  exports: [SMS_PROVIDER, ConsoleSmsProvider, Msg91Provider],
})
export class SmsModule {}
