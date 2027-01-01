import { TaskPage } from '@dezzlr/shared-ui';
import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  Phone,
  ShieldCheck,
  X,
} from 'lucide-react';
import { SupportedLocale } from '@dezzlr/shared';
import { ApiError, apiFetch, PublicConfigResponse, StoredSession } from '../lib/api';
import { mountGoogleSignInButton } from '../lib/googleGsi';
import { t } from '../lib/translations';

type RecoveryTab = 'EMAIL' | 'SMS' | 'GOOGLE';
type SecurityTab = 'PASSWORD' | 'EMAIL_OTP' | 'SMS_OTP';

interface RequestOtpRes {
  accepted: boolean;
  channel: 'EMAIL' | 'SMS';
  expiresAt: string;
  message: string;
}

interface RequestChangeOtpRes {
  sent: boolean;
  channel: 'EMAIL' | 'SMS';
  maskedTarget: string;
  expiresAt: string;
}

interface VerifyRecoveryRes {
  resetToken: string;
  expiresAt: string;
  method: 'EMAIL_OTP' | 'SMS_OTP' | 'GOOGLE';
  email?: string;
  maskedEmail: string;
}

function getPasswordStrength(pw: string): {
  label: string;
  score: number;
  barClass: string;
  textClass: string;
} {
  if (!pw) {
    return { label: '', score: 0, barClass: 'bg-stone-200', textClass: 'text-[#5E6B63]' };
  }
  let score = 0;
  if (pw.length >= 8) score += 1;
  if (pw.length >= 12) score += 1;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score += 1;
  if (/\d/.test(pw) && /[^A-Za-z0-9]/.test(pw)) score += 1;
  if (score <= 1) {
    return { label: 'Weak', score: 1, barClass: 'bg-red-500', textClass: 'text-red-700' };
  }
  if (score === 2) {
    return { label: 'Fair', score: 2, barClass: 'bg-amber-500', textClass: 'text-amber-700' };
  }
  if (score === 3) {
    return { label: 'Good', score: 3, barClass: 'bg-emerald-500', textClass: 'text-emerald-700' };
  }
  return { label: 'Strong', score: 4, barClass: 'bg-[#0B5D3B]', textClass: 'text-[#0B5D3B]' };
}

function PasswordInput({
  value,
  onChange,
  placeholder,
  required = true,
  minLength,
  maxLength = 128,
  autoComplete = 'new-password',
  name,
  preventAutofill = true,
  resetSignal = 0,
}: {
  value: string;
  onChange: (val: string) => void;
  placeholder: string;
  required?: boolean;
  minLength?: number;
  maxLength?: number;
  autoComplete?: string;
  name?: string;
  preventAutofill?: boolean;
  resetSignal?: number | string;
}) {
  const [visible, setVisible] = useState(false);
  const [unlocked, setUnlocked] = useState(!preventAutofill);
  const [prevReset, setPrevReset] = useState(resetSignal);

  if (prevReset !== resetSignal) {
    setPrevReset(resetSignal);
    setVisible(false);
    setUnlocked(!preventAutofill);
  }

  useEffect(() => {
    if (!value) {
      setVisible(false);
    }
  }, [value]);

  const unlockInput = () => {
    if (preventAutofill && !unlocked) {
      setUnlocked(true);
    }
  };

  return (
    <div className="relative">
      <input
        type={visible ? 'text' : 'password'}
        name={name}
        autoComplete={autoComplete}
        readOnly={preventAutofill && !unlocked}
        onFocus={unlockInput}
        onPointerDown={unlockInput}
        onMouseDown={unlockInput}
        onKeyDown={unlockInput}
        data-lpignore="true"
        data-1p-ignore="true"
        data-bwignore="true"
        data-form-type="other"
        required={required}
        minLength={minLength}
        maxLength={maxLength}
        value={value}
        onChange={(e) => {
          unlockInput();
          onChange(e.target.value);
        }}
        placeholder={placeholder}
        className="w-full rounded-xl border border-[#DDD4C4] bg-[#FBF9F4] py-2.5 pr-10 pl-3 text-sm font-medium"
      />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? 'Hide password' : 'Show password'}
        className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 text-[#5E6B63] hover:text-[#18221D]"
      >
        {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  );
}

function PasswordStrengthMeter({ password }: { password: string }) {
  if (!password) return null;
  const st = getPasswordStrength(password);
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px] font-bold">
        <span className="text-[#5E6B63]">Password strength</span>
        <span className={st.textClass}>{st.label}</span>
      </div>
      <div className="grid grid-cols-4 gap-1">
        {[1, 2, 3, 4].map((step) => (
          <div
            key={step}
            className={`h-1.5 rounded-full ${
              step <= st.score ? st.barClass : 'bg-[#EFE8DA]'
            }`}
          />
        ))}
      </div>
    </div>
  );
}

