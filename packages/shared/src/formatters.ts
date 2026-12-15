import { formatInr } from './money';

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

const PRESERVED_ACRONYMS = new Set([
  'INR',
  'IST',
  'OTP',
  'FSSAI',
  'UPI',
  'IFSC',
  'GSTIN',
  'GST',
  'PAN',
  'KYC',
  'QR',
  'GPS',
  'ID',
  'URL',
  'UTR',
  'CSV',
]);

const istPartsFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  hour12: false,
});

interface IstParts {
  year: number;
  month: number;
  day: number;
  hour24: number;
  minute: string;
}

function parseValidDate(value: Date | string | number | null | undefined): Date | null {
  if (value === null || value === undefined || value === '') return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date;
}

function getIstParts(date: Date): IstParts {
  const parts = istPartsFormatter.formatToParts(date);
  let year = 0;
  let month = 1;
  let day = 1;
  let hour24 = 0;
  let minute = '00';
  for (const part of parts) {
    if (part.type === 'year') year = Number(part.value);
    else if (part.type === 'month') month = Number(part.value);
    else if (part.type === 'day') day = Number(part.value);
    else if (part.type === 'hour') hour24 = Number(part.value) % 24;
    else if (part.type === 'minute') minute = part.value.padStart(2, '0');
  }
  return { year, month, day, hour24, minute };
}

function format12HourClock(hour24: number, minute: string): string {
  const suffix = hour24 >= 12 ? 'pm' : 'am';
  const hour12 = hour24 % 12 || 12;
  return `${hour12}:${minute} ${suffix}`;
}

function formatDayMonth(parts: IstParts, includeYear: boolean): string {
  const monthLabel = MONTHS_SHORT[parts.month - 1] ?? String(parts.month);
  return includeYear ? `${parts.day} ${monthLabel} ${parts.year}` : `${parts.day} ${monthLabel}`;
}

/**
 * Formats a monetary value in paise with an explicit sign prefix (`+` or `-`) when non-zero.
 */
export function formatSignedInr(paise: number): string {
  const safe = Number.isFinite(paise) ? Math.trunc(paise) : 0;
  if (safe > 0) return `+${formatInr(safe)}`;
  return formatInr(safe);
}

/**
 * Formats a date in Asia/Kolkata as `14 Dec` (or `14 Dec 2026` when `includeYear` is true).
 */
export function formatIstDate(
  value: Date | string | number | null | undefined,
  options?: { includeYear?: boolean; fallback?: string },
): string {
  const fallback = options?.fallback ?? '—';
  const date = parseValidDate(value);
  if (!date) return fallback;
  const parts = getIstParts(date);
  return formatDayMonth(parts, Boolean(options?.includeYear));
}

/**
 * Formats a 12-hour clock time in Asia/Kolkata with `IST` suffix, e.g. `9:26 pm IST`.
 */
export function formatIstTime(
  value: Date | string | number | null | undefined,
  options?: { fallback?: string; includeZone?: boolean },
): string {
  const fallback = options?.fallback ?? '—';
  const date = parseValidDate(value);
  if (!date) return fallback;
  const parts = getIstParts(date);
  const clock = format12HourClock(parts.hour24, parts.minute);
  return options?.includeZone === false ? clock : `${clock} IST`;
}

/**
 * Formats a date and 12-hour IST time, e.g. `14 Dec, 9:26 pm IST`.
 */
export function formatIstDateTime(
  value: Date | string | number | null | undefined,
  options?: { includeYear?: boolean; fallback?: string },
): string {
  const fallback = options?.fallback ?? '—';
  const date = parseValidDate(value);
  if (!date) return fallback;
  const parts = getIstParts(date);
  return `${formatDayMonth(parts, Boolean(options?.includeYear))}, ${format12HourClock(parts.hour24, parts.minute)} IST`;
}

