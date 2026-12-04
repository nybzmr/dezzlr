import { Platform } from 'react-native';
import {
  loadSecureSession,
  MobileAuthSession,
  saveSecureSession,
} from './storage';

const DEFAULT_DEV_API =
  Platform.OS === 'android'
    ? 'http://10.0.2.2:3001/api/v1'
    : 'http://127.0.0.1:3001/api/v1';

export const API_BASE_URL =
  process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/, '') || DEFAULT_DEV_API;

export const ASSET_BASE_URL = API_BASE_URL.replace(/\/api\/v1$/, '');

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
): Promise<MobileAuthSession | null> {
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
        if (!res.ok) {
          await saveSecureSession(null);
          onSessionChanged?.(null);
          return null;
        }
        const next = (await res.json()) as MobileAuthSession;
        await saveSecureSession(next);
        onSessionChanged?.(next);
        return next;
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

  const exec = async (token?: string) =>
    fetch(`${API_BASE_URL}${path}`, {
      ...rest,
      headers: {
        'Content-Type': 'application/json',
        'X-Client-Platform': 'mobile',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
    });

  let res = await exec(session?.accessToken);

  if (res.status === 401 && auth && session?.refreshToken) {
    const refreshed = await refreshSession(session.refreshToken);
    if (refreshed) {
      session = refreshed;
      res = await exec(refreshed.accessToken);
    }
  }

  const text = await res.text();
  const body = text ? JSON.parse(text) : {};
  if (!res.ok) {
    throw new MobileApiError(
      res.status,
      body.code ?? 'HTTP_ERROR',
      body.message ?? `Request failed (${res.status})`,
      body.details,
    );
  }
  return body as T;
}
