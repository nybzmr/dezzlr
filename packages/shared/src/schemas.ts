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

export const requestEmailChangeOtpSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(190),
  currentPassword: z.string().min(1).max(128).optional(),
});

export const confirmEmailChangeSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(190),
  otp: z.string().trim().regex(/^\d{6}$/, 'OTP must be 6 digits'),
});

export const requestPhoneChangeOtpSchema = z.object({
  phone: indianPhoneSchema,
  currentPassword: z.string().min(1).max(128).optional(),
});

export const confirmPhoneChangeSchema = z.object({
  phone: indianPhoneSchema,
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

export const FIXED_PICKUP_SLOT_MINUTES = 60;
export const FIXED_PICKUP_SLOT_MS = FIXED_PICKUP_SLOT_MINUTES * 60 * 1000;
export const PICKUP_SLOT_INTERVAL_MINUTES = 15;
export const PICKUP_SLOT_INTERVAL_MS = PICKUP_SLOT_INTERVAL_MINUTES * 60 * 1000;
export const MIN_PICKUP_SLOT_MINUTES = 15;
export const MAX_PICKUP_SLOT_MINUTES = 12 * 60;

export const imageUrlSchema = z
  .string()
  .trim()
  .min(5)
  .max(500)
  .refine(
    (v) =>
      v.startsWith('/assets/') ||
      v.startsWith('/api/v1/media/') ||
      /^https?:\/\//.test(v),
    {
      message: 'imageUrl must be an http(s) URL, /assets/ path, or /api/v1/media/ path',
    },
  );

export const slotStartTimeSchema = z
  .string()
  .trim()
  .regex(
    /^([01]\d|2[0-3]):(00|15|30|45)$/,
    'Pickup time must be in 15-minute intervals (HH:00, HH:15, HH:30, or HH:45 IST)',
  );

export const QUARTER_HOUR_TIMES: readonly string[] = Array.from({ length: 96 }, (_, idx) => {
  const totalMins = idx * PICKUP_SLOT_INTERVAL_MINUTES;
  const hh = String(Math.floor(totalMins / 60)).padStart(2, '0');
  const mm = String(totalMins % 60).padStart(2, '0');
  return `${hh}:${mm}`;
});

export const DEFAULT_STORE_PICKUP_SLOTS = [
  '17:00',
  '18:00',
  '19:00',
  '20:00',
  '20:45',
  '21:00',
] as const;

const IST_OFFSET_MS = 330 * 60 * 1000;

export function getIstDateKey(offsetDays = 0, nowMs = Date.now()): string {
  const istDate = new Date(nowMs + IST_OFFSET_MS + offsetDays * 86_400_000);
  const y = istDate.getUTCFullYear();
  const m = String(istDate.getUTCMonth() + 1).padStart(2, '0');
  const d = String(istDate.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export interface GeneratedIstPickupSlot {
  startTime: string;
  pickupStart: string;
  pickupEnd: string;
  label: string;
  isFuture: boolean;
}

export interface IstQuarterHourOption {
  value: string;
  label: string;
  minutesFromMidnight: number;
  iso: string;
  isFuture: boolean;
}

export interface IstEndTimeOption {
  durationMinutes: number;
  endTimeLabel: string;
  durationLabel: string;
  label: string;
  pickupStart: string;
  pickupEnd: string;
  rangeLabel: string;
  isNextDay: boolean;
}

function parseIstDateBaseUtcMs(istDateStr: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(istDateStr.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.toISOString().slice(0, 10) !== match[0]) return null;
  return date.getTime() - IST_OFFSET_MS;
}

function format12hClockFromMinutes(totalMinutes: number): string {
  const normalized = ((totalMinutes % 1440) + 1440) % 1440;
  const h24 = Math.floor(normalized / 60);
  const mins = normalized % 60;
  const suffix = h24 >= 12 ? 'pm' : 'am';
  const h12 = h24 % 12 || 12;
  return `${h12}:${String(mins).padStart(2, '0')} ${suffix}`;
}

export function formatIstClockLabel(hhMm: string): string {
  const [hh, mm] = hhMm.split(':').map(Number);
  if (hh === undefined || mm === undefined || !Number.isFinite(hh) || !Number.isFinite(mm)) {
    return hhMm;
  }
  return `${format12hClockFromMinutes(hh * 60 + mm)} IST`;
}

export function formatSlotDurationLabel(minutes: number): string {
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hrs === 0) return `${mins} min`;
  const hrWord = hrs === 1 ? '1 hr' : `${hrs} hrs`;
  return mins === 0 ? hrWord : `${hrWord} ${mins} min`;
}

export function formatSlotTimeRangeLabel(startTime: string): string {
  const [hh, mm] = startTime.split(':').map(Number);
  if (hh === undefined || mm === undefined || !Number.isFinite(hh) || !Number.isFinite(mm)) {
    return startTime;
  }
  const startMins = hh * 60 + mm;
  const endMins = startMins + FIXED_PICKUP_SLOT_MINUTES;
  return `${format12hClockFromMinutes(startMins)} – ${format12hClockFromMinutes(endMins)} IST`;
}

export function buildIstQuarterHourOptions(
  istDateStr: string,
  nowMs = Date.now(),
): IstQuarterHourOption[] {
  const baseUtcMidnight = parseIstDateBaseUtcMs(istDateStr);
  if (baseUtcMidnight === null) return [];

  return QUARTER_HOUR_TIMES.map((timeHm, idx) => {
    const minutesFromMidnight = idx * PICKUP_SLOT_INTERVAL_MINUTES;
    const utcMs = baseUtcMidnight + minutesFromMidnight * 60_000;
    return {
      value: timeHm,
      label: formatIstClockLabel(timeHm),
      minutesFromMidnight,
      iso: new Date(utcMs).toISOString(),
      isFuture: utcMs > nowMs,
    };
  });
}

export function buildIstEndTimeOptions(
  istDateStr: string,
  startHhMm: string,
): IstEndTimeOption[] {
  const baseUtcMidnight = parseIstDateBaseUtcMs(istDateStr);
  if (baseUtcMidnight === null) return [];
  if (!slotStartTimeSchema.safeParse(startHhMm).success) return [];

  const [hh, mm] = startHhMm.split(':').map(Number);
  const startMins = hh! * 60 + mm!;
  const startMs = baseUtcMidnight + startMins * 60_000;
  const pickupStart = new Date(startMs).toISOString();
  const startClock = format12hClockFromMinutes(startMins);

  const options: IstEndTimeOption[] = [];
  for (
    let durationMinutes = MIN_PICKUP_SLOT_MINUTES;
    durationMinutes <= MAX_PICKUP_SLOT_MINUTES;
    durationMinutes += PICKUP_SLOT_INTERVAL_MINUTES
  ) {
    const endMins = startMins + durationMinutes;
    const isNextDay = endMins >= 1440;
    const endClock = format12hClockFromMinutes(endMins);
    const endTimeLabel = `${endClock}${isNextDay ? ' (+1 day)' : ''} IST`;
    const durationLabel = formatSlotDurationLabel(durationMinutes);
    const pickupEnd = new Date(startMs + durationMinutes * 60_000).toISOString();
    options.push({
      durationMinutes,
      endTimeLabel,
      durationLabel,
      label: `${endTimeLabel} (${durationLabel})`,
      pickupStart,
      pickupEnd,
      rangeLabel: `${startClock} – ${endClock}${isNextDay ? ' (+1 day)' : ''} IST`,
      isNextDay,
    });
  }
  return options;
}

export function extractIstSlotSelectionFromIso(
  pickupStartIso: string,
  pickupEndIso: string,
): {
  dateKey: string;
  startTime: string;
  durationMinutes: number;
} | null {
  const startMs = Date.parse(pickupStartIso);
  const endMs = Date.parse(pickupEndIso);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return null;
  }
  const snappedStartMs =
    Math.round(startMs / PICKUP_SLOT_INTERVAL_MS) * PICKUP_SLOT_INTERVAL_MS;
  const istStart = new Date(snappedStartMs + IST_OFFSET_MS);
  const y = istStart.getUTCFullYear();
  const m = String(istStart.getUTCMonth() + 1).padStart(2, '0');
  const d = String(istStart.getUTCDate()).padStart(2, '0');
  const hh = String(istStart.getUTCHours()).padStart(2, '0');
  const mm = String(istStart.getUTCMinutes()).padStart(2, '0');

  const rawDurationMins = Math.round((endMs - startMs) / 60_000);
  const snappedDuration = Math.max(
    MIN_PICKUP_SLOT_MINUTES,
    Math.min(
      MAX_PICKUP_SLOT_MINUTES,
      Math.round(rawDurationMins / PICKUP_SLOT_INTERVAL_MINUTES) *
        PICKUP_SLOT_INTERVAL_MINUTES,
    ),
  );

  return {
    dateKey: `${y}-${m}-${d}`,
    startTime: `${hh}:${mm}`,
    durationMinutes: snappedDuration,
  };
}

export function buildIstPickupSlotsForDate(
  istDateStr: string,
  startTimes: readonly string[] = DEFAULT_STORE_PICKUP_SLOTS,
  nowMs = Date.now(),
): GeneratedIstPickupSlot[] {
  const baseUtcMidnight = parseIstDateBaseUtcMs(istDateStr);
  if (baseUtcMidnight === null) return [];

  const uniqueTimes = [...new Set(startTimes)]
    .filter((t) => slotStartTimeSchema.safeParse(t).success)
    .sort();

  return uniqueTimes.map((startTime) => {
    const [hh, mm] = startTime.split(':').map(Number);
    const startMs = baseUtcMidnight + (hh! * 60 + mm!) * 60_000;
    const endMs = startMs + FIXED_PICKUP_SLOT_MS;
    return {
      startTime,
      pickupStart: new Date(startMs).toISOString(),
      pickupEnd: new Date(endMs).toISOString(),
      label: formatSlotTimeRangeLabel(startTime),
      isFuture: startMs > nowMs,
    };
  });
}

export interface SlotValidationIssue {
  path: 'pickupStart' | 'pickupEnd';
  message: string;
}

export function validatePickupSlot(
  pickupStart: Date | string | number,
  pickupEnd: Date | string | number,
  options?: { nowMs?: number; requireFuture?: boolean },
): SlotValidationIssue[] {
  const startMs =
    pickupStart instanceof Date
      ? pickupStart.getTime()
      : typeof pickupStart === 'number'
        ? pickupStart
        : Date.parse(pickupStart);
  const endMs =
    pickupEnd instanceof Date
      ? pickupEnd.getTime()
      : typeof pickupEnd === 'number'
        ? pickupEnd
        : Date.parse(pickupEnd);
  const issues: SlotValidationIssue[] = [];

  if (!Number.isFinite(startMs)) {
    issues.push({ path: 'pickupStart', message: 'Invalid pickupStart timestamp' });
  }
  if (!Number.isFinite(endMs)) {
    issues.push({ path: 'pickupEnd', message: 'Invalid pickupEnd timestamp' });
  }
  if (issues.length > 0) return issues;

  if ((options?.requireFuture ?? true) && startMs <= (options?.nowMs ?? Date.now())) {
    issues.push({
      path: 'pickupStart',
      message: 'Pickup slot start time must be in the future',
    });
  }
  if (endMs <= startMs) {
    issues.push({
      path: 'pickupEnd',
      message: 'pickupEnd must be after pickupStart',
    });
  } else {
    const durationMs = endMs - startMs;
    if (
      durationMs < MIN_PICKUP_SLOT_MINUTES * 60_000 ||
      durationMs > MAX_PICKUP_SLOT_MINUTES * 60_000 ||
      durationMs % PICKUP_SLOT_INTERVAL_MS !== 0
    ) {
      issues.push({
        path: 'pickupEnd',
        message:
          'Pickup window duration must be in 15-minute intervals (between 15 minutes and 12 hours)',
      });
    }
  }
  return issues;
}

export interface FoodSafetyIssue {
  path: 'dietaryType' | 'allergens' | 'dietaryTags';
  message: string;
}

export function validateFoodSafetyConsistency(input: {
  dietaryType?: DietaryType;
  allergens?: Allergen[];
  dietaryTags?: DietaryTag[];
}): FoodSafetyIssue[] {
  const issues: FoodSafetyIssue[] = [];
  const allergens = input.allergens ?? [];
  const dietaryTags = input.dietaryTags ?? [];

  if (allergens.includes('NONE') && allergens.length > 1) {
    issues.push({
      path: 'allergens',
      message: 'NONE cannot be combined with specific allergens',
    });
  }

  const hasVegLikeTag =
    dietaryTags.includes('VEG') ||
    dietaryTags.includes('VEGAN') ||
    dietaryTags.includes('JAIN');
  const hasEggTag = dietaryTags.includes('EGG');
  const hasNonVegTag = dietaryTags.includes('NON_VEG');
  const hasFishOrShellfish =
    allergens.includes('FISH') || allergens.includes('SHELLFISH');
  const hasDairy = allergens.includes('DAIRY');
  const hasGluten = allergens.includes('GLUTEN');
  const hasEggs = allergens.includes('EGGS');
  const hasNoneAllergen = allergens.includes('NONE');

  if (input.dietaryType === 'VEG') {
    if (hasEggs) {
      issues.push({
        path: 'dietaryType',
        message:
          'Pure Veg (Eggless) items cannot include EGGS allergen; select EGG (Contains Egg) instead',
      });
    }
    if (hasFishOrShellfish) {
      issues.push({
        path: 'dietaryType',
        message:
          'Pure Veg (Eggless) items cannot include FISH or SHELLFISH allergens; select NON_VEG instead',
      });
    }
    if (hasNonVegTag || hasEggTag) {
      issues.push({
        path: 'dietaryType',
        message: 'Pure Veg (Eggless) items cannot carry EGG or NON_VEG dietary tags',
      });
    }
  } else if (input.dietaryType === 'EGG') {
    if (hasVegLikeTag || hasNonVegTag) {
      issues.push({
        path: 'dietaryType',
        message: 'Contains Egg items cannot carry VEG, VEGAN, JAIN, or NON_VEG tags',
      });
    }
    if (hasFishOrShellfish) {
      issues.push({
        path: 'dietaryType',
        message:
          'Contains Egg items cannot include FISH or SHELLFISH allergens; select NON_VEG instead',
      });
    }
    if (hasNoneAllergen) {
      issues.push({
        path: 'allergens',
        message: 'Contains Egg items must declare EGGS and cannot select NONE allergen',
      });
    }
  } else if (input.dietaryType === 'NON_VEG') {
    if (hasVegLikeTag || hasEggTag) {
      issues.push({
        path: 'dietaryType',
        message: 'Non-Veg items cannot carry VEG, EGG, VEGAN, or JAIN tags',
      });
    }
  } else {
    if (
      (hasVegLikeTag && (hasEggTag || hasNonVegTag)) ||
      (hasEggTag && hasNonVegTag)
    ) {
      issues.push({
        path: 'dietaryTags',
        message: 'Dietary tags cannot mix VEG/VEGAN/JAIN, EGG, and NON_VEG',
      });
    }
    if (hasVegLikeTag && hasEggs) {
      issues.push({
        path: 'allergens',
        message: 'VEG, VEGAN, and JAIN dietary tags cannot include EGGS allergen',
      });
    }
    if (hasVegLikeTag && hasFishOrShellfish) {
      issues.push({
        path: 'allergens',
        message: 'VEG, VEGAN, and JAIN dietary tags cannot include FISH or SHELLFISH allergens',
      });
    }
    if (hasEggTag && hasFishOrShellfish) {
      issues.push({
        path: 'allergens',
        message: 'EGG dietary tag cannot include FISH or SHELLFISH allergens',
      });
    }
    if (hasEggTag && hasNoneAllergen) {
      issues.push({
        path: 'allergens',
        message: 'EGG dietary tag cannot be paired with NONE allergen',
      });
    }
  }

  if (
    dietaryTags.includes('VEGAN') &&
    (hasDairy || hasEggs || hasFishOrShellfish)
  ) {
    issues.push({
      path: 'dietaryTags',
      message: 'VEGAN dietary tag cannot include DAIRY, EGGS, FISH, or SHELLFISH allergens',
    });
  }
  if (dietaryTags.includes('DAIRY_FREE') && hasDairy) {
    issues.push({
      path: 'dietaryTags',
      message: 'DAIRY_FREE dietary tag cannot include DAIRY allergen',
    });
  }
  if (dietaryTags.includes('GLUTEN_FREE') && hasGluten) {
    issues.push({
      path: 'dietaryTags',
      message: 'GLUTEN_FREE dietary tag cannot include GLUTEN allergen',
    });
  }

  return issues;
}

function addFoodSafetyIssues(
  input: {
    dietaryType?: DietaryType;
    allergens?: Allergen[];
    dietaryTags?: DietaryTag[];
  },
  ctx: z.RefinementCtx,
): void {
  for (const issue of validateFoodSafetyConsistency(input)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: [issue.path],
      message: issue.message,
    });
  }
}

