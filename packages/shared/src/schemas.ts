import { z } from 'zod';
import {
  Allergen,
  ALLERGENS,
  BUSINESS_TYPES,
  DIETARY_TAGS,
  DIETARY_TYPES,
  DietaryTag,
  DietaryType,
  DISPUTE_KINDS,
  DISPUTE_RESOLUTIONS,
  DOCUMENT_TYPES,
  INCIDENT_SEVERITIES,
  INCIDENT_STATUSES,
  LISTING_CATEGORIES,
  LISTING_TYPES,
  NO_SHOW_DEFAULT_OUTCOMES,
  OFFLINE_PAYMENT_METHODS,
  PASSWORD_RECOVERY_CHANNELS,
  SUPPORTED_LOCALES,
  TAX_MODES,
  TICKET_CATEGORIES,
  USER_DIET_PREFERENCES,
} from './constants';
import { normalizeIndianPhone } from './phone';

export const indianPhoneSchema = z
  .string()
  .trim()
  .min(10)
  .max(24)
  .transform((val, ctx) => {
    try {
      return normalizeIndianPhone(val);
    } catch (err) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          err instanceof Error
            ? err.message
            : 'Invalid Indian mobile phone number',
      });
      return z.NEVER;
    }
  });

export const registerCustomerSchema = z.object({
  email: z.string().email().max(190),
  password: z.string().min(8).max(128),
  fullName: z.string().trim().min(2).max(120),
  phone: indianPhoneSchema.optional(),
  preferredLocale: z.enum(SUPPORTED_LOCALES).default('en'),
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
  fssaiValidUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  gstNo: z.string().trim().max(30).optional(),
  contactPhone: z.string().trim().min(8).max(20).optional(),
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

export const googleSignInSchema = z.object({
  idToken: z.string().trim().min(8).max(4096),
});
export type GoogleSignInInput = z.infer<typeof googleSignInSchema>;

export const requestPhoneOtpSchema = z.object({
  phone: indianPhoneSchema,
});

export const verifyPhoneOtpSchema = z.object({
  phone: indianPhoneSchema,
  otp: z.string().trim().regex(/^\d{6}$/, 'OTP must be 6 digits'),
});

export const requestEmailOtpSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(190).optional(),
});

export const verifyEmailOtpSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(190).optional(),
  otp: z.string().trim().regex(/^\d{6}$/, 'OTP must be 6 digits'),
});

function validateRecoveryTarget(
  channel: (typeof PASSWORD_RECOVERY_CHANNELS)[number],
  identifier: string,
  ctx: z.RefinementCtx,
): void {
  if (channel === 'EMAIL') {
    if (!z.string().email().max(190).safeParse(identifier.toLowerCase()).success) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['identifier'],
        message: 'Enter a valid email address',
      });
    }
    return;
  }
  try {
    normalizeIndianPhone(identifier);
  } catch (err) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['identifier'],
      message: err instanceof Error ? err.message : 'Invalid Indian mobile phone number',
    });
  }
}

export const requestPasswordOtpSchema = z
  .object({
    channel: z.enum(PASSWORD_RECOVERY_CHANNELS),
    identifier: z.string().trim().min(3).max(190),
  })
  .superRefine((val, ctx) => {
    validateRecoveryTarget(val.channel, val.identifier, ctx);
  });

export const verifyPasswordOtpSchema = z
  .object({
    channel: z.enum(PASSWORD_RECOVERY_CHANNELS),
    identifier: z.string().trim().min(3).max(190),
    otp: z.string().trim().regex(/^\d{6}$/, 'OTP must be 6 digits'),
  })
  .superRefine((val, ctx) => {
    validateRecoveryTarget(val.channel, val.identifier, ctx);
  });

export const googlePasswordRecoverySchema = z.object({
  idToken: z.string().trim().min(8).max(4096),
});

export const resetPasswordSchema = z.object({
  resetToken: z.string().trim().min(16).max(256),
  newPassword: z.string().min(8).max(128),
});

