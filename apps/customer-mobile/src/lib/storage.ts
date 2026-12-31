import * as SecureStore from 'expo-secure-store';

export interface MobileAuthUser {
  id: string;
  email: string;
  emailVerified?: boolean;
  fullName: string;
  phone: string | null;
  phoneVerified: boolean;
  preferredLocale: 'en' | 'hi';
  dietPreference?: 'ALL' | 'VEG' | 'EGG' | 'NON_VEG';
  preferredCity?: string | null;
  preferredLocalityId?: string | null;
  preferredAddress?: string | null;
  preferredLat?: number | null;
  preferredLng?: number | null;
  notificationsEnabled?: boolean;
  referralCode?: string | null;
  hasPasswordSet?: boolean;
  hasGoogleLinked?: boolean;
  hasRedeemedReferral?: boolean;
  referredByFirstName?: string | null;
  referralCount?: number;
  stats?: {
    totalOrders: number;
    collectedOrders: number;
    rescuedUnits: number;
    moneySavedPaise: number;
    foodSavedKg: number;
    co2AvoidedKg: number;
  };
  role: string;
  createdAt?: string;
}

export interface MobileAuthSession {
  accessToken: string;
  refreshToken: string;
  user: MobileAuthUser;
}

const SESSION_KEY = 'dezzlr_mobile_auth_session_v1';
const PUSH_TOKEN_KEY = 'dezzlr_mobile_push_token_v1';

export async function loadSecureSession(): Promise<MobileAuthSession | null> {
  try {
    const raw = await SecureStore.getItemAsync(SESSION_KEY);
    return raw ? (JSON.parse(raw) as MobileAuthSession) : null;
  } catch {
    return null;
  }
}

export async function saveSecureSession(
  session: MobileAuthSession | null,
): Promise<void> {
  if (!session) {
    await SecureStore.deleteItemAsync(SESSION_KEY);
  } else {
    await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(session));
  }
}

export async function loadStoredPushToken(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(PUSH_TOKEN_KEY);
  } catch {
    return null;
  }
}

export async function saveStoredPushToken(token: string | null): Promise<void> {
  if (!token) {
    await SecureStore.deleteItemAsync(PUSH_TOKEN_KEY);
  } else {
    await SecureStore.setItemAsync(PUSH_TOKEN_KEY, token);
  }
}
