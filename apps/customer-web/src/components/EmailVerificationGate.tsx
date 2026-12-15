import { useEffect, useState } from 'react';
import { Mail, ShieldCheck } from 'lucide-react';
import { SupportedLocale } from '@dezzlr/shared';
import { AsyncButton } from '@dezzlr/shared-ui';
import { ApiError, apiFetch } from '../lib/api';
import { t } from '../lib/translations';

interface RequestEmailOtpResponse {
  sent: boolean;
  email: string;
  expiresAt: string;
}

interface VerifyEmailOtpResponse {
  email: string;
  emailVerified: boolean;
}

export function EmailVerificationGate({
  initialEmail,
  locale,
  allowEmailEdit = true,
  onVerified,
  onCancel,
  cancelLabel,
}: {
  initialEmail: string;
  locale: SupportedLocale;
  allowEmailEdit?: boolean;
  onVerified: (verifiedEmail: string) => Promise<void> | void;
  onCancel?: () => void;
  cancelLabel?: string;
}) {
  const [email, setEmail] = useState(initialEmail);
  const [otp, setOtp] = useState('');
  const [sentEmail, setSentEmail] = useState<string | null>(null);
  const [cooldownSec, setCooldownSec] = useState(0);
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (cooldownSec <= 0) return undefined;
    const timer = window.setInterval(() => {
      setCooldownSec((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownSec]);

  const handleRequestOtp = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setSending(true);
    setError('');
    try {
      const res = await apiFetch<RequestEmailOtpResponse>('/auth/email/request-otp', {
        method: 'POST',
        body: JSON.stringify({
          ...(allowEmailEdit && email.trim() ? { email: email.trim() } : {}),
        }),
      });
      setSentEmail(res.email);
      setEmail(res.email);
      setCooldownSec(30);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not send email OTP');
    } finally {
      setSending(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = sentEmail ?? email.trim();
    if (!target) return;
    setVerifying(true);
    setError('');
    try {
      const res = await apiFetch<VerifyEmailOtpResponse>('/auth/email/verify-otp', {
        method: 'POST',
        body: JSON.stringify({ email: target, otp: otp.trim() }),
      });
      await onVerified(res.email);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Email verification failed');
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="space-y-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs">
      <div className="flex items-start gap-2.5">
        <Mail className="mt-0.5 h-4 w-4 shrink-0 text-amber-800" />
        <div>
          <div className="font-extrabold text-amber-950">
            {t(locale, 'verifyEmailPromptTitle')}
          </div>
          <p className="mt-0.5 text-amber-900">
            {t(locale, 'verifyEmailPromptSubtitle')}
          </p>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 font-semibold text-red-700">
          {error}
        </div>
      )}

      {!sentEmail ? (
        <form onSubmit={(e) => void handleRequestOtp(e)} className="space-y-2.5">
          <input
            type="email"
            required
            disabled={!allowEmailEdit || sending}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            className="w-full rounded-xl border border-amber-300 bg-white px-3 py-2 text-base font-medium disabled:bg-amber-100/50 sm:text-xs"
          />
          <div className="flex gap-2">
            {onCancel && (
              <button
                type="button"
                disabled={sending}
                onClick={onCancel}
                className="rounded-xl border border-stone-300 bg-white px-3.5 py-2 font-bold text-stone-700 disabled:opacity-50"
              >
                {cancelLabel ?? t(locale, 'cancel')}
              </button>
            )}
            <AsyncButton
              type="submit"
              busy={sending}
              busyLabel={t(locale, 'sendingOtp')}
              className="flex-1 justify-center rounded-xl bg-[#0B5D3B] py-2 font-extrabold text-white hover:bg-[#094C30]"
            >
              {t(locale, 'sendOtp')}
            </AsyncButton>
          </div>
        </form>
      ) : (
        <form onSubmit={(e) => void handleVerifyOtp(e)} className="space-y-2.5">
          <div className="flex items-center justify-between text-[11px] font-medium text-amber-950">
            <span>
              {t(locale, 'otpSentTo')} <strong>{sentEmail}</strong>
            </span>
            {allowEmailEdit && (
              <button
                type="button"
                disabled={sending || verifying}
                onClick={() => {
                  setSentEmail(null);
                  setOtp('');
                  setError('');
                }}
                className="font-bold text-[#0B5D3B] underline disabled:opacity-50"
              >
                Change email
              </button>
            )}
          </div>
          <input
            type="text"
            inputMode="numeric"
            required
            disabled={verifying}
            maxLength={6}
            pattern="\d{6}"
            value={otp}
            onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
            placeholder={t(locale, 'otpPlaceholder')}
            className="w-full rounded-xl border border-amber-300 bg-white px-3 py-2 text-center font-mono text-base font-extrabold tracking-widest sm:text-sm"
          />
          <div className="flex gap-2">
            {onCancel && (
              <button
                type="button"
                disabled={sending || verifying}
                onClick={onCancel}
                className="rounded-xl border border-stone-300 bg-white px-3 py-2 font-bold text-stone-700 disabled:opacity-50"
              >
                {cancelLabel ?? t(locale, 'cancel')}
              </button>
            )}
            <button
              type="button"
              disabled={sending || verifying || cooldownSec > 0}
              onClick={() => void handleRequestOtp()}
              className="rounded-xl border border-amber-300 bg-white px-3 py-2 font-bold text-amber-900 disabled:opacity-50"
            >
              {cooldownSec > 0 ? `Resend (${cooldownSec}s)` : t(locale, 'resendOtp')}
            </button>
            <AsyncButton
              type="submit"
              busy={verifying}
              busyLabel={t(locale, 'verifyingOtp')}
              disabled={otp.length !== 6}
              className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-[#0B5D3B] py-2 font-extrabold text-white hover:bg-[#094C30] disabled:opacity-50"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              Verify Email
            </AsyncButton>
          </div>
        </form>
      )}
    </div>
  );
}
