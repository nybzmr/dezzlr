import React, { createContext, useContext, useEffect, useState } from 'react';
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import {
  DEFAULT_LAUNCH_CITY,
  DEFAULT_RESERVATION_FEE_CONFIG,
  LAKHIMPUR_LOCALITIES,
  SupportedLocale,
} from '@dezzlr/shared';
import {
  bindSessionChangeListener,
  mobileFetch,
  PublicConfigResponse,
} from '../lib/api';
import {
  loadSecureSession,
  loadStoredPushToken,
  MobileAuthSession,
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

export interface ActiveLocation {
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
  logout: () => Promise<void>;
  deleteAccount: () => Promise<void>;
  locale: SupportedLocale;
  setLocale: (loc: SupportedLocale) => Promise<void>;
  locality: ActiveLocation;
  setLocality: (loc: ActiveLocation) => void;
  radiusKm: number;
  setRadiusKm: (r: number) => void;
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

  useEffect(() => {
    bindSessionChangeListener(setSessionState);
    loadSecureSession()
      .then((s) => {
        setSessionState(s);
        if (s?.user.preferredLocale) {
          setLocaleState(s.user.preferredLocale);
        }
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
  }, []);

  useEffect(() => {
    if (session) {
      void registerDevicePushTokenIfPossible();
    }
  }, [session?.user.id]);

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
    if (next?.user.preferredLocale) {
      setLocaleState(next.user.preferredLocale);
    }
  };

  const setLocale = async (loc: SupportedLocale) => {
    setLocaleState(loc);
    if (session) {
      try {
        await mobileFetch('/auth/preferences', {
          method: 'PATCH',
          body: JSON.stringify({ preferredLocale: loc }),
        });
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
        logout,
        deleteAccount,
        locale,
        setLocale,
        locality,
        setLocality,
        radiusKm,
        setRadiusKm,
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