/**
 * Formats a start/end window in IST, e.g. `14 Dec, 6:00 pm – 9:00 pm IST`.
 */
export function formatIstWindow(
  startValue: Date | string | number | null | undefined,
  endValue: Date | string | number | null | undefined,
  options?: { includeYear?: boolean; fallback?: string },
): string {
  const fallback = options?.fallback ?? '—';
  const start = parseValidDate(startValue);
  const end = parseValidDate(endValue);
  if (!start || !end) return fallback;
  const startParts = getIstParts(start);
  const endParts = getIstParts(end);
  const includeYear = Boolean(options?.includeYear);
  const sameDay =
    startParts.year === endParts.year &&
    startParts.month === endParts.month &&
    startParts.day === endParts.day;
  if (sameDay) {
    return `${formatDayMonth(startParts, includeYear)}, ${format12HourClock(startParts.hour24, startParts.minute)} – ${format12HourClock(endParts.hour24, endParts.minute)} IST`;
  }
  return `${formatDayMonth(startParts, includeYear)}, ${format12HourClock(startParts.hour24, startParts.minute)} – ${formatDayMonth(endParts, includeYear)}, ${format12HourClock(endParts.hour24, endParts.minute)} IST`;
}

/**
 * Formats a compact time-only range in IST, e.g. `6:00 pm – 9:00 pm IST`.
 */
export function formatIstTimeRange(
  startValue: Date | string | number | null | undefined,
  endValue: Date | string | number | null | undefined,
  options?: { fallback?: string },
): string {
  const fallback = options?.fallback ?? '—';
  const start = parseValidDate(startValue);
  const end = parseValidDate(endValue);
  if (!start || !end) return fallback;
  const startParts = getIstParts(start);
  const endParts = getIstParts(end);
  return `${format12HourClock(startParts.hour24, startParts.minute)} – ${format12HourClock(endParts.hour24, endParts.minute)} IST`;
}

/**
 * Converts a raw token (such as `PENDING_HOLD` or `tree_nuts`) into sentence case while preserving acronyms.
 */
export function formatSentenceCase(value: string | null | undefined, fallback = '—'): string {
  if (!value) return fallback;
  const trimmed = String(value).trim();
  if (!trimmed) return fallback;
  const spaced = trimmed
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!spaced) return fallback;
  const words = spaced.split(' ').map((word, index) => {
    const upper = word.toUpperCase();
    if (PRESERVED_ACRONYMS.has(upper)) return upper;
    const lower = word.toLowerCase();
    if (index === 0) return lower.charAt(0).toUpperCase() + lower.slice(1);
    return lower;
  });
  return words.join(' ');
}

function lookupLabel(map: Record<string, string>, value: string | null | undefined, fallback = '—'): string {
  if (!value) return fallback;
  const key = String(value).trim();
  if (!key) return fallback;
  const exact = map[key] ?? map[key.toUpperCase()];
  return exact ?? formatSentenceCase(key, fallback);
}

const ORDER_STATUS_LABELS: Record<string, string> = {
  RESERVED: 'Checkout hold',
  FEE_PENDING: 'Payment pending',
  PAYMENT_PENDING: 'Payment retry pending',
  CONFIRMED: 'Confirmed',
  COLLECTED: 'Collected',
  CANCELLED: 'Cancelled by customer',
  CUSTOMER_CANCELLED: 'Cancelled by customer',
  MERCHANT_CANCELLED: 'Cancelled by partner',
  FOOD_SAFETY_BLOCKED: 'Food safety stop',
  NO_SHOW_FORFEITED: 'Missed pickup · Forfeited',
  NO_SHOW: 'Missed pickup · Action needed',
  REFUND_REQUIRED: 'Refunding',
  REFUNDED: 'Refunded',
  EXPIRED: 'Expired',
};

export interface OrderFilterOption {
  value: string;
  label: string;
  description: string;
}

