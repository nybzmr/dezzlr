import { Body, Controller, Get, Inject, Patch, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { updatePlatformSettingsSchema } from '@dezzlr/shared';
import { ZodValidationPipe } from '../../common/zod-pipe';
import { CurrentUser, Public, Roles } from '../auth/auth.decorators';
import { AuthUser } from '../auth/auth.types';
import { RequestWithContext } from '../observability/request-context.middleware';
import { PlatformSettingsService } from './platform-settings.service';

@ApiTags('platform-config')
@Controller()
export class PlatformController {
  constructor(
    @Inject(PlatformSettingsService)
    private readonly settings: PlatformSettingsService,
  ) {}

  @Public()
  @Get('config/public')
  getPublicConfig() {
    return this.settings.getPublicConfig();
  }

  @ApiBearerAuth()
  @Roles('ADMIN')
  @Get('admin/settings')
  getAdminSettings() {
    return this.settings.getSettings();
  }

  @ApiBearerAuth()
  @Roles('ADMIN')
  @Patch('admin/settings')
  updateAdminSettings(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(updatePlatformSettingsSchema))
    body: z.infer<typeof updatePlatformSettingsSchema>,
    @Req() req: RequestWithContext,
  ) {
    return this.settings.updateSettings(user, body, {
      ip: req.ip,
      requestId: req.requestId,
    });
  }
}
