import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Patch,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Request, Response } from 'express';
import { z } from 'zod';
import {
  changePasswordSchema,
  confirmEmailChangeSchema,
  confirmPhoneChangeSchema,
  googlePasswordRecoverySchema,
  googleSignInSchema,
  loginSchema,
  redeemReferralSchema,
  registerCustomerSchema,
  registerMerchantSchema,
  requestChangePasswordOtpSchema,
  requestEmailChangeOtpSchema,
  requestEmailOtpSchema,
  requestPasswordOtpSchema,
  requestPhoneChangeOtpSchema,
  requestPhoneOtpSchema,
  resetPasswordSchema,
  SUPPORTED_LOCALES,
  updateProfileSchema,
  verifyEmailOtpSchema,
  verifyPasswordOtpSchema,
  verifyPhoneOtpSchema,
} from '@dezzlr/shared';
import { ZodValidationPipe } from '../../common/zod-pipe';
import { AppConfig } from '../../config/env';
import { APP_CONFIG } from '../../database/database.service';
import { RequestWithContext } from '../observability/request-context.middleware';
import { CurrentUser, Public, Roles } from './auth.decorators';
import { AuthService, AuthTokenResponse } from './auth.service';
import { AuthUser } from './auth.types';

const REFRESH_COOKIE_NAME = 'dezzlr_refresh';

const refreshBodySchema = z.object({
  refreshToken: z.string().min(10).optional(),
});

