export type EmailOtpPurpose =
  | 'PASSWORD_RESET'
  | 'PASSWORD_CHANGE'
  | 'EMAIL_VERIFICATION';

export interface EmailOtpMeta {
  fullName?: string;
  expiresInMinutes?: number;
  purpose?: EmailOtpPurpose;
}

export interface EmailSecurityNotice {
  fullName?: string;
  title: string;
  body: string;
}

export interface EmailProvider {
  sendPasswordResetOtp(
    email: string,
    code: string,
    meta?: EmailOtpMeta,
  ): Promise<void>;
  sendSecurityNotice?(
    email: string,
    notice: EmailSecurityNotice,
  ): Promise<void>;
}

export const EMAIL_PROVIDER = Symbol('EMAIL_PROVIDER');

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function formatOtpEmailContent(
  code: string,
  meta?: EmailOtpMeta,
): { subject: string; text: string; html: string; purpose: EmailOtpPurpose } {
  const purpose: EmailOtpPurpose = meta?.purpose ?? 'PASSWORD_RESET';
  const expiresMin = meta?.expiresInMinutes ?? 10;
  const greeting = meta?.fullName ? `Hi ${meta.fullName},` : 'Hello,';
  const safeGreeting = escapeHtml(greeting);
  const safeCode = escapeHtml(code);

  if (purpose === 'EMAIL_VERIFICATION') {
    const subject = `Verify your Dezzlr email address: ${code}`;
    const text = `${greeting}\n\nUse this verification code to confirm your Dezzlr email address: ${code}\n\nThis code expires in ${expiresMin} minutes. If you did not create or update a Dezzlr account, you can safely ignore this email.`;
    const html = `<p>${safeGreeting}</p><p>Use this verification code to confirm your Dezzlr email address:</p><p style="font-size:24px;font-weight:bold;letter-spacing:4px;">${safeCode}</p><p>This code expires in ${expiresMin} minutes. If you did not create or update a Dezzlr account, you can safely ignore this email.</p>`;
    return { subject, text, html, purpose };
  }

  if (purpose === 'PASSWORD_CHANGE') {
    const subject = `Confirm your Dezzlr password change: ${code}`;
    const text = `${greeting}\n\nUse this security code to confirm changing your Dezzlr account password: ${code}\n\nThis code expires in ${expiresMin} minutes. If you did not request this in your account settings, change your password and review your account immediately.`;
    const html = `<p>${safeGreeting}</p><p>Use this security code to confirm changing your Dezzlr account password:</p><p style="font-size:24px;font-weight:bold;letter-spacing:4px;">${safeCode}</p><p>This code expires in ${expiresMin} minutes. If you did not request this in your account settings, secure your account immediately.</p>`;
    return { subject, text, html, purpose };
  }

  const subject = `Your Dezzlr password reset code: ${code}`;
  const text = `${greeting}\n\nYour Dezzlr password reset verification code is: ${code}\n\nThis code expires in ${expiresMin} minutes. If you did not request a password reset, you can safely ignore this email.`;
  const html = `<p>${safeGreeting}</p><p>Your Dezzlr password reset verification code is:</p><p style="font-size:24px;font-weight:bold;letter-spacing:4px;">${safeCode}</p><p>This code expires in ${expiresMin} minutes. If you did not request a password reset, you can safely ignore this email.</p>`;
  return { subject, text, html, purpose };
}

export function formatSecurityNoticeContent(notice: EmailSecurityNotice): {
  subject: string;
  text: string;
  html: string;
} {
  const greeting = notice.fullName ? `Hi ${notice.fullName},` : 'Hello,';
  return {
    subject: `Dezzlr Security Notice: ${notice.title}`,
    text: `${greeting}\n\n${notice.body}\n\nIf you did not authorize this change, reset your password immediately from Dezzlr.`,
    html: `<p>${escapeHtml(greeting)}</p><p>${escapeHtml(notice.body)}</p><p>If you did not authorize this change, reset your password immediately from Dezzlr.</p>`,
  };
}
