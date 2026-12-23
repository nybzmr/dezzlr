import { PickupAttempts } from './pickup-attempts';
import { UseInterceptors, Body, Controller, HttpCode, Inject, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  confirmQrCollectionSchema,
  inspectQrSchema,
} from '@dezzlr/shared';
import { ZodValidationPipe } from '../../common/zod-pipe';
import { CurrentUser, Roles } from '../auth/auth.decorators';
import { AuthUser } from '../auth/auth.types';
import { RequestWithContext } from '../observability/request-context.middleware';
import { QrCollectionService } from './qr-collection.service';

@ApiTags('qr-collection')
@ApiBearerAuth()
@Roles('MERCHANT_OWNER', 'MERCHANT_STAFF')
@UseInterceptors(PickupAttempts)
@Controller('merchant/qr')
export class QrCollectionController {
  constructor(
    @Inject(QrCollectionService)
    private readonly qrCollection: QrCollectionService,
  ) {}

  @HttpCode(200)
  @Post('inspect')
  inspectQr(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(inspectQrSchema))
    body: z.infer<typeof inspectQrSchema>,
  ) {
    return this.qrCollection.inspectQr(user, body);
  }

  @HttpCode(200)
  @Post('collect')
  collectOrder(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(confirmQrCollectionSchema))
    body: z.infer<typeof confirmQrCollectionSchema>,
    @Req() req: RequestWithContext,
  ) {
    return this.qrCollection.verifyAndCollect(user, body, {
      ip: req.ip,
      requestId: req.requestId,
    });
  }

  @HttpCode(200)
  @Post('verify')
  verifyAndCollect(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(confirmQrCollectionSchema))
    body: z.infer<typeof confirmQrCollectionSchema>,
    @Req() req: RequestWithContext,
  ) {
    return this.qrCollection.verifyAndCollect(user, body, {
      ip: req.ip,
      requestId: req.requestId,
    });
  }
}
