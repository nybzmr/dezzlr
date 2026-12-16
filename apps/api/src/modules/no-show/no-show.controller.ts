import { Controller, Get, Inject } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles } from '../auth/auth.decorators';
import { AuthUser } from '../auth/auth.types';
import { NoShowService } from './no-show.service';

@ApiTags('no-show')
@ApiBearerAuth()
@Roles('MERCHANT_OWNER', 'MERCHANT_STAFF')
@Controller('merchant/no-shows')
export class NoShowController {
  constructor(
    @Inject(NoShowService) private readonly noShows: NoShowService,
  ) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.noShows.listMerchantNoShows(user);
  }
}
