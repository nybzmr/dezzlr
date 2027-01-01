import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  DEFAULT_LAUNCH_CITY,
  savedLocationLabel,
  DEFAULT_RESERVATION_FEE_CONFIG,
  DietaryType,
  LAKHIMPUR_LOCALITIES,
  LocalityPreset,
  SupportedLocale,
  UserDietPreference,
} from '@dezzlr/shared';
import {
  apiFetch,
  bindSessionListener,
  FavoriteCounter,
  PublicConfigResponse,
  refreshViaCookie,
  setMemorySession,
  StoredSession,
  StoredUserProfile,
} from '../lib/api';

interface CartItem {
  listingId: string;
  feeRule: PublicConfigResponse['feeRule'];
  title: string;
  imageUrl: string;
  dietaryType?: DietaryType | string;
  listingType?: string;
  portionLabel?: string | null;
  pickupStart: string;
  pickupEnd: string;
  unitDiscountedPaise: number;
  unitOriginalPaise: number;
  maxPerOrder: number;
  availableQty: number;
  quantity: number;
}

interface CartState {
  locationId: string;
  locationName: string;
  businessName: string;
  items: CartItem[];
  feeRule: PublicConfigResponse['feeRule'];
}

interface ActiveLocation {
  id: string;
  labelEn: string;
  labelHi: string;
  city: string;
  lat: number;
  lng: number;
  address?: string | null;
}

interface AuthCartContextValue {
  bootstrapping: boolean;
  session: StoredSession | null;
  setSession: (s: StoredSession | null) => void;
  refreshProfile: () => Promise<StoredUserProfile | null>;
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
  }) => Promise<StoredUserProfile | null>;
  locale: SupportedLocale;
  setLocale: (l: SupportedLocale) => void;
  coords: ActiveLocation;
  setCoords: (next: ActiveLocation) => void;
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
  logout: () => Promise<void>;
  deleteAccount: () => Promise<void>;
  cart: CartState | null;
  addToCart: (
    store: { locationId: string; locationName: string; businessName: string },
    item: Omit<CartItem, 'quantity'>,
    qty: number,
  ) => { conflictStore?: string };
  replaceCart: (
    store: { locationId: string; locationName: string; businessName: string },
    item: Omit<CartItem, 'quantity'>,
    qty: number,
  ) => void;
  updateCartQty: (listingId: string, qty: number) => void;
  clearCart: () => void;
}

const AuthCartContext = createContext<AuthCartContextValue | null>(null);

const DEFAULT_LOC: ActiveLocation = LAKHIMPUR_LOCALITIES[0]
  ? {
      id: LAKHIMPUR_LOCALITIES[0].id,
      labelEn: LAKHIMPUR_LOCALITIES[0].labelEn,
      labelHi: LAKHIMPUR_LOCALITIES[0].labelHi,
      city: LAKHIMPUR_LOCALITIES[0].city,
      lat: LAKHIMPUR_LOCALITIES[0].lat,
      lng: LAKHIMPUR_LOCALITIES[0].lng,
    }
  : {
      id: 'default',
      labelEn: DEFAULT_LAUNCH_CITY.city,
      labelHi: 'लखीमपुर',
      city: DEFAULT_LAUNCH_CITY.city,
      lat: DEFAULT_LAUNCH_CITY.lat,
      lng: DEFAULT_LAUNCH_CITY.lng,
    };

function findLocalityById(id?: string | null): LocalityPreset | undefined {
  if (!id) return undefined;
  return LAKHIMPUR_LOCALITIES.find((p) => p.id === id);
}

const CART_STORAGE_KEY = 'dezzlr_customer_cart_v1';

