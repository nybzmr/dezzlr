import { createHmac } from 'node:crypto';
import { TOTP } from 'otpauth';
import type { AppConfig } from '../../config/env';
import { Errors } from '../../common/errors';

export function factorRequired(config: AppConfig) {
  return config.NODE_ENV === 'production' || config.NODE_ENV === 'staging' || !!config.ADMIN_TOTP_SECRET;
}

// A single operator for the pilot. Never share one seed across administrators.
export function adminStep(config: AppConfig, id: string, token?: string, now = Date.now()) {
  const secret = config.ADMIN_TOTP_SECRET;
  if (!secret || id !== config.ADMIN_TOTP_USER_ID || !token || !/^\d{6}$/.test(token)) return null;
  const delta = new TOTP({secret, period:30, digits:6}).validate({token, timestamp:now, window:1});
  return delta === null ? null : Math.floor(now / 30000) + delta;
}

export function factorBinding(config: AppConfig, id: string) {
  if (!factorRequired(config)) return undefined;
  if (!config.ADMIN_TOTP_SECRET || config.ADMIN_TOTP_USER_ID !== id) {
    throw Errors.unauthorized('ADMIN_FACTOR_REQUIRED', 'Administrator authentication required');
  }
  return createHmac('sha256', config.JWT_ACCESS_SECRET)
    .update('admin-factor:' + id + ':' + config.ADMIN_TOTP_SECRET).digest('hex');
}

export function requireAdminSession(config: AppConfig, id: string, binding?: string) {
  if (factorRequired(config) && factorBinding(config, id) !== binding) {
    throw Errors.unauthorized('ADMIN_FACTOR_REQUIRED', 'Sign in again with your authenticator');
  }
}
