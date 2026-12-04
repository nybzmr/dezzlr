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

export const LISTING_TYPES = ['ITEM', 'SURPRISE_BAG'] as const;
export type ListingType = (typeof LISTING_TYPES)[number];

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
  'REFUND_REQUIRED',
  'REFUNDED',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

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
] as const;
export type JobType = (typeof JOB_TYPES)[number];

export const SUPPORTED_LOCALES = ['en', 'hi'] as const;
export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];