export function resolveListingDietary(input: {
  dietaryType?: DietaryType;
  allergens?: Allergen[];
  dietaryTags?: DietaryTag[];
}): {
  dietaryType: DietaryType;
  allergens: Allergen[];
  dietaryTags: DietaryTag[];
} {
  let allergens = [...new Set(input.allergens ?? [])];
  let dietaryTags = [...new Set(input.dietaryTags ?? [])];

  const dietaryType: DietaryType =
    input.dietaryType ??
    (dietaryTags.includes('NON_VEG')
      ? 'NON_VEG'
      : dietaryTags.includes('EGG') || allergens.includes('EGGS')
        ? 'EGG'
        : 'VEG');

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
  preferredAddress: z.string().trim().min(2).max(240).nullable().optional(),
  preferredLat: z.number().min(-90).max(90).nullable().optional(),
  preferredLng: z.number().min(-180).max(180).nullable().optional(),
  notificationsEnabled: z.boolean().optional(),
});

export const updateLocationSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  addressLine1: z.string().trim().min(4).max(240).optional(),
  neighborhood: z.string().trim().min(2).max(100).optional(),
  city: z.string().trim().min(2).max(80).optional(),
  postalCode: z.string().trim().min(4).max(16).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  phone: z.string().trim().min(8).max(20).nullable().optional(),
  pickupInstructions: z.string().trim().min(5).max(300).optional(),
  pickupSlots: z.array(slotStartTimeSchema).min(1).max(16).optional(),
  isActive: z.boolean().optional(),
});