export const requestChangePasswordOtpSchema = z.object({
  channel: z.enum(PASSWORD_RECOVERY_CHANNELS),
});

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1).max(128).optional(),
    googleIdToken: z.string().trim().min(8).max(4096).optional(),
    otpChannel: z.enum(PASSWORD_RECOVERY_CHANNELS).optional(),
    otp: z.string().trim().regex(/^\d{6}$/, 'OTP must be 6 digits').optional(),
    newPassword: z.string().min(8).max(128),
  })
  .superRefine((val, ctx) => {
    if (val.otpChannel && !val.otp) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['otp'],
        message: 'Enter the 6-digit OTP',
      });
    }
    if (val.otp && !val.otpChannel) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['otpChannel'],
        message: 'Specify otpChannel when verifying with OTP',
      });
    }
  });

export const registerPushTokenSchema = z.object({
  expoPushToken: z.string().trim().min(10).max(255),
  platform: z.enum(['ios', 'android', 'web']),
  deviceName: z.string().trim().max(120).optional(),
});

export const submitDocumentMetadataSchema = z.object({
  docType: z.enum(DOCUMENT_TYPES),
  documentNumber: z.string().trim().min(3).max(80),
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

export function resolveListingDietary(input: {
  dietaryType?: DietaryType;
  allergens: Allergen[];
  dietaryTags: DietaryTag[];
}): {
  dietaryType: DietaryType;
  allergens: Allergen[];
  dietaryTags: DietaryTag[];
} {
  const dietaryType: DietaryType =
    input.dietaryType ??
    (input.dietaryTags.includes('NON_VEG')
      ? 'NON_VEG'
      : input.dietaryTags.includes('EGG') || input.allergens.includes('EGGS')
        ? 'EGG'
        : 'VEG');

  let allergens = [...new Set(input.allergens)];
  let dietaryTags = [...new Set(input.dietaryTags)];

  if (dietaryType === 'EGG') {
    allergens = allergens.filter((a) => a !== 'NONE');
    if (!allergens.includes('EGGS')) allergens.push('EGGS');
    dietaryTags = dietaryTags.filter((t) => t !== 'VEG' && t !== 'VEGAN' && t !== 'JAIN');
    if (!dietaryTags.includes('EGG')) dietaryTags.unshift('EGG');
  } else if (dietaryType === 'NON_VEG') {
    dietaryTags = dietaryTags.filter(
      (t) => t !== 'VEG' && t !== 'VEGAN' && t !== 'JAIN' && t !== 'EGG',
    );
    if (!dietaryTags.includes('NON_VEG')) dietaryTags.unshift('NON_VEG');
  } else {
    dietaryTags = dietaryTags.filter((t) => t !== 'EGG' && t !== 'NON_VEG');
    if (
      !dietaryTags.includes('VEG') &&
      !dietaryTags.includes('VEGAN') &&
      !dietaryTags.includes('JAIN')
    ) {
      dietaryTags.unshift('VEG');
    }
  }

  return { dietaryType, allergens, dietaryTags };
}

export const updateProfileSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  email: z.string().email().max(190).optional(),
  preferredLocale: z.enum(SUPPORTED_LOCALES).optional(),
  dietPreference: z.enum(USER_DIET_PREFERENCES).optional(),
  preferredCity: z.string().trim().min(2).max(80).nullable().optional(),
  preferredLocalityId: z.string().trim().min(2).max(64).nullable().optional(),
  notificationsEnabled: z.boolean().optional(),
});

export const redeemReferralSchema = z.object({
  code: z
    .string()
    .trim()
    .min(4)
    .max(24)
    .transform((s) => s.toUpperCase()),
});

export const createListingSchema = z
  .object({
    locationId: z.string().uuid(),
    title: z.string().trim().min(3).max(140),
    description: z.string().trim().min(10).max(1000),
    category: z.enum(LISTING_CATEGORIES),
    listingType: z.enum(LISTING_TYPES).default('ITEM'),
    dietaryType: z.enum(DIETARY_TYPES).optional(),
    portionLabel: z.string().trim().min(2).max(100).optional(),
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
    batchCode: z.string().trim().max(80).optional(),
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
    if (val.dietaryType === 'VEG') {
      if (val.allergens.includes('EGGS')) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['dietaryType'],
          message:
            'Pure Veg (Eggless) items cannot include EGGS allergen; select EGG (Contains Egg) instead',
        });
      }
      if (val.dietaryTags.includes('NON_VEG') || val.dietaryTags.includes('EGG')) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['dietaryType'],
          message: 'Pure Veg (Eggless) items cannot carry EGG or NON_VEG dietary tags',
        });
      }
    }
    if (val.dietaryType === 'EGG') {
      if (
        val.dietaryTags.includes('VEGAN') ||
        val.dietaryTags.includes('JAIN') ||
        val.dietaryTags.includes('NON_VEG')
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['dietaryType'],
          message: 'Contains Egg items cannot carry VEGAN, JAIN, or NON_VEG tags',
        });
      }
    }
    if (val.dietaryType === 'NON_VEG') {
      if (
        val.dietaryTags.includes('VEG') ||
        val.dietaryTags.includes('VEGAN') ||
        val.dietaryTags.includes('JAIN') ||
        val.dietaryTags.includes('EGG')
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['dietaryType'],
          message: 'Non-Veg items cannot carry VEG, EGG, VEGAN, or JAIN tags',
        });
      }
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
  pickupSlotStart: z.string().datetime().optional(),
  pickupSlotEnd: z.string().datetime().optional(),
});