export const ORDER_FILTER_OPTIONS: readonly OrderFilterOption[] = [
  {
    value: 'CONFIRMED',
    label: 'Confirmed',
    description: 'Paid online and ready for handover during the confirmed pickup slot.',
  },
  {
    value: 'FEE_PENDING,RESERVED,PAYMENT_PENDING',
    label: 'Payment pending',
    description: 'Order hold active for up to 5 minutes while the customer completes or retries payment.',
  },
  {
    value: 'COLLECTED',
    label: 'Collected',
    description: 'Handed over at the counter and verified with QR or pickup code.',
  },
  {
    value: 'NO_SHOW,NO_SHOW_FORFEITED',
    label: 'Missed pickup',
    description: 'Pickup window ended uncollected; either awaiting store decision or forfeited.',
  },
  {
    value: 'MERCHANT_CANCELLED,FOOD_SAFETY_BLOCKED',
    label: 'Cancelled by partner',
    description: 'Cancelled by store or stopped for food safety. Full refund is processed automatically.',
  },
  {
    value: 'CANCELLED',
    label: 'Cancelled by customer',
    description: 'Cancelled by the customer before pickup.',
  },
  {
    value: 'REFUNDED,REFUND_REQUIRED',
    label: 'Refunded',
    description: 'Refund queued or completed (cancellation, food safety, dispute, or no-show resale).',
  },
  {
    value: 'EXPIRED',
    label: 'Expired',
    description: 'Payment was not completed within the 5-minute hold window; stock was released.',
  },
];

export interface OrderDisplayMeta {
  displayStatus: string;
  label: string;
  refundBadge: 'Refunded' | 'Refunding' | null;
  summaryNote: string | null;
}

export function resolveOrderDisplayMeta(input: {
  status: string;
  originStatus?: string | null;
  paymentStatus?: string | null;
  refundedPaise?: number | null;
}): OrderDisplayMeta {
  const raw = String(input.status || '').toUpperCase();
  const origin = input.originStatus ? String(input.originStatus).toUpperCase() : null;
  const pay = input.paymentStatus ? String(input.paymentStatus).toUpperCase() : '';
  const hasRefundedAmount = Number(input.refundedPaise ?? 0) > 0;

  const displayStatus =
    (raw === 'REFUNDED' || raw === 'REFUND_REQUIRED') &&
    (origin === 'MERCHANT_CANCELLED' ||
      origin === 'FOOD_SAFETY_BLOCKED' ||
      origin === 'CANCELLED')
      ? origin
      : raw;

  const refundBadge: 'Refunded' | 'Refunding' | null =
    raw === 'REFUNDED' || pay === 'REFUNDED' || (hasRefundedAmount && pay !== 'REFUND_PENDING')
      ? 'Refunded'
      : raw === 'REFUND_REQUIRED' || pay === 'REFUND_PENDING'
        ? 'Refunding'
        : null;

  const label = formatOrderStatusLabel(displayStatus);
  const summaryNote =
    displayStatus === 'MERCHANT_CANCELLED'
      ? refundBadge === 'Refunded'
        ? 'Auto-refunded'
        : refundBadge === 'Refunding'
          ? 'Auto-refund queued'
          : 'No charge'
      : displayStatus === 'FOOD_SAFETY_BLOCKED'
        ? refundBadge === 'Refunded'
          ? 'Auto-refunded'
          : 'Auto-refund queued'
        : null;

  return {
    displayStatus,
    label,
    refundBadge,
    summaryNote,
  };
}

const PAYABLE_STATUS_LABELS: Record<string, string> = {
  PENDING_HOLD: 'On hold',
  ELIGIBLE: 'Ready for payout',
  HELD_DISPUTE: 'Held for dispute',
  BATCHED: 'In payout batch',
  PAID: 'Paid',
  VOID: 'Voided',
};