export const updateStaffSchema = z.object({
  staffRole: z.enum(['MANAGER', 'COUNTER_STAFF']).optional(),
  locationId: z.string().uuid().nullable().optional(),
  isActive: z.boolean().optional(),
});

export const merchantProfileRequestSchema = z
  .object({
    businessName: z.string().trim().min(2).max(160).optional(),
    publicDescription: z.string().trim().min(10).max(1000).optional(),
    logoUrl: imageUrlSchema.nullable().optional(),
    coverImageUrl: imageUrlSchema.nullable().optional(),
    openingHoursText: z.string().trim().min(3).max(200).nullable().optional(),
    publicContactPhone: z.string().trim().min(8).max(20).nullable().optional(),
  })
  .superRefine((v, ctx) => {
    const hasAny =
      v.businessName !== undefined ||
      v.publicDescription !== undefined ||
      v.logoUrl !== undefined ||
      v.coverImageUrl !== undefined ||
      v.openingHoursText !== undefined ||
      v.publicContactPhone !== undefined;
    if (!hasAny) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Provide at least one public store profile change to submit',
      });
    }
  });

export const reviewProfileRequestSchema = z.object({
  action: z.enum(['APPROVE', 'REJECT']),
  notes: z.string().trim().min(3).max(400).optional(),
});

