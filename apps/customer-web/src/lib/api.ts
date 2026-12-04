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
  const body = text ? JSON.parse(text) : {};

  if (!res.ok) {
    throw new ApiError(
      res.status,
      body.code ?? 'HTTP_ERROR',
      body.message ?? `Request failed (${res.status})`,
      body.details,
    );
  }

  return body as T;
}