function readStoredCart(): CartState | null {
  try {
    const raw = window.sessionStorage.getItem(CART_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CartState;
    if (!parsed || !parsed.locationId || !Array.isArray(parsed.items)) return null;
    return parsed.items.length > 0 ? parsed : null;
  } catch {
    return null;
  }
}

export function AuthCartProvider({ children }: { children: React.ReactNode }) {
  const [bootstrapping, setBootstrapping] = useState(true);
  const [session, setSessionState] = useState<StoredSession | null>(null);
  const [locale, setLocaleState] = useState<SupportedLocale>('en');
  const [coords, setCoords] = useState<ActiveLocation>(DEFAULT_LOC);
  const [radiusKm, setRadiusKm] = useState<number>(DEFAULT_LAUNCH_CITY.radiusKm);
  const [favorites, setFavorites] = useState<FavoriteCounter[]>([]);
  const [unreadNotificationsCount, setUnreadNotificationsCount] = useState(0);
  const [cart, setCart] = useState<CartState | null>(() => readStoredCart());
  const [publicConfig, setPublicConfig] = useState<PublicConfigResponse | null>(null);

  useEffect(() => {
    try {
      if (cart && cart.items.length > 0) {
        window.sessionStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
      } else {
        window.sessionStorage.removeItem(CART_STORAGE_KEY);
      }
    } catch {
      // Ignore storage quota / privacy mode failures
    }
  }, [cart]);

  const syncUserToLocalState = useCallback((user: StoredUserProfile) => {
    if (user.preferredLocale) setLocaleState(user.preferredLocale);
    if (
      user.preferredAddress &&
      user.preferredLat !== undefined &&
      user.preferredLat !== null &&
      user.preferredLng !== undefined &&
      user.preferredLng !== null
    ) {
      setCoords({
        id: user.preferredLocalityId || 'custom',
        ...savedLocationLabel(user.preferredAddress),
        city: user.preferredCity || DEFAULT_LAUNCH_CITY.city,
        lat: Number(user.preferredLat),
        lng: Number(user.preferredLng),
        address: savedLocationLabel(user.preferredAddress).labelEn,
      });
      return;
    }
    const matched = findLocalityById(user.preferredLocalityId);
    if (matched) {
      setCoords({
        id: matched.id,
        labelEn: matched.labelEn,
        labelHi: matched.labelHi,
        city: matched.city,
        lat: matched.lat,
        lng: matched.lng,
        address: null,
      });
    }
  }, []);

  const refreshFavorites = useCallback(async () => {
    try {
      const rows = await apiFetch<FavoriteCounter[]>('/favorites');
      setFavorites(rows);
    } catch {
      setFavorites([]);
    }
  }, []);

  const refreshUnreadCount = useCallback(async () => {
    try {
      const rows = await apiFetch<Array<{ isRead: boolean }>>('/notifications');
      setUnreadNotificationsCount(rows.filter((n) => !n.isRead).length);
    } catch {
      setUnreadNotificationsCount(0);
    }
  }, []);

  const refreshProfile = useCallback(async (): Promise<StoredUserProfile | null> => {
    try {
      const profile = await apiFetch<StoredUserProfile>('/auth/me');
      setSessionState((prev) => {
        if (!prev) return prev;
        const next: StoredSession = { ...prev, user: profile };
        setMemorySession(next);
        return next;
      });
      // Refresh account data without overwriting an in-session location choice.
      return profile;
    } catch {
      return null;
    }
  }, [syncUserToLocalState]);

  useEffect(() => {
    let active = true;
    bindSessionListener((s) => {
      if (!active) return;
      setSessionState(s);
      if (s?.user) {
        syncUserToLocalState(s.user);
      } else {
        setFavorites([]);
        setUnreadNotificationsCount(0);
      }
    });
    void refreshViaCookie()
      .then((s) => {
        if (active && s) {
          void refreshProfile();
        }
      })
      .finally(() => {
        if (active) setBootstrapping(false);
      });
    apiFetch<PublicConfigResponse>('/config/public', { auth: false })
      .then((cfg) => {
        if (active && cfg && cfg.feeRule) {
          setPublicConfig(cfg);
        }
      })
      .catch(() => {
        if (active) {
          setPublicConfig({
            businessModel: 'RESERVATION_FEE_MARKETPLACE',
            feeRule: DEFAULT_RESERVATION_FEE_CONFIG,
          });
        }
      });
    return () => {
      active = false;
    };
  }, [refreshProfile, syncUserToLocalState]);

  useEffect(() => {
    if (session?.user?.id) {
      void refreshFavorites();
      void refreshUnreadCount();
    }
  }, [session?.user?.id, refreshFavorites, refreshUnreadCount]);

  const isSimulatedCheckoutAllowed = Boolean(
    import.meta.env.DEV &&
      publicConfig &&
      (publicConfig.providerMode === 'simulated' ||
        (!publicConfig.providerMode &&
          publicConfig.paymentProvider === 'simulated_razorpay')),
  );

  const setSession = (s: StoredSession | null) => {
    setMemorySession(s);
    setSessionState(s);
    if (s?.user) {
      syncUserToLocalState(s.user);
      void refreshProfile();
    } else {
      setCoords(DEFAULT_LOC);
      setFavorites([]);
      setUnreadNotificationsCount(0);
    }
  };

  const updateProfile = async (patch: {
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
  }): Promise<StoredUserProfile | null> => {
    const updated = await apiFetch<StoredUserProfile>('/auth/me', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    setSessionState((prev) => {
      if (!prev) return prev;
      const next: StoredSession = { ...prev, user: updated };
      setMemorySession(next);
      return next;
    });
    if ('preferredAddress' in patch || 'preferredLocalityId' in patch) syncUserToLocalState(updated);
    return updated;
  };

  const setLocale = (nextLocale: SupportedLocale) => {
    setLocaleState(nextLocale);
    if (session) {
      void updateProfile({ preferredLocale: nextLocale }).catch(() => null);
    }
  };

  const isFavorited = useCallback(
    (locationId: string) => favorites.some((f) => f.locationId === locationId),
    [favorites],
  );

  const toggleFavorite = async (locationId: string) => {
    if (!session) return;
    if (isFavorited(locationId)) {
      await apiFetch(`/favorites/${locationId}`, { method: 'DELETE' });
    } else {
      await apiFetch(`/favorites/${locationId}`, { method: 'POST' });
    }
    await refreshFavorites();
  };

  const logout = async () => {
    try {
      await apiFetch('/auth/logout', {
        method: 'POST',
        auth: false,
        body: JSON.stringify({}),
      });
    } catch {
      // Ignore network errors during logout
    }
    setSession(null);
    setCart(null);
  };

  const deleteAccount = async () => {
    await apiFetch('/auth/me', { method: 'DELETE' });
    setSession(null);
    setCart(null);
  };

  const replaceCart = (
    store: { locationId: string; locationName: string; businessName: string },
    item: Omit<CartItem, 'quantity'>,
    qty: number,
  ) => {
    setCart({
      ...store,
      feeRule: item.feeRule,
      items: [{ ...item, quantity: Math.min(qty, item.maxPerOrder, item.availableQty) }],
    });
  };

  const addToCart = (
    store: { locationId: string; locationName: string; businessName: string },
    item: Omit<CartItem, 'quantity'>,
    qty: number,
  ): { conflictStore?: string } => {
    if (cart && cart.locationId !== store.locationId && cart.items.length > 0) {
      return { conflictStore: `${cart.businessName} (${cart.locationName})` };
    }
    if (!cart || cart.locationId !== store.locationId) {
      replaceCart(store, item, qty);
      return {};
    }
    const existing = cart.items.find((i) => i.listingId === item.listingId);
    const maxCap = Math.min(item.maxPerOrder, item.availableQty);
    if (existing) {
      const nextQty = Math.min(maxCap, existing.quantity + qty);
      setCart({
        ...cart,
        feeRule: item.feeRule,
        items: cart.items.map((i) =>
          i.listingId === item.listingId ? { ...item, quantity: nextQty } : i,
        ),
      });
    } else {
      setCart({
        ...cart,
        feeRule: item.feeRule,
        items: [...cart.items, { ...item, quantity: Math.min(maxCap, qty) }],
      });
    }
    return {};
  };

  const updateCartQty = (listingId: string, qty: number) => {
    if (!cart) return;
    if (qty <= 0) {
      const remaining = cart.items.filter((i) => i.listingId !== listingId);
      setCart(remaining.length > 0 ? { ...cart, items: remaining } : null);
      return;
    }
    setCart({
      ...cart,
      items: cart.items.map((i) =>
        i.listingId === listingId
          ? { ...i, quantity: Math.min(i.maxPerOrder, i.availableQty, qty) }
          : i,
      ),
    });
  };

  const clearCart = () => setCart(null);

  return (
    <AuthCartContext.Provider
      value={{
        bootstrapping,
        session,
        setSession,
        refreshProfile,
        updateProfile,
        locale,
        setLocale,
        coords,
        setCoords,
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
        logout,
        deleteAccount,
        cart,
        addToCart,
        replaceCart,
        updateCartQty,
        clearCart,
      }}
    >
      {children}
    </AuthCartContext.Provider>
  );
}

export function useAuthCart() {
  const ctx = useContext(AuthCartContext);
  if (!ctx) throw new Error('useAuthCart must be used inside AuthCartProvider');
  return ctx;
}