export const redeemReferralSchema = z.object({
  code: z
    .string()
    .trim()
    .min(4)
    .max(24)
    .transform((s) => s.toUpperCase()),
});

const baseProductShape = {
  title: z.string().trim().min(3).max(140),
  description: z.string().trim().min(10).max(1000),
  category: z.enum(LISTING_CATEGORIES),
  listingType: z.enum(LISTING_TYPES).default('ITEM'),
  dietaryType: z.enum(DIETARY_TYPES).optional(),
  portionLabel: z.string().trim().min(2).max(100).optional(),
  imageUrl: imageUrlSchema,
  allergens: z.array(z.enum(ALLERGENS)).min(1),
  dietaryTags: z.array(z.enum(DIETARY_TAGS)).min(1),
  storageInstructions: z.string().trim().min(5).max(300),
  collectionInstructions: z.string().trim().min(5).max(300),
};

export const createProductSchema = z
  .object(baseProductShape)
  .superRefine((val, ctx) => {
    addFoodSafetyIssues(val, ctx);
  });

export const updateProductSchema = z
  .object({
    title: baseProductShape.title.optional(),
    description: baseProductShape.description.optional(),
    category: baseProductShape.category.optional(),
    listingType: z.enum(LISTING_TYPES).optional(),
    dietaryType: z.enum(DIETARY_TYPES).optional(),
    portionLabel: z.string().trim().min(2).max(100).nullable().optional(),
    imageUrl: imageUrlSchema.optional(),
    allergens: baseProductShape.allergens.optional(),
    dietaryTags: baseProductShape.dietaryTags.optional(),
    storageInstructions: baseProductShape.storageInstructions.optional(),
    collectionInstructions: baseProductShape.collectionInstructions.optional(),
  })
  .superRefine((val, ctx) => {
    addFoodSafetyIssues(val, ctx);
  });

