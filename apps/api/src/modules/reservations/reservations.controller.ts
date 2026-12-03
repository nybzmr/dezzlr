import { Body, Controller, Get, Inject, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { createReservationSchema } from '@dezzlr/shared';
import { ZodValidationPipe } from '../../common/zod-pipe';
import { CurrentUser, Roles } from '../auth/auth.decorators';
import { AuthUser } from '../auth/auth.types';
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
  ) {
    return this.reservations.listMerchantOrders(user, { status, locationId, q });
  }
}