export const PAYABLE_FILTER_OPTIONS: readonly OrderFilterOption[] = [
  {
    value: 'PENDING_HOLD',
    label: 'On hold',
    description: 'Holding period active after pickup or no-show forfeit to allow dispute checks.',
  },
  {
    value: 'ELIGIBLE',
    label: 'Ready for payout',
    description: 'Hold period completed with no open dispute; awaiting next finance batch.',
  },
  {
    value: 'BATCHED',
    label: 'In payout batch',
    description: 'Included in an admin settlement batch awaiting transfer & UTR.',
  },
  {
    value: 'PAID',
    label: 'Paid',
    description: 'Transferred to your verified UPI or bank account with UTR recorded.',
  },
  {
    value: 'HELD_DISPUTE',
    label: 'Held for dispute',
    description: 'Temporarily frozen while finance resolves an open customer dispute.',
  },
  {
    value: 'VOID',
    label: 'Voided',
    description: 'Voided after full refund or customer-favored dispute resolution.',
  },
];

const PAYABLE_KIND_LABELS: Record<string, string> = {
  PAYABLE: 'Order earning',
  ADJUSTMENT: 'Post-payout adjustment',
};

const SETTLEMENT_OUTCOME_LABELS: Record<string, string> = {
  COLLECTED: 'Collected at store',
  CUSTOMER_CANCELLED_REFUND: 'Cancelled before cutoff (refunded)',
  MERCHANT_CANCELLED_REFUND: 'Cancelled by partner (refunded)',
  EXPIRED_UNPAID_CANCELLED: 'Unpaid reservation expired',
  NO_SHOW_FORFEITED: 'Missed pickup (forfeited)',
  NO_SHOW_WAIVED_REFUND: 'Missed pickup waived (refunded)',
  ADMIN_DISPUTE_REFUND: 'Resolved dispute refund',
};

const SELLER_DECISION_LABELS: Record<string, string> = {
  PENDING: 'Decision pending',
  UNSOLD: 'Unsold (keep food payment)',
  RESOLD: 'Resold (refund customer)',
  TIMEOUT_REFUND: 'Deadline expired (refunded)',
  WAIVE_REFUND: 'Fee waived (refund customer)',
  FORFEIT_FEE: 'Marked as no-show',
  AUTO_FORFEIT: 'Auto-marked as no-show',
};

const LISTING_STATUS_LABELS: Record<string, string> = {
  DRAFT: 'Draft',
  ACTIVE: 'Live',
  PAUSED: 'Paused',
  SOLD_OUT: 'Sold out',
  EXPIRED: 'Expired',
  WITHDRAWN: 'Withdrawn',
  MODERATED_BLOCKED: 'Blocked by moderation',
};

const LISTING_CATEGORY_LABELS: Record<string, string> = {
  BAKERY: 'Bakery',
  MEALS: 'Meals',
  CAFE: 'Cafe',
  GROCERIES: 'Groceries',
  DESSERTS: 'Desserts',
  SWEETS: 'Sweets',
  DAIRY: 'Dairy',
  PRODUCE: 'Produce',
  SNACKS: 'Snacks',
  BEVERAGES: 'Beverages',
  OTHER: 'Other',
};

const LISTING_TYPE_LABELS: Record<string, string> = {
  ITEM: 'Item',
  COMBO: 'Combo',
};

const ALLERGEN_LABELS: Record<string, string> = {
  GLUTEN: 'Gluten',
  DAIRY: 'Dairy',
  NUTS: 'Nuts',
  PEANUTS: 'Peanuts',
  TREE_NUTS: 'Tree nuts',
  SOY: 'Soy',
  EGGS: 'Eggs',
  SESAME: 'Sesame',
  MUSTARD: 'Mustard',
  FISH: 'Fish',
  SHELLFISH: 'Shellfish',
};

