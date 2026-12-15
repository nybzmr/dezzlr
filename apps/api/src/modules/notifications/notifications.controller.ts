import { Body, Controller, Delete, Get, Inject, Param, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { registerPushTokenSchema } from '@dezzlr/shared';
import { ZodValidationPipe } from '../../common/zod-pipe';
import { CurrentUser } from '../auth/auth.decorators';
import { AuthUser } from '../auth/auth.types';
import { NotificationsService } from './notifications.service';

const deactivateTokenSchema = z.object({
  expoPushToken: z.string().min(10),
});

@ApiTags('notifications')
@ApiBearerAuth()
@Controller('notifications')
export class NotificationsController {
  constructor(
    @Inject(NotificationsService)
    private readonly notifications: NotificationsService,
  ) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.notifications.listForUser(user.id);
  }

  @Patch('read-all')
  markAllRead(@CurrentUser() user: AuthUser) {
    return this.notifications.markAllRead(user.id);
  }

  @Patch(':id/read')
  markRead(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.notifications.markRead(user.id, id);
  }

  @Post('push-tokens')
  registerPushToken(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(registerPushTokenSchema))
    body: z.infer<typeof registerPushTokenSchema>,
  ) {
    return this.notifications.registerPushToken(user.id, body);
  }

  @Delete('push-tokens')
  deactivatePushToken(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(deactivateTokenSchema))
    body: z.infer<typeof deactivateTokenSchema>,
  ) {
    return this.notifications.deactivatePushToken(user.id, body.expoPushToken);
  }
}
