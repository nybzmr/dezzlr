export interface MerchantSession {
  accessToken: string;
  user: {
    id: string;
    email: string;
    fullName: string;
    role: string;
    merchantId: string | null;
    merchantVerificationStatus: string | null;
  };
}

let memorySession: MerchantSession | null = null;
let sessionListener: ((s: MerchantSession | null) => void) | null = null;

export function bindMerchantSessionListener(
  cb: (s: MerchantSession | null) => void,
) {
  sessionListener = cb;
}

export function getMerchantSession(): MerchantSession | null {
  return memorySession;
}

export function setMerchantSession(s: MerchantSession | null): void {
  memorySession = s;
  sessionListener?.(s);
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

export async function refreshMerchantCookie(): Promise<MerchantSession | null> {
  try {
    const res = await fetch('/api/v1/auth/refresh', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    if (!res.ok) {
      setMerchantSession(null);
      return null;
    }
    const data = (await res.json()) as MerchantSession;
    if (!['MERCHANT_OWNER', 'MERCHANT_STAFF'].includes(data.user.role)) {
      setMerchantSession(null);
      return null;
    }
    setMerchantSession(data);
    return data;
  } catch {
    return null;
  }
}

export async function logoutMerchantSession(): Promise<void> {
  try {
    await fetch('/api/v1/auth/logout', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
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
    const refreshed = await refreshMerchantCookie();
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
  let session = memorySession;
  const exec = (token?: string) =>
    fetch(`/api/v1${path}`, {
      method: 'POST',
      credentials: 'include',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: formData,
    });

  let res = await exec(session?.accessToken);
  if (res.status === 401) {
    const refreshed = await refreshMerchantCookie();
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
  let session = memorySession;
  const exec = (token?: string) =>
    fetch(`/api/v1${path}`, {
      method: 'GET',
      credentials: 'include',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });

  let res = await exec(session?.accessToken);
  if (res.status === 401) {
    const refreshed = await refreshMerchantCookie();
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