const DIETARY_TAG_LABELS: Record<string, string> = {
  VEG: 'Pure veg',
  VEGAN: 'Vegan',
  JAIN: 'Jain',
  EGG: 'Contains egg',
  NON_VEG: 'Non-veg',
  GLUTEN_FREE: 'Gluten-free',
  DAIRY_FREE: 'Dairy-free',
  HALAL: 'Halal',
  SUGAR_FREE: 'Sugar-free',
};

const DIETARY_TYPE_LABELS: Record<string, string> = {
  VEG: 'Pure veg',
  VEGAN: 'Vegan',
  EGG: 'Contains egg',
  NON_VEG: 'Non-veg',
};

const BUSINESS_TYPE_LABELS: Record<string, string> = {
  BAKERY: 'Bakery',
  RESTAURANT: 'Restaurant',
  CAFE: 'Cafe',
  SWEET_SHOP: 'Sweet shop',
  GROCERY: 'Grocery',
  CLOUD_KITCHEN: 'Cloud kitchen',
  CATERER: 'Caterer',
  OTHER: 'Other',
};

const VERIFICATION_STATUS_LABELS: Record<string, string> = {
  PENDING: 'Pending review',
  UNDER_REVIEW: 'Under review',
  VERIFIED: 'Verified',
  APPROVED: 'Verified',
  REJECTED: 'Rejected',
  SUSPENDED: 'Suspended',
};

const DOC_TYPE_LABELS: Record<string, string> = {
  FSSAI_LICENSE: 'FSSAI license',
  FSSAI: 'FSSAI license',
  PAN_CARD: 'PAN card',
  PAN: 'PAN card',
  GST_CERTIFICATE: 'GST certificate',
  GSTIN: 'GSTIN certificate',
  BANK_PROOF: 'Bank proof',
  SHOP_LICENSE: 'Shop license',
  ID_PROOF: 'ID proof',
};

const DISPUTE_KIND_LABELS: Record<string, string> = {
  MERCHANT_NO_SHOW: 'Partner closed or unreachable',
  CUSTOMER_NO_SHOW: 'Customer no-show',
  QUALITY_ISSUE: 'Food quality issue',
  WRONG_ITEM: 'Wrong or missing item',
  PRICING_ISSUE: 'Billing or fee issue',
  COLLECTION_ISSUE: 'Collection issue',
  OTHER: 'Other',
};

const DISPUTE_STATUS_LABELS: Record<string, string> = {
  OPEN: 'Open',
  UNDER_REVIEW: 'Under review',
  RESOLVED_CUSTOMER: 'Resolved for customer',
  RESOLVED_MERCHANT: 'Resolved for partner',
  RESOLVED_REFUND: 'Resolved with refund',
  RESOLVED_REJECTED: 'Resolved without refund',
  CLOSED: 'Closed',
  NONE: 'None',
};

const DISPUTE_RESOLUTION_LABELS: Record<string, string> = {
  FULL_REFUND: 'Full refund',
  REFUND_FULL: 'Full refund (food + fee)',
  REFUND_FOOD_ONLY: 'Food refund only',
  PARTIAL_REFUND: 'Partial refund',
  UPHELD: 'Upheld for partner',
  REJECT: 'Rejected',
  NO_REFUND: 'No refund',
};

const JOB_TYPE_LABELS: Record<string, string> = {
  AUTO_EXPIRE_LISTINGS: 'Auto-expire listings',
  AUTO_EXPIRE_ORDERS: 'Auto-expire unpaid orders',
  NO_SHOW_SWEEP: 'No-show sweep',
  NO_SHOW_DEADLINE_SWEEP: 'No-show decision deadline sweep',
  DETECT_NO_SHOWS: 'No-show detection sweep',
  RECONCILE_GATEWAY: 'Gateway payment reconciliation',
  PAYOUT_ELIGIBILITY: 'Payout hold release check',
  OPS_ANOMALY_SCAN: 'Operations anomaly scan',
  SUPPORT_ESCALATION_SWEEP: 'Support escalation sweep',
  REFUND_RETRY: 'Refund retry',
};

