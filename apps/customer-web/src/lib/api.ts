import { DisputeKind, ReservationFeeConfig } from '@dezzlr/shared';

export interface StoredSession {
  accessToken: string;
  user: {
    id: string;
    email: string;
    fullName: string;
    phone: string | null;
    phoneVerified: boolean;
    preferredLocale: 'en' | 'hi';
    role: string;
  };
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
    quantity: number;
    lineTotalPaise: number;
    pickupStart: string;
    pickupEnd: string;
  }>;
}

// Access tokens live strictly in memory (XSS-safe); refresh tokens use HttpOnly cookies.
let memorySession: StoredSession | null = null;
let sessionListener: ((s: StoredSession | null) => void) | null = null;

export function bindSessionListener(cb: (s: StoredSession | null) => void) {
  sessionListener = cb;
}

export function getMemorySession(): StoredSession | null {
  return memorySession;
}

export function setMemorySession(session: StoredSession | null): void {
  memorySession = session;
  sessionListener?.(session);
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

export async function refreshViaCookie(): Promise<StoredSession | null> {
  try {
    const res = await fetch('/api/v1/auth/refresh', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    if (!res.ok) {
      setMemorySession(null);
      return null;
    }
    const data = (await res.json()) as StoredSession;
    setMemorySession(data);
    return data;
  } catch {
    return null;
  }
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { auth?: boolean } = {},
): Promise<T> {
  const { auth = true, headers, ...rest } = options;
  let session = auth ? memorySession : null;

  const exec = async (token?: string) =>
    fetch(`/api/v1${path}`, {
      ...rest,
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
    });

  let res = await exec(session?.accessToken);

  if (res.status === 401 && auth) {
    const refreshed = await refreshViaCookie();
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
