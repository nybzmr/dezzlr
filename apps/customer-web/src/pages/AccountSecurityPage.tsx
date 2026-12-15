import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BadgeCheck,
  CheckCircle2,
  KeyRound,
  Lock,
  Mail,
  Phone,
  ShieldCheck,
} from 'lucide-react';
import { Link, Navigate } from 'react-router-dom';
import { EmailVerificationGate } from '../components/EmailVerificationGate';
import { PhoneVerificationGate } from '../components/PhoneVerificationGate';
import { useAuthCart } from '../context/AuthCartContext';
import { ApiError, apiFetch, StoredSession } from '../lib/api';
import { mountGoogleSignInButton } from '../lib/googleGsi';

type AuthVerifyTab = 'PASSWORD' | 'EMAIL_OTP' | 'SMS_OTP';

export function AccountSecurityPage() {
  const { session, setSession, refreshProfile, locale, publicConfig } = useAuthCart();
  const user = session?.user;

  const [tab, setTab] = useState<AuthVerifyTab>('PASSWORD');
  const [useGoogleVerify, setUseGoogleVerify] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [maskedTarget, setMaskedTarget] = useState('');
  const [otp, setOtp] = useState('');
  const [cooldownSec, setCooldownSec] = useState(0);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const googleBtnRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (cooldownSec <= 0) return undefined;
    const timer = window.setInterval(() => {
      setCooldownSec((p) => (p <= 1 ? 0 : p - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownSec]);

  const submitPasswordChange = async (googleIdToken?: string) => {
    if (!user) return;
    const hasPasswordSet = user.hasPasswordSet !== false;
    if (tab === 'PASSWORD' && hasPasswordSet && !googleIdToken && !currentPassword) {
      setError('Enter your current password.');
      return;
    }
    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New password and confirmation do not match.');
      return;
    }
    if ((tab === 'EMAIL_OTP' || tab === 'SMS_OTP') && !googleIdToken && otp.trim().length !== 6) {
      setError('Enter the 6-digit verification code first.');
      return;
    }

    setBusy(true);
    setError('');
    setNotice('');
    try {
      const otpChannel =
        tab === 'EMAIL_OTP' ? 'EMAIL' : tab === 'SMS_OTP' ? 'SMS' : undefined;
      const nextSession = await apiFetch<StoredSession>('/auth/password/change', {
        method: 'POST',
        body: JSON.stringify({
          ...(googleIdToken ? { googleIdToken } : {}),
          ...(otpChannel ? { otpChannel, otp: otp.trim() } : {}),
          ...(hasPasswordSet && tab === 'PASSWORD' && !googleIdToken
            ? { currentPassword }
            : {}),
          newPassword,
        }),
      });
      setSession(nextSession);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setOtp('');
      setOtpSent(false);
      setUseGoogleVerify(false);
      setNotice('Password updated. Other active sessions were signed out for safety.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to update password.');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    const gAuth = publicConfig?.googleAuth;
    if (!useGoogleVerify || gAuth?.mode !== 'google' || !gAuth.clientId) return undefined;
    return mountGoogleSignInButton(
      googleBtnRef.current,
      gAuth.clientId,
      (idToken) => void submitPasswordChange(idToken),
      { width: 300, text: 'continue_with' },
    );
  }, [useGoogleVerify, publicConfig?.googleAuth]);

  if (!user) {
    return <Navigate to="/account" replace />;
  }

  const hasPasswordSet = user.hasPasswordSet !== false;
  const emailVerified = Boolean(user.emailVerified);
  const phoneVerified = Boolean(user.phoneVerified);
  const canVerifyGoogle = Boolean(
    publicConfig?.googleAuth?.enabled &&
      publicConfig.googleAuth.mode === 'google' &&
      (user.hasGoogleLinked || user.email.endsWith('@gmail.com')),
  );

  const requestChangeOtp = async (channel: 'EMAIL' | 'SMS') => {
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch<{ sent: boolean; maskedTarget: string }>(
        '/auth/password/change/request-otp',
        {
          method: 'POST',
          body: JSON.stringify({ channel }),
        },
      );
      setOtpSent(true);
      setMaskedTarget(res.maskedTarget);
      setCooldownSec(30);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to send OTP.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 pt-4 md:px-0 md:pt-0">
      <div>
        <Link
          to="/account"
          className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0B5D3B] hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Account
        </Link>
        <h1 className="mt-2 text-2xl font-extrabold tracking-tight text-[#18221D]">
          Password & Security
        </h1>
        <p className="text-xs text-stone-600">
          Verify your contact details and manage your account password.
        </p>
      </div>

      {error && (
        <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-900">
          {error}
        </div>
      )}
      {notice && (
        <div className="flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-bold text-[#0B5D3B]">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Email & Phone Verification Status Cards */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <div className="rounded-3xl border border-[#E6DFD1] bg-white p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Mail className="h-4 w-4 text-[#0B5D3B]" />
              <h2 className="text-sm font-extrabold text-[#18221D]">Email Verification</h2>
            </div>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                emailVerified
                  ? 'bg-emerald-100 text-[#0B5D3B]'
                  : 'bg-amber-100 text-amber-900'
              }`}
            >
              {emailVerified ? 'Verified' : 'Not verified'}
            </span>
          </div>
          <p className="mt-1.5 text-xs text-stone-600">{user.email}</p>

          {emailVerified ? (
            <div className="mt-4 flex items-center gap-2 rounded-xl bg-[#FAF7F2] p-3 text-xs font-semibold text-[#0B5D3B]">
              <BadgeCheck className="h-4 w-4 shrink-0" />
              <span>Your email can be used for receipts and security OTP recovery.</span>
            </div>
          ) : (
            <EmailVerificationGate
              initialEmail={user.email}
              locale={locale}
              onVerified={async () => {
                await refreshProfile();
                setNotice('Email address verified.');
              }}
            />
          )}
        </div>

        <div className="rounded-3xl border border-[#E6DFD1] bg-white p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Phone className="h-4 w-4 text-[#0B5D3B]" />
              <h2 className="text-sm font-extrabold text-[#18221D]">Mobile Number</h2>
            </div>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                phoneVerified
                  ? 'bg-emerald-100 text-[#0B5D3B]'
                  : 'bg-amber-100 text-amber-900'
              }`}
            >
              {phoneVerified ? 'Verified' : 'Required at checkout'}
            </span>
          </div>
          <p className="mt-1.5 text-xs text-stone-600">
            {user.phone ?? 'No verified phone number added yet'}
          </p>

          {phoneVerified ? (
            <div className="mt-4 flex items-center gap-2 rounded-xl bg-[#FAF7F2] p-3 text-xs font-semibold text-[#0B5D3B]">
              <ShieldCheck className="h-4 w-4 shrink-0" />
              <span>Verified mobile number ready for instant checkout.</span>
            </div>
          ) : (
            <PhoneVerificationGate
              initialPhone={user.phone}
              locale={locale}
              onVerified={async () => {
                await refreshProfile();
                setNotice('Mobile number verified.');
              }}
            />
          )}
        </div>
      </div>

      {/* Password Management Section */}
      <section className="space-y-4 rounded-3xl border border-[#E6DFD1] bg-white p-5 sm:p-6">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#E3F2EA] text-[#0B5D3B]">
            <KeyRound className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-base font-extrabold text-[#18221D]">
              {hasPasswordSet ? 'Change Account Password' : 'Set Account Password'}
            </h2>
            <p className="text-xs text-stone-500">
              {hasPasswordSet
                ? 'Choose a verification method below before setting a new password.'
                : 'Your account uses Google Sign-In. Adding a password lets you sign in with email too.'}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-3 rounded-2xl bg-[#F6F1E7] p-1 text-xs font-bold">
          <button
            type="button"
            onClick={() => {
              setTab('PASSWORD');
              setUseGoogleVerify(false);
              setError('');
            }}
            className={`rounded-xl py-2 ${
              tab === 'PASSWORD' ? 'bg-[#0B5D3B] text-white' : 'text-stone-600'
            }`}
          >
            {hasPasswordSet ? 'Current Password' : 'Direct Setup'}
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('EMAIL_OTP');
              setUseGoogleVerify(false);
              setOtpSent(false);
              setError('');
            }}
            className={`rounded-xl py-2 ${
              tab === 'EMAIL_OTP' ? 'bg-[#0B5D3B] text-white' : 'text-stone-600'
            }`}
          >
            Email OTP
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('SMS_OTP');
              setUseGoogleVerify(false);
              setOtpSent(false);
              setError('');
            }}
            className={`rounded-xl py-2 ${
              tab === 'SMS_OTP' ? 'bg-[#0B5D3B] text-white' : 'text-stone-600'
            }`}
          >
            Phone OTP
          </button>
        </div>

        {(tab === 'EMAIL_OTP' || tab === 'SMS_OTP') && (
          <div className="rounded-2xl border border-[#EFEAE0] bg-[#FAF7F2] p-4 text-xs">
            {(tab === 'EMAIL_OTP' && !emailVerified) ||
            (tab === 'SMS_OTP' && !phoneVerified) ? (
              <p className="font-semibold text-amber-900">
                Verify your {tab === 'EMAIL_OTP' ? 'email address' : 'mobile number'} above before using this method.
              </p>
            ) : !otpSent ? (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void requestChangeOtp(tab === 'EMAIL_OTP' ? 'EMAIL' : 'SMS')
                }
                className="rounded-xl bg-[#0B5D3B] px-4 py-2 font-bold text-white"
              >
                {busy
                  ? 'Sending OTP...'
                  : `Send 6-digit OTP to verified ${tab === 'EMAIL_OTP' ? 'email' : 'phone'}`}
              </button>
            ) : (
              <div className="space-y-2">
                <div className="font-semibold text-[#0B5D3B]">
                  OTP sent to {maskedTarget}
                </div>
                <div className="flex gap-2">
                  <input
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="Enter 6-digit OTP"
                    className="flex-1 rounded-xl border border-[#DDD4C4] bg-white px-3 py-2 font-mono text-sm"
                  />
                  <button
                    type="button"
                    disabled={cooldownSec > 0 || busy}
                    onClick={() =>
                      void requestChangeOtp(tab === 'EMAIL_OTP' ? 'EMAIL' : 'SMS')
                    }
                    className="rounded-xl border border-[#DDD4C4] bg-white px-3 py-2 font-bold text-stone-700 disabled:opacity-50"
                  >
                    {cooldownSec > 0 ? `${cooldownSec}s` : 'Resend'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submitPasswordChange();
          }}
          className="space-y-3 text-xs"
        >
          {tab === 'PASSWORD' && hasPasswordSet && !useGoogleVerify && (
            <label className="block font-bold text-[#18221D]">
              Current Password
              <div className="relative mt-1">
                <Lock className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-stone-400" />
                <input
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full rounded-xl border border-[#DDD4C4] bg-[#FBF9F4] py-2.5 pr-3 pl-9 text-sm"
                />
              </div>
            </label>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block font-bold text-[#18221D]">
              New Password
              <input
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="At least 8 characters"
                className="mt-1 w-full rounded-xl border border-[#DDD4C4] bg-[#FBF9F4] px-3 py-2.5 text-sm"
              />
            </label>
            <label className="block font-bold text-[#18221D]">
              Confirm New Password
              <input
                type="password"
                required
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Repeat new password"
                className="mt-1 w-full rounded-xl border border-[#DDD4C4] bg-[#FBF9F4] px-3 py-2.5 text-sm"
              />
            </label>
          </div>

          {canVerifyGoogle && (
            <div>
              <button
                type="button"
                onClick={() => setUseGoogleVerify((v) => !v)}
                className="text-xs font-bold text-[#0B5D3B] hover:underline"
              >
                {useGoogleVerify
                  ? 'Cancel Google verification'
                  : 'Or confirm change using your linked Google account'}
              </button>
              {useGoogleVerify && <div ref={googleBtnRef} className="mt-2" />}
            </div>
          )}

          {!useGoogleVerify && (
            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={busy}
                className="rounded-2xl bg-[#0B5D3B] px-5 py-2.5 text-xs font-extrabold text-white hover:bg-[#08452B] disabled:opacity-50"
              >
                {busy
                  ? 'Updating...'
                  : hasPasswordSet
                    ? 'Update Password'
                    : 'Set Password'}
              </button>
            </div>
          )}
        </form>
      </section>
    </div>
  );
}
