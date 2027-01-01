import { useEffect, useState } from 'react';
import { Phone, ShieldCheck } from 'lucide-react';
import { SupportedLocale } from '@dezzlr/shared';
import { AsyncButton } from '@dezzlr/shared-ui';
import { ApiError, apiFetch } from '../lib/api';
import { t } from '../lib/translations';

interface RequestOtpResponse {
  sent: boolean;
  phone: string;
  expiresAt: string;
}

interface VerifyOtpResponse {
  phone: string;
  phoneVerified: boolean;
}

export function PhoneVerificationGate({
  smsOtpEnabled = true,
  initialPhone,
  locale,
  submitLabel,
  onVerified,
  onCancel,
}: {
  smsOtpEnabled?: boolean;
  initialPhone?: string | null;
  locale: SupportedLocale;
  submitLabel?: string;
  onVerified: (verifiedPhone: string) => Promise<void> | void;
  onCancel?: () => void;
}) {
  const [phone, setPhone] = useState(initialPhone ?? '');
  const [otp, setOtp] = useState('');
  const [sentPhone, setSentPhone] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [error, setError] = useState('');

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setTimeout(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  const handleRequestOtp = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (sending) return;
    setSending(true);
    setError('');
    try {
      const res = await apiFetch<RequestOtpResponse>('/auth/phone/request-otp', {
        method: 'POST',
        body: JSON.stringify({ phone: phone.trim() }),
      });
      setSentPhone(res.phone);
      setPhone(res.phone);
      setCooldown(30);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t(locale, 'otpSendFailed'));
    } finally {
      setSending(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sentPhone || verifying) return;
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

  if (!smsOtpEnabled) {
    return (
      <div className="space-y-4 rounded-2xl bg-amber-50 p-4 text-sm text-amber-950">
        <p>{locale === 'hi' ? 'यहाँ SMS बंद है। बुकिंग के लिए सत्यापित परीक्षण खाते का उपयोग करें।'
          : 'SMS is disabled here. Use a verified test account to book a pickup.'}</p>
        {onCancel && <button type="button" className="font-bold underline" onClick={onCancel}>{t(locale, 'cancel')}</button>}
      </div>
    );
  }

  return (
    <div className="mt-3 space-y-2.5 rounded-2xl border border-amber-300 bg-amber-50 p-3.5 text-xs">
      <div className="flex items-start gap-2">
        <Phone className="mt-0.5 h-4 w-4 shrink-0 text-amber-800" />
        <div>
          <div className="font-bold text-amber-950">{t(locale, 'verifyPhoneTitle')}</div>
          <p className="mt-0.5 text-amber-900">{t(locale, 'verifyPhoneSubtitle')}</p>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 font-semibold text-red-700">
          {error}
        </div>
      )}

      {!sentPhone ? (
        <form onSubmit={handleRequestOtp} className="space-y-2.5">
          <input
            type="tel"
            required
            disabled={sending}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            autoComplete="tel"
            aria-label={t(locale, 'phonePlaceholder')}
            placeholder={t(locale, 'phonePlaceholder')}
            className="w-full rounded-xl border border-amber-300 bg-white px-3 py-2.5 text-base focus:border-[#0B5D3B] focus:outline-none disabled:opacity-60 sm:text-xs"
          />
          <div className="flex flex-wrap gap-2">
            {onCancel && (
              <button
                type="button"
                disabled={sending}
                onClick={onCancel}
                className="rounded-xl border border-[#D8D0C2] bg-white px-3.5 py-2.5 font-semibold text-stone-700 disabled:opacity-50"
              >
                {t(locale, 'cancel')}
              </button>
            )}
            <AsyncButton
              type="submit"
              busy={sending}
              busyLabel={t(locale, 'sendingOtp')}
              className="flex-1 rounded-xl bg-[#0B5D3B] py-2.5 font-bold text-white hover:bg-[#08452B]"
            >
              {t(locale, 'sendOtp')}
            </AsyncButton>
          </div>
        </form>
      ) : (
        <form onSubmit={handleVerifyOtp} className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-medium text-amber-950">
            <span>
              {t(locale, 'otpSentTo')} <strong>{sentPhone}</strong>
            </span>
            <button
              type="button"
              disabled={verifying || sending}
              onClick={() => {
                setSentPhone(null);
                setOtp('');
                setCooldown(0);
                setError('');
              }}
              className="font-semibold text-[#0B5D3B] underline disabled:opacity-50"
            >
              {t(locale, 'changeNumber')}
            </button>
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
            autoComplete="one-time-code"
            aria-label={t(locale, 'otpPlaceholder')}
            placeholder={t(locale, 'otpPlaceholder')}
            className="w-full rounded-xl border border-amber-300 bg-white px-3 py-2.5 font-mono text-base tracking-widest focus:border-[#0B5D3B] focus:outline-none disabled:opacity-60 sm:text-sm"
          />
          <div className="flex flex-wrap gap-2">
            <AsyncButton
              type="button"
              busy={sending && cooldown === 0}
              busyLabel={t(locale, 'sendingOtp')}
              disabled={cooldown > 0 || verifying}
              onClick={() => void handleRequestOtp()}
              className="rounded-xl border border-amber-300 bg-white px-3.5 py-2.5 font-semibold text-amber-900"
            >
              {cooldown > 0 ? `${t(locale, 'resendOtp')} (${cooldown})` : t(locale, 'resendOtp')}
            </AsyncButton>
            <AsyncButton
              type="submit"
              busy={verifying}
              busyLabel={t(locale, 'verifyingOtp')}
              disabled={otp.length !== 6}
              icon={<ShieldCheck className="h-3.5 w-3.5" />}
              className="flex-1 rounded-xl bg-[#0B5D3B] py-2.5 font-bold text-white hover:bg-[#08452B]"
            >
              {submitLabel ?? t(locale, 'verifyAndRetryReserve')}
            </AsyncButton>
          </div>
          {onCancel && (
            <button
              type="button"
              disabled={verifying || sending}
              onClick={onCancel}
              className="w-full rounded-xl py-2.5 font-semibold text-stone-700 underline disabled:opacity-50"
            >
              {t(locale, 'cancel')}
            </button>
          )}
        </form>
      )}
    </div>
  );
}
