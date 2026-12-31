import { DeviceEventEmitter, Platform } from 'react-native';
import { DisputeKind, ReservationFeeConfig } from '@dezzlr/shared';
import {
  loadSecureSession,
  MobileAuthSession,
  saveSecureSession,
} from './storage';

const DEFAULT_DEV_API =
  Platform.OS === 'android'
    ? 'http://10.0.2.2:3001/api/v1'
    : 'http://127.0.0.1:3001/api/v1';

const API_BASE_URL =
  process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/, '') || DEFAULT_DEV_API;

export const ASSET_BASE_URL = API_BASE_URL.replace(/\/api\/v1$/, '');
export const isGatedPreview = API_BASE_URL === 'https://staging-api.dezzlr.com/api/v1';

// The edge rejects an expired tester cookie before the API sees the request.
// Do not treat this response as a revoked customer session or retry a write.
function checkGate(response: Response) {
  if (isGatedPreview && response.headers.get('x-dezzlr-gate') === 'required') {
    DeviceEventEmitter.emit('dezzlr.staging.lock');
    throw new Error('Reopen staging access to continue.');
  }
  return response;
}

export interface PublicPolicies {
  payoutHoldHours: number;
  maxOpenHoldsPerUser: number;
  cancellationPolicyText: string;
  noShowPolicyText: string;
}

export interface PublicConfigResponse {
  emailOtpEnabled?: boolean;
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
  checkoutUrl: string;
}

export interface CustomerOrderNoShow {
  state: string;
  missedAt: string | null;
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

export interface MobileOrderDetail {
  id: string;
  orderNumber: string;
  merchantId: string;
  businessName: string;
  fssaiLicenseNo: string | null;
  merchantContactPhone: string | null;
  locationName: string;
  addressLine1: string;
  neighborhood: string;
  city: string;
  locationLat: number;
  locationLng: number;
  pickupInstructions: string;
  status: string;
  reservationFeePaymentStatus: string;
  merchantPaymentStatus: string;
  merchantConfirmedAmountPaise: number | null;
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
    listingId: string;
    title: string;
    dietaryType?: string;
    listingType?: string;
    portionLabel?: string | null;
    quantity: number;
    lineTotalPaise: number;
    pickupStart: string;
    pickupEnd: string;
  }>;
}

export class MobileApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

let inFlightRefresh: Promise<MobileAuthSession | null> | null = null;
let onSessionChanged: ((s: MobileAuthSession | null) => void) | null = null;

export function bindSessionChangeListener(
  cb: (s: MobileAuthSession | null) => void,
) {
  onSessionChanged = cb;
}

async function refreshSession(
  refreshToken: string,
  failedAccessToken?: string,
): Promise<MobileAuthSession | null> {
  const current = await loadSecureSession();
  if (
    failedAccessToken &&
    current?.accessToken &&
    current.accessToken !== failedAccessToken
  ) {
    return current;
  }

  if (!inFlightRefresh) {
    inFlightRefresh = (async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/auth/refresh`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Client-Platform': 'mobile',
          },
          body: JSON.stringify({ refreshToken }),
        });
        checkGate(res);
        if (res.status === 401 || res.status === 403) {
          await saveSecureSession(null);
          onSessionChanged?.(null);
          return null;
        }
        if (!res.ok) {
          return current;
        }
        const next = (await res.json()) as MobileAuthSession;
        await saveSecureSession(next);
        onSessionChanged?.(next);
        return next;
      } catch {
        return current;
      } finally {
        inFlightRefresh = null;
      }
    })();
  }
  return inFlightRefresh;
}

export async function mobileFetch<T>(
  path: string,
  options: RequestInit & { auth?: boolean } = {},
): Promise<T> {
  const { auth = true, headers, ...rest } = options;
  let session = auth ? await loadSecureSession() : null;
  const usedToken = session?.accessToken;

  const exec = async (token?: string) =>
    fetch(`${API_BASE_URL}${path}`, {
      ...rest,
      headers: {
        'Content-Type': 'application/json',
        'X-Client-Platform': 'mobile',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
    }).then(checkGate);

  let res = await exec(usedToken);

  if (res.status === 401 && auth && session?.refreshToken) {
    const refreshed = await refreshSession(session.refreshToken, usedToken);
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
    throw new MobileApiError(
      res.status,
      typeof body.code === 'string' ? body.code : 'HTTP_ERROR',
      typeof body.message === 'string'
        ? body.message
        : `Request failed (${res.status})`,
      body.details,
    );
  }
  return body as T;
}
