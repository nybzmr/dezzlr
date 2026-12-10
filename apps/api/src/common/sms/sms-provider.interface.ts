export interface SmsProvider {
  sendOtp(phoneE164: string, code: string): Promise<void>;
}

export const SMS_PROVIDER = Symbol('SMS_PROVIDER');