export const createListingSchema = z
  .object({
    productId: z.string().uuid().optional(),
    replacesListingId: z.string().uuid().optional(),
    locationId: z.string().uuid(),
    title: baseProductShape.title.optional(),
    description: baseProductShape.description.optional(),
    category: baseProductShape.category.optional(),
    listingType: z.enum(LISTING_TYPES).optional(),
    dietaryType: z.enum(DIETARY_TYPES).optional(),
    portionLabel: z.string().trim().min(2).max(100).optional(),
    imageUrl: imageUrlSchema.optional(),
    originalPricePaise: z.number().int().positive().max(100_000_00),
    discountedPricePaise: z.number().int().positive().max(100_000_00),
    totalQty: z.number().int().min(1).max(1000),
    maxPerOrder: z.number().int().min(1).max(20).default(5),
    pickupStart: z.string().datetime(),
    pickupEnd: z.string().datetime(),
    preparedAt: z.string().datetime(),
    bestBefore: z.string().datetime(),
    allergens: baseProductShape.allergens.optional(),
    dietaryTags: baseProductShape.dietaryTags.optional(),
    storageInstructions: baseProductShape.storageInstructions.optional(),
    collectionInstructions: baseProductShape.collectionInstructions.optional(),
    batchCode: z.string().trim().max(80).optional(),
    publishImmediately: z.boolean().default(true),
  })
  .superRefine((val, ctx) => {
    if (!val.productId) {
      const requiredInlineFields = [
        'title',
        'description',
        'category',
        'imageUrl',
        'allergens',
        'dietaryTags',
        'storageInstructions',
        'collectionInstructions',
      ] as const;
      for (const field of requiredInlineFields) {
        if (val[field] === undefined) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [field],
            message: `${field} is required when productId is omitted`,
          });
        }
      }
    }
    if (val.discountedPricePaise >= val.originalPricePaise) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['discountedPricePaise'],
        message: 'Discounted price must be strictly lower than original price',
      });
    }
    for (const slotIssue of validatePickupSlot(val.pickupStart, val.pickupEnd, {
      requireFuture: true,
    })) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [slotIssue.path],
        message: slotIssue.message,
      });
    }
    const pEnd = Date.parse(val.pickupEnd);
    const bestBefore = Date.parse(val.bestBefore);
    if (Number.isFinite(pEnd) && Number.isFinite(bestBefore) && bestBefore < pEnd) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['bestBefore'],
        message: 'bestBefore cannot be earlier than pickupEnd',
      });
    }
    addFoodSafetyIssues(val, ctx);
  });

