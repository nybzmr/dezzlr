import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { PublicConfigResponse } from './api';

export function buildSimulatedMobileGoogleToken(
  email: string,
  fullName?: string,
): string {
  const json = JSON.stringify({
    email: email.trim(),
    ...(fullName?.trim() ? { fullName: fullName.trim() } : {}),
  });
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  bytes.forEach((b) => {
    bin += String.fromCharCode(b);
  });
  const encoded = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `dev-google:${encoded}`;
}

export async function promptLiveMobileGoogleIdToken(
  googleAuth: NonNullable<PublicConfigResponse['googleAuth']>,
): Promise<{ status: 'success'; idToken: string } | { status: 'cancelled' } | { status: 'error'; message: string }> {
  const clientId =
    googleAuth.iosClientId || googleAuth.androidClientId || googleAuth.clientId;
  if (!clientId) {
    return { status: 'error', message: 'Google Client ID is not configured.' };
  }
  const redirectUri = Linking.createURL('/auth');
  const nonce = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const authUrl =
    `https://accounts.google.com/o/oauth2/v2/auth` +
    `?client_id=${encodeURIComponent(clientId)}` +
    `&redirect_uri=${encodeURIComponent(redirectUri)}` +
    `&response_type=id_token` +
    `&scope=${encodeURIComponent('openid email profile')}` +
    `&nonce=${encodeURIComponent(nonce)}`;
  const res = await WebBrowser.openAuthSessionAsync(authUrl, redirectUri);
  if (res.type !== 'success' || !res.url) {
    return { status: 'cancelled' };
  }
  const fragment = res.url.split('#')[1] ?? '';
  const params = new URLSearchParams(fragment);
  const idToken = params.get('id_token');
  if (!idToken) {
    return { status: 'error', message: 'No ID token returned from Google.' };
  }
  return { status: 'success', idToken };
}