const JOB_STATUS_LABELS: Record<string, string> = {
  PENDING: 'Queued',
  RUNNING: 'Running',
  PROCESSING: 'Running',
  COMPLETED: 'Completed',
  SUCCEEDED: 'Succeeded',
  FAILED: 'Failed',
  DEAD_LETTER: 'Needs manual retry',
};

const TAX_MODE_LABELS: Record<string, string> = {
  UNCONFIGURED_PENDING_CA_REVIEW: 'Tax off (pending review)',
  NONE: 'No separate tax',
  GST_EXCLUSIVE: 'GST added at checkout',
  GST_INCLUSIVE: 'GST included in fee',
};

const NO_SHOW_DEFAULT_LABELS: Record<string, string> = {
  KEEP_FOR_MERCHANT: 'Keep food share for partner',
  REFUND_CUSTOMER: 'Refund food share to customer',
  FORFEIT_FEE: 'Forfeit booking fee',
  AUTO_FORFEIT: 'Auto-forfeit booking fee',
  WAIVE_REFUND: 'Waive and refund',
};

const PAYOUT_BATCH_STATUS_LABELS: Record<string, string> = {
  DRAFT: 'Draft',
  EXPORTED: 'Exported',
  PROCESSING: 'Processing',
  PAID: 'Paid',
  PARTIAL: 'Partially paid',
  FAILED: 'Failed',
};

const PAYOUT_METHOD_LABELS: Record<string, string> = {
  BANK_TRANSFER: 'Bank transfer (NEFT/IMPS)',
  BANK: 'Bank transfer',
  NEFT: 'NEFT bank transfer',
  IMPS: 'IMPS bank transfer',
  UPI: 'UPI transfer',
  MANUAL: 'Manual transfer',
};

const PAYMENT_STATUS_LABELS: Record<string, string> = {
  INITIATED: 'Payment initiated',
  PENDING: 'Payment pending',
  PAID: 'Paid',
  UNPAID: 'Unpaid',
  CAPTURED: 'Paid',
  FAILED: 'Payment failed',
  REFUND_PENDING: 'Refund pending',
  REFUNDED: 'Refunded',
  PARTIALLY_REFUNDED: 'Partially refunded',
};

const TICKET_CATEGORY_LABELS: Record<string, string> = {
  ORDER_ISSUE: 'Order issue',
  PAYMENT_REFUND: 'Payment and refund',
  QUALITY_SAFETY: 'Food quality or safety',
  PICKUP_HELP: 'Pickup help',
  ACCOUNT_AUTH: 'Account sign-in',
  MERCHANT_ONBOARDING: 'Partner onboarding',
  PAYOUT_HELP: 'Payout support',
  GENERAL: 'General enquiry',
};

const TICKET_STATUS_LABELS: Record<string, string> = {
  OPEN: 'Open',
  IN_PROGRESS: 'In progress',
  WAITING_USER: 'Waiting on user',
  RESOLVED: 'Resolved',
  CLOSED: 'Closed',
};

const INCIDENT_SEVERITY_LABELS: Record<string, string> = {
  LOW: 'Low',
  MEDIUM: 'Medium',
  HIGH: 'High',
  CRITICAL: 'Critical',
};

const INCIDENT_STATUS_LABELS: Record<string, string> = {
  OPEN: 'Open',
  INVESTIGATING: 'Investigating',
  ACTION_TAKEN: 'Action taken',
  MITIGATED: 'Mitigated',
  RESOLVED: 'Resolved',
  CLOSED: 'Closed',
};

const STAFF_ROLE_LABELS: Record<string, string> = {
  OWNER: 'Owner',
  MANAGER: 'Manager',
  CASHIER: 'Cashier',
  COUNTER_STAFF: 'Counter staff',
  MERCHANT_OWNER: 'Store owner',
  MERCHANT_STAFF: 'Store staff',
  ADMIN: 'Administrator',
  FINANCE_OPS: 'Finance operations',
  TRUST_SAFETY: 'Trust and safety',
  SUPPORT: 'Customer support',
  CUSTOMER: 'Customer',
  MERCHANT: 'Partner',
};

