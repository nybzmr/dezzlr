export type ClientSurface = 'customer' | 'merchant' | 'admin';

export interface BaseAuthSession {
  accessToken: string;
  user: {
    role: string;
  };
}

interface BroadcastLike {
  postMessage: (msg: unknown) => void;
  addEventListener?: (type: string, cb: (ev: { data: unknown }) => void) => void;
  onmessage?: ((ev: { data: unknown }) => void) | null;
  close?: () => void;
  unref?: () => void;
}

function decodeJwtExpMs(token: string): number | null {
  try {
    const parts = token.split('.');
    if (parts.length < 2 || !parts[1]) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const pad = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const g = globalThis as unknown as {
      atob?: (s: string) => string;
      Buffer?: { from: (s: string, enc: string) => { toString: (enc: string) => string } };
    };
    const json =
      typeof g.atob === 'function'
        ? g.atob(pad)
        : g.Buffer
          ? g.Buffer.from(pad, 'base64').toString('utf8')
          : null;
    if (!json) return null;
    const claims = JSON.parse(json) as { exp?: number };
    return typeof claims.exp === 'number' ? claims.exp * 1000 : null;
  } catch {
    return null;
  }
}

/**
 * Coordinates single-use HttpOnly refresh-token rotation across React StrictMode
 * double-mounts, concurrent 401 retries, and sibling browser tabs on one surface.
 */
export function createWebSessionCoordinator<S extends BaseAuthSession>(options: {
  surface: ClientSurface;
  allowedRoles: readonly string[];
  refreshEndpoint?: string;
}) {
  const { surface, allowedRoles, refreshEndpoint = '/api/v1/auth/refresh' } =
    options;

  let memorySession: S | null = null;
  let lastRefreshedAt = 0;
  let inFlightRefresh: Promise<S | null> | null = null;
  let renewTimer: ReturnType<typeof setTimeout> | null = null;
  let listener: ((s: S | null) => void) | null = null;

  const g = globalThis as unknown as {
    BroadcastChannel?: new (name: string) => BroadcastLike;
    navigator?: {
      locks?: {
        request: <T>(name: string, cb: () => Promise<T>) => Promise<T>;
      };
    };
  };

  let channel: BroadcastLike | null = null;
  if (typeof g.BroadcastChannel === 'function') {
    try {
      channel = new g.BroadcastChannel(`dezzlr_auth_${surface}`);
      const onMsg = (ev: { data: unknown }) => {
        const msg = ev.data as
          | { type: 'SESSION'; session: S; refreshedAt: number }
          | { type: 'CLEAR' }
          | undefined;
        if (!msg) return;
        if (msg.type === 'SESSION' && msg.session?.accessToken) {
          if (allowedRoles.includes(msg.session.user?.role)) {
            memorySession = msg.session;
            lastRefreshedAt = Math.max(lastRefreshedAt, msg.refreshedAt ?? Date.now());
            scheduleProactiveRefresh(msg.session.accessToken);
            listener?.(memorySession);
          }
        } else if (msg.type === 'CLEAR') {
          clearRenewTimer();
          memorySession = null;
          lastRefreshedAt = 0;
          listener?.(null);
        }
      };
      if (typeof channel.addEventListener === 'function') {
        channel.addEventListener('message', onMsg);
      } else {
        channel.onmessage = onMsg;
      }
      if (typeof channel.unref === 'function') {
        channel.unref();
      }
    } catch {
      channel = null;
    }
  }

  function clearRenewTimer() {
    if (renewTimer !== null) {
      clearTimeout(renewTimer);
      renewTimer = null;
    }
  }

  function scheduleProactiveRefresh(accessToken: string) {
    clearRenewTimer();
    const expMs = decodeJwtExpMs(accessToken);
    if (!expMs) return;
    const leadMs = 60_000;
    const delayMs = Math.max(15_000, expMs - Date.now() - leadMs);
    // Avoid exceeding 32-bit timer cap and keep headless tests unblocked via unref
    const cappedDelay = Math.min(delayMs, 2_147_000_000);
    renewTimer = setTimeout(() => {
      if (memorySession?.accessToken === accessToken) {
        void refresh(accessToken);
      }
    }, cappedDelay);
    const maybeUnref = (renewTimer as unknown as { unref?: () => void }).unref;
    if (typeof maybeUnref === 'function') {
      maybeUnref.call(renewTimer);
    }
  }

  function bindListener(cb: (s: S | null) => void) {
    listener = cb;
  }

  function getSession(): S | null {
    return memorySession;
  }

  function setSession(next: S | null, broadcast = true) {
    if (next && !allowedRoles.includes(next.user?.role)) {
      clearRenewTimer();
      memorySession = null;
      listener?.(null);
      return;
    }
    memorySession = next;
    if (next) {
      lastRefreshedAt = Date.now();
      scheduleProactiveRefresh(next.accessToken);
      if (broadcast) {
        channel?.postMessage({
          type: 'SESSION',
          session: next,
          refreshedAt: lastRefreshedAt,
        });
      }
    } else {
      clearRenewTimer();
      lastRefreshedAt = 0;
      if (broadcast) {
        channel?.postMessage({ type: 'CLEAR' });
      }
    }
    listener?.(memorySession);
  }

  async function executeLockedRefresh(failedAccessToken?: string): Promise<S | null> {
    // Another caller or sibling tab already rotated this expired token
    if (
      failedAccessToken &&
      memorySession &&
      memorySession.accessToken !== failedAccessToken
    ) {
      return memorySession;
    }
    // Deduplicate concurrent page loads / StrictMode double-mounts across tabs within 3s
    if (!failedAccessToken && memorySession && Date.now() - lastRefreshedAt < 3000) {
      return memorySession;
    }

    try {
      const res = await fetch(refreshEndpoint, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Client-Surface': surface,
        },
        body: JSON.stringify({}),
      });

      if (res.status === 401 || res.status === 403) {
        setSession(null);
        return null;
      }
      if (!res.ok) {
        // Keep current memory state on transient 429/5xx rather than falsely logging out
        return memorySession;
      }

      const data = (await res.json()) as S;
      if (!data?.user || !allowedRoles.includes(data.user.role)) {
        return null;
      }
      setSession(data);
      return data;
    } catch {
      return memorySession;
    }
  }

  async function refresh(failedAccessToken?: string): Promise<S | null> {
    if (
      failedAccessToken &&
      memorySession &&
      memorySession.accessToken !== failedAccessToken
    ) {
      return memorySession;
    }
    if (!failedAccessToken && memorySession && Date.now() - lastRefreshedAt < 3000) {
      return memorySession;
    }

    if (!inFlightRefresh) {
      const run = () => executeLockedRefresh(failedAccessToken);
      const locks = g.navigator?.locks;
      inFlightRefresh = (
        locks && typeof locks.request === 'function'
          ? locks.request(`dezzlr_refresh_${surface}`, run)
          : run()
      ).finally(() => {
        inFlightRefresh = null;
      });
    }
    return inFlightRefresh;
  }

  return {
    bindListener,
    getSession,
    setSession,
    refresh,
    dispose: () => {
      clearRenewTimer();
      channel?.close?.();
      channel = null;
    },
  };
}
