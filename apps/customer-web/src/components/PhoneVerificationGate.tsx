import { useState } from 'react';
import { Phone, ShieldCheck } from 'lucide-react';
import { SupportedLocale } from '@dezzlr/shared';
import { ApiError, apiFetch } from '../lib/api';
import { t } from '../lib/translations';

interface RequestOtpResponse {
  sent: boolean;
  phone: string;
  expiresAt: string;
  devOtpPreview?: string;
}

interface VerifyOtpResponse {
  phone: string;
  phoneVerified: boolean;
}

export function PhoneVerificationGate({
  initialPhone,
  locale,
  onVerified,
  onCancel,
}: {
  initialPhone?: string | null;
  locale: SupportedLocale;
  onVerified: (verifiedPhone: string) => Promise<void> | void;
  onCancel?: () => void;
}) {
  const [phone, setPhone] = useState(initialPhone ?? '');
  const [otp, setOtp] = useState('');
  const [sentPhone, setSentPhone] = useState<string | null>(null);
  const [devOtpPreview, setDevOtpPreview] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState('');

  const handleRequestOtp = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setSending(true);
    setError('');
    try {
      const res = await apiFetch<RequestOtpResponse>('/auth/phone/request-otp', {
        method: 'POST',
        body: JSON.stringify({ phone }),
      });
      setSentPhone(res.phone);
      setPhone(res.phone);
      setDevOtpPreview(import.meta.env.DEV && res.devOtpPreview ? res.devOtpPreview : null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t(locale, 'otpSendFailed'));
    } finally {
      setSending(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sentPhone) return;
    setVerifying(true);
    setError('');
    try {
      const res = await apiFetch<VerifyOtpResponse>('/auth/phone/verify-otp', {
        method: 'POST',
        body: JSON.stringify({ phone: sentPhone, otp }),
      });
      await onVerified(res.phone);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t(locale, 'otpVerifyFailed'));
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="mt-3 space-y-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs">
      <div className="flex items-start gap-2">
        <Phone className="mt-0.5 h-4 w-4 shrink-0 text-amber-800" />
        <div>
          <div className="font-bold text-amber-950">{t(locale, 'verifyPhoneTitle')}</div>
          <p className="mt-0.5 text-amber-900">{t(locale, 'verifyPhoneSubtitle')}</p>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-red-700">
          {error}
        </div>
      )}

      {!sentPhone ? (
        <form onSubmit={handleRequestOtp} className="space-y-2">
          <input
            type="tel"
            required
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder={t(locale, 'phonePlaceholder')}
            className="w-full rounded-lg border border-amber-300 bg-white px-2.5 py-2 text-xs focus:border-emerald-700 focus:outline-none"
          />
          <div className="flex gap-2">
            {onCancel && (
              <button
                type="button"
                onClick={onCancel}
                className="rounded-lg border border-stone-300 bg-white px-3 py-2 font-semibold text-stone-700"
              >
                {t(locale, 'cancel')}
              </button>
            )}
            <button
              type="submit"
              disabled={sending}
              className="flex-1 rounded-lg bg-emerald-800 py-2 font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {sending ? t(locale, 'sendingOtp') : t(locale, 'sendOtp')}
            </button>
          </div>
        </form>
      ) : (
        <form onSubmit={handleVerifyOtp} className="space-y-2">
          <div className="flex items-center justify-between text-[11px] font-medium text-amber-950">
            <span>
              {t(locale, 'otpSentTo')} <strong>{sentPhone}</strong>
            </span>
            <button
              type="button"
              onClick={() => {
                setSentPhone(null);
                setOtp('');
                setDevOtpPreview(null);
                setError('');
              }}
              className="font-semibold text-emerald-800 underline"
            >
              {t(locale, 'changeNumber')}
            </button>
          </div>
          {devOtpPreview && (
            <div className="rounded bg-white px-2 py-1 font-mono text-[11px] text-emerald-900">
              {t(locale, 'devOtpHint')}: <strong>{devOtpPreview}</strong>
            </div>
          )}
          <input
            type="text"
            inputMode="numeric"
            required
            maxLength={6}
            pattern="\d{6}"
            value={otp}
            onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
            placeholder={t(locale, 'otpPlaceholder')}
            className="w-full rounded-lg border border-amber-300 bg-white px-2.5 py-2 font-mono text-sm tracking-widest focus:border-emerald-700 focus:outline-none"
          />
          <div className="flex gap-2">
            <button
              type="button"
              disabled={sending}
              onClick={() => void handleRequestOtp()}
              className="rounded-lg border border-amber-300 bg-white px-3 py-2 font-semibold text-amber-900 disabled:opacity-50"
            >
              {t(locale, 'resendOtp')}
            </button>
            <button
              type="submit"
              disabled={verifying || otp.length !== 6}
              className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-emerald-800 py-2 font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              {verifying ? t(locale, 'verifyingOtp') : t(locale, 'verifyAndRetryReserve')}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
