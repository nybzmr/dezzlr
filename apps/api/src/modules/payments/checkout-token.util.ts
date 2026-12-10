import { z } from 'zod';
import { hmacSha256Base64Url, timingSafeEqualString } from '../../common/crypto';

export const CHECKOUT_TOKEN_TTL_SECONDS = 600; // 10 minutes

export interface CheckoutTokenPayload {
  attemptId: string;
  customerId: string;
  exp: number;
}

const checkoutTokenPayloadSchema = z.object({
  attemptId: z.string().uuid(),
  customerId: z.string().uuid(),
  exp: z.number().int().positive(),
});

/**
 * Signs a short-lived HMAC-SHA256 token authorizing hosted checkout for one payment attempt.
 */
export function signCheckoutToken(
  input: {
    attemptId: string;
    customerId: string;
    exp?: number;
  },
  secret: string,
  nowMs = Date.now(),
): string {
  const payload: CheckoutTokenPayload = {
    attemptId: input.attemptId,
    customerId: input.customerId,
    exp: input.exp ?? Math.floor(nowMs / 1000) + CHECKOUT_TOKEN_TTL_SECONDS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = hmacSha256Base64Url(secret, encoded);
  return `${encoded}.${sig}`;
}

/**
 * Verifies a hosted checkout token's HMAC signature, expiry, and optional attemptId match.
 */
export function verifyCheckoutToken(
  token: string,
  secret: string,
  expectedAttemptId?: string,
  nowMs = Date.now(),
): CheckoutTokenPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.trim().split('.');
  if (parts.length !== 2) return null;

  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = hmacSha256Base64Url(secret, encoded);
  if (!timingSafeEqualString(sig, expectedSig)) {
    return null;
  }

  try {
    const raw = Buffer.from(encoded, 'base64url').toString('utf8');
    const parsed = checkoutTokenPayloadSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return null;

    if (parsed.data.exp <= Math.floor(nowMs / 1000)) {
      return null;
    }
    if (expectedAttemptId && parsed.data.attemptId !== expectedAttemptId) {
      return null;
    }
    return parsed.data;
  } catch {
    return null;
  }
}
