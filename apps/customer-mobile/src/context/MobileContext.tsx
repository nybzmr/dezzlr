import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import {
  DEFAULT_LAUNCH_CITY,
  DEFAULT_RESERVATION_FEE_CONFIG,
  LAKHIMPUR_LOCALITIES,
  savedLocationLabel,
  SupportedLocale,
  UserDietPreference,
} from '@dezzlr/shared';
import {
  bindSessionChangeListener,
  FavoriteCounter,
  mobileFetch,
  PublicConfigResponse,
} from '../lib/api';
import {
  loadSecureSession,
  loadStoredPushToken,
  MobileAuthSession,
  MobileAuthUser,
  saveSecureSession,
  saveStoredPushToken,
} from '../lib/storage';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

interface ActiveLocation {
  id?: string;
  labelEn: string;
  labelHi: string;
  city: string;
  lat: number;
  lng: number;
  isGps?: boolean;
}

interface MobileContextValue {
  ready: boolean;
  session: MobileAuthSession | null;
  setSession: (s: MobileAuthSession | null) => Promise<void>;
  refreshProfile: () => Promise<MobileAuthUser | null>;
  updateProfile: (patch: {
    fullName?: string;
    email?: string;
    preferredLocale?: SupportedLocale;
    dietPreference?: UserDietPreference;
    preferredCity?: string | null;
    preferredLocalityId?: string | null;
    preferredAddress?: string | null;
    preferredLat?: number | null;
    preferredLng?: number | null;
    notificationsEnabled?: boolean;
    noticeVersion?: string;
  }) => Promise<MobileAuthUser | null>;
  logout: () => Promise<void>;
  deleteAccount: () => Promise<void>;
  locale: SupportedLocale;
  setLocale: (loc: SupportedLocale) => Promise<void>;
  locality: ActiveLocation;
  setLocality: (loc: ActiveLocation) => void;
  radiusKm: number;
  setRadiusKm: (r: number) => void;
  favorites: FavoriteCounter[];
  isFavorited: (locationId: string) => boolean;
  toggleFavorite: (locationId: string) => Promise<void>;
  refreshFavorites: () => Promise<void>;
  unreadNotificationsCount: number;
  refreshUnreadCount: () => Promise<void>;
  publicConfig: PublicConfigResponse | null;
  isSimulatedCheckoutAllowed: boolean;
}

const MobileContext = createContext<MobileContextValue | null>(null);

async function registerDevicePushTokenIfPossible() {
  if (Platform.OS === 'web') return;
  try {
    const existing = await Notifications.getPermissionsAsync();
    let finalStatus = existing.status;
    if (finalStatus !== 'granted') {
      const req = await Notifications.requestPermissionsAsync();
      finalStatus = req.status;
    }
    if (finalStatus !== 'granted') return;

    const projectId =
      Constants.expoConfig?.extra?.eas?.projectId ??
      Constants.easConfig?.projectId;

    const tokenRes = projectId
      ? await Notifications.getExpoPushTokenAsync({ projectId })
      : await Notifications.getExpoPushTokenAsync();

    if (tokenRes.data) {
      await saveStoredPushToken(tokenRes.data);
      await mobileFetch('/notifications/push-tokens', {
        method: 'POST',
        body: JSON.stringify({
          expoPushToken: tokenRes.data,
          platform: Platform.OS === 'ios' ? 'ios' : 'android',
          deviceName: Constants.deviceName ?? Platform.OS,
        }),
      });
    }
  } catch {
    // Simulator or unconfigured EAS projectId falls back cleanly to in-app notification inbox
  }
}

