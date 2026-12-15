import { Body, Controller, Get, Inject, Param, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  createReservationSchema,
  merchantCancelOrderSchema,
} from '@dezzlr/shared';
import { ZodValidationPipe } from '../../common/zod-pipe';
import { CurrentUser, Roles } from '../auth/auth.decorators';
import { AuthUser } from '../auth/auth.types';
import { RequestWithContext } from '../observability/request-context.middleware';
import { ReservationsService } from './reservations.service';

@ApiTags('orders')
@ApiBearerAuth()
@Controller()
export class ReservationsController {
  constructor(
    @Inject(ReservationsService)
    private readonly reservations: ReservationsService,
  ) {}

  @Roles('CUSTOMER')
  @Post('reservations')
  createReservation(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(createReservationSchema))
    body: z.infer<typeof createReservationSchema>,
  ) {
    return this.reservations.createReservation(user.id, body);
  }

  @Roles('CUSTOMER')
  @Post('orders/:id/cancel')
  cancelReservation(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
  ) {
    return this.reservations.cancelCustomerReservation(user.id, id);
  }

  @Roles('CUSTOMER')
  @Get('orders/my')
  listCustomerOrders(@CurrentUser() user: AuthUser) {
    return this.reservations.listCustomerOrders(user.id);
  }

  @Roles('CUSTOMER')
  @Get('orders/impact')
  getCustomerImpact(@CurrentUser() user: AuthUser) {
    return this.reservations.getCustomerImpact(user.id);
  }

  @Roles('CUSTOMER')
  @Get('orders/:id')
  getCustomerOrder(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
  ) {
    return this.reservations.getCustomerOrderDetail(user.id, id);
  }

  @Roles('MERCHANT_OWNER', 'MERCHANT_STAFF')
  @Get('merchant/orders')
  listMerchantOrders(
    @CurrentUser() user: AuthUser,
    @Query('status') status?: string,
    @Query('locationId') locationId?: string,
    @Query('q') q?: string,
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
  ) {
    return this.reservations.listMerchantOrders(user, {
      status,
      locationId,
      q,
      fromDate,
      toDate,
    });
  }

  @Roles('MERCHANT_OWNER', 'MERCHANT_STAFF')
  @Post('merchant/orders/:id/cancel')
  merchantCancelReservation(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(merchantCancelOrderSchema))
    body: z.infer<typeof merchantCancelOrderSchema>,
    @Req() req: RequestWithContext,
  ) {
    return this.reservations.merchantCancelReservation(user, id, body, {
      ip: req.ip,
      requestId: req.requestId,
    });
  }
}