const PROFILE_REQUEST_STATUS_LABELS: Record<string, string> = {
  PENDING: 'Pending review',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
};

export function maskUpiVpa(vpa: string | null | undefined): string {
  if (!vpa) return '—';
  const trimmed = vpa.trim();
  const atIdx = trimmed.indexOf('@');
  if (atIdx <= 0) return '****';
  const user = trimmed.slice(0, atIdx);
  const handle = trimmed.slice(atIdx);
  if (user.length <= 2) return `${user[0] ?? '*'}*${handle}`;
  if (user.length <= 4) return `${user.slice(0, 1)}**${user.slice(-1)}${handle}`;
  return `${user.slice(0, 2)}****${user.slice(-2)}${handle}`;
}

export function formatMaskedPayoutDestination(input: {
  method?: string | null;
  upiVpa?: string | null;
  bankIfsc?: string | null;
  bankAccountLast4?: string | null;
}): string {
  if (input.method === 'UPI' || input.upiVpa) {
    return input.upiVpa ? `UPI · ${maskUpiVpa(input.upiVpa)}` : 'UPI';
  }
  if (input.bankIfsc || input.bankAccountLast4) {
    return `${input.bankIfsc ?? 'Bank'} / ****${input.bankAccountLast4 ?? '****'}`;
  }
  return 'Not configured';
}

export const formatOrderStatusLabel = (v: string | null | undefined, fallback = '—'): string =>
  lookupLabel(ORDER_STATUS_LABELS, v, fallback);

export const formatPayableStatusLabel = (v: string | null | undefined, fallback = '—'): string =>
  lookupLabel(PAYABLE_STATUS_LABELS, v, fallback);

export const formatPayableKindLabel = (v: string | null | undefined, fallback = '—'): string =>
  lookupLabel(PAYABLE_KIND_LABELS, v, fallback);

export const formatSettlementOutcomeLabel = (v: string | null | undefined, fallback = '—'): string =>
  lookupLabel(SETTLEMENT_OUTCOME_LABELS, v, fallback);

export const formatSellerDecisionLabel = (v: string | null | undefined, fallback = '—'): string =>
  lookupLabel(SELLER_DECISION_LABELS, v, fallback);

export const formatListingStatusLabel = (v: string | null | undefined, fallback = '—'): string =>
  lookupLabel(LISTING_STATUS_LABELS, v, fallback);

export const formatListingCategoryLabel = (v: string | null | undefined, fallback = '—'): string =>
  lookupLabel(LISTING_CATEGORY_LABELS, v, fallback);

export const formatListingTypeLabel = (v: string | null | undefined, fallback = '—'): string =>
  lookupLabel(LISTING_TYPE_LABELS, v, fallback);

export const formatAllergenLabel = (v: string | null | undefined, fallback = '—'): string =>
  lookupLabel(ALLERGEN_LABELS, v, fallback);

export const formatDietaryTagLabel = (v: string | null | undefined, fallback = '—'): string =>
  lookupLabel(DIETARY_TAG_LABELS, v, fallback);

export const formatDietaryTypeLabel = (v: string | null | undefined, fallback = '—'): string =>
  lookupLabel(DIETARY_TYPE_LABELS, v, fallback);

export const formatBusinessTypeLabel = (v: string | null | undefined, fallback = '—'): string =>
  lookupLabel(BUSINESS_TYPE_LABELS, v, fallback);

export const formatVerificationStatusLabel = (v: string | null | undefined, fallback = '—'): string =>
  lookupLabel(VERIFICATION_STATUS_LABELS, v, fallback);

