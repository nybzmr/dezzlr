import { z } from 'zod';
import {
  hmacSha256Base64Url,
  sha256Hex,
  timingSafeEqualString,
} from '../../common/crypto';

export interface QrPayload {
  v: 1;
  oid: string;
  mid: string;
  lid: string;
  uid: string;
  nonce: string;
  exp: number;
}

const qrPayloadSchema = z.object({
  v: z.literal(1),
  oid: z.string().uuid(),
  mid: z.string().uuid(),
  lid: z.string().uuid(),
  uid: z.string().uuid(),
  nonce: z.string().length(32),
  exp: z.number().int().positive(),
});

export function signQrToken(payload: QrPayload, secret: string): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = hmacSha256Base64Url(secret, encoded);
  return `DZ1.${encoded}.${sig}`;
}

export function hashQrToken(token: string): string {
  return sha256Hex(token);
}

export function verifyAndDecodeQrToken(
  token: string,
  secret: string,
): QrPayload | null {
  const parts = token.trim().split('.');
  if (parts.length !== 3 || parts[0] !== 'DZ1') {
    return null;
  }
  const encoded = parts[1];
  const sig = parts[2];
  if (!encoded || !sig) return null;

  const expectedSig = hmacSha256Base64Url(secret, encoded);
  if (!timingSafeEqualString(sig, expectedSig)) {
    return null;
  }

  try {
    const json = Buffer.from(encoded, 'base64url').toString('utf8');
    const parsed = qrPayloadSchema.safeParse(JSON.parse(json));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