export const updateListingSchema = z
  .object({
    title: baseProductShape.title.optional(),
    description: baseProductShape.description.optional(),
    category: baseProductShape.category.optional(),
    listingType: z.enum(LISTING_TYPES).optional(),
    dietaryType: z.enum(DIETARY_TYPES).optional(),
    portionLabel: z.string().trim().min(2).max(100).optional(),
    imageUrl: imageUrlSchema.optional(),
    originalPricePaise: z.number().int().positive().max(100_000_00).optional(),
    discountedPricePaise: z.number().int().positive().max(100_000_00).optional(),
    totalQty: z.number().int().min(1).max(1000).optional(),
    maxPerOrder: z.number().int().min(1).max(20).optional(),
    pickupStart: z.string().datetime().optional(),
    pickupEnd: z.string().datetime().optional(),
    preparedAt: z.string().datetime().optional(),
    bestBefore: z.string().datetime().optional(),
    allergens: baseProductShape.allergens.optional(),
    dietaryTags: baseProductShape.dietaryTags.optional(),
    storageInstructions: baseProductShape.storageInstructions.optional(),
    collectionInstructions: baseProductShape.collectionInstructions.optional(),
    batchCode: z.string().trim().max(80).optional(),
  })
  .superRefine((val, ctx) => {
    if (
      val.originalPricePaise !== undefined &&
      val.discountedPricePaise !== undefined &&
      val.discountedPricePaise >= val.originalPricePaise
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['discountedPricePaise'],
        message: 'Discounted price must be strictly lower than original price',
      });
    }
    if (val.pickupStart !== undefined && val.pickupEnd !== undefined) {
      for (const slotIssue of validatePickupSlot(val.pickupStart, val.pickupEnd, {
        requireFuture: true,
      })) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [slotIssue.path],
          message: slotIssue.message,
        });
      }
      if (val.bestBefore !== undefined) {
        const pEnd = Date.parse(val.pickupEnd);
        const bestBefore = Date.parse(val.bestBefore);
        if (Number.isFinite(pEnd) && Number.isFinite(bestBefore) && bestBefore < pEnd) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['bestBefore'],
            message: 'bestBefore cannot be earlier than pickupEnd',
          });
        }
      }
    }
    addFoodSafetyIssues(val, ctx);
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
}).refine(v => Boolean(v.pickupSlotStart) === Boolean(v.pickupSlotEnd), {
  path: ['pickupSlotEnd'],
  message: 'Provide both pickup window boundaries or neither',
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
export type UpdateLocationInput = z.infer<typeof updateLocationSchema>;
export type UpdateStaffInput = z.infer<typeof updateStaffSchema>;
export type MerchantProfileRequestInput = z.infer<typeof merchantProfileRequestSchema>;
export type ReviewProfileRequestInput = z.infer<typeof reviewProfileRequestSchema>;
export type RedeemReferralInput = z.infer<typeof redeemReferralSchema>;
export type RegisterCustomerInput = z.infer<typeof registerCustomerSchema>;
export type RegisterMerchantInput = z.infer<typeof registerMerchantSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type CreateProductInput = z.infer<typeof createProductSchema>;
export type UpdateProductInput = z.infer<typeof updateProductSchema>;
export type CreateListingInput = z.infer<typeof createListingSchema>;
export type UpdateListingInput = z.infer<typeof updateListingSchema>;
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
export type RequestEmailChangeOtpInput = z.infer<typeof requestEmailChangeOtpSchema>;
export type ConfirmEmailChangeInput = z.infer<typeof confirmEmailChangeSchema>;
export type RequestPhoneChangeOtpInput = z.infer<typeof requestPhoneChangeOtpSchema>;
export type ConfirmPhoneChangeInput = z.infer<typeof confirmPhoneChangeSchema>;
export type RequestChangePasswordOtpInput = z.infer<typeof requestChangePasswordOtpSchema>;
export type GooglePasswordRecoveryInput = z.infer<typeof googlePasswordRecoverySchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
