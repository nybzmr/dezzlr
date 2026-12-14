import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { EmailModule } from '../../common/email/email.module';
import { SmsModule } from '../../common/sms/sms.module';
import { AuthController } from './auth.controller';
import { JwtAuthGuard } from './auth.guard';
import { AuthService } from './auth.service';
import { GoogleTokenVerifier } from './google-token.verifier';

@Global()
@Module({
  imports: [SmsModule, EmailModule],
  controllers: [AuthController],
  providers: [
    AuthService,
    GoogleTokenVerifier,
    JwtAuthGuard,
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
  ],
  exports: [AuthService, GoogleTokenVerifier, JwtAuthGuard, SmsModule, EmailModule],
})
export class AuthModule {}