const preferencesSchema = z.object({
  preferredLocale: z.enum(SUPPORTED_LOCALES),
});

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    @Inject(AuthService) private readonly authService: AuthService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  private resolveRefreshCookieName(req: Request): string {
    const surface = req.header('x-client-surface')?.toLowerCase();
    if (surface === 'customer') return 'dezzlr_refresh_customer';
    if (surface === 'merchant') return 'dezzlr_refresh_merchant';
    if (surface === 'admin') return 'dezzlr_refresh_admin';
    return REFRESH_COOKIE_NAME;
  }

  private attachRefreshCookie(
    req: Request,
    res: Response,
    refreshToken: string,
  ): void {
    const cookieName = this.resolveRefreshCookieName(req);
    res.cookie(cookieName, refreshToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.config.COOKIE_SECURE || this.config.NODE_ENV === 'production',
      maxAge: this.config.JWT_REFRESH_TTL_SECONDS * 1000,
      path: `/${this.config.API_PREFIX}/auth`,
    });
  }

  private clearSurfaceCookie(req: Request, res: Response): void {
    const cookieName = this.resolveRefreshCookieName(req);
    res.clearCookie(cookieName, {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.config.COOKIE_SECURE || this.config.NODE_ENV === 'production',
      path: `/${this.config.API_PREFIX}/auth`,
    });
  }

  private formatAuthResponse(
    req: Request,
    res: Response,
    tokens: AuthTokenResponse,
  ) {
    this.attachRefreshCookie(req, res, tokens.refreshToken);
    const isMobile = req.header('x-client-platform') === 'mobile';
    // Web browsers use HttpOnly cookie; mobile native clients use SecureStore via body token
    if (isMobile) return tokens;
    return {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      expiresInSeconds: tokens.expiresInSeconds,
      user: tokens.user,
    };
  }

  @Public()
  @Post('register/customer')
  async registerCustomer(
    @Body(new ZodValidationPipe(registerCustomerSchema))
    body: z.infer<typeof registerCustomerSchema>,
    @Req() req: RequestWithContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    const tokens = await this.authService.registerCustomer(body, {
      ip: req.ip,
      requestId: req.requestId,
    });
    return this.formatAuthResponse(req, res, tokens);
  }

  @Public()
  @Post('register/merchant')
  async registerMerchant(
    @Body(new ZodValidationPipe(registerMerchantSchema))
    body: z.infer<typeof registerMerchantSchema>,
    @Req() req: RequestWithContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    const tokens = await this.authService.registerMerchant(body, {
      ip: req.ip,
      requestId: req.requestId,
    });
    return this.formatAuthResponse(req, res, tokens);
  }

  @Public()
  @HttpCode(200)
  @Post('login')
  async login(
    @Body(new ZodValidationPipe(loginSchema)) body: z.infer<typeof loginSchema>,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const tokens = await this.authService.login(body);
    return this.formatAuthResponse(req, res, tokens);
  }

  @Public()
  @HttpCode(200)
  @Post('google')
  async googleSignIn(
    @Body(new ZodValidationPipe(googleSignInSchema))
    body: z.infer<typeof googleSignInSchema>,
    @Req() req: RequestWithContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    const tokens = await this.authService.signInWithGoogle(body.idToken, body.noticeVersion, {
      ip: req.ip,
      requestId: req.requestId,
    });
    return this.formatAuthResponse(req, res, tokens);
  }

  @ApiBearerAuth()
  @HttpCode(200)
  @Post('email/request-otp')
  requestEmailOtp(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(requestEmailOtpSchema))
    body: z.infer<typeof requestEmailOtpSchema>,
    @Req() req: RequestWithContext,
  ) {
    return this.authService.requestEmailOtp(user.id, body.email, {
      ip: req.ip,
      requestId: req.requestId,
    });
  }

  @ApiBearerAuth()
  @HttpCode(200)
  @Post('email/verify-otp')
  verifyEmailOtp(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(verifyEmailOtpSchema))
    body: z.infer<typeof verifyEmailOtpSchema>,
    @Req() req: RequestWithContext,
  ) {
    return this.authService.verifyEmailOtp(user.id, body.otp, body.email, {
      ip: req.ip,
      requestId: req.requestId,
    });
  }

  @ApiBearerAuth()
  @HttpCode(200)
  @Post('email/change/request-otp')
  requestEmailChangeOtp(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(requestEmailChangeOtpSchema))
    body: z.infer<typeof requestEmailChangeOtpSchema>,
    @Req() req: RequestWithContext,
  ) {
    return this.authService.requestEmailChangeOtp(user.id, body, {
      ip: req.ip,
      requestId: req.requestId,
    });
  }

  @ApiBearerAuth()
  @HttpCode(200)
  @Post('email/change/confirm')
  async confirmEmailChange(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(confirmEmailChangeSchema))
    body: z.infer<typeof confirmEmailChangeSchema>,
    @Req() req: RequestWithContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    const tokens = await this.authService.confirmEmailChange(user.id, body, {
      ip: req.ip,
      requestId: req.requestId,
    });
    return this.formatAuthResponse(req, res, tokens);
  }

  @Public()
  @HttpCode(200)
  @Post('password/forgot/request-otp')
  requestPasswordOtp(
    @Body(new ZodValidationPipe(requestPasswordOtpSchema))
    body: z.infer<typeof requestPasswordOtpSchema>,
    @Req() req: RequestWithContext,
  ) {
    return this.authService.requestPasswordResetOtp(body, {
      ip: req.ip,
      requestId: req.requestId,
    });
  }

  @Public()
  @HttpCode(200)
  @Post('password/forgot/verify-otp')
  verifyPasswordOtp(
    @Body(new ZodValidationPipe(verifyPasswordOtpSchema))
    body: z.infer<typeof verifyPasswordOtpSchema>,
    @Req() req: RequestWithContext,
  ) {
    return this.authService.verifyPasswordResetOtp(body, {
      ip: req.ip,
      requestId: req.requestId,
    });
  }

  @Public()
  @HttpCode(200)
  @Post('password/forgot/google')
  verifyGooglePasswordRecovery(
    @Body(new ZodValidationPipe(googlePasswordRecoverySchema))
    body: z.infer<typeof googlePasswordRecoverySchema>,
    @Req() req: RequestWithContext,
  ) {
    return this.authService.verifyGoogleForPasswordReset(body.idToken, {
      ip: req.ip,
      requestId: req.requestId,
    });
  }

  @Public()
  @HttpCode(200)
  @Post('password/reset')
  resetPassword(
    @Body(new ZodValidationPipe(resetPasswordSchema))
    body: z.infer<typeof resetPasswordSchema>,
    @Req() req: RequestWithContext,
  ) {
    return this.authService.resetPasswordWithToken(body, {
      ip: req.ip,
      requestId: req.requestId,
    });
  }

  @ApiBearerAuth()
  @HttpCode(200)
  @Post('password/change/request-otp')
  requestChangePasswordOtp(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(requestChangePasswordOtpSchema))
    body: z.infer<typeof requestChangePasswordOtpSchema>,
    @Req() req: RequestWithContext,
  ) {
    return this.authService.requestChangePasswordOtp(user.id, body.channel, {
      ip: req.ip,
      requestId: req.requestId,
    });
  }

  @ApiBearerAuth()
  @HttpCode(200)
  @Post('password/change')
  async changePassword(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(changePasswordSchema))
    body: z.infer<typeof changePasswordSchema>,
    @Req() req: RequestWithContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    const tokens = await this.authService.changePassword(user.id, body, {
      ip: req.ip,
      requestId: req.requestId,
    });
    return this.formatAuthResponse(req, res, tokens);
  }

  @Public()
  @HttpCode(200)
  @Post('refresh')
  async refresh(
    @Body(new ZodValidationPipe(refreshBodySchema))
    body: z.infer<typeof refreshBodySchema>,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const cookieName = this.resolveRefreshCookieName(req);
    const cookieToken = req.cookies?.[cookieName] as string | undefined;
    const token = body.refreshToken ?? cookieToken ?? '';
    const tokens = await this.authService.refresh(token);
    return this.formatAuthResponse(req, res, tokens);
  }

  @Public()
  @HttpCode(200)
  @Post('logout')
  async logout(
    @Body(new ZodValidationPipe(refreshBodySchema))
    body: z.infer<typeof refreshBodySchema>,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const cookieName = this.resolveRefreshCookieName(req);
    const cookieToken = req.cookies?.[cookieName] as string | undefined;
    await this.authService.logout(body.refreshToken ?? cookieToken);
    this.clearSurfaceCookie(req, res);
    return { loggedOut: true };
  }

  @ApiBearerAuth()
  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.authService.accounts.getProfile(user.id);
  }

  @ApiBearerAuth()
  @Patch('me')
  updateMe(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(updateProfileSchema))
    body: z.infer<typeof updateProfileSchema>,
    @Req() req: RequestWithContext,
  ) {
    return this.authService.accounts.updateProfile(user.id, body, {
      ip: req.ip,
      requestId: req.requestId,
    });
  }

  @ApiBearerAuth()
  @Roles('CUSTOMER')
  @HttpCode(200)
  @Post('referral/redeem')
  redeemReferral(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(redeemReferralSchema))
    body: z.infer<typeof redeemReferralSchema>,
    @Req() req: RequestWithContext,
  ) {
    return this.authService.accounts.redeemReferralCode(user.id, body.code, {
      ip: req.ip,
      requestId: req.requestId,
    });
  }

  @ApiBearerAuth()
  @Post('phone/request-otp')
  requestPhoneOtp(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(requestPhoneOtpSchema))
    body: z.infer<typeof requestPhoneOtpSchema>,
  ) {
    return this.authService.requestPhoneOtp(user.id, body.phone);
  }

  @ApiBearerAuth()
  @HttpCode(200)
  @Post('phone/verify-otp')
  verifyPhoneOtp(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(verifyPhoneOtpSchema))
    body: z.infer<typeof verifyPhoneOtpSchema>,
  ) {
    return this.authService.verifyPhoneOtp(user.id, body.phone, body.otp);
  }

  @ApiBearerAuth()
  @HttpCode(200)
  @Post('phone/change/request-otp')
  requestPhoneChangeOtp(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(requestPhoneChangeOtpSchema))
    body: z.infer<typeof requestPhoneChangeOtpSchema>,
    @Req() req: RequestWithContext,
  ) {
    return this.authService.requestPhoneChangeOtp(user.id, body, {
      ip: req.ip,
      requestId: req.requestId,
    });
  }

  @ApiBearerAuth()
  @HttpCode(200)
  @Post('phone/change/confirm')
  confirmPhoneChange(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(confirmPhoneChangeSchema))
    body: z.infer<typeof confirmPhoneChangeSchema>,
    @Req() req: RequestWithContext,
  ) {
    return this.authService.confirmPhoneChange(user.id, body, {
      ip: req.ip,
      requestId: req.requestId,
    });
  }

  @ApiBearerAuth()
  @Patch('preferences')
  updatePreferences(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(preferencesSchema))
    body: z.infer<typeof preferencesSchema>,
  ) {
    return this.authService.accounts.updatePreferences(user.id, body.preferredLocale);
  }

  @ApiBearerAuth()
  @Roles('CUSTOMER')
  @Delete('me')
  async deleteMe(
    @CurrentUser() user: AuthUser,
    @Req() req: RequestWithContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.accounts.deleteCustomerAccount(user.id, {
      ip: req.ip,
      requestId: req.requestId,
    });
    this.clearSurfaceCookie(req, res);
    return result;
  }
}
