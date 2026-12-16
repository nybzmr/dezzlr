export const USER_ROLES = [
  'CUSTOMER',
  'MERCHANT_OWNER',
  'MERCHANT_STAFF',
  'ADMIN',
] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const MERCHANT_VERIFICATION_STATUSES = [
  'PENDING',
  'UNDER_REVIEW',
  'VERIFIED',
  'REJECTED',
  'SUSPENDED',
] as const;
export type MerchantVerificationStatus =
  (typeof MERCHANT_VERIFICATION_STATUSES)[number];

export const FSSAI_STATUSES = [
  'PENDING',
  'VERIFIED',
  'EXPIRED',
  'SUSPENDED',
] as const;
export type FssaiStatus = (typeof FSSAI_STATUSES)[number];

export const BUSINESS_TYPES = [
  'RESTAURANT',
  'BAKERY',
  'CAFE',
  'GROCERY',
] as const;
export type BusinessType = (typeof BUSINESS_TYPES)[number];

export const LISTING_CATEGORIES = [
  'BAKERY',
  'MEALS',
  'CAFE',
  'GROCERIES',
  'DESSERTS',
] as const;
export type ListingCategory = (typeof LISTING_CATEGORIES)[number];

export const LISTING_TYPES = [
  'PASTRY',
  'CAKE',
  'BREAD_BUN',
  'SAVOURY_SNACK',
  'DESSERT',
  'MEAL',
  'CAFE_COMBO',
  'GROCERY_PACK',
  'ITEM',
] as const;
export type ListingType = (typeof LISTING_TYPES)[number];

export const LISTING_TYPE_LABELS: Record<ListingType, string> = {
  PASTRY: 'Pastry',
  CAKE: 'Cake',
  BREAD_BUN: 'Bread & Buns',
  SAVOURY_SNACK: 'Savoury Snack',
  DESSERT: 'Dessert',
  MEAL: 'Meal Box',
  CAFE_COMBO: 'Cafe Combo',
  GROCERY_PACK: 'Grocery Pack',
  ITEM: 'Single Item',
};

export const DIETARY_TYPES = ['VEG', 'EGG', 'NON_VEG'] as const;
export type DietaryType = (typeof DIETARY_TYPES)[number];

export const USER_DIET_PREFERENCES = ['ALL', 'VEG', 'EGG', 'NON_VEG'] as const;
export type UserDietPreference = (typeof USER_DIET_PREFERENCES)[number];

export const LISTING_STATUSES = [
  'DRAFT',
  'ACTIVE',
  'PAUSED',
  'SOLD_OUT',
  'EXPIRED',
  'WITHDRAWN',
  'MODERATED_BLOCKED',
] as const;
export type ListingStatus = (typeof LISTING_STATUSES)[number];

export const ALLERGENS = [
  'PEANUTS',
  'TREE_NUTS',
  'DAIRY',
  'GLUTEN',
  'SOY',
  'EGGS',
  'SHELLFISH',
  'FISH',
  'SESAME',
  'MUSTARD',
  'NONE',
] as const;
export type Allergen = (typeof ALLERGENS)[number];

export const DIETARY_TAGS = [
  'VEG',
  'EGG',
  'VEGAN',
  'NON_VEG',
  'HALAL',
  'JAIN',
  'GLUTEN_FREE',
  'DAIRY_FREE',
] as const;
export type DietaryTag = (typeof DIETARY_TAGS)[number];

