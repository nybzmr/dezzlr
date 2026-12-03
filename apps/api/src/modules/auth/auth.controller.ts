import { Body, Controller, Get, HttpCode, Inject, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  loginSchema,
  registerCustomerSchema,
  registerMerchantSchema,
} from '@dezzlr/shared';
import { ZodValidationPipe } from '../../common/zod-pipe';
import { RequestWithContext } from '../observability/request-context.middleware';
import { CurrentUser, Public } from './auth.decorators';
import { AuthService } from './auth.service';
import { AuthUser } from './auth.types';

const refreshBodySchema = z.object({
  refreshToken: z.string().min(10),
});

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(@Inject(AuthService) private readonly authService: AuthService) {}

  @Public()
  @Post('register/customer')
  registerCustomer(
    @Body(new ZodValidationPipe(registerCustomerSchema)) body: z.infer<typeof registerCustomerSchema>,
    @Req() req: RequestWithContext,
  ) {
    return this.authService.registerCustomer(body, {
      ip: req.ip,
      requestId: req.requestId,
    });
  }

  @Public()
  @Post('register/merchant')
  registerMerchant(
    @Body(new ZodValidationPipe(registerMerchantSchema)) body: z.infer<typeof registerMerchantSchema>,
    @Req() req: RequestWithContext,
  ) {
    return this.authService.registerMerchant(body, {
      ip: req.ip,
      requestId: req.requestId,
    });
  }

  @Public()
  @HttpCode(200)
  @Post('login')
  login(@Body(new ZodValidationPipe(loginSchema)) body: z.infer<typeof loginSchema>) {
    return this.authService.login(body);
  }

  @Public()
  @HttpCode(200)
  @Post('refresh')
  refresh(
    @Body(new ZodValidationPipe(refreshBodySchema)) body: z.infer<typeof refreshBodySchema>,
  ) {
    return this.authService.refresh(body.refreshToken);
  }

  @Public()
  @HttpCode(200)
  @Post('logout')
  async logout(
    @Body(new ZodValidationPipe(refreshBodySchema)) body: z.infer<typeof refreshBodySchema>,
  ) {
    await this.authService.logout(body.refreshToken);
    return { loggedOut: true };
  }

  @ApiBearerAuth()
  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.authService.getProfile(user.id);
  }
}
