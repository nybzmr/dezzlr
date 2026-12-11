import { Controller, Delete, Get, Inject, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles } from '../auth/auth.decorators';
import { AuthUser } from '../auth/auth.types';
import { DiscoveryService } from './discovery.service';

@ApiTags('favorites')
@ApiBearerAuth()
@Roles('CUSTOMER')
@Controller('favorites')
export class FavoritesController {
  constructor(
    @Inject(DiscoveryService) private readonly discovery: DiscoveryService,
  ) {}

  @Get()
  listFavorites(@CurrentUser() user: AuthUser) {
    return this.discovery.listFavorites(user.id);
  }

  @Post(':locationId')
  addFavorite(
    @CurrentUser() user: AuthUser,
    @Param('locationId') locationId: string,
  ) {
    return this.discovery.addFavorite(user.id, locationId);
  }

  @Delete(':locationId')
  removeFavorite(
    @CurrentUser() user: AuthUser,
    @Param('locationId') locationId: string,
  ) {
    return this.discovery.removeFavorite(user.id, locationId);
  }
}