export function PasswordRecoveryModal({
  initialEmail,
  smsOtpEnabled = true,
  emailOtpEnabled = false,
  locale,
  googleAuth,
  onClose,
  onRecovered,
}: {
  initialEmail?: string;
  smsOtpEnabled?: boolean;
  emailOtpEnabled?: boolean;
  locale: SupportedLocale;
  googleAuth?: PublicConfigResponse['googleAuth'];
  onClose: () => void;
  onRecovered: (recoveredEmail: string) => void;
}) {
  const [tab, setTab] = useState<RecoveryTab>(smsOtpEnabled ? 'SMS' : emailOtpEnabled ? 'EMAIL' : 'GOOGLE');
  const [identifier, setIdentifier] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otp, setOtp] = useState('');
  const [cooldownSec, setCooldownSec] = useState(0);
  const [resetSession, setResetSession] = useState<VerifyRecoveryRes | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const googleBtnRef = useRef<HTMLDivElement | null>(null);

  const googleEnabled = Boolean(googleAuth?.enabled && googleAuth.mode === 'google');

  useEffect(() => {
    if (cooldownSec <= 0) return undefined;
    const timer = window.setInterval(() => {
      setCooldownSec((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownSec]);

  useEffect(() => {
    if (tab !== 'GOOGLE' || resetSession || !googleEnabled) return undefined;
    if (googleAuth?.mode !== 'google' || !googleAuth.clientId) return undefined;
    return mountGoogleSignInButton(
      googleBtnRef.current,
      googleAuth.clientId,
      (idToken) => {
        void verifyGoogleToken(idToken);
      },
      { width: 320, text: 'continue_with' },
    );
  }, [tab, resetSession, googleEnabled, googleAuth?.mode, googleAuth?.clientId]);

  useEffect(() => {
    if (!smsOtpEnabled && tab === 'SMS') setTab(emailOtpEnabled ? 'EMAIL' : 'GOOGLE');
  }, [smsOtpEnabled, emailOtpEnabled, tab]);

  const switchTab = (next: RecoveryTab) => {
    setTab(next);
    setOtpSent(false);
    setOtp('');
    setCooldownSec(0);
    setError('');
    setInfo('');
    if (next === 'SMS') {
      setIdentifier('');
    } else if (next === 'EMAIL' && initialEmail) {
      setIdentifier(initialEmail.trim());
    }
  };

  const handleRequestOtp = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (tab === 'GOOGLE') return;
    setBusy(true);
    setError('');
    setInfo('');
    try {
      const res = await apiFetch<RequestOtpRes>('/auth/password/forgot/request-otp', {
        method: 'POST',
        auth: false,
        body: JSON.stringify({ channel: tab, identifier: identifier.trim() }),
      });
      setOtpSent(true);
      setCooldownSec(30);
      setInfo(res.message);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not send reset OTP');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (tab === 'GOOGLE') return;
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch<VerifyRecoveryRes>('/auth/password/forgot/verify-otp', {
        method: 'POST',
        auth: false,
        body: JSON.stringify({
          channel: tab,
          identifier: identifier.trim(),
          otp: otp.trim(),
        }),
      });
      setResetSession(res);
      setInfo('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'OTP verification failed');
    } finally {
      setBusy(false);
    }
  };

  const verifyGoogleToken = async (idToken: string) => {
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch<VerifyRecoveryRes>('/auth/password/forgot/google', {
        method: 'POST',
        auth: false,
        body: JSON.stringify({ idToken }),
      });
      setResetSession(res);
      setInfo('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Google verification failed');
    } finally {
      setBusy(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetSession) return;
    if (newPassword.length < 8) {
      setError('Password must be at least 8 characters');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch<{ reset: boolean; email: string }>('/auth/password/reset', {
        method: 'POST',
        auth: false,
        body: JSON.stringify({
          resetToken: resetSession.resetToken,
          newPassword,
        }),
      });
      setNewPassword('');
      setConfirmPassword('');
      onRecovered(res.email);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not reset password');
    } finally {
      setBusy(false);
    }
  };

  return (
    <TaskPage>
        <div className="flex items-start justify-between gap-2">
          <div>
            <h1 className="text-base font-extrabold text-[#18221D]">
              {t(locale, 'forgotPasswordTitle')}
            </h1>
            <p className="mt-0.5 text-xs text-[#5E6B63]">
              {(smsOtpEnabled || emailOtpEnabled || googleEnabled) && t(locale, 'forgotPasswordSubtitle')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Go back"
            disabled={busy}
            className="rounded-full p-2 text-[#5E6B63] hover:bg-[#F6F1E7]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
            {error}
          </div>
        )}
        {info && !resetSession && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-[#0B5D3B]">
            {info}
          </div>
        )}

        {!smsOtpEnabled && !emailOtpEnabled && !googleEnabled ? (
          <p className="text-sm text-stone-700">{locale === 'hi' ? 'पासवर्ड रीसेट यहाँ उपलब्ध नहीं है। अपने परीक्षण खाते के लिए आमंत्रित करने वाले से मदद लें।'
            : 'Password reset is unavailable here. For help with your test account, contact the person who invited you.'}</p>
        ) : resetSession ? (
          <form onSubmit={(e) => void handleResetPassword(e)} className="space-y-3">
            <div className="flex items-center gap-2 rounded-2xl bg-[#EFF7F1] px-3 py-2.5 text-xs font-bold text-[#0B5D3B]">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>
                Verified for <strong>{resetSession.email ?? resetSession.maskedEmail}</strong>
              </span>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#5E6B63]">
                New Password
              </label>
              <PasswordInput
                name="dezzlr_recovery_new_secret"
                autoComplete="new-password"
                preventAutofill
                resetSignal={resetSession.resetToken}
                minLength={8}
                value={newPassword}
                onChange={setNewPassword}
                placeholder="At least 8 characters"
              />
            </div>
            <PasswordStrengthMeter password={newPassword} />
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#5E6B63]">
                Confirm New Password
              </label>
              <PasswordInput
                name="dezzlr_recovery_confirm_secret"
                autoComplete="new-password"
                preventAutofill
                resetSignal={resetSession.resetToken}
                minLength={8}
                value={confirmPassword}
                onChange={setConfirmPassword}
                placeholder="Repeat new password"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#0B5D3B] py-3 text-sm font-extrabold text-white hover:bg-[#094C30] disabled:opacity-50"
            >
              <KeyRound className="h-4 w-4" />
              <span>{busy ? 'Updating password...' : 'Save New Password'}</span>
            </button>
          </form>
        ) : (
          <>
            <div className="grid auto-cols-fr grid-flow-col gap-1 rounded-2xl bg-[#F6F1E7] p-1 text-xs font-extrabold">
              {emailOtpEnabled && (
                <button
                  type="button"
                  onClick={() => switchTab('EMAIL')}
                  className={`flex items-center justify-center gap-1 rounded-xl py-2 transition ${
                    tab === 'EMAIL' ? 'bg-[#0B5D3B] text-white' : 'text-[#5E6B63]'
                  }`}
                >
                  <Mail className="h-3.5 w-3.5" /> Email OTP
                </button>
              )}
              {smsOtpEnabled && (<button
                type="button"
                onClick={() => switchTab('SMS')}
                className={`flex items-center justify-center gap-1 rounded-xl py-2 transition ${
                  tab === 'SMS' ? 'bg-[#0B5D3B] text-white' : 'text-[#5E6B63]'
                }`}
              >
                <Phone className="h-3.5 w-3.5" /> Phone OTP
              </button>)}
              {googleEnabled && (
                <button
                  type="button"
                  onClick={() => switchTab('GOOGLE')}
                  className={`flex items-center justify-center gap-1 rounded-xl py-2 transition ${
                    tab === 'GOOGLE' ? 'bg-[#0B5D3B] text-white' : 'text-[#5E6B63]'
                  }`}
                >
                  <ShieldCheck className="h-3.5 w-3.5" /> Google
                </button>
              )}
            </div>

            {tab === 'GOOGLE' ? (
              <div className="space-y-3">
                <p className="text-xs text-[#5E6B63]">
                  Sign in with the Google account linked to your Dezzlr customer profile (or your registered Gmail address) to set a new password.
                </p>
                <div className="flex justify-center py-2">
                  <div ref={googleBtnRef} />
                </div>
              </div>
            ) : !otpSent ? (
              <form onSubmit={(e) => void handleRequestOtp(e)} className="space-y-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5E6B63]">
                    {tab === 'EMAIL' ? 'Registered Email' : 'Verified Mobile Number'}
                  </label>
                  <input
                    type={tab === 'EMAIL' ? 'email' : 'tel'}
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder={tab === 'EMAIL' ? 'you@example.com' : '10-digit mobile or +91...'}
                    className="mt-1 w-full rounded-xl border border-[#DDD4C4] bg-[#FBF9F4] px-3 py-2.5 text-sm font-medium"
                  />
                  {tab === 'SMS' && (
                    <p className="mt-1 text-[11px] text-[#5E6B63]">
                      Works for mobile numbers verified via OTP on your account.
                    </p>
                  )}
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full rounded-2xl bg-[#0B5D3B] py-3 text-sm font-extrabold text-white hover:bg-[#094C30] disabled:opacity-50"
                >
                  {busy ? 'Sending code...' : 'Send 6-Digit OTP'}
                </button>
              </form>
            ) : (
              <form onSubmit={(e) => void handleVerifyOtp(e)} className="space-y-3">
                <div className="flex items-center justify-between text-xs text-[#4F5B54]">
                  <span>
                    Code sent to <strong>{identifier}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setOtpSent(false);
                      setOtp('');
                      setError('');
                    }}
                    className="font-bold text-[#0B5D3B] underline"
                  >
                    Change
                  </button>
                </div>

                <input
                  type="text"
                  inputMode="numeric"
                  required
                  maxLength={6}
                  pattern="\d{6}"
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="Enter 6-digit OTP"
                  className="w-full rounded-xl border border-[#DDD4C4] bg-[#FBF9F4] px-3 py-2.5 text-center font-mono text-base font-extrabold tracking-widest"
                />

                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={busy || cooldownSec > 0}
                    onClick={() => void handleRequestOtp()}
                    className="rounded-xl border border-[#DDD4C4] px-3.5 py-2.5 text-xs font-bold text-[#4F5B54] disabled:opacity-50"
                  >
                    {cooldownSec > 0 ? `Resend (${cooldownSec}s)` : 'Resend'}
                  </button>
                  <button
                    type="submit"
                    disabled={busy || otp.length !== 6}
                    className="flex-1 rounded-xl bg-[#0B5D3B] py-2.5 text-xs font-extrabold text-white hover:bg-[#094C30] disabled:opacity-50"
                  >
                    {busy ? 'Verifying...' : 'Verify Code'}
                  </button>
                </div>
              </form>
            )}
          </>
        )}
    </TaskPage>
  );
}

export function PasswordSecurityModal({
  userEmail,
  smsOtpEnabled = true,
  emailOtpEnabled = false,
  emailVerified,
  phoneVerified,
  userPhone,
  hasPasswordSet,
  hasGoogleLinked,
  googleAuth,
  onRequestVerifyEmail,
  onRequestVerifyPhone,
  onClose,
  onChanged,
}: {
  userEmail: string;
  smsOtpEnabled?: boolean;
  emailOtpEnabled?: boolean;
  emailVerified: boolean;
  phoneVerified: boolean;
  userPhone: string | null;
  hasPasswordSet: boolean;
  hasGoogleLinked: boolean;
  googleAuth?: PublicConfigResponse['googleAuth'];
  onRequestVerifyEmail: () => void;
  onRequestVerifyPhone: () => void;
  onClose: () => void;
  onChanged: (session: StoredSession) => void;
}) {
  const [tab, setTab] = useState<SecurityTab>('PASSWORD');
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
  const [formResetKey, setFormResetKey] = useState(0);
  const googleBtnRef = useRef<HTMLDivElement | null>(null);
  const latestFormRef = useRef({ currentPassword, newPassword, confirmPassword });
  latestFormRef.current = { currentPassword, newPassword, confirmPassword };

  const canVerifyWithGoogle = Boolean(
    googleAuth?.enabled &&
      googleAuth.mode === 'google' &&
      (hasGoogleLinked || userEmail.endsWith('@gmail.com')),
  );

  const clearSensitiveFields = () => {
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setOtp('');
    setMaskedTarget('');
    setOtpSent(false);
    setCooldownSec(0);
    setFormResetKey((n) => n + 1);
  };

  useEffect(() => {
    clearSensitiveFields();
    setUseGoogleVerify(false);
    setError('');
  }, [userEmail, hasPasswordSet]);

  useEffect(() => {
    if (cooldownSec <= 0) return undefined;
    const timer = window.setInterval(() => {
      setCooldownSec((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownSec]);

  const switchTab = (next: SecurityTab) => {
    setTab(next);
    setUseGoogleVerify(false);
    clearSensitiveFields();
    setError('');
  };

  const handleClose = () => {
    clearSensitiveFields();
    setUseGoogleVerify(false);
    setError('');
    onClose();
  };

  const handleRequestChangeOtp = async (channel: 'EMAIL' | 'SMS') => {
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch<RequestChangeOtpRes>('/auth/password/change/request-otp', {
        method: 'POST',
        body: JSON.stringify({ channel }),
      });
      setOtpSent(true);
      setMaskedTarget(res.maskedTarget);
      setCooldownSec(30);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to send verification OTP');
    } finally {
      setBusy(false);
    }
  };

  const submitPasswordChange = async (googleIdToken?: string) => {
    const form = latestFormRef.current;
    if (tab === 'PASSWORD' && hasPasswordSet && !googleIdToken && !form.currentPassword) {
      setError('Please enter your current password');
      return;
    }
    if (form.newPassword.length < 8) {
      setError('New password must be at least 8 characters');
      return;
    }
    if (form.newPassword !== form.confirmPassword) {
      setError('Passwords do not match');
      return;
    }
    if ((tab === 'EMAIL_OTP' || tab === 'SMS_OTP') && !googleIdToken && otp.trim().length !== 6) {
      setError('Enter the 6-digit OTP first');
      return;
    }

    setBusy(true);
    setError('');
    try {
      const otpChannel = tab === 'EMAIL_OTP' ? 'EMAIL' : tab === 'SMS_OTP' ? 'SMS' : undefined;
      const nextSession = await apiFetch<StoredSession>('/auth/password/change', {
        method: 'POST',
        body: JSON.stringify({
          ...(googleIdToken ? { googleIdToken } : {}),
          ...(otpChannel ? { otpChannel, otp: otp.trim() } : {}),
          ...(hasPasswordSet && tab === 'PASSWORD' && !googleIdToken
            ? { currentPassword: form.currentPassword }
            : {}),
          newPassword: form.newPassword,
        }),
      });
      clearSensitiveFields();
      setUseGoogleVerify(false);
      onChanged(nextSession);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not update password');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!useGoogleVerify || googleAuth?.mode !== 'google' || !googleAuth.clientId) {
      return undefined;
    }
    return mountGoogleSignInButton(
      googleBtnRef.current,
      googleAuth.clientId,
      (idToken) => {
        void submitPasswordChange(idToken);
      },
      { width: 320, text: 'continue_with' },
    );
  }, [useGoogleVerify, googleAuth?.mode, googleAuth?.clientId]);

  const activeOtpChannel = tab === 'EMAIL_OTP' ? 'EMAIL' : tab === 'SMS_OTP' ? 'SMS' : null;
  const activeChannelVerified =
    tab === 'EMAIL_OTP' ? emailVerified : tab === 'SMS_OTP' ? phoneVerified : true;

  return (
    <TaskPage>
        <div className="flex items-start justify-between gap-2">
          <div>
            <h1 className="text-base font-extrabold text-[#18221D]">
              {hasPasswordSet ? 'Change Password' : 'Set Account Password'}
            </h1>
            <p className="mt-0.5 text-xs text-[#5E6B63]">
              {hasPasswordSet
                ? 'Use your current password or an available verification method. Other active sessions will be signed out.'
                : 'Your account was created with Google. Set a password so you can also sign in with email and password.'}
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Go back"
            disabled={busy}
            className="rounded-full p-2 text-[#5E6B63] hover:bg-[#F6F1E7]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
            {error}
          </div>
        )}

        {hasPasswordSet && (
          <div className="grid grid-flow-col auto-cols-fr gap-1 rounded-2xl bg-[#F6F1E7] p-1 text-xs font-extrabold">
            <button
              type="button"
              onClick={() => switchTab('PASSWORD')}
              className={`flex items-center justify-center gap-1 rounded-xl py-2 transition ${
                tab === 'PASSWORD' ? 'bg-[#0B5D3B] text-white' : 'text-[#5E6B63]'
              }`}
            >
              <Lock className="h-3.5 w-3.5" /> Password
            </button>
            {emailOtpEnabled && (<button
              type="button"
              onClick={() => switchTab('EMAIL_OTP')}
              className={`flex items-center justify-center gap-1 rounded-xl py-2 transition ${
                tab === 'EMAIL_OTP' ? 'bg-[#0B5D3B] text-white' : 'text-[#5E6B63]'
              }`}
            >
              <Mail className="h-3.5 w-3.5" /> Email OTP
            </button>)}
            {smsOtpEnabled && (<button
              type="button"
              onClick={() => switchTab('SMS_OTP')}
              className={`flex items-center justify-center gap-1 rounded-xl py-2 transition ${
                tab === 'SMS_OTP' ? 'bg-[#0B5D3B] text-white' : 'text-[#5E6B63]'
              }`}
            >
              <Phone className="h-3.5 w-3.5" /> Phone OTP
            </button>)}
          </div>
        )}

        {activeOtpChannel && !activeChannelVerified ? (
          <div className="space-y-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs">
            <div className="font-extrabold text-amber-950">
              {tab === 'EMAIL_OTP'
                ? 'Verify your email address first'
                : 'Verify your phone number first'}
            </div>
            <p className="text-amber-900">
              {tab === 'EMAIL_OTP'
                ? `To prevent unauthorized changes, Email OTP password changes require verifying ${userEmail} first.`
                : 'To prevent unauthorized changes, Phone OTP password changes require a verified mobile number.'}
            </p>
            <button
              type="button"
              onClick={() => {
                handleClose();
                if (tab === 'EMAIL_OTP') {
                  onRequestVerifyEmail();
                } else {
                  onRequestVerifyPhone();
                }
              }}
              className="w-full rounded-xl bg-[#0B5D3B] py-2.5 text-xs font-extrabold text-white hover:bg-[#094C30]"
            >
              {tab === 'EMAIL_OTP' ? 'Verify Email Now' : 'Verify Phone Now'}
            </button>
          </div>
        ) : (
          <form
            autoComplete="off"
            onSubmit={(e) => {
              e.preventDefault();
              if (!useGoogleVerify) {
                void submitPasswordChange();
              }
            }}
            className="space-y-3"
          >
            {tab === 'PASSWORD' && hasPasswordSet && !useGoogleVerify && (
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#5E6B63]">
                  Current Password
                </label>
                <PasswordInput
                  name="dezzlr_sec_curr_secret"
                  autoComplete="one-time-code"
                  preventAutofill
                  resetSignal={formResetKey}
                  value={currentPassword}
                  onChange={setCurrentPassword}
                  placeholder="Enter current password"
                />
              </div>
            )}

            {activeOtpChannel && (
              <div className="space-y-2.5 rounded-2xl border border-[#EFE8DA] bg-[#FBF9F4] p-3">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-[#18221D]">
                    {tab === 'EMAIL_OTP' ? userEmail : (userPhone ?? 'Verified mobile')}
                  </span>
                  <button
                    type="button"
                    disabled={busy || cooldownSec > 0}
                    onClick={() => void handleRequestChangeOtp(activeOtpChannel)}
                    className="rounded-lg bg-[#0B5D3B] px-3 py-1.5 text-[11px] font-extrabold text-white disabled:opacity-50"
                  >
                    {cooldownSec > 0
                      ? `Resend (${cooldownSec}s)`
                      : otpSent
                        ? 'Resend OTP'
                        : 'Send OTP'}
                  </button>
                </div>
                {otpSent && (
                  <>
                    <div className="text-[11px] font-medium text-[#4F5B54]">
                      6-digit code sent to <strong>{maskedTarget}</strong>
                    </div>
                    <input
                      type="text"
                      inputMode="numeric"
                      required
                      maxLength={6}
                      pattern="\d{6}"
                      value={otp}
                      onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="Enter 6-digit OTP"
                      className="w-full rounded-xl border border-[#DDD4C4] bg-white px-3 py-2 text-center font-mono text-sm font-extrabold tracking-widest"
                    />
                  </>
                )}
              </div>
            )}

            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#5E6B63]">
                New Password
              </label>
              <PasswordInput
                name="dezzlr_sec_new_secret"
                autoComplete="new-password"
                preventAutofill
                resetSignal={formResetKey}
                minLength={8}
                value={newPassword}
                onChange={setNewPassword}
                placeholder="At least 8 characters"
              />
            </div>

            <PasswordStrengthMeter password={newPassword} />

            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#5E6B63]">
                Confirm New Password
              </label>
              <PasswordInput
                name="dezzlr_sec_confirm_secret"
                autoComplete="new-password"
                preventAutofill
                resetSignal={formResetKey}
                minLength={8}
                value={confirmPassword}
                onChange={setConfirmPassword}
                placeholder="Repeat new password"
              />
            </div>

            {tab === 'PASSWORD' && hasPasswordSet && canVerifyWithGoogle && (
              <button
                type="button"
                onClick={() => {
                  setUseGoogleVerify((v) => !v);
                  setCurrentPassword('');
                  setFormResetKey((n) => n + 1);
                  setError('');
                }}
                className="text-xs font-bold text-[#0B5D3B] underline"
              >
                {useGoogleVerify
                  ? 'Use current password instead'
                  : "Don't remember current password? Verify with Google instead"}
              </button>
            )}

            {useGoogleVerify ? (
              <div className="space-y-2 rounded-2xl border border-[#EFE8DA] bg-[#FBF9F4] p-3 text-center">
                <div className="text-xs font-semibold text-[#4F5B54]">
                  Enter your new password above, then confirm with Google:
                </div>
                <div className="flex justify-center">
                  <div ref={googleBtnRef} />
                </div>
              </div>
            ) : (
              <button
                type="submit"
                disabled={busy || (Boolean(activeOtpChannel) && (!otpSent || otp.length !== 6))}
                className="w-full rounded-2xl bg-[#0B5D3B] py-3 text-sm font-extrabold text-white hover:bg-[#094C30] disabled:opacity-50"
              >
                {busy
                  ? 'Saving...'
                  : activeOtpChannel
                    ? 'Verify OTP & Update Password'
                    : hasPasswordSet
                      ? 'Update Password'
                      : 'Set Password'}
              </button>
            )}
          </form>
        )}
    </TaskPage>
  );
}
