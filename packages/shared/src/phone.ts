const INDIAN_MOBILE_RE = /^(?:\+91|91|0)?([6-9]\d{9})$/;

/**
 * Normalizes an Indian mobile phone number to E.164 (`+91XXXXXXXXXX`).
 * Accepts 10-digit, 0-prefixed, 91-prefixed, and +91-prefixed forms.
 * Rejects any other number format.
 */
export function normalizeIndianPhone(input: string): string {
  if (typeof input !== 'string') {
    throw new Error('Phone number must be a string');
  }
  const trimmed = input.trim();
  if (!trimmed || trimmed.startsWith('-') || trimmed.endsWith('-') || trimmed.includes('--')) {
    throw new Error('Invalid Indian mobile phone number');
  }
  const compact = trimmed.replace(/[\s-]+/g, '');
  const match = INDIAN_MOBILE_RE.exec(compact);
  if (!match || !match[1]) {
    throw new Error(
      'Invalid Indian mobile phone number; expected 10 digits with optional 0, 91, or +91 prefix',
    );
  }
  return `+91${match[1]}`;
}
