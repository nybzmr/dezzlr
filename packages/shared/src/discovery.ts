import type { DietaryType, SupportedLocale } from './constants';
import { formatInr, type ReservationFeeConfig } from './money';

export function includedFees(locale: SupportedLocale, fee: number, tax: number): string {
  if (locale === 'hi') {
    return `प्लेटफ़ॉर्म शुल्क ${formatInr(fee)}${tax ? ` और कर ${formatInr(tax)}` : ''} शामिल`;
  }
  return `Includes platform fee ${formatInr(fee)}${tax ? ` and tax ${formatInr(tax)}` : ''}`;
}

export interface DiscoveryStoreSummary {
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
  activeListingCount: number;
  matchingItems?: { id: string; title: string; totalPaise: number }[];
  totalAvailableUnits: number;
  startingFromTotalPaise: number;
  startingPlatformFeePaise: number;
  startingPlatformFeeTaxPaise: number;
  maxDiscountPercent: number;
  nextPickupStart: string;
  nextPickupEnd: string;
  categories: string[];
  dietaryTypes: string[];
}

export interface StorefrontProductItem {
  id: string;
  merchantId: string;
  productId: string | null;
  locationId: string;
  title: string;
  description: string;
  category: string;
  listingType: string;
  dietaryType: DietaryType;
  portionLabel: string | null;
  imageUrl: string;
  originalPricePaise: number;
  discountedPricePaise: number;
  discountPercent: number;
  estimatedTotalPayablePaise: number;
  estimatedPlatformFeePaise: number;
  estimatedPlatformFeeTaxPaise: number;
  availableQty: number;
  soldTonightCount: number;
  maxPerOrder: number;
  pickupStart: string;
  pickupEnd: string;
  allergens: string[];
  dietaryTags: string[];
}

export function matchesItem(item: StorefrontProductItem, search: string) {
  const term = search.trim().toLowerCase();
  return !term || [item.title, item.description, item.category, item.listingType]
    .some(value => value?.replaceAll('_', ' ').toLowerCase().includes(term));
}

export interface StorefrontDetailResponse {
  store: {
    merchantId: string;
    businessName: string;
    businessType: string;
    publicDescription: string | null;
    logoUrl: string | null;
    coverImageUrl: string;
    openingHoursText: string | null;
    publicContactPhone: string | null;
    fssaiLicenseNo: string;
    fssaiValidUntil: string | null;
    verifiedAt: string | null;
  };
  location: {
    id: string;
    name: string;
    addressLine1: string;
    neighborhood: string;
    city: string;
    postalCode: string;
    lat: number;
    lng: number;
    distanceMeters: number;
    pickupInstructions: string;
    pickupSlots: string[];
    avgRating: number;
    reviewCount: number;
  };
  otherLocations: Array<{
    id: string;
    name: string;
    neighborhood: string;
    city: string;
    distanceMeters: number;
  }>;
  listings: StorefrontProductItem[];
  reviews: Array<{
    id: string;
    rating: number;
    comment: string;
    customerName: string;
    createdAt: string;
  }>;
}

export interface ProductDetailPayload {
  id: string;
  merchantId: string;
  locationId: string;
  title: string;
  description: string;
  category: string;
  listingType: string;
  dietaryType: DietaryType;
  portionLabel: string | null;
  imageUrl: string;
  originalPricePaise: number;
  discountedPricePaise: number;
  discountPercent: number;
  estimatedTotalPayablePaise: number;
  feeRule: ReservationFeeConfig;
  availableQty: number;
  soldTonightCount: number;
  maxPerOrder: number;
  pickupStart: string;
  pickupEnd: string;
  preparedAt: string;
  bestBefore: string;
  allergens: string[];
  dietaryTags: string[];
  storageInstructions: string;
  collectionInstructions: string;
  batchCode: string | null;
  status: string;
  merchant: {
    businessName: string;
    businessType: string;
    fssaiLicenseNo: string;
    contactPhone: string | null;
  };
  location: {
    id: string;
    name: string;
    addressLine1: string;
    neighborhood: string;
    city: string;
    lat: number;
    lng: number;
    pickupInstructions: string;
    avgRating: number;
    reviewCount: number;
    distanceMeters: number;
  };
  reviews: Array<{
    id: string;
    rating: number;
    comment: string;
    customerName: string;
    createdAt: string;
  }>;
}
