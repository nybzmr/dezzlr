import { insertOnce } from '../../database/identifiers';
import { Inject, Injectable } from '@nestjs/common';
import { RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import {
  ALLERGENS,
  calculateDiscountPercent,
  calculateOrderTotals,
  calculateReservationFee,
  DEFAULT_STORE_PICKUP_SLOTS,
  DIETARY_TAGS,
  DIETARY_TYPES,
  LISTING_CATEGORIES,
  LISTING_TYPES,
  USER_DIET_PREFERENCES,
} from '@dezzlr/shared';
import { Errors } from '../../common/errors';
import { AppConfig } from '../../config/env';
import { APP_CONFIG, DatabaseService, pointWkt } from '../../database/database.service';
import { PlatformSettingsService } from '../platform/platform-settings.service';

// Use a literal substring. A shop name alone should not label every product a match.
const itemMatch = `(LOCATE(?, fl.title) OR LOCATE(?, fl.description)
  OR LOCATE(?, REPLACE(fl.category, '_', ' ')) OR LOCATE(?, REPLACE(fl.listing_type, '_', ' ')))`;
const shopMatch = '(LOCATE(?, m.business_name) OR LOCATE(?, ml.name) OR LOCATE(?, ml.neighborhood))';

export const discoveryQuerySchema = z.object({
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
  radiusKm: z.coerce.number().min(0.5).max(50).optional(),
  city: z.string().trim().max(80).optional(),
  q: z.string().trim().max(100).optional(),
  category: z.enum(LISTING_CATEGORIES).optional(),
  listingType: z.enum(LISTING_TYPES).optional(),
  dietaryType: z.enum(DIETARY_TYPES).optional(),
  dietPreference: z.enum(USER_DIET_PREFERENCES).optional(),
  dietary: z.enum(DIETARY_TAGS).optional(),
  excludeAllergen: z.string().trim().optional(),
  maxTotalPaise: z.coerce.number().int().positive().optional(),
  pickupEndBy21Ist: z.literal('1').optional(),
  maxPricePaise: z.coerce.number().int().positive().optional(),
  pickupWithinHours: z.coerce.number().min(0.5).max(24).optional(),
  sort: z
    .enum(['distance', 'discount', 'price_asc', 'pickup_soonest', 'rating'])
    .default('distance'),
  limit: z.coerce.number().int().min(1).max(60).default(30),
  offset: z.coerce.number().int().min(0).default(0),
});

export type DiscoveryQuery = z.infer<typeof discoveryQuerySchema>;

function boundingPolygonWkt(lat: number, lng: number, radiusKm: number): string {
  const latDelta = radiusKm / 111.32;
  const lngDelta = radiusKm / (111.32 * Math.max(0.1, Math.cos((lat * Math.PI) / 180)));
  const minLat = Math.max(-89.9, lat - latDelta);
  const maxLat = Math.min(89.9, lat + latDelta);
  const minLng = Math.max(-179.9, lng - lngDelta);
  const maxLng = Math.min(179.9, lng + lngDelta);
  return `POLYGON((${minLng} ${minLat}, ${maxLng} ${minLat}, ${maxLng} ${maxLat}, ${minLng} ${maxLat}, ${minLng} ${minLat}))`;
}

function parseJsonArray(val: unknown): string[] {
  if (Array.isArray(val)) return val.map(String);
  if (typeof val === 'string') {
    try {
      const p = JSON.parse(val);
      return Array.isArray(p) ? p.map(String) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function parsePickupSlots(val: unknown): string[] {
  const arr = parseJsonArray(val);
  return arr.length > 0 ? arr : [...DEFAULT_STORE_PICKUP_SLOTS];
}

@Injectable()
export class DiscoveryService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(PlatformSettingsService) private readonly settings: PlatformSettingsService,
  ) {}

  async searchStores(query: DiscoveryQuery) {
    const feeConfig = await this.settings.getSettings();
    const lat = query.lat ?? this.config.DEFAULT_LAT;
    const lng = query.lng ?? this.config.DEFAULT_LNG;
    const radiusKm = query.radiusKm ?? this.config.DEFAULT_RADIUS_KM;

    const polygon = boundingPolygonWkt(lat, lng, radiusKm);
    const originPoint = pointWkt(lng, lat);
    const radiusMeters = radiusKm * 1000;

    const where: string[] = [
      "m.verification_status = 'VERIFIED'",
      "m.fssai_status = 'VERIFIED'",
      '(m.fssai_valid_until IS NULL OR m.fssai_valid_until >= CURDATE())',
      'ml.distance_exact <= ?',
      "fl.status = 'ACTIVE'",
      'fl.archived_at IS NULL',
      'fl.available_qty > 0',
      'fl.pickup_end > NOW(3)',
      'fl.best_before > NOW(3)',
    ];
    const params: unknown[] = [originPoint, polygon, radiusMeters];

    if (query.city && query.city.length > 0) {
      where.push('LOWER(ml.city) = LOWER(?)');
      params.push(query.city);
    }
    if (query.q && query.q.length > 0) {
      where.push(`(${itemMatch} OR ${shopMatch})`);
      params.push(...Array(7).fill(query.q));
    }
    if (query.category) {
      where.push('fl.category = ?');
      params.push(query.category);
    }
    if (query.listingType) {
      where.push('fl.listing_type = ?');
      params.push(query.listingType);
    }
    if (query.dietaryType) {
      where.push('fl.dietary_type = ?');
      params.push(query.dietaryType);
    }
    if (query.dietPreference === 'VEG') {
      where.push("fl.dietary_type = 'VEG'");
    } else if (query.dietPreference === 'EGG') {
      where.push("fl.dietary_type IN ('VEG', 'EGG')");
    }
    if (query.dietary) {
      where.push('JSON_CONTAINS(fl.dietary_tags_json, ?)');
      params.push(JSON.stringify(query.dietary));
    }
    if (query.excludeAllergen) {
      const requested = query.excludeAllergen
        .split(',')
        .map((s) => s.trim().toUpperCase())
        .filter((s) => (ALLERGENS as readonly string[]).includes(s) && s !== 'NONE');
      for (const allergen of requested) {
        where.push('NOT JSON_CONTAINS(fl.allergens_json, ?)');
        params.push(JSON.stringify(allergen));
      }
    }
    if (query.pickupEndBy21Ist) {
      where.push("TIME(DATE_ADD(fl.pickup_end, INTERVAL 330 MINUTE)) <= '21:00:00'");
    }
    if (query.maxPricePaise !== undefined) {
      where.push('fl.discounted_price_paise <= ?');
      params.push(query.maxPricePaise);
    }
    if (query.pickupWithinHours !== undefined) {
      where.push('fl.pickup_start <= DATE_ADD(NOW(3), INTERVAL ? MINUTE)');
      params.push(Math.round(query.pickupWithinHours * 60));
    }

    // Materialize nearby locations once so distance is computed per shop
    // before joining the matching listings. Filter on unrounded metres.
    const rows = await this.db.query<RowDataPacket[]>(
      `SELECT /*+ NO_MERGE(ml) */
         ${query.q ? `fl.title, ${itemMatch} AS item_match,` : ''}
         fl.id AS listing_id, fl.category, fl.dietary_type, fl.discounted_price_paise, fl.original_price_paise,
         fl.available_qty, fl.pickup_start, fl.pickup_end, fl.image_url,
         m.id AS merchant_id, m.business_name, m.business_type, m.public_description,
         m.logo_url, m.cover_image_url, m.opening_hours_text,
         ml.id AS location_id, ml.name AS location_name, ml.address_line1, ml.neighborhood, ml.city,
         ml.pickup_slots_json, CAST(ml.lat AS DOUBLE) AS lat, CAST(ml.lng AS DOUBLE) AS lng,
         CAST(ml.avg_rating AS DOUBLE) AS avg_rating, ml.review_count,
         ROUND(ml.distance_exact) AS distance_meters
       FROM food_listings fl
       JOIN merchants m ON m.id = fl.merchant_id
       JOIN (
         SELECT id, name, address_line1, neighborhood, city, pickup_slots_json,
                lat, lng, avg_rating, review_count,
                ST_Distance_Sphere(location, ST_GeomFromText(?, 4326, 'axis-order=long-lat')) AS distance_exact
         FROM merchant_locations
         WHERE is_active = 1
           AND MBRContains(ST_GeomFromText(?, 4326, 'axis-order=long-lat'), location)
       ) ml ON ml.id = fl.location_id
       WHERE ${where.join(' AND ')}
       ORDER BY distance_meters ASC, fl.pickup_end ASC`,
      query.q ? [...Array(4).fill(query.q), ...params] : params,
    );

    const storeMap = new Map<
      string,
      {
        locationId: string;
        merchantId: string;
        businessName: string;
        locationName: string;
        businessType: string;
        publicDescription: string | null;
        logoUrl: string | null;
        coverImageUrl: string;
        openingHoursText: string | null;
        addressLine1: string;
        neighborhood: string;
        city: string;
        lat: number;
        lng: number;
        distanceMeters: number;
        avgRating: number;
        reviewCount: number;
        pickupSlots: string[];
        matchingItems: { id: string; title: string; totalPaise: number }[];
        activeListingCount: number;
        totalAvailableUnits: number;
        minDiscountedPaise: number;
        maxDiscountPercent: number;
        nextPickupStart: Date;
        nextPickupEnd: Date;
        categories: Set<string>;
        dietaryTypes: Set<string>;
      }
    >();

    for (const r of rows) {
      if (query.maxTotalPaise !== undefined &&
          calculateOrderTotals(Number(r.discounted_price_paise), feeConfig).totalPayablePaise > query.maxTotalPaise) continue;
      const locId = String(r.location_id);
      const discPaise = Number(r.discounted_price_paise);
      const origPaise = Number(r.original_price_paise);
      const discPct = calculateDiscountPercent(origPaise, discPaise);
      const pStart = new Date(r.pickup_start);
      const pEnd = new Date(r.pickup_end);
      const existing = storeMap.get(locId);

      if (!existing) {
        storeMap.set(locId, {
          locationId: locId,
          merchantId: String(r.merchant_id),
          businessName: String(r.business_name),
          locationName: String(r.location_name),
          businessType: String(r.business_type),
          publicDescription: r.public_description ? String(r.public_description) : null,
          logoUrl: r.logo_url ? String(r.logo_url) : null,
          coverImageUrl: r.cover_image_url
            ? String(r.cover_image_url)
            : String(r.image_url || '/assets/food-bakery.svg'),
          openingHoursText: r.opening_hours_text ? String(r.opening_hours_text) : null,
          addressLine1: String(r.address_line1),
          neighborhood: String(r.neighborhood),
          city: String(r.city),
          lat: Number(r.lat),
          lng: Number(r.lng),
          distanceMeters: Number(r.distance_meters),
          avgRating: Number(r.avg_rating ?? 0),
          reviewCount: Number(r.review_count ?? 0),
          pickupSlots: parsePickupSlots(r.pickup_slots_json),
          matchingItems: [],
          activeListingCount: 1,
          totalAvailableUnits: Number(r.available_qty),
          minDiscountedPaise: discPaise,
          maxDiscountPercent: discPct,
          nextPickupStart: pStart,
          nextPickupEnd: pEnd,
          categories: new Set([String(r.category)]),
          dietaryTypes: new Set([String(r.dietary_type || 'VEG')]),
        });
      } else {
        existing.activeListingCount += 1;
        existing.totalAvailableUnits += Number(r.available_qty);
        existing.minDiscountedPaise = Math.min(existing.minDiscountedPaise, discPaise);
        existing.maxDiscountPercent = Math.max(existing.maxDiscountPercent, discPct);
        if (pEnd.getTime() < existing.nextPickupEnd.getTime()) {
          existing.nextPickupStart = pStart;
          existing.nextPickupEnd = pEnd;
        }
        existing.categories.add(String(r.category));
        existing.dietaryTypes.add(String(r.dietary_type || 'VEG'));
      }
      const matches = storeMap.get(locId)!.matchingItems;
      if (r.item_match && matches.length < 3) {
        matches.push({
          id: String(r.listing_id), title: String(r.title),
          totalPaise: calculateOrderTotals(discPaise, feeConfig).totalPayablePaise,
        });
      }
    }

    const stores = [...storeMap.values()].map((s) => {
      const startingTotals = calculateOrderTotals(s.minDiscountedPaise, feeConfig);
      return {
        locationId: s.locationId,
        merchantId: s.merchantId,
        businessName: s.businessName,
        locationName: s.locationName,
        businessType: s.businessType,
        publicDescription: s.publicDescription,
        logoUrl: s.logoUrl,
        coverImageUrl: s.coverImageUrl,
        openingHoursText: s.openingHoursText,
        addressLine1: s.addressLine1,
        neighborhood: s.neighborhood,
        city: s.city,
        lat: s.lat,
        lng: s.lng,
        distanceMeters: s.distanceMeters,
        avgRating: s.avgRating,
        reviewCount: s.reviewCount,
        pickupSlots: s.pickupSlots,
        ...(query.q ? { matchingItems: s.matchingItems } : {}),
        activeListingCount: s.activeListingCount,
        totalAvailableUnits: s.totalAvailableUnits,
        startingFromTotalPaise: startingTotals.totalPayablePaise,
        startingPlatformFeePaise: startingTotals.platformFeePaise,
        startingPlatformFeeTaxPaise: startingTotals.platformFeeTaxPaise,
        maxDiscountPercent: s.maxDiscountPercent,
        nextPickupStart: s.nextPickupStart.toISOString(),
        nextPickupEnd: s.nextPickupEnd.toISOString(),
        categories: [...s.categories],
        dietaryTypes: [...s.dietaryTypes],
      };
    });

    stores.sort((a, b) => {
      if (query.sort === 'rating') {
        return b.avgRating - a.avgRating || a.distanceMeters - b.distanceMeters;
      }
      if (query.sort === 'price_asc') {
        return a.startingFromTotalPaise - b.startingFromTotalPaise || a.distanceMeters - b.distanceMeters;
      }
      if (query.sort === 'discount') {
        return b.maxDiscountPercent - a.maxDiscountPercent || a.distanceMeters - b.distanceMeters;
      }
      if (query.sort === 'pickup_soonest') {
        return (
          new Date(a.nextPickupEnd).getTime() - new Date(b.nextPickupEnd).getTime() ||
          a.distanceMeters - b.distanceMeters
        );
      }
      return a.distanceMeters - b.distanceMeters;
    });

    const sliced = stores.slice(query.offset, query.offset + query.limit);

    return {
      center: {
        city: this.config.DEFAULT_CITY,
        state: this.config.DEFAULT_STATE,
        lat,
        lng,
        radiusKm,
      },
      count: sliced.length,
      totalCount: stores.length,
      items: sliced,
    };
  }

  async getStorefrontDetail(locationId: string, query: DiscoveryQuery) {
    const feeConfig = await this.settings.getSettings();
    const useLat = query.lat ?? this.config.DEFAULT_LAT;
    const useLng = query.lng ?? this.config.DEFAULT_LNG;

    const locRows = await this.db.query<RowDataPacket[]>(
      `SELECT
         ml.id, ml.merchant_id, ml.name, ml.address_line1, ml.neighborhood, ml.city, ml.postal_code,
         ml.pickup_instructions, ml.pickup_slots_json,
         CAST(ml.lat AS DOUBLE) AS lat, CAST(ml.lng AS DOUBLE) AS lng,
         CAST(ml.avg_rating AS DOUBLE) AS avg_rating, ml.review_count,
         ROUND(ST_Distance_Sphere(ml.location, ST_GeomFromText(?, 4326, 'axis-order=long-lat'))) AS distance_meters,
         m.business_name, m.business_type, m.public_description, m.logo_url, m.cover_image_url,
         m.opening_hours_text, m.public_contact_phone, m.contact_phone,
         m.fssai_license_no, m.fssai_valid_until, m.verified_at
       FROM merchant_locations ml
       JOIN merchants m ON m.id = ml.merchant_id
       WHERE ml.id = ?
         AND ml.is_active = 1
         AND m.verification_status = 'VERIFIED'
         AND m.fssai_status = 'VERIFIED'
         AND (m.fssai_valid_until IS NULL OR m.fssai_valid_until >= CURDATE())
       LIMIT 1`,
      [pointWkt(useLng, useLat), locationId],
    );

    const loc = locRows[0];
    if (!loc) {
      throw Errors.notFound('STORE_NOT_FOUND', 'Verified store location not found');
    }

    const where: string[] = [
      'fl.location_id = ?',
      "fl.status = 'ACTIVE'",
      'fl.archived_at IS NULL',
      'fl.available_qty > 0',
      'fl.pickup_end > NOW(3)',
      'fl.best_before > NOW(3)',
    ];
    const params: unknown[] = [locationId];

    if (query.q && query.q.length > 0) {
      where.push(itemMatch);
      params.push(...Array(4).fill(query.q));
    }
    if (query.category) {
      where.push('fl.category = ?');
      params.push(query.category);
    }
    if (query.dietaryType) {
      where.push('fl.dietary_type = ?');
      params.push(query.dietaryType);
    }
    if (query.dietPreference === 'VEG') {
      where.push("fl.dietary_type = 'VEG'");
    } else if (query.dietPreference === 'EGG') {
      where.push("fl.dietary_type IN ('VEG', 'EGG')");
    }
    if (query.excludeAllergen) {
      const requested = query.excludeAllergen
        .split(',')
        .map((s) => s.trim().toUpperCase())
        .filter((s) => (ALLERGENS as readonly string[]).includes(s) && s !== 'NONE');
      for (const allergen of requested) {
        where.push('NOT JSON_CONTAINS(fl.allergens_json, ?)');
        params.push(JSON.stringify(allergen));
      }
    }
    if (query.pickupEndBy21Ist) {
      where.push("TIME(DATE_ADD(fl.pickup_end, INTERVAL 330 MINUTE)) <= '21:00:00'");
    }
    if (query.maxPricePaise !== undefined) {
      where.push('fl.discounted_price_paise <= ?');
      params.push(query.maxPricePaise);
    }

    if (query.pickupWithinHours !== undefined) {
      where.push('fl.pickup_start <= DATE_ADD(NOW(3), INTERVAL ? MINUTE)');
      params.push(Math.round(query.pickupWithinHours * 60));
    }

    const [listingRows, otherLocations, reviews] = await Promise.all([
      this.db.query<RowDataPacket[]>(
        `SELECT fl.*
         FROM food_listings fl
         WHERE ${where.join(' AND ')}
         ORDER BY fl.pickup_end ASC, fl.discounted_price_paise ASC`,
        params,
      ),
      this.db.query<RowDataPacket[]>(
        `SELECT id, name, neighborhood, city,
                ROUND(ST_Distance_Sphere(location, ST_GeomFromText(?, 4326, 'axis-order=long-lat'))) AS distance_meters
         FROM merchant_locations
         WHERE merchant_id = ? AND is_active = 1
         ORDER BY distance_meters ASC`,
        [pointWkt(useLng, useLat), loc.merchant_id],
      ),
      this.db.query<RowDataPacket[]>(
        `SELECT rv.id, rv.rating, rv.comment, rv.created_at, u.full_name AS customer_name
         FROM reviews rv
         JOIN users u ON u.id = rv.customer_id
         WHERE rv.location_id = ?
         ORDER BY rv.created_at DESC
         LIMIT 15`,
        [locationId],
      ),
    ]);

    return {
      store: {
        merchantId: String(loc.merchant_id),
        businessName: String(loc.business_name),
        businessType: String(loc.business_type),
        publicDescription: loc.public_description ? String(loc.public_description) : null,
        logoUrl: loc.logo_url ? String(loc.logo_url) : null,
        coverImageUrl: loc.cover_image_url ? String(loc.cover_image_url) : '/assets/food-bakery.svg',
        openingHoursText: loc.opening_hours_text ? String(loc.opening_hours_text) : null,
        publicContactPhone: loc.public_contact_phone
          ? String(loc.public_contact_phone)
          : loc.contact_phone
            ? String(loc.contact_phone)
            : null,
        fssaiLicenseNo: String(loc.fssai_license_no),
        fssaiValidUntil: loc.fssai_valid_until,
        verifiedAt: loc.verified_at,
      },
      location: {
        id: String(loc.id),
        name: String(loc.name),
        addressLine1: String(loc.address_line1),
        neighborhood: String(loc.neighborhood),
        city: String(loc.city),
        postalCode: String(loc.postal_code),
        lat: Number(loc.lat),
        lng: Number(loc.lng),
        distanceMeters: Number(loc.distance_meters),
        pickupInstructions: String(loc.pickup_instructions),
        pickupSlots: parsePickupSlots(loc.pickup_slots_json),
        avgRating: Number(loc.avg_rating ?? 0),
        reviewCount: Number(loc.review_count ?? 0),
      },
      otherLocations: otherLocations.map((ol) => ({
        id: String(ol.id),
        name: String(ol.name),
        neighborhood: String(ol.neighborhood),
        city: String(ol.city),
        distanceMeters: Number(ol.distance_meters),
      })),
      listings: listingRows.map((r) => {
        const discountedPaise = Number(r.discounted_price_paise);
        const totals = calculateOrderTotals(discountedPaise, feeConfig);
        return {
          id: String(r.id),
          merchantId: String(r.merchant_id),
          productId: r.product_id ? String(r.product_id) : null,
          locationId: String(r.location_id),
          title: String(r.title),
          description: String(r.description),
          category: String(r.category),
          listingType: String(r.listing_type),
          dietaryType: String(r.dietary_type || 'VEG'),
          portionLabel: r.portion_label ? String(r.portion_label) : null,
          imageUrl: String(r.image_url),
          originalPricePaise: Number(r.original_price_paise),
          discountedPricePaise: discountedPaise,
          discountPercent: calculateDiscountPercent(
            Number(r.original_price_paise),
            discountedPaise,
          ),
          estimatedPlatformFeePaise: totals.platformFeePaise,
          estimatedPlatformFeeTaxPaise: totals.platformFeeTaxPaise,
          estimatedTotalPayablePaise: totals.totalPayablePaise,
          availableQty: Number(r.available_qty),
          soldTonightCount: Number(r.reserved_qty ?? 0) + Number(r.collected_qty ?? 0),
          maxPerOrder: Number(r.max_per_order),
          pickupStart: r.pickup_start,
          pickupEnd: r.pickup_end,
          allergens: parseJsonArray(r.allergens_json),
          dietaryTags: parseJsonArray(r.dietary_tags_json),
        };
      }).filter(item => query.maxTotalPaise === undefined || item.estimatedTotalPayablePaise <= query.maxTotalPaise),
      reviews: reviews.map((rv) => ({
        id: String(rv.id),
        rating: Number(rv.rating),
        comment: String(rv.comment),
        customerName: String(rv.customer_name),
        createdAt: rv.created_at,
      })),
    };
  }

  async searchListings(query: DiscoveryQuery) {
    const feeConfig = await this.settings.getSettings();
    const lat = query.lat ?? this.config.DEFAULT_LAT;
    const lng = query.lng ?? this.config.DEFAULT_LNG;
    const radiusKm = query.radiusKm ?? this.config.DEFAULT_RADIUS_KM;

    const polygon = boundingPolygonWkt(lat, lng, radiusKm);
    const originPoint = pointWkt(lng, lat);
    const radiusMeters = radiusKm * 1000;

    const where: string[] = [
      "m.verification_status = 'VERIFIED'",
      "m.fssai_status = 'VERIFIED'",
      '(m.fssai_valid_until IS NULL OR m.fssai_valid_until >= CURDATE())',
      'ml.is_active = 1',
      "fl.status = 'ACTIVE'",
      'fl.archived_at IS NULL',
      'fl.available_qty > 0',
      'fl.pickup_end > NOW(3)',
      'fl.best_before > NOW(3)',
      "MBRContains(ST_GeomFromText(?, 4326, 'axis-order=long-lat'), ml.location)",
      "ST_Distance_Sphere(ml.location, ST_GeomFromText(?, 4326, 'axis-order=long-lat')) <= ?",
    ];
    const params: unknown[] = [polygon, originPoint, radiusMeters];

    if (query.city && query.city.length > 0) {
      where.push('LOWER(ml.city) = LOWER(?)');
      params.push(query.city);
    }
    if (query.q && query.q.length > 0) {
      where.push(`(${itemMatch} OR ${shopMatch})`);
      params.push(...Array(7).fill(query.q));
    }
    if (query.category) {
      where.push('fl.category = ?');
      params.push(query.category);
    }
    if (query.listingType) {
      where.push('fl.listing_type = ?');
      params.push(query.listingType);
    }
    if (query.dietaryType) {
      where.push('fl.dietary_type = ?');
      params.push(query.dietaryType);
    }
    if (query.dietPreference === 'VEG') {
      where.push("fl.dietary_type = 'VEG'");
    } else if (query.dietPreference === 'EGG') {
      where.push("fl.dietary_type IN ('VEG', 'EGG')");
    }
    if (query.dietary) {
      where.push('JSON_CONTAINS(fl.dietary_tags_json, ?)');
      params.push(JSON.stringify(query.dietary));
    }
    if (query.excludeAllergen) {
      const requested = query.excludeAllergen
        .split(',')
        .map((s) => s.trim().toUpperCase())
        .filter((s) => (ALLERGENS as readonly string[]).includes(s) && s !== 'NONE');
      for (const allergen of requested) {
        where.push('NOT JSON_CONTAINS(fl.allergens_json, ?)');
        params.push(JSON.stringify(allergen));
      }
    }
    if (query.pickupEndBy21Ist) {
      where.push("TIME(DATE_ADD(fl.pickup_end, INTERVAL 330 MINUTE)) <= '21:00:00'");
    }
    if (query.maxPricePaise !== undefined) {
      where.push('fl.discounted_price_paise <= ?');
      params.push(query.maxPricePaise);
    }
    if (query.pickupWithinHours !== undefined) {
      where.push('fl.pickup_start <= DATE_ADD(NOW(3), INTERVAL ? MINUTE)');
      params.push(Math.round(query.pickupWithinHours * 60));
    }

    const orderByMap: Record<DiscoveryQuery['sort'], string> = {
      distance: 'distance_meters ASC, fl.pickup_end ASC',
      discount: 'discount_pct DESC, distance_meters ASC',
      price_asc: 'fl.discounted_price_paise ASC, distance_meters ASC',
      pickup_soonest: 'fl.pickup_end ASC, distance_meters ASC',
      rating: 'ml.avg_rating DESC, distance_meters ASC',
    };

    const sql = `
      SELECT
        fl.id, fl.merchant_id, fl.product_id, fl.location_id, fl.title, fl.description,
        fl.category, fl.listing_type, fl.image_url,
        fl.original_price_paise, fl.discounted_price_paise, fl.currency,
        ROUND(((fl.original_price_paise - fl.discounted_price_paise) * 100.0) / fl.original_price_paise) AS discount_pct,
        fl.available_qty, fl.reserved_qty, fl.collected_qty, fl.max_per_order,
        fl.pickup_start, fl.pickup_end, fl.prepared_at, fl.best_before,
        fl.allergens_json, fl.dietary_tags_json, fl.dietary_type,
        fl.storage_instructions, fl.collection_instructions, fl.batch_code, fl.portion_label,
        m.business_name, m.business_type, m.fssai_license_no, m.fssai_valid_until, m.contact_phone,
        ml.name AS location_name, ml.address_line1, ml.neighborhood, ml.city, ml.phone AS location_phone,
        CAST(ml.lat AS DOUBLE) AS lat, CAST(ml.lng AS DOUBLE) AS lng,
        ml.pickup_instructions, CAST(ml.avg_rating AS DOUBLE) AS avg_rating, ml.review_count,
        ROUND(ST_Distance_Sphere(ml.location, ST_GeomFromText(?, 4326, 'axis-order=long-lat'))) AS distance_meters
      FROM food_listings fl
      JOIN merchants m ON m.id = fl.merchant_id
      JOIN merchant_locations ml ON ml.id = fl.location_id
      WHERE ${where.join(' AND ')}
      ORDER BY ${orderByMap[query.sort]}
      LIMIT ? OFFSET ?
    `;

    const rows = await this.db.query<RowDataPacket[]>(sql, [
      originPoint,
      ...params,
      query.limit,
      query.offset,
    ]);

    return {
      center: {
        city: this.config.DEFAULT_CITY,
        state: this.config.DEFAULT_STATE,
        lat,
        lng,
        radiusKm,
      },
      count: rows.length,
      items: rows.map((r) => {
        const discountedPaise = Number(r.discounted_price_paise);
        const feePreview = calculateReservationFee(discountedPaise, feeConfig);
        const totals = calculateOrderTotals(discountedPaise, feeConfig);
        return {
          id: String(r.id),
          merchantId: String(r.merchant_id),
          productId: r.product_id ? String(r.product_id) : null,
          locationId: String(r.location_id),
          title: String(r.title),
          description: String(r.description),
          category: String(r.category),
          listingType: String(r.listing_type),
          dietaryType: String(r.dietary_type || 'VEG'),
          portionLabel: r.portion_label ? String(r.portion_label) : null,
          imageUrl: String(r.image_url),
          originalPricePaise: Number(r.original_price_paise),
          discountedPricePaise: discountedPaise,
          discountPercent: calculateDiscountPercent(
            Number(r.original_price_paise),
            discountedPaise,
          ),
          estimatedReservationFeePaise: feePreview.payNowPaise,
          estimatedPayAtPickupPaise: feePreview.payAtPickupPaise,
          estimatedPlatformFeePaise: totals.platformFeePaise,
          estimatedPlatformFeeTaxPaise: totals.platformFeeTaxPaise,
          estimatedTotalPayablePaise: totals.totalPayablePaise,
          currency: String(r.currency),
          availableQty: Number(r.available_qty),
          soldTonightCount:
            Number(r.reserved_qty ?? 0) + Number(r.collected_qty ?? 0),
          maxPerOrder: Number(r.max_per_order),
          pickupStart: r.pickup_start,
          pickupEnd: r.pickup_end,
          preparedAt: r.prepared_at,
          bestBefore: r.best_before,
          allergens: parseJsonArray(r.allergens_json),
          dietaryTags: parseJsonArray(r.dietary_tags_json),
          storageInstructions: String(r.storage_instructions),
          collectionInstructions: String(r.collection_instructions),
          batchCode: r.batch_code ? String(r.batch_code) : null,
          merchant: {
            businessName: String(r.business_name),
            businessType: String(r.business_type),
            fssaiLicenseNo: String(r.fssai_license_no),
            fssaiValidUntil: r.fssai_valid_until,
            contactPhone: r.location_phone
              ? String(r.location_phone)
              : r.contact_phone
                ? String(r.contact_phone)
                : null,
          },
          location: {
            id: String(r.location_id),
            name: String(r.location_name),
            addressLine1: String(r.address_line1),
            neighborhood: String(r.neighborhood),
            city: String(r.city),
            lat: Number(r.lat),
            lng: Number(r.lng),
            phone: r.location_phone ? String(r.location_phone) : null,
            pickupInstructions: String(r.pickup_instructions),
            avgRating: Number(r.avg_rating),
            reviewCount: Number(r.review_count),
            distanceMeters: Number(r.distance_meters),
          },
        };
      }),
    };
  }

  async getListingDetail(listingId: string, lat?: number, lng?: number) {
    const feeConfig = await this.settings.getSettings();
    const useLat = lat ?? this.config.DEFAULT_LAT;
    const useLng = lng ?? this.config.DEFAULT_LNG;

    const rows = await this.db.query<RowDataPacket[]>(
      `SELECT
         fl.*,
         m.business_name, m.business_type, m.public_description, m.logo_url, m.cover_image_url, m.opening_hours_text,
         m.fssai_license_no, m.fssai_valid_until, m.fssai_status, m.contact_phone, m.verification_status,
         ml.name AS location_name, ml.address_line1, ml.neighborhood, ml.city, ml.postal_code, ml.phone AS location_phone,
         CAST(ml.lat AS DOUBLE) AS lat, CAST(ml.lng AS DOUBLE) AS lng,
         ml.pickup_instructions, CAST(ml.avg_rating AS DOUBLE) AS avg_rating, ml.review_count,
         ROUND(ST_Distance_Sphere(ml.location, ST_GeomFromText(?, 4326, 'axis-order=long-lat'))) AS distance_meters
       FROM food_listings fl
       JOIN merchants m ON m.id = fl.merchant_id
       JOIN merchant_locations ml ON ml.id = fl.location_id
       WHERE fl.id = ? AND fl.archived_at IS NULL AND m.verification_status = 'VERIFIED' AND m.fssai_status = 'VERIFIED'
       LIMIT 1`,
      [pointWkt(useLng, useLat), listingId],
    );

    const r = rows[0];
    if (!r) {
      throw Errors.notFound('LISTING_NOT_FOUND', 'Surplus food listing not found');
    }

    const reviews = await this.db.query<RowDataPacket[]>(
      `SELECT rv.id, rv.rating, rv.comment, rv.created_at, u.full_name AS customer_name
       FROM reviews rv
       JOIN users u ON u.id = rv.customer_id
       WHERE rv.location_id = ?
       ORDER BY rv.created_at DESC
       LIMIT 10`,
      [r.location_id],
    );

    const discountedPaise = Number(r.discounted_price_paise);
    const feePreview = calculateReservationFee(discountedPaise, feeConfig);
    const totals = calculateOrderTotals(discountedPaise, feeConfig);

    return {
      id: String(r.id),
      merchantId: String(r.merchant_id),
      productId: r.product_id ? String(r.product_id) : null,
      locationId: String(r.location_id),
      title: String(r.title),
      description: String(r.description),
      category: String(r.category),
      listingType: String(r.listing_type),
      dietaryType: String(r.dietary_type || 'VEG'),
      portionLabel: r.portion_label ? String(r.portion_label) : null,
      imageUrl: String(r.image_url),
      originalPricePaise: Number(r.original_price_paise),
      discountedPricePaise: discountedPaise,
      discountPercent: calculateDiscountPercent(
        Number(r.original_price_paise),
        discountedPaise,
      ),
      estimatedReservationFeePaise: feePreview.payNowPaise,
      estimatedPayAtPickupPaise: feePreview.payAtPickupPaise,
      estimatedPlatformFeePaise: totals.platformFeePaise,
      estimatedPlatformFeeTaxPaise: totals.platformFeeTaxPaise,
      estimatedTotalPayablePaise: totals.totalPayablePaise,
      feeRule: feePreview.configSnapshot,
      currency: String(r.currency),
      availableQty: Number(r.available_qty),
      soldTonightCount: Number(r.reserved_qty ?? 0) + Number(r.collected_qty ?? 0),
      maxPerOrder: Number(r.max_per_order),
      pickupStart: r.pickup_start,
      pickupEnd: r.pickup_end,
      preparedAt: r.prepared_at,
      bestBefore: r.best_before,
      allergens: parseJsonArray(r.allergens_json),
      dietaryTags: parseJsonArray(r.dietary_tags_json),
      storageInstructions: String(r.storage_instructions),
      collectionInstructions: String(r.collection_instructions),
      batchCode: r.batch_code ? String(r.batch_code) : null,
      status: String(r.status),
      merchant: {
        businessName: String(r.business_name),
        businessType: String(r.business_type),
        publicDescription: r.public_description ? String(r.public_description) : null,
        logoUrl: r.logo_url ? String(r.logo_url) : null,
        coverImageUrl: r.cover_image_url ? String(r.cover_image_url) : null,
        openingHoursText: r.opening_hours_text ? String(r.opening_hours_text) : null,
        fssaiLicenseNo: String(r.fssai_license_no),
        fssaiValidUntil: r.fssai_valid_until,
        fssaiStatus: String(r.fssai_status),
        contactPhone: r.location_phone
          ? String(r.location_phone)
          : r.contact_phone
            ? String(r.contact_phone)
            : null,
      },
      location: {
        id: String(r.location_id),
        name: String(r.location_name),
        addressLine1: String(r.address_line1),
        neighborhood: String(r.neighborhood),
        city: String(r.city),
        postalCode: String(r.postal_code),
        lat: Number(r.lat),
        lng: Number(r.lng),
        phone: r.location_phone ? String(r.location_phone) : null,
        pickupInstructions: String(r.pickup_instructions),
        avgRating: Number(r.avg_rating),
        reviewCount: Number(r.review_count),
        distanceMeters: Number(r.distance_meters),
      },
      reviews: reviews.map((rv) => ({
        id: String(rv.id),
        rating: Number(rv.rating),
        comment: String(rv.comment),
        customerName: String(rv.customer_name),
        createdAt: rv.created_at,
      })),
    };
  }

  async listFavorites(userId: string) {
    const rows = await this.db.query<RowDataPacket[]>(
      `SELECT uf.location_id, uf.created_at AS favorited_at,
              ml.name AS location_name, ml.neighborhood, ml.city, ml.address_line1,
              CAST(ml.avg_rating AS DOUBLE) AS avg_rating, ml.review_count,
              m.id AS merchant_id, m.business_name, m.business_type,
              (SELECT COUNT(*)
               FROM food_listings fl
               WHERE fl.location_id = ml.id
                 AND fl.status = 'ACTIVE'
                 AND fl.archived_at IS NULL
                 AND fl.available_qty > 0
                 AND fl.pickup_end > NOW(3)) AS active_listing_count,
              (SELECT MIN(fl.discounted_price_paise)
               FROM food_listings fl
               WHERE fl.location_id = ml.id
                 AND fl.status = 'ACTIVE'
                 AND fl.archived_at IS NULL
                 AND fl.available_qty > 0
                 AND fl.pickup_end > NOW(3)) AS min_price_paise
       FROM user_favorites uf
       JOIN merchant_locations ml ON ml.id = uf.location_id
       JOIN merchants m ON m.id = ml.merchant_id
       WHERE uf.user_id = ?
       ORDER BY uf.created_at DESC`,
      [userId],
    );

    return rows.map((r) => ({
      locationId: String(r.location_id),
      merchantId: String(r.merchant_id),
      businessName: String(r.business_name),
      businessType: String(r.business_type),
      locationName: String(r.location_name),
      neighborhood: String(r.neighborhood),
      city: String(r.city),
      addressLine1: String(r.address_line1),
      avgRating: Number(r.avg_rating ?? 0),
      reviewCount: Number(r.review_count ?? 0),
      activeListingCount: Number(r.active_listing_count ?? 0),
      minPricePaise: r.min_price_paise !== null ? Number(r.min_price_paise) : null,
      favoritedAt: r.favorited_at,
    }));
  }

  async addFavorite(userId: string, locationId: string) {
    const locRows = await this.db.query<RowDataPacket[]>(
      'SELECT id FROM merchant_locations WHERE id = ? AND is_active = 1 LIMIT 1',
      [locationId],
    );
    if (!locRows[0]) {
      throw Errors.notFound('LOCATION_NOT_FOUND', 'Store counter location not found');
    }

    await insertOnce('user_favorites', 'uq_user_favorite_loc', rowId => this.db.execute(
      `INSERT INTO user_favorites (id, user_id, location_id)
       VALUES (?, ?, ?)`,
      [rowId, userId, locationId],
    ));

    return { locationId, favorited: true };
  }

  async removeFavorite(userId: string, locationId: string) {
    await this.db.execute(
      'DELETE FROM user_favorites WHERE user_id = ? AND location_id = ?',
      [userId, locationId],
    );
    return { locationId, favorited: false };
  }
}
