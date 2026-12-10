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
  loginSchema,
  registerCustomerSchema,
  registerMerchantSchema,
  requestPhoneOtpSchema,
  SUPPORTED_LOCALES,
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

  private attachRefreshCookie(res: Response, refreshToken: string): void {
    res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.config.COOKIE_SECURE || this.config.NODE_ENV === 'production',
      maxAge: this.config.JWT_REFRESH_TTL_SECONDS * 1000,
      path: `/${this.config.API_PREFIX}/auth`,
    });
  }

  private formatAuthResponse(
    req: Request,
    res: Response,
    tokens: AuthTokenResponse,
  ) {
    this.attachRefreshCookie(res, tokens.refreshToken);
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
  @Post('refresh')
  async refresh(
    @Body(new ZodValidationPipe(refreshBodySchema))
    body: z.infer<typeof refreshBodySchema>,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const cookieToken = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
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
    const cookieToken = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
    await this.authService.logout(body.refreshToken ?? cookieToken);
    res.clearCookie(REFRESH_COOKIE_NAME, {
      path: `/${this.config.API_PREFIX}/auth`,
    });
    return { loggedOut: true };
  }

  @ApiBearerAuth()
  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.authService.getProfile(user.id);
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
  @Patch('preferences')
  updatePreferences(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(preferencesSchema))
    body: z.infer<typeof preferencesSchema>,
  ) {
    return this.authService.updatePreferences(user.id, body.preferredLocale);
  }

  @ApiBearerAuth()
  @Roles('CUSTOMER')
  @Delete('me')
  async deleteMe(
    @CurrentUser() user: AuthUser,
    @Req() req: RequestWithContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.deleteCustomerAccount(user.id, {
      ip: req.ip,
      requestId: req.requestId,
    });
    res.clearCookie(REFRESH_COOKIE_NAME, {
      path: `/${this.config.API_PREFIX}/auth`,
    });
    return result;
  }
}
