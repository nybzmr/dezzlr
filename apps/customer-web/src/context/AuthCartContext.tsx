import React, { createContext, useContext, useEffect, useState } from 'react';
import { DEFAULT_RESERVATION_FEE_CONFIG, SupportedLocale } from '@dezzlr/shared';
import {
  apiFetch,
  bindSessionListener,
  PublicConfigResponse,
  refreshViaCookie,
  setMemorySession,
  StoredSession,
} from '../lib/api';

export interface CartItem {
  listingId: string;
  title: string;
  imageUrl: string;
  unitDiscountedPaise: number;
  unitOriginalPaise: number;
  maxPerOrder: number;
  availableQty: number;
  quantity: number;
}

export interface CartState {
  locationId: string;
  locationName: string;
  businessName: string;
  items: CartItem[];
}

interface AuthCartContextValue {
  bootstrapping: boolean;
  session: StoredSession | null;
  setSession: (s: StoredSession | null) => void;
  locale: SupportedLocale;
  setLocale: (l: SupportedLocale) => void;
  publicConfig: PublicConfigResponse | null;
  isSimulatedCheckoutAllowed: boolean;
  logout: () => Promise<void>;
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

export function AuthCartProvider({ children }: { children: React.ReactNode }) {
  const [bootstrapping, setBootstrapping] = useState(true);
  const [session, setSessionState] = useState<StoredSession | null>(null);
  const [locale, setLocale] = useState<SupportedLocale>('en');
  const [cart, setCart] = useState<CartState | null>(null);
  const [publicConfig, setPublicConfig] = useState<PublicConfigResponse | null>(null);

  useEffect(() => {
    bindSessionListener((s) => {
      setSessionState(s);
      if (s?.user.preferredLocale) setLocale(s.user.preferredLocale);
    });
    void refreshViaCookie().finally(() => setBootstrapping(false));
    apiFetch<PublicConfigResponse>('/config/public', { auth: false })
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
    if (s?.user.preferredLocale) setLocale(s.user.preferredLocale);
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

  const replaceCart = (
    store: { locationId: string; locationName: string; businessName: string },
    item: Omit<CartItem, 'quantity'>,
    qty: number,
  ) => {
    setCart({
      ...store,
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
        items: cart.items.map((i) =>
          i.listingId === item.listingId ? { ...i, quantity: nextQty } : i,
        ),
      });
    } else {
      setCart({
        ...cart,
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
        locale,
        setLocale,
        publicConfig,
        isSimulatedCheckoutAllowed,
        logout,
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
