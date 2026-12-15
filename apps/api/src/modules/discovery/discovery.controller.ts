import { Controller, Get, Inject, Param, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { ZodValidationPipe } from '../../common/zod-pipe';
import { Public } from '../auth/auth.decorators';
import {
  DiscoveryQuery,
  discoveryQuerySchema,
  DiscoveryService,
} from './discovery.service';

const detailQuerySchema = z.object({
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
});

@ApiTags('discovery')
@Public()
@Controller('discovery')
export class DiscoveryController {
  constructor(
    @Inject(DiscoveryService) private readonly discovery: DiscoveryService,
  ) {}

  @Get('stores')
  searchStores(
    @Query(new ZodValidationPipe(discoveryQuerySchema)) query: DiscoveryQuery,
  ) {
    return this.discovery.searchStores(query);
  }

  @Get('stores/:locationId')
  getStorefront(
    @Param('locationId') locationId: string,
    @Query(new ZodValidationPipe(discoveryQuerySchema)) query: DiscoveryQuery,
  ) {
    return this.discovery.getStorefrontDetail(locationId, query);
  }

  @Get('listings')
  searchListings(
    @Query(new ZodValidationPipe(discoveryQuerySchema)) query: DiscoveryQuery,
  ) {
    return this.discovery.searchListings(query);
  }

  @Get('listings/:id')
  getListingDetail(
    @Param('id') id: string,
    @Query(new ZodValidationPipe(detailQuerySchema)) query: z.infer<typeof detailQuerySchema>,
  ) {
    return this.discovery.getListingDetail(id, query.lat, query.lng);
  }
}
