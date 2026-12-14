import {
  createWebSessionCoordinator,
  DietaryType,
  DisputeKind,
  ReservationFeeConfig,
  UserDietPreference,
} from '@dezzlr/shared';

export interface StoredUserProfile {
  id: string;
  email: string;
  emailVerified?: boolean;
  fullName: string;
  phone: string | null;
  phoneVerified: boolean;
  preferredLocale: 'en' | 'hi';
  dietPreference?: UserDietPreference;
  preferredCity?: string | null;
  preferredLocalityId?: string | null;
  notificationsEnabled?: boolean;
  referralCode?: string | null;
  hasPasswordSet?: boolean;
  hasGoogleLinked?: boolean;
  hasRedeemedReferral?: boolean;
  referredByFirstName?: string | null;
  referralCount?: number;
  stats?: {
    totalOrders: number;
    collectedOrders: number;
    rescuedUnits: number;
    moneySavedPaise: number;
    foodSavedKg: number;
    co2AvoidedKg: number;
  };
  role: string;
  createdAt?: string;
}

export interface StoredSession {
  accessToken: string;
  user: StoredUserProfile;
}

export interface FavoriteCounter {
  locationId: string;
  merchantId: string;
  businessName: string;
  businessType: string;
  locationName: string;
  neighborhood: string;
  city: string;
  addressLine1: string;
  avgRating: number;
  reviewCount: number;
  activeListingCount: number;
  minPricePaise: number | null;
  favoritedAt: string;
}

export interface CustomerImpactSummary {
  totalOrdersCount: number;
  activeOrdersCount: number;
  collectedOrdersCount: number;
  totalItemsRescued: number;
  totalOriginalValuePaise: number;
  totalPaidFoodPaise: number;
  totalMoneySavedPaise: number;
  estimatedFoodSavedKg: number;
  estimatedCo2AvoidedKg: number;
  communityStats: {
    totalOrdersCollected: number;
    totalItemsRescued: number;
    estimatedFoodSavedKg: number;
    estimatedCo2AvoidedKg: number;
  };
  recentRescues: Array<{
    orderId: string;
    orderNumber: string;
    businessName: string;
    locationName: string;
    itemsCount: number;
    savedPaise: number;
    foodSavedKg: number;
    collectedAt: string;
  }>;
}

export interface PublicPolicies {
  cancellationRefundCutoffMinutes: number;
  refundFeeOnEarlyCancel: boolean;
  sellerDecisionHours: number;
  noShowDefaultOutcome: string;
  payoutHoldHours: number;
  maxOpenHoldsPerUser: number;
  cancellationPolicyText: string;
  noShowPolicyText: string;
}

export interface PublicConfigResponse {
  businessModel: string;
  feeRule: ReservationFeeConfig;
  policies?: PublicPolicies;
  grievanceOfficer?: {
    name: string;
    email: string;
    phone: string;
  };
  paymentProvider?: 'simulated_razorpay' | 'razorpay';
  providerMode?: 'simulated' | 'razorpay';
  googleAuth?: {
    enabled: boolean;
    mode: 'google' | 'simulated' | 'disabled';
    clientId: string | null;
    iosClientId: string | null;
    androidClientId: string | null;
  };
}

export interface InitiatePaymentResponse {
  attemptId: string;
  orderId: string;
  provider: string;
  keyId: string;
  gatewayOrderId: string;
  amountPaise: number;
  payNowPaise: number;
  payAtPickupPaise: number;
  currency: string;
  status: string;
  reservationExpiresAt: string;
}

export interface CustomerOrderNoShow {
  state: string;
  deadlineAt: string | null;
  decision: string | null;
  refundedPaise: number;
  settlementOutcome: string | null;
  platformFeeRetainedPaise: number;
}

export interface CustomerOrderDispute {
  id: string;
  status: string;
  kind: string;
  resolution: string | null;
  description: string;
  adminNote: string | null;
  createdAt: string | null;
  resolvedAt: string | null;
}

export interface CustomerOrder {
  id: string;
  orderNumber: string;
  businessName: string;
  locationName: string;
  addressLine1: string;
  neighborhood: string;
  pickupInstructions: string;
  status: string;
  reservationFeePaymentStatus: string;
  merchantPaymentStatus: string;
  merchantConfirmedPaymentMethod: string | null;
  foodSubtotalPaise: number;
  platformFeePaise: number;
  platformFeeTaxPaise: number;
  totalPayablePaise: number;
  amountChargedPaise: number;
  refundedPaise: number;
  payAtPickupPaise: number;
  reservationFeePaise: number;
  reservationFeeTaxPaise: number;
  amountCollectedByDezzlrPaise: number;
  payNowPaise?: number;
  totalPaise?: number;
  dezzlrReceiptNumber: string | null;
  cancellationPolicySnapshot: string | null;
  reservationExpiresAt: string;
  pickupSlotStart: string | null;
  pickupSlotEnd: string | null;
  confirmedAt: string | null;
  collectedAt: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  noShow: CustomerOrderNoShow | null;
  dispute: CustomerOrderDispute | null;
  canDispute: boolean;
  disputeDeadlineAt: string | null;
  disputeAllowedKinds: DisputeKind[];
  pickupCode: string | null;
  qrToken: string | null;
  hasReview: boolean;
  createdAt: string;
  items: Array<{
    id: string;
    title: string;
    dietaryType?: DietaryType | string;
    listingType?: string;
    portionLabel?: string | null;
    quantity: number;
    lineTotalPaise: number;
    pickupStart: string;
    pickupEnd: string;
  }>;
}

// Access tokens live strictly in memory (XSS-safe); refresh tokens use surface-scoped HttpOnly cookies.
const sessionCoordinator = createWebSessionCoordinator<StoredSession>({
  surface: 'customer',
  allowedRoles: ['CUSTOMER'],
});

export function bindSessionListener(cb: (s: StoredSession | null) => void) {
  sessionCoordinator.bindListener(cb);
}

export function getMemorySession(): StoredSession | null {
  return sessionCoordinator.getSession();
}

export function setMemorySession(session: StoredSession | null): void {
  sessionCoordinator.setSession(session);
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

export async function refreshViaCookie(
  failedAccessToken?: string,
): Promise<StoredSession | null> {
  return sessionCoordinator.refresh(failedAccessToken);
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { auth?: boolean } = {},
): Promise<T> {
  const { auth = true, headers, ...rest } = options;
  let session = auth ? sessionCoordinator.getSession() : null;
  const usedAccessToken = session?.accessToken;

  const exec = async (token?: string) =>
    fetch(`/api/v1${path}`, {
      ...rest,
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Client-Surface': 'customer',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
    });

  let res = await exec(usedAccessToken);

  if (res.status === 401 && auth) {
    const refreshed = await refreshViaCookie(usedAccessToken);
    if (refreshed) {
      session = refreshed;
      res = await exec(refreshed.accessToken);
    }
  }

  const text = await res.text();
  let body: Record<string, unknown> = {};
  if (text) {
    try {
      body = JSON.parse(text) as Record<string, unknown>;
    } catch {
      body = { message: text };
    }
  }

  if (!res.ok) {
    throw new ApiError(
      res.status,
      typeof body.code === 'string' ? body.code : 'HTTP_ERROR',
      typeof body.message === 'string' ? body.message : `Request failed (${res.status})`,
      body.details,
    );
  }

  return body as T;
}
