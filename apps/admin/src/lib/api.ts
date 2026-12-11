import { createWebSessionCoordinator } from '@dezzlr/shared';

export interface AdminSession {
  accessToken: string;
  user: {
    id: string;
    email: string;
    fullName: string;
    role: string;
  };
}

const sessionCoordinator = createWebSessionCoordinator<AdminSession>({
  surface: 'admin',
  allowedRoles: ['ADMIN'],
});

export function bindAdminSessionListener(cb: (s: AdminSession | null) => void) {
  sessionCoordinator.bindListener(cb);
}

export function getAdminSession(): AdminSession | null {
  return sessionCoordinator.getSession();
}

export function setAdminSession(s: AdminSession | null): void {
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

export async function refreshAdminCookie(
  failedAccessToken?: string,
): Promise<AdminSession | null> {
  return sessionCoordinator.refresh(failedAccessToken);
}

export async function logoutAdminSession(): Promise<void> {
  try {
    await fetch('/api/v1/auth/logout', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Client-Surface': 'admin',
      },
      body: JSON.stringify({}),
    });
  } catch {
    // clear local session regardless
  }
  setAdminSession(null);
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { auth?: boolean } = {},
): Promise<T> {
  const { auth = true, headers, ...rest } = options;
  let session = auth ? getAdminSession() : null;
  const usedToken = session?.accessToken;

  const exec = async (token?: string) =>
    fetch(`/api/v1${path}`, {
      ...rest,
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Client-Surface': 'admin',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
    });

  let res = await exec(usedToken);
  if (res.status === 401 && auth) {
    const refreshed = await refreshAdminCookie(usedToken);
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

export async function fetchProtectedBlob(path: string): Promise<Blob> {
  let session = getAdminSession();
  const usedToken = session?.accessToken;
  const exec = (token?: string) =>
    fetch(`/api/v1${path}`, {
      method: 'GET',
      credentials: 'include',
      headers: {
        'X-Client-Surface': 'admin',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });

  let res = await exec(usedToken);
  if (res.status === 401) {
    const refreshed = await refreshAdminCookie(usedToken);
    if (refreshed) {
      session = refreshed;
      res = await exec(refreshed.accessToken);
    }
  }

  if (!res.ok) {
    throw new ApiError(res.status, 'DOWNLOAD_ERROR', 'Failed to download protected file');
  }
  return res.blob();
}

export async function downloadProtectedFile(
  path: string,
  filename: string,
): Promise<void> {
  const blob = await fetchProtectedBlob(path);
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