export const ORDER_STATUSES = [
  'RESERVED',
  'FEE_PENDING',
  'PAYMENT_PENDING',
  'CONFIRMED',
  'COLLECTED',
  'EXPIRED',
  'CANCELLED',
  'MERCHANT_CANCELLED',
  'FOOD_SAFETY_BLOCKED',
  'NO_SHOW_FORFEITED',
  'REFUND_REQUIRED',
  'REFUNDED',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const CANCELLATION_POLICY = 'No cancellation after payment. You can release an unpaid hold. If the store cancels or cannot fulfil your order, we refund the full amount, including the platform fee.';
export const PAYMENT_EXCEPTIONS = 'We refund duplicate charges in full. After an unpaid hold expires, we can confirm a late payment only if all items are still available and valid for your pickup slot. Otherwise, we refund the full charge.';
export const MISSED_PICKUP_POLICY = 'Missed pickups are not refunded. The store receives the food price. Report a closed store, wrong or unsafe food within 24 hours. Disputes decided in your favour are refunded in full, including the platform fee.';

export const SETTLEMENT_OUTCOMES = [
  'COLLECTED',
  'FORFEITED_TO_MERCHANT',
  'REFUNDED_FOOD',
  'REFUNDED_FULL',
] as const;
export type SettlementOutcome = (typeof SETTLEMENT_OUTCOMES)[number];


export const DISPUTE_STATUSES = [
  'NONE',
  'OPEN',
  'RESOLVED_CUSTOMER',
  'RESOLVED_MERCHANT',
] as const;
export type DisputeStatus = (typeof DISPUTE_STATUSES)[number];

export const DISPUTE_KINDS = [
  'I_WAS_THERE',
  'STORE_CLOSED',
  'WRONG_FOOD',
  'UNSAFE_FOOD',
  'OTHER',
] as const;
export type DisputeKind = (typeof DISPUTE_KINDS)[number];

export const DISPUTE_RESOLUTIONS = [
  'REFUND_FULL',
  'UPHELD',
] as const;
export type DisputeResolution = (typeof DISPUTE_RESOLUTIONS)[number];

export const REFUND_KINDS = ['FULL', 'FOOD_ONLY', 'FEE_ONLY', 'PARTIAL'] as const;
export type RefundKind = (typeof REFUND_KINDS)[number];

export const RESERVATION_FEE_PAYMENT_STATUSES = [
  'UNPAID',
  'PENDING',
  'PAID',
  'FAILED',
  'REFUND_PENDING',
  'REFUNDED',
] as const;
export type ReservationFeePaymentStatus =
  (typeof RESERVATION_FEE_PAYMENT_STATUSES)[number];

export const MERCHANT_PAYMENT_STATUSES = [
  'UNPAID',
  'CONFIRMED_BY_MERCHANT',
  'DISPUTED',
] as const;
export type MerchantPaymentStatus = (typeof MERCHANT_PAYMENT_STATUSES)[number];

export const OFFLINE_PAYMENT_METHODS = ['UPI', 'CASH', 'CARD_OTHER'] as const;
export type OfflinePaymentMethod = (typeof OFFLINE_PAYMENT_METHODS)[number];

export const TAX_MODES = [
  'UNCONFIGURED_PENDING_CA_REVIEW',
  'GST_EXCLUSIVE',
  'GST_INCLUSIVE',
  'EXEMPT',
] as const;
export type TaxMode = (typeof TAX_MODES)[number];

export const PAYMENT_STATUSES = [
  'CREATED',
  'CAPTURED',
  'FAILED',
  'REFUND_PENDING',
  'PARTIALLY_REFUNDED',
  'REFUNDED',
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const TICKET_CATEGORIES = [
  'ORDER_ISSUE',
  'QUALITY_COMPLAINT',
  'REFUND_REQUEST',
  'ACCOUNT_HELP',
] as const;
export type TicketCategory = (typeof TICKET_CATEGORIES)[number];

export const TICKET_STATUSES = [
  'OPEN',
  'IN_REVIEW',
  'RESOLVED',
  'CLOSED',
] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export const INCIDENT_SEVERITIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;
export type IncidentSeverity = (typeof INCIDENT_SEVERITIES)[number];

export const INCIDENT_STATUSES = [
  'OPEN',
  'INVESTIGATING',
  'ACTION_TAKEN',
  'CLOSED',
] as const;
export type IncidentStatus = (typeof INCIDENT_STATUSES)[number];

export const DOCUMENT_TYPES = [
  'FSSAI_LICENSE',
  'BUSINESS_REGISTRATION',
  'ID_PROOF',
  'HYGIENE_CERTIFICATE',
] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

export const JOB_TYPES = [
  'EXPIRE_RESERVATION',
  'AUTO_REFUND',
  'NOTIFY_USER',
  'RECONCILE_PAYMENT',
  'PICKUP_REMINDER',
  'DETECT_NO_SHOWS',
  'RECONCILE_GATEWAY',
  'PAYOUT_ELIGIBILITY',
  'CHECK_PUSH_RECEIPTS',
] as const;
export type JobType = (typeof JOB_TYPES)[number];

export const SUPPORTED_LOCALES = ['en', 'hi'] as const;
export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];

export const PAYABLE_STATUSES = [
  'PENDING_HOLD',
  'ELIGIBLE',
  'HELD_DISPUTE',
  'BATCHED',
  'PAID',
  'VOID',
] as const;
export type PayableStatus = (typeof PAYABLE_STATUSES)[number];

export const PAYOUT_BATCH_STATUSES = ['DRAFT', 'EXPORTED', 'PAID'] as const;
export type PayoutBatchStatus = (typeof PAYOUT_BATCH_STATUSES)[number];

export const PAYOUT_METHODS = ['UPI', 'BANK'] as const;
export type PayoutMethod = (typeof PAYOUT_METHODS)[number];

export const PASSWORD_RECOVERY_CHANNELS = ['EMAIL', 'SMS'] as const;
export type PasswordRecoveryChannel = (typeof PASSWORD_RECOVERY_CHANNELS)[number];

export const PASSWORD_RECOVERY_METHODS = ['EMAIL_OTP', 'SMS_OTP', 'GOOGLE'] as const;
export type PasswordRecoveryMethod = (typeof PASSWORD_RECOVERY_METHODS)[number];
