import crypto from 'node:crypto';

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const expected = Buffer.from(expectedHex, 'hex');
  const actual = crypto.scryptSync(password, salt, 64);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

export function sha256Hex(value: string | Buffer): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function hmacSha256Hex(secret: string, payload: string | Buffer): string {
  return crypto.createHmac('sha256', secret).update(payload).digest('hex');
}

export function hmacSha256Base64Url(
  secret: string,
  payload: string | Buffer,
): string {
  return crypto
    .createHmac('sha256', secret)
    .update(payload)
    .digest('base64url');
}

export function timingSafeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Computes a server-secret-keyed HMAC-SHA256 digest for a phone verification OTP.
 */
export function hashPhoneOtp(
  secret: string,
  userId: string,
  phoneE164: string,
  otp: string,
): string {
  return hmacSha256Hex(secret, `phone-otp:v1:${userId}:${phoneE164}:${otp}`);
}

/**
 * Verifies a phone verification OTP against its stored HMAC-SHA256 digest in constant time.
 */
export function verifyPhoneOtpHash(
  secret: string,
  userId: string,
  phoneE164: string,
  otp: string,
  expectedHash: string,
): boolean {
  const candidate = hashPhoneOtp(secret, userId, phoneE164, otp);
  return timingSafeEqualString(candidate, expectedHash);
}

/**
 * Computes a server-secret-keyed HMAC-SHA256 digest for an email verification OTP.
 */
export function hashEmailVerificationOtp(
  secret: string,
  otpId: string,
  userId: string,
  emailNormalized: string,
  otp: string,
): string {
  return hmacSha256Hex(
    secret,
    `email-otp:v1:${otpId}:${userId}:${emailNormalized}:${otp}`,
  );
}

/**
 * Verifies an email verification OTP against its stored HMAC-SHA256 digest in constant time.
 */
export function verifyEmailVerificationOtpHash(
  secret: string,
  otpId: string,
  userId: string,
  emailNormalized: string,
  otp: string,
  expectedHash: string,
): boolean {
  const candidate = hashEmailVerificationOtp(secret, otpId, userId, emailNormalized, otp);
  return timingSafeEqualString(candidate, expectedHash);
}

/**
 * Computes a server-secret-keyed HMAC-SHA256 digest for a password-reset or password-change OTP.
 */
export function hashPasswordResetOtp(
  secret: string,
  otpId: string,
  userId: string,
  channel: string,
  target: string,
  otp: string,
  purpose: 'PASSWORD_RESET' | 'PASSWORD_CHANGE' = 'PASSWORD_RESET',
): string {
  const prefix = purpose === 'PASSWORD_CHANGE' ? 'pwd-change-otp:v1' : 'pwd-reset-otp:v1';
  return hmacSha256Hex(secret, `${prefix}:${otpId}:${userId}:${channel}:${target}:${otp}`);
}

/**
 * Verifies a password-reset or password-change OTP against its stored HMAC-SHA256 digest in constant time.
 */
export function verifyPasswordResetOtpHash(
  secret: string,
  otpId: string,
  userId: string,
  channel: string,
  target: string,
  otp: string,
  expectedHash: string,
  purpose: 'PASSWORD_RESET' | 'PASSWORD_CHANGE' = 'PASSWORD_RESET',
): boolean {
  const candidate = hashPasswordResetOtp(
    secret,
    otpId,
    userId,
    channel,
    target,
    otp,
    purpose,
  );
  return timingSafeEqualString(candidate, expectedHash);
}

export function generatePickupCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(6);
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += alphabet[bytes[i]! % alphabet.length];
  }
  return out;
}

const AES_GCM_IV_BYTES = 12;
const AES_GCM_TAG_BYTES = 16;

function parseAes256KeyBase64(keyBase64: string): Buffer {
  const trimmed = keyBase64.trim();
  if (!trimmed || !/^[A-Za-z0-9+/=]+$/.test(trimmed)) {
    throw new Error('PAYOUT_DATA_KEY must be a valid base64 string');
  }
  const key = Buffer.from(trimmed, 'base64');
  if (key.length !== 32) {
    throw new Error('PAYOUT_DATA_KEY must decode to exactly 32 bytes');
  }
  return key;
}

/**
 * Encrypts a string using AES-256-GCM with a random 12-byte IV.
 * Output layout: iv (12 bytes) || authTag (16 bytes) || ciphertext.
 */
export function encryptField(plaintext: string, keyBase64: string): Buffer {
  const key = parseAes256KeyBase64(keyBase64);
  const iv = crypto.randomBytes(AES_GCM_IV_BYTES);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, ciphertext]);
}

/**
 * Decrypts a buffer produced by encryptField (iv + tag + ciphertext).
 */
export function decryptField(payload: Buffer, keyBase64: string): string {
  const key = parseAes256KeyBase64(keyBase64);
  if (!Buffer.isBuffer(payload) || payload.length < AES_GCM_IV_BYTES + AES_GCM_TAG_BYTES) {
    throw new Error('Encrypted payload is malformed or truncated');
  }
  const iv = payload.subarray(0, AES_GCM_IV_BYTES);
  const tag = payload.subarray(AES_GCM_IV_BYTES, AES_GCM_IV_BYTES + AES_GCM_TAG_BYTES);
  const ciphertext = payload.subarray(AES_GCM_IV_BYTES + AES_GCM_TAG_BYTES);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return plaintext.toString('utf8');
}