export function MobileProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [session, setSessionState] = useState<MobileAuthSession | null>(null);
  const [locale, setLocaleState] = useState<SupportedLocale>('en');
  const [locality, setLocality] = useState<ActiveLocation>(
    LAKHIMPUR_LOCALITIES[0] ?? {
      id: 'lakhimpur-sadar',
      labelEn: DEFAULT_LAUNCH_CITY.city,
      labelHi: 'लखीमपुर',
      city: DEFAULT_LAUNCH_CITY.city,
      lat: DEFAULT_LAUNCH_CITY.lat,
      lng: DEFAULT_LAUNCH_CITY.lng,
    },
  );
  const [radiusKm, setRadiusKm] = useState<number>(DEFAULT_LAUNCH_CITY.radiusKm);
  const [publicConfig, setPublicConfig] = useState<PublicConfigResponse | null>(
    null,
  );
  const [favorites, setFavorites] = useState<FavoriteCounter[]>([]);
  const [unreadNotificationsCount, setUnreadNotificationsCount] = useState(0);

  const syncUserPrefsToState = useCallback((user?: MobileAuthUser | null) => {
    if (!user) return;
    if (user.preferredLocale) {
      setLocaleState(user.preferredLocale);
    }
    if (user.preferredAddress && user.preferredLat != null && user.preferredLng != null) {
      setLocality({
        ...savedLocationLabel(user.preferredAddress),
        lat: user.preferredLat, lng: user.preferredLng, city: user.preferredCity ?? 'Lakhimpur',
      });
    } else if (user.preferredLocalityId) {
      const preset = LAKHIMPUR_LOCALITIES.find(
        (l) => l.id === user.preferredLocalityId,
      );
      if (preset) {
        setLocality(preset);
      }
    }
  }, []);

  const refreshProfile = useCallback(async (): Promise<MobileAuthUser | null> => {
    if (!session) return null;
    try {
      const profile = await mobileFetch<MobileAuthUser>('/auth/me');
      const current = await loadSecureSession();
      if (!current || current.user.id !== profile.id) return null;
      const next = { ...current, user: profile };
      await saveSecureSession(next);
      setSessionState(next);
      // A background refresh must preserve the local GPS or manual selection.
      return profile;
    } catch {
      return null;
    }
  }, [session, syncUserPrefsToState]);

  const updateProfile = useCallback(
    async (patch: {
      fullName?: string;
      email?: string;
      preferredLocale?: SupportedLocale;
      dietPreference?: UserDietPreference;
      preferredCity?: string | null;
      preferredLocalityId?: string | null;
      preferredAddress?: string | null;
      preferredLat?: number | null;
      preferredLng?: number | null;
      notificationsEnabled?: boolean;
    noticeVersion?: string;
    }): Promise<MobileAuthUser | null> => {
      const updated = await mobileFetch<MobileAuthUser>('/auth/me', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      if (session) {
        const next: MobileAuthSession = {
          ...session,
          user: { ...session.user, ...updated },
        };
        await saveSecureSession(next);
        setSessionState(next);
      }
      if ('preferredAddress' in patch || 'preferredLocalityId' in patch) {
        syncUserPrefsToState(updated);
      }
      return updated;
    },
    [session, syncUserPrefsToState],
  );

  const refreshFavorites = useCallback(async () => {
    if (!session) {
      setFavorites([]);
      return;
    }
    try {
      const rows = await mobileFetch<FavoriteCounter[]>('/favorites');
      setFavorites(Array.isArray(rows) ? rows : []);
    } catch {
      // Ignore transient error
    }
  }, [session]);

  const refreshUnreadCount = useCallback(async () => {
    if (!session) {
      setUnreadNotificationsCount(0);
      return;
    }
    try {
      const rows = await mobileFetch<Array<{ isRead: boolean }>>('/notifications');
      const unread = Array.isArray(rows) ? rows.filter((n) => !n.isRead).length : 0;
      setUnreadNotificationsCount(unread);
    } catch {
      // Ignore transient error
    }
  }, [session]);

  const toggleFavorite = useCallback(
    async (locationId: string) => {
      if (!session) return;
      const exists = favorites.some((f) => f.locationId === locationId);
      if (exists) {
        await mobileFetch(`/favorites/${locationId}`, { method: 'DELETE' });
      } else {
        await mobileFetch(`/favorites/${locationId}`, {
          method: 'POST',
          body: '{}',
        });
      }
      await refreshFavorites();
    },
    [session, favorites, refreshFavorites],
  );

  const isFavorited = useCallback(
    (locationId: string) => favorites.some((f) => f.locationId === locationId),
    [favorites],
  );

  useEffect(() => {
    bindSessionChangeListener(setSessionState);
    loadSecureSession()
      .then((s) => {
        setSessionState(s);
        syncUserPrefsToState(s?.user);
      })
      .finally(() => setReady(true));

    mobileFetch<PublicConfigResponse>('/config/public', { auth: false })
      .then((cfg) => {
        if (cfg && cfg.feeRule) {
          setPublicConfig(cfg);
        }
      })
      .catch(() => {
        setPublicConfig({
          businessModel: 'RESERVATION_FEE_MARKETPLACE',
          feeRule: DEFAULT_RESERVATION_FEE_CONFIG,
        });
      });
  }, [syncUserPrefsToState]);

  useEffect(() => {
    if (session?.user.id) {
      if (session.user.notificationsEnabled) void registerDevicePushTokenIfPossible();
      void refreshFavorites();
      void refreshUnreadCount();
    } else {
      if (ready && LAKHIMPUR_LOCALITIES[0]) setLocality(LAKHIMPUR_LOCALITIES[0]);
      setFavorites([]);
      setUnreadNotificationsCount(0);
    }
  }, [session?.user.id, session?.user.notificationsEnabled]);

  const isSimulatedCheckoutAllowed = Boolean(
    __DEV__ &&
      publicConfig &&
      (publicConfig.providerMode === 'simulated' ||
        (!publicConfig.providerMode &&
          publicConfig.paymentProvider === 'simulated_razorpay')),
  );

  const setSession = async (next: MobileAuthSession | null) => {
    await saveSecureSession(next);
    setSessionState(next);
    syncUserPrefsToState(next?.user);
  };

  const setLocale = async (loc: SupportedLocale) => {
    setLocaleState(loc);
    if (session) {
      try {
        await updateProfile({ preferredLocale: loc });
      } catch {
        // Non-blocking preference sync
      }
    }
  };

  const logout = async () => {
    const pushToken = await loadStoredPushToken();
    if (pushToken && session) {
      try {
        await mobileFetch('/notifications/push-tokens', {
          method: 'DELETE',
          body: JSON.stringify({ expoPushToken: pushToken }),
        });
      } catch {
        // Ignore cleanup failure
      }
    }
    if (session?.refreshToken) {
      try {
        await mobileFetch('/auth/logout', {
          method: 'POST',
          auth: false,
          body: JSON.stringify({ refreshToken: session.refreshToken }),
        });
      } catch {
        // Ignore network failure during logout
      }
    }
    await saveStoredPushToken(null);
    await setSession(null);
  };

  const deleteAccount = async () => {
    await mobileFetch<{ deleted: true; userId: string }>('/auth/me', {
      method: 'DELETE',
    });
    await saveStoredPushToken(null);
    await setSession(null);
  };

  return (
    <MobileContext.Provider
      value={{
        ready,
        session,
        setSession,
        refreshProfile,
        updateProfile,
        logout,
        deleteAccount,
        locale,
        setLocale,
        locality,
        setLocality,
        radiusKm,
        setRadiusKm,
        favorites,
        isFavorited,
        toggleFavorite,
        refreshFavorites,
        unreadNotificationsCount,
        refreshUnreadCount,
        publicConfig,
        isSimulatedCheckoutAllowed,
      }}
    >
      {children}
    </MobileContext.Provider>
  );
}

export function useMobile() {
  const ctx = useContext(MobileContext);
  if (!ctx) throw new Error('useMobile must be used within MobileProvider');
  return ctx;
}