export const initiatePaymentSchema = z.object({
  idempotencyKey: z.string().trim().min(8).max(100).optional(),
});

export const verifyCheckoutPaymentSchema = z.object({
  gatewayOrderId: z.string().min(4),
  gatewayPaymentId: z.string().min(4),
  signature: z.string().min(16),
});

export const inspectQrSchema = z
  .object({
    qrToken: z.string().min(10).optional(),
    pickupCode: z.string().trim().min(6).max(12).optional(),
  })
  .refine((v) => Boolean(v.qrToken || v.pickupCode), {
    message: 'Either qrToken or pickupCode is required',
  });

export const confirmQrCollectionSchema = z
  .object({
    qrToken: z.string().min(10).optional(),
    pickupCode: z.string().trim().min(6).max(12).optional(),
    foodHandedOverConfirmed: z.literal(true),
  })
  .refine((v) => Boolean(v.qrToken || v.pickupCode), {
    message: 'Either qrToken or pickupCode is required',
  });

export const merchantCancelOrderSchema = z.object({
  reason: z.string().trim().min(4).max(300),
  unsafeFood: z.boolean().default(false),
});

export const sellerNoShowDecisionSchema = z.object({
  outcome: z.enum(['RESOLD', 'UNSOLD']),
  note: z.string().trim().max(300).optional(),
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

export const updatePlatformSettingsSchema = z
  .object({
    feePercentBps: z.number().int().min(0).max(5000).optional(),
    feeMinPaise: z.number().int().min(0).max(50000).optional(),
    feeMaxPaise: z.number().int().min(0).max(50000).optional(),
    taxMode: z.enum(TAX_MODES).optional(),
    taxRateBps: z.number().int().min(0).max(2800).optional(),
    cancellationRefundCutoffMinutes: z.number().int().min(0).max(1440).optional(),
    refundFeeOnEarlyCancel: z.boolean().optional(),
    sellerDecisionHours: z.number().int().min(1).max(168).optional(),
    noShowDefaultOutcome: z.enum(NO_SHOW_DEFAULT_OUTCOMES).optional(),
    payoutHoldHours: z.number().int().min(0).max(720).optional(),
    maxOpenHoldsPerUser: z.number().int().min(1).max(20).optional(),
    cancellationPolicyText: z.string().trim().min(10).max(600).optional(),
    noShowPolicyText: z.string().trim().min(10).max(600).optional(),
    grievanceOfficerName: z.string().trim().min(2).max(120).optional(),
    grievanceOfficerEmail: z.string().email().max(190).optional(),
    grievanceOfficerPhone: z.string().trim().min(6).max(30).optional(),
    defaultCity: z.string().trim().min(2).max(80).optional(),
    defaultState: z.string().trim().min(2).max(80).optional(),
    defaultLat: z.number().min(-90).max(90).optional(),
    defaultLng: z.number().min(-180).max(180).optional(),
    defaultRadiusKm: z.number().int().min(1).max(50).optional(),
  })
  .superRefine((v, ctx) => {
    if (
      v.feeMinPaise !== undefined &&
      v.feeMaxPaise !== undefined &&
      v.feeMaxPaise < v.feeMinPaise
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['feeMaxPaise'],
        message: 'feeMaxPaise must be >= feeMinPaise',
      });
    }
  });

