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
  let session = auth ? getAdminSession() : null;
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
          'X-Client-Surface': 'admin',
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
    const refreshed = await refreshAdminCookie(usedToken);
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
    const text = await res.text().catch(() => '');
    const body = parseJsonSafe(text);
    throw new ApiError(
      res.status,
      typeof body.code === 'string' ? body.code : 'DOWNLOAD_ERROR',
      typeof body.message === 'string' ? body.message : 'Failed to download protected file',
    );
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
