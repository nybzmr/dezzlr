import { createWebSessionCoordinator } from '@dezzlr/shared';

export interface MerchantSession {
  accessToken: string;
  user: {
    id: string;
    email: string;
    emailVerified?: boolean;
    phone?: string | null;
    phoneVerified?: boolean;
    fullName: string;
    role: string;
    hasPasswordSet?: boolean;
    merchantId: string | null;
    merchantVerificationStatus: string | null;
  };
}

export interface MerchantMediaAsset {
  id: string;
  purpose: 'PRODUCT_IMAGE' | 'STORE_LOGO' | 'STORE_COVER' | string;
  originalFilename: string;
  mimeType: string;
  fileSizeBytes: number;
  sha256Hex?: string;
  url: string;
  deduplicated?: boolean;
  createdAt: string;
}

export interface MerchantProductItem {
  id: string;
  merchantId: string;
  title: string;
  description: string;
  category: string;
  listingType: string;
  dietaryType: 'VEG' | 'EGG' | 'NON_VEG';
  portionLabel: string | null;
  imageUrl: string;
  allergens: string[];
  dietaryTags: string[];
  storageInstructions: string;
  collectionInstructions: string;
  activeListingCount?: number;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MerchantListingItem {
  id: string;
  merchantId: string;
  productId: string | null;
  locationId: string;
  locationName?: string;
  title: string;
  description: string;
  category: string;
  listingType: string;
  imageUrl: string;
  originalPricePaise: number;
  discountedPricePaise: number;
  currency: string;
  totalQty: number;
  availableQty: number;
  reservedQty: number;
  collectedQty: number;
  maxPerOrder: number;
  pickupStart: string;
  pickupEnd: string;
  preparedAt: string;
  bestBefore: string;
  allergens: string[];
  dietaryTags: string[];
  dietaryType: 'VEG' | 'EGG' | 'NON_VEG';
  storageInstructions: string;
  collectionInstructions: string;
  batchCode: string | null;
  portionLabel: string | null;
  status: string;
  moderationReason: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MerchantLocationItem {
  id: string;
  name: string;
  addressLine1: string;
  neighborhood: string;
  city: string;
  postalCode: string;
  lat: number;
  lng: number;
  phone: string | null;
  pickupInstructions: string;
  pickupSlots: string[];
  isActive: boolean;
  avgRating?: number;
  reviewCount?: number;
}

export interface MerchantProfileRequestItem {
  id: string;
  businessName: string | null;
  publicDescription: string | null;
  logoUrl: string | null;
  coverImageUrl: string | null;
  openingHoursText: string | null;
  publicContactPhone: string | null;
  status: string;
  reviewNotes: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

const sessionCoordinator = createWebSessionCoordinator<MerchantSession>({
  surface: 'merchant',
  allowedRoles: ['MERCHANT_OWNER', 'MERCHANT_STAFF'],
});

export function bindMerchantSessionListener(
  cb: (s: MerchantSession | null) => void,
) {
  sessionCoordinator.bindListener(cb);
}

export function getMerchantSession(): MerchantSession | null {
  return sessionCoordinator.getSession();
}

export function setMerchantSession(s: MerchantSession | null): void {
  sessionCoordinator.setSession(s);
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export async function refreshMerchantCookie(
  failedAccessToken?: string,
): Promise<MerchantSession | null> {
  return sessionCoordinator.refresh(failedAccessToken);
}

export async function logoutMerchantSession(): Promise<void> {
  try {
    await fetch('/api/v1/auth/logout', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Client-Surface': 'merchant',
      },
      body: JSON.stringify({}),
    });
  } catch {
    // clear local session regardless
  }
  setMerchantSession(null);
}

function parseJsonSafe(text: string): Record<string, unknown> {
  if (!text) return {};
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return { message: text.slice(0, 240) };
  }
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { auth?: boolean } = {},
): Promise<T> {
  const { auth = true, headers, signal, ...rest } = options;
  let session = auth ? getMerchantSession() : null;
  const usedToken = session?.accessToken;

  const exec = async (token?: string) => {
    const controller = signal ? null : new AbortController();
    const timer = controller ? window.setTimeout(() => controller.abort(), 20_000) : null;
    try {
      return await fetch(`/api/v1${path}`, {
        ...rest,
        signal: signal ?? controller?.signal,
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Client-Surface': 'merchant',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...headers,
        },
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError' && controller) {
        throw new ApiError(408, 'REQUEST_TIMEOUT', 'Request timed out. Please try again.');
      }
      throw err;
    } finally {
      if (timer !== null) window.clearTimeout(timer);
    }
  };

  let res = await exec(usedToken);
  if (res.status === 401 && auth) {
    const refreshed = await refreshMerchantCookie(usedToken);
    if (refreshed) {
      session = refreshed;
      res = await exec(refreshed.accessToken);
    }
  }

  const text = await res.text();
  const body = parseJsonSafe(text);
  if (!res.ok) {
    throw new ApiError(
      res.status,
      typeof body.code === 'string' ? body.code : 'HTTP_ERROR',
      typeof body.message === 'string' ? body.message : `Request failed (${res.status})`,
    );
  }
  return body as T;
}

export async function apiUploadFormData<T>(
  path: string,
  formData: FormData,
): Promise<T> {
  let session = getMerchantSession();
  const usedToken = session?.accessToken;
  const exec = async (token?: string) => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 45_000);
    try {
      return await fetch(`/api/v1${path}`, {
        method: 'POST',
        signal: controller.signal,
        credentials: 'include',
        headers: {
          'X-Client-Surface': 'merchant',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: formData,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw new ApiError(408, 'UPLOAD_TIMEOUT', 'Upload timed out. Check your connection and try again.');
      }
      throw err;
    } finally {
      window.clearTimeout(timer);
    }
  };

  let res = await exec(usedToken);
  if (res.status === 401) {
    const refreshed = await refreshMerchantCookie(usedToken);
    if (refreshed) {
      session = refreshed;
      res = await exec(refreshed.accessToken);
    }
  }

  const text = await res.text();
  const body = parseJsonSafe(text);
  if (!res.ok) {
    throw new ApiError(
      res.status,
      typeof body.code === 'string' ? body.code : 'HTTP_ERROR',
      typeof body.message === 'string' ? body.message : `Upload failed (${res.status})`,
    );
  }
  return body as T;
}

export async function fetchProtectedBlob(path: string): Promise<Blob> {
  let session = getMerchantSession();
  const usedToken = session?.accessToken;
  const exec = (token?: string) =>
    fetch(`/api/v1${path}`, {
      method: 'GET',
      credentials: 'include',
      headers: {
        'X-Client-Surface': 'merchant',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });

  let res = await exec(usedToken);
  if (res.status === 401) {
    const refreshed = await refreshMerchantCookie(usedToken);
    if (refreshed) {
      session = refreshed;
      res = await exec(refreshed.accessToken);
    }
  }

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    const body = parseJsonSafe(text);
    throw new ApiError(
      res.status,
      typeof body.code === 'string' ? body.code : 'DOWNLOAD_ERROR',
      typeof body.message === 'string' ? body.message : 'Failed to download document',
    );
  }
  return res.blob();
}

export async function uploadMerchantMedia(
  file: File,
  purpose: 'PRODUCT_IMAGE' | 'STORE_LOGO' | 'STORE_COVER' = 'PRODUCT_IMAGE',
): Promise<MerchantMediaAsset> {
  const fd = new FormData();
  fd.append('purpose', purpose);
  fd.append('file', file);
  return apiUploadFormData<MerchantMediaAsset>('/merchant/media/upload', fd);
}