export const createIncidentSchema = z.object({
  orderId: z.string().uuid().optional(),
  listingId: z.string().uuid().optional(),
  merchantId: z.string().uuid(),
  severity: z.enum(INCIDENT_SEVERITIES).default('HIGH'),
  summary: z.string().trim().min(10).max(1000),
});

export const resolveIncidentSchema = z.object({
  status: z.enum(INCIDENT_STATUSES),
  actionTaken: z.string().trim().min(5).max(600),
  blockListing: z.boolean().default(false),
});

export const upsertPayoutAccountSchema = z
  .object({
    accountHolderName: z.string().trim().min(2).max(160),
    upiVpa: z
      .string()
      .trim()
      .regex(/^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9.-]{2,64}$/, 'Invalid UPI VPA format')
      .optional(),
    bankAccountNumber: z
      .string()
      .trim()
      .regex(/^\d{6,24}$/, 'Bank account number must be 6 to 24 digits')
      .optional(),
    bankIfsc: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'Invalid 11-character IFSC code')
      .optional(),
  })
  .superRefine((v, ctx) => {
    const hasUpi = Boolean(v.upiVpa);
    const hasBankNumber = Boolean(v.bankAccountNumber);
    const hasBankIfsc = Boolean(v.bankIfsc);
    const hasAnyBank = hasBankNumber || hasBankIfsc;

    if (hasUpi && hasAnyBank) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['upiVpa'],
        message: 'Specify either UPI VPA or bank account + IFSC, not both',
      });
      return;
    }
    if (!hasUpi && !hasAnyBank) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['upiVpa'],
        message: 'Provide either upiVpa or bankAccountNumber with bankIfsc',
      });
      return;
    }
    if (hasAnyBank && !(hasBankNumber && hasBankIfsc)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: hasBankNumber ? ['bankIfsc'] : ['bankAccountNumber'],
        message: 'Both bankAccountNumber and bankIfsc are required for bank payouts',
      });
    }
  });

export const verifyPayoutAccountSchema = z.object({
  notes: z.string().trim().max(300).optional(),
});

export const createPayoutBatchSchema = z.object({
  notes: z.string().trim().max(500).optional(),
});

export const markPayoutBatchPaidSchema = z.object({
  items: z
    .array(
      z.object({
        itemId: z.string().uuid(),
        utr: z.string().trim().min(3).max(60),
      }),
    )
    .min(1),
});

export const createOrderDisputeSchema = z.object({
  kind: z.enum(DISPUTE_KINDS),
  description: z.string().trim().min(3).max(600),
});

export const resolveOrderDisputeSchema = z.object({
  resolution: z.enum(DISPUTE_RESOLUTIONS),
  note: z.string().trim().min(1).max(600),
});

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
export type RedeemReferralInput = z.infer<typeof redeemReferralSchema>;
export type RegisterCustomerInput = z.infer<typeof registerCustomerSchema>;
export type RegisterMerchantInput = z.infer<typeof registerMerchantSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type CreateListingInput = z.infer<typeof createListingSchema>;
export type CreateReservationInput = z.infer<typeof createReservationSchema>;
export type InspectQrInput = z.infer<typeof inspectQrSchema>;
export type ConfirmQrCollectionInput = z.infer<typeof confirmQrCollectionSchema>;
export type SellerNoShowDecisionInput = z.infer<typeof sellerNoShowDecisionSchema>;
export type UpsertPayoutAccountInput = z.infer<typeof upsertPayoutAccountSchema>;
export type CreatePayoutBatchInput = z.infer<typeof createPayoutBatchSchema>;
export type MarkPayoutBatchPaidInput = z.infer<typeof markPayoutBatchPaidSchema>;
export type CreateOrderDisputeInput = z.infer<typeof createOrderDisputeSchema>;
export type ResolveOrderDisputeInput = z.infer<typeof resolveOrderDisputeSchema>;
export type RequestPasswordOtpInput = z.infer<typeof requestPasswordOtpSchema>;
export type VerifyPasswordOtpInput = z.infer<typeof verifyPasswordOtpSchema>;
export type RequestEmailOtpInput = z.infer<typeof requestEmailOtpSchema>;
export type VerifyEmailOtpInput = z.infer<typeof verifyEmailOtpSchema>;
export type RequestChangePasswordOtpInput = z.infer<typeof requestChangePasswordOtpSchema>;
export type GooglePasswordRecoveryInput = z.infer<typeof googlePasswordRecoverySchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
