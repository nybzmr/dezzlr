import { z } from 'zod';
import {
  ALLERGENS,
  BUSINESS_TYPES,
  DIETARY_TAGS,
  DOCUMENT_TYPES,
  LISTING_CATEGORIES,
  LISTING_TYPES,
  TICKET_CATEGORIES,
} from './constants';

export const registerCustomerSchema = z.object({
  email: z.string().email().max(190),
  password: z.string().min(8).max(128),
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(8).max(20).optional(),
});

export const registerMerchantSchema = z.object({
  email: z.string().email().max(190),
  password: z.string().min(8).max(128),
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(8).max(20),
  businessName: z.string().trim().min(2).max(160),
  legalName: z.string().trim().min(2).max(180).optional(),
  businessType: z.enum(BUSINESS_TYPES),
  fssaiLicenseNo: z.string().trim().min(6).max(40),
  gstNo: z.string().trim().max(30).optional(),
  location: z.object({
    name: z.string().trim().min(2).max(120),
    addressLine1: z.string().trim().min(4).max(240),
    neighborhood: z.string().trim().min(2).max(100),
    city: z.string().trim().min(2).max(80),
    postalCode: z.string().trim().min(4).max(16),
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
    phone: z.string().trim().min(8).max(20).optional(),
    pickupInstructions: z.string().trim().min(5).max(300),
  }),
});

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export const submitDocumentSchema = z.object({
  docType: z.enum(DOCUMENT_TYPES),
  documentNumber: z.string().trim().min(3).max(80),
  fileName: z.string().trim().min(3).max(180),
  fileUrl: z.string().trim().min(5).max(500),
});

export const createLocationSchema = z.object({
  name: z.string().trim().min(2).max(120),
  addressLine1: z.string().trim().min(4).max(240),
  neighborhood: z.string().trim().min(2).max(100),
  city: z.string().trim().min(2).max(80),
  postalCode: z.string().trim().min(4).max(16),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  phone: z.string().trim().min(8).max(20).optional(),
  pickupInstructions: z.string().trim().min(5).max(300),
});

export const createListingSchema = z
  .object({
    locationId: z.string().uuid(),
    title: z.string().trim().min(3).max(140),
    description: z.string().trim().min(10).max(1000),
    category: z.enum(LISTING_CATEGORIES),
    listingType: z.enum(LISTING_TYPES).default('ITEM'),
    imageUrl: z
      .string()
      .trim()
      .min(5)
      .max(500)
      .refine((v) => v.startsWith('/assets/') || /^https?:\/\//.test(v), {
        message: 'imageUrl must be an http(s) URL or /assets/ path',
      }),
    originalPricePaise: z.number().int().positive().max(100_000_00),
    discountedPricePaise: z.number().int().positive().max(100_000_00),
    totalQty: z.number().int().min(1).max(1000),
    maxPerOrder: z.number().int().min(1).max(20).default(5),
    pickupStart: z.string().datetime(),
    pickupEnd: z.string().datetime(),
    preparedAt: z.string().datetime(),
    bestBefore: z.string().datetime(),
    allergens: z.array(z.enum(ALLERGENS)).min(1),
    dietaryTags: z.array(z.enum(DIETARY_TAGS)).min(1),
    storageInstructions: z.string().trim().min(5).max(300),
    collectionInstructions: z.string().trim().min(5).max(300),
    publishImmediately: z.boolean().default(true),
  })
  .superRefine((val, ctx) => {
    if (val.discountedPricePaise >= val.originalPricePaise) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['discountedPricePaise'],
        message: 'Discounted price must be strictly lower than original price',
      });
    }
    const pStart = Date.parse(val.pickupStart);
    const pEnd = Date.parse(val.pickupEnd);
    const bestBefore = Date.parse(val.bestBefore);
    if (pEnd <= pStart) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['pickupEnd'],
        message: 'pickupEnd must be after pickupStart',
      });
    }
    if (bestBefore < pEnd) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['bestBefore'],
        message: 'bestBefore cannot be earlier than pickupEnd',
      });
    }
    if (val.allergens.includes('NONE') && val.allergens.length > 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['allergens'],
        message: 'NONE cannot be combined with specific allergens',
      });
    }
  });

export const createReservationSchema = z.object({
  locationId: z.string().uuid(),
  items: z
    .array(
      z.object({
        listingId: z.string().uuid(),
        quantity: z.number().int().min(1).max(20),
      }),
    )
    .min(1)
    .max(20),
});

export const initiatePaymentSchema = z.object({
  idempotencyKey: z.string().trim().min(8).max(100).optional(),
});

export const verifyCheckoutPaymentSchema = z.object({
  gatewayOrderId: z.string().min(4),
  gatewayPaymentId: z.string().min(4),
  signature: z.string().min(16),
});

export const verifyQrScanSchema = z.object({
  qrToken: z.string().min(10).optional(),
  pickupCode: z.string().trim().min(6).max(12).optional(),
}).refine((v) => Boolean(v.qrToken || v.pickupCode), {
  message: 'Either qrToken or pickupCode is required',
});

export const createReviewSchema = z.object({
  orderId: z.string().uuid(),
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().min(3).max(600),
});

export const createSupportTicketSchema = z.object({
  orderId: z.string().uuid().optional(),
  category: z.enum(TICKET_CATEGORIES),
  subject: z.string().trim().min(4).max(160),
  description: z.string().trim().min(10).max(2000),
});

export type RegisterCustomerInput = z.infer<typeof registerCustomerSchema>;
export type RegisterMerchantInput = z.infer<typeof registerMerchantSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type CreateListingInput = z.infer<typeof createListingSchema>;
export type CreateReservationInput = z.infer<typeof createReservationSchema>;
export type VerifyQrScanInput = z.infer<typeof verifyQrScanSchema>;
