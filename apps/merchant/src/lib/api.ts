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

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { auth?: boolean } = {},
): Promise<T> {
  const { auth = true, headers, ...rest } = options;
  let session = auth ? getMerchantSession() : null;
  const usedToken = session?.accessToken;

  const exec = async (token?: string) =>
    fetch(`/api/v1${path}`, {
      ...rest,
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Client-Surface': 'merchant',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
    });

  let res = await exec(usedToken);
  if (res.status === 401 && auth) {
    const refreshed = await refreshMerchantCookie(usedToken);
    if (refreshed) {
      session = refreshed;
      res = await exec(refreshed.accessToken);
    }
  }

  const text = await res.text();
  const body = text ? JSON.parse(text) : {};
  if (!res.ok) {
    throw new ApiError(
      res.status,
      body.code ?? 'HTTP_ERROR',
      body.message ?? `Request failed (${res.status})`,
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
  const exec = (token?: string) =>
    fetch(`/api/v1${path}`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'X-Client-Surface': 'merchant',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: formData,
    });

  let res = await exec(usedToken);
  if (res.status === 401) {
    const refreshed = await refreshMerchantCookie(usedToken);
    if (refreshed) {
      session = refreshed;
      res = await exec(refreshed.accessToken);
    }
  }

  const text = await res.text();
  const body = text ? JSON.parse(text) : {};
  if (!res.ok) {
    throw new ApiError(
      res.status,
      body.code ?? 'HTTP_ERROR',
      body.message ?? `Upload failed (${res.status})`,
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
    throw new ApiError(res.status, 'DOWNLOAD_ERROR', 'Failed to download document');
  }
  return res.blob();
}