export const formatDocTypeLabel = (v: string | null | undefined, fallback = '—'): string =>
  lookupLabel(DOC_TYPE_LABELS, v, fallback);

export const formatDisputeKindLabel = (v: string | null | undefined, fallback = '—'): string =>
  lookupLabel(DISPUTE_KIND_LABELS, v, fallback);

export const formatDisputeStatusLabel = (v: string | null | undefined, fallback = '—'): string =>
  lookupLabel(DISPUTE_STATUS_LABELS, v, fallback);

export const formatDisputeResolutionLabel = (v: string | null | undefined, fallback = '—'): string =>
  lookupLabel(DISPUTE_RESOLUTION_LABELS, v, fallback);

export const formatJobTypeLabel = (v: string | null | undefined, fallback = '—'): string =>
  lookupLabel(JOB_TYPE_LABELS, v, fallback);

export const formatJobStatusLabel = (v: string | null | undefined, fallback = '—'): string =>
  lookupLabel(JOB_STATUS_LABELS, v, fallback);

export const formatTaxModeLabel = (v: string | null | undefined, fallback = '—'): string =>
  lookupLabel(TAX_MODE_LABELS, v, fallback);

export const formatNoShowDefaultLabel = (v: string | null | undefined, fallback = '—'): string =>
  lookupLabel(NO_SHOW_DEFAULT_LABELS, v, fallback);

export const formatPayoutBatchStatusLabel = (v: string | null | undefined, fallback = '—'): string =>
  lookupLabel(PAYOUT_BATCH_STATUS_LABELS, v, fallback);

export const formatPayoutMethodLabel = (v: string | null | undefined, fallback = '—'): string =>
  lookupLabel(PAYOUT_METHOD_LABELS, v, fallback);

export const formatPaymentStatusLabel = (v: string | null | undefined, fallback = '—'): string =>
  lookupLabel(PAYMENT_STATUS_LABELS, v, fallback);

export const formatTicketCategoryLabel = (v: string | null | undefined, fallback = '—'): string =>
  lookupLabel(TICKET_CATEGORY_LABELS, v, fallback);

export const formatTicketStatusLabel = (v: string | null | undefined, fallback = '—'): string =>
  lookupLabel(TICKET_STATUS_LABELS, v, fallback);

export const formatIncidentSeverityLabel = (v: string | null | undefined, fallback = '—'): string =>
  lookupLabel(INCIDENT_SEVERITY_LABELS, v, fallback);

export const formatIncidentStatusLabel = (v: string | null | undefined, fallback = '—'): string =>
  lookupLabel(INCIDENT_STATUS_LABELS, v, fallback);

export const formatStaffRoleLabel = (v: string | null | undefined, fallback = '—'): string =>
  lookupLabel(STAFF_ROLE_LABELS, v, fallback);

export const formatProfileRequestStatusLabel = (v: string | null | undefined, fallback = '—'): string =>
  lookupLabel(PROFILE_REQUEST_STATUS_LABELS, v, fallback);

/**
 * Builds a single-click Google Maps turn-by-turn directions URL from store coordinates,
 * falling back to a formatted address query when coordinates are absent or (0, 0).
 */
export const buildGoogleMapsDirectionsUrl = (input: {
  lat?: number | null;
  lng?: number | null;
  addressQuery?: string | null;
}): string | null => {
  const lat =
    typeof input.lat === 'number' && Number.isFinite(input.lat) && input.lat >= -90 && input.lat <= 90
      ? input.lat
      : null;
  const lng =
    typeof input.lng === 'number' && Number.isFinite(input.lng) && input.lng >= -180 && input.lng <= 180
      ? input.lng
      : null;
  const hasCoordinates = lat !== null && lng !== null && (lat !== 0 || lng !== 0);
  const destination = hasCoordinates ? `${lat},${lng}` : (input.addressQuery ?? '').trim();
  if (!destination) return null;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`;
};
