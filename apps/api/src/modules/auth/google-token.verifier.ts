import crypto from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import jwt from 'jsonwebtoken';
import { Errors } from '../../common/errors';
import { sha256Hex } from '../../common/crypto';
import { AppConfig } from '../../config/env';
import { APP_CONFIG } from '../../database/database.service';

export interface GoogleVerifiedIdentity {
  sub: string;
  email: string;
  fullName: string;
  avatarUrl: string | null;
}

interface GoogleJwk {
  kid: string;
  kty: string;
  alg?: string;
  use?: string;
  n: string;
  e: string;
}

interface GoogleClaims extends jwt.JwtPayload {
  sub?: string;
  email?: string;
  email_verified?: boolean | string;
  name?: string;
  picture?: string;
}

const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';

@Injectable()
export class GoogleTokenVerifier {
  private jwksCache: { keys: GoogleJwk[]; expiresAtMs: number } | null = null;

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  getAllowedAudiences(): string[] {
    return [
      this.config.GOOGLE_CLIENT_ID,
      this.config.GOOGLE_IOS_CLIENT_ID,
      this.config.GOOGLE_ANDROID_CLIENT_ID,
    ].filter((v): v is string => Boolean(v && v.trim().length > 0));
  }

  getEffectiveMode(): 'google' | 'simulated' | 'disabled' {
    const hasClientId = this.getAllowedAudiences().length > 0;
    if (
      this.config.GOOGLE_AUTH_MODE === 'google' ||
      (this.config.GOOGLE_AUTH_MODE === 'auto' && hasClientId)
    ) {
      return 'google';
    }
    if (this.config.NODE_ENV !== 'production') {
      return 'simulated';
    }
    return 'disabled';
  }

  private parseSimulatedDevToken(idToken: string): GoogleVerifiedIdentity {
    const raw = idToken.slice('dev-google:'.length).trim();
    if (!raw) {
      throw Errors.unauthorized('INVALID_GOOGLE_TOKEN', 'Malformed dev Google token');
    }
    let parsed: {
      email?: string;
      fullName?: string;
      sub?: string;
      picture?: string;
    };
    try {
      const normalized = raw.replace(/-/g, '+').replace(/_/g, '/');
      const json = Buffer.from(normalized, 'base64').toString('utf8');
      parsed = JSON.parse(json) as typeof parsed;
    } catch {
      throw Errors.unauthorized('INVALID_GOOGLE_TOKEN', 'Malformed dev Google payload');
    }

    const email = parsed.email?.trim().toLowerCase();
    if (!email || !email.includes('@')) {
      throw Errors.unauthorized('INVALID_GOOGLE_TOKEN', 'Google email is required');
    }

    const fullName =
      parsed.fullName?.trim() ||
      email
        .split('@')[0]!
        .replace(/[._-]+/g, ' ')
        .trim() ||
      'Dezzlr User';

    const sub = parsed.sub?.trim() || `dev-google-${sha256Hex(email).slice(0, 24)}`;
    return {
      sub,
      email,
      fullName,
      avatarUrl: parsed.picture?.trim() || null,
    };
  }

  private async fetchJwks(forceRefresh = false): Promise<GoogleJwk[]> {
    const now = Date.now();
    if (!forceRefresh && this.jwksCache && this.jwksCache.expiresAtMs > now) {
      return this.jwksCache.keys;
    }

    const res = await fetch(GOOGLE_JWKS_URL);
    if (!res.ok) {
      throw Errors.badGateway(
        'GOOGLE_JWKS_UNAVAILABLE',
        'Unable to reach Google public signing keys',
      );
    }

    const body = (await res.json()) as { keys?: GoogleJwk[] };
    const keys = Array.isArray(body.keys) ? body.keys : [];
    const cacheHeader = res.headers.get('cache-control') ?? '';
    const maxAgeMatch = cacheHeader.match(/max-age=(\d+)/i);
    const ttlMs = maxAgeMatch ? Number(maxAgeMatch[1]) * 1000 : 3600_000;
    this.jwksCache = {
      keys,
      expiresAtMs: now + Math.max(60_000, Math.min(ttlMs, 6 * 3600_000)),
    };
    return keys;
  }

  async verifyIdToken(idToken: string): Promise<GoogleVerifiedIdentity> {
    const mode = this.getEffectiveMode();
    if (mode === 'disabled') {
      throw Errors.forbidden(
        'GOOGLE_AUTH_DISABLED',
        'Google Sign-In is not configured on this server',
      );
    }

    if (idToken.startsWith('dev-google:')) {
      if (mode !== 'simulated' || this.config.NODE_ENV === 'production') {
        throw Errors.unauthorized(
          'INVALID_GOOGLE_TOKEN',
          'Simulated Google tokens are not accepted in live Google mode',
        );
      }
      return this.parseSimulatedDevToken(idToken);
    }

    const audiences = this.getAllowedAudiences();
    if (audiences.length === 0) {
      throw Errors.unauthorized(
        'GOOGLE_CLIENT_ID_MISSING',
        'GOOGLE_CLIENT_ID must be configured to verify live Google tokens',
      );
    }

    const decoded = jwt.decode(idToken, { complete: true });
    if (!decoded || typeof decoded === 'string' || decoded.header.alg !== 'RS256') {
      throw Errors.unauthorized('INVALID_GOOGLE_TOKEN', 'Invalid Google ID token format');
    }
    const kid = decoded.header.kid;
    if (!kid) {
      throw Errors.unauthorized('INVALID_GOOGLE_TOKEN', 'Google token missing key ID');
    }

    let keys = await this.fetchJwks(false);
    let matched = keys.find((k) => k.kid === kid && k.kty === 'RSA');
    if (!matched) {
      keys = await this.fetchJwks(true);
      matched = keys.find((k) => k.kid === kid && k.kty === 'RSA');
    }
    if (!matched) {
      throw Errors.unauthorized('INVALID_GOOGLE_TOKEN', 'Unknown Google signing key');
    }

    let claims: GoogleClaims;
    try {
      const publicKey = crypto.createPublicKey({
        key: matched as unknown as crypto.JsonWebKey,
        format: 'jwk',
      });
      claims = jwt.verify(idToken, publicKey, {
        algorithms: ['RS256'],
        issuer: ['https://accounts.google.com', 'accounts.google.com'],
        audience: audiences.length === 1 ? audiences[0] : (audiences as [string, ...string[]]),
      }) as GoogleClaims;
    } catch {
      throw Errors.unauthorized(
        'INVALID_GOOGLE_TOKEN',
        'Google ID token signature or audience verification failed',
      );
    }

    const verifiedFlag =
      claims.email_verified === true || claims.email_verified === 'true';
    if (!verifiedFlag || !claims.sub || !claims.email) {
      throw Errors.unauthorized(
        'GOOGLE_EMAIL_UNVERIFIED',
        'Google account must have a verified email address',
      );
    }

    return {
      sub: String(claims.sub),
      email: String(claims.email).toLowerCase().trim(),
      fullName: claims.name?.trim() || String(claims.email).split('@')[0]!,
      avatarUrl: claims.picture?.trim() || null,
    };
  }
}
