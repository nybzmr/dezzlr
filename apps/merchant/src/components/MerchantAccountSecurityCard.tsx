import { useEffect, useState } from 'react';
import {
  AlertCircle,
  BadgeCheck,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  Phone,
  ShieldCheck,
} from 'lucide-react';
import {
  ApiError,
  apiFetch,
  getMerchantSession,
  MerchantSession,
  setMerchantSession,
} from '../lib/api';

type SecurityTab = 'PASSWORD' | 'EMAIL_OTP' | 'SMS_OTP';

export function MerchantAccountSecurityCard({
  onNotice,
  onError,
  onVerified,
}: {
  onNotice?: (msg: string) => void;
  onError?: (err: string) => void;
  onVerified?: () => void;
}) {
  const session = getMerchantSession();
  const user = session?.user;

  const [emailVerified, setEmailVerified] = useState(Boolean(user?.emailVerified));
  const [phoneVerified, setPhoneVerified] = useState(Boolean(user?.phoneVerified));
  const [userEmail, setUserEmail] = useState(user?.email ?? '');
  const [userPhone, setUserPhone] = useState(user?.phone ?? null);

  // Email verification OTP state
  const [emailOtpSent, setEmailOtpSent] = useState(false);
  const [emailOtp, setEmailOtp] = useState('');
  const [emailCooldown, setEmailCooldown] = useState(0);
  const [emailBusy, setEmailBusy] = useState(false);

  // Change password state
  const [tab, setTab] = useState<SecurityTab>('PASSWORD');
  const [currentPassword, setCurrentPassword] = useState('');
  const [pwdOtpSent, setPwdOtpSent] = useState(false);
  const [pwdMaskedTarget, setPwdMaskedTarget] = useState('');
  const [pwdOtp, setPwdOtp] = useState('');
  const [pwdCooldown, setPwdCooldown] = useState(0);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [currUnlocked, setCurrUnlocked] = useState(false);
  const [newUnlocked, setNewUnlocked] = useState(false);
  const [confirmUnlocked, setConfirmUnlocked] = useState(false);
  const [pwdBusy, setPwdBusy] = useState(false);

  const [localMsg, setLocalMsg] = useState('');
  const [localErr, setLocalErr] = useState('');

  const resetPasswordInputs = () => {
    setCurrentPassword('');
    setPwdOtp('');
    setPwdOtpSent(false);
    setPwdMaskedTarget('');
    setPwdCooldown(0);
    setNewPassword('');
    setConfirmPassword('');
    setShowPasswords(false);
    setCurrUnlocked(false);
    setNewUnlocked(false);
    setConfirmUnlocked(false);
  };

  useEffect(() => {
    setEmailVerified(Boolean(user?.emailVerified));
    setPhoneVerified(Boolean(user?.phoneVerified));
    setUserEmail(user?.email ?? '');
    setUserPhone(user?.phone ?? null);
    resetPasswordInputs();
  }, [user?.email, user?.emailVerified, user?.phone, user?.phoneVerified]);

  useEffect(() => {
    if (emailCooldown <= 0) return undefined;
    const t = window.setInterval(() => setEmailCooldown((p) => (p <= 1 ? 0 : p - 1)), 1000);
    return () => window.clearInterval(t);
  }, [emailCooldown]);

  useEffect(() => {
    if (pwdCooldown <= 0) return undefined;
    const t = window.setInterval(() => setPwdCooldown((p) => (p <= 1 ? 0 : p - 1)), 1000);
    return () => window.clearInterval(t);
  }, [pwdCooldown]);

  const reportError = (message: string) => {
    setLocalErr(message);
    setLocalMsg('');
    onError?.(message);
  };

  const reportSuccess = (message: string) => {
    setLocalMsg(message);
    setLocalErr('');
    onNotice?.(message);
  };

  const handleRequestEmailVerifyOtp = async () => {
    setEmailBusy(true);
    setLocalErr('');
    try {
      const res = await apiFetch<{
        sent: boolean;
        email: string;
      }>('/auth/email/request-otp', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setEmailOtpSent(true);
      setEmailCooldown(30);
      reportSuccess(`Verification OTP sent to ${res.email}.`);
    } catch (e) {
      reportError(e instanceof ApiError ? e.message : 'Unable to send email OTP');
    } finally {
      setEmailBusy(false);
    }
  };

  const handleVerifyEmailOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailBusy(true);
    setLocalErr('');
    try {
      const res = await apiFetch<{ email: string; emailVerified: boolean }>(
        '/auth/email/verify-otp',
        {
          method: 'POST',
          body: JSON.stringify({ email: userEmail, otp: emailOtp.trim() }),
        },
      );
      setEmailVerified(res.emailVerified);
      setEmailOtpSent(false);
      setEmailOtp('');
      const curr = getMerchantSession();
      if (curr) {
        setMerchantSession({
          ...curr,
          user: { ...curr.user, email: res.email, emailVerified: true },
        });
      }
      reportSuccess('Account email verified.');
      onVerified?.();
    } catch (e) {
      reportError(e instanceof ApiError ? e.message : 'Email OTP verification failed');
    } finally {
      setEmailBusy(false);
    }
  };

  const switchTab = (next: SecurityTab) => {
    setTab(next);
    resetPasswordInputs();
    setLocalErr('');
  };

  const handleRequestPwdOtp = async (channel: 'EMAIL' | 'SMS') => {
    setPwdBusy(true);
    setLocalErr('');
    try {
      const res = await apiFetch<{
        sent: boolean;
        maskedTarget: string;
      }>('/auth/password/change/request-otp', {
        method: 'POST',
        body: JSON.stringify({ channel }),
      });
      setPwdOtpSent(true);
      setPwdMaskedTarget(res.maskedTarget);
      setPwdCooldown(30);
    } catch (e) {
      reportError(e instanceof ApiError ? e.message : 'Unable to send password change OTP');
    } finally {
      setPwdBusy(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalErr('');
    const otpChannel = tab === 'EMAIL_OTP' ? 'EMAIL' : tab === 'SMS_OTP' ? 'SMS' : undefined;
    if (!otpChannel && !currentPassword) {
      reportError('Enter your current password.');
      return;
    }
    if (newPassword.length < 8) {
      reportError('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      reportError('New passwords do not match.');
      return;
    }
    if (otpChannel && pwdOtp.trim().length !== 6) {
      reportError('Enter the 6-digit OTP first.');
      return;
    }

    setPwdBusy(true);
    try {
      const nextSession = await apiFetch<MerchantSession>('/auth/password/change', {
        method: 'POST',
        body: JSON.stringify({
          ...(otpChannel ? { otpChannel, otp: pwdOtp.trim() } : { currentPassword }),
          newPassword,
        }),
      });
      resetPasswordInputs();
      setMerchantSession(nextSession);
      reportSuccess('Account password updated and other active sessions signed out.');
    } catch (e) {
      reportError(e instanceof ApiError ? e.message : 'Password update failed');
    } finally {
      setPwdBusy(false);
    }
  };

  const activeChannel = tab === 'EMAIL_OTP' ? 'EMAIL' : tab === 'SMS_OTP' ? 'SMS' : null;
  const activeChannelVerified =
    tab === 'EMAIL_OTP' ? emailVerified : tab === 'SMS_OTP' ? phoneVerified : true;

  return (
    <div className="space-y-4 rounded-2xl border border-stone-200 bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 space-y-0.5">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-emerald-800" />
            <h3 className="text-base font-extrabold text-stone-900">
              Account Security & Verification
            </h3>
          </div>
          {user && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-stone-600">
              <span className="font-semibold text-stone-900">{user.fullName}</span>
              <span>·</span>
              <span className="inline-flex items-center gap-1">
                {emailVerified ? (
                  <BadgeCheck
                    className="h-3.5 w-3.5 shrink-0 text-emerald-700"
                    aria-label="Verified email"
                  />
                ) : (
                  <AlertCircle
                    className="h-3.5 w-3.5 shrink-0 text-amber-700"
                    aria-label="Unverified email"
                  />
                )}
                <span>{userEmail}</span>
              </span>
            </div>
          )}
        </div>
        <span
          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
            emailVerified
              ? 'bg-emerald-50 text-emerald-800'
              : 'bg-amber-50 text-amber-800'
          }`}
        >
          {emailVerified ? (
            <>
              <BadgeCheck className="h-3.5 w-3.5" /> Email Verified
            </>
          ) : (
            <>
              <AlertCircle className="h-3.5 w-3.5" /> Email Unverified
            </>
          )}
        </span>
      </div>

      {localErr && (
        <div className="rounded-xl bg-red-50 p-2.5 text-xs font-semibold text-red-700">
          {localErr}
        </div>
      )}
      {localMsg && (
        <div className="rounded-xl bg-emerald-50 p-2.5 text-xs font-semibold text-emerald-900">
          {localMsg}
        </div>
      )}

      {!emailVerified && (
        <div className="space-y-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-extrabold text-amber-950">
                Verify your account email ({userEmail})
              </div>
              <p className="text-amber-900">
                Required to unlock Email OTP password changes and receive security alerts.
              </p>
            </div>
            {!emailOtpSent && (
              <button
                type="button"
                disabled={emailBusy}
                onClick={() => void handleRequestEmailVerifyOtp()}
                className="rounded-xl bg-emerald-800 px-3.5 py-2 font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {emailBusy ? 'Sending...' : 'Send Email OTP'}
              </button>
            )}
          </div>
          {emailOtpSent && (
            <form onSubmit={(e) => void handleVerifyEmailOtp(e)} className="space-y-2">
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  maxLength={6}
                  pattern="\d{6}"
                  value={emailOtp}
                  onChange={(e) => setEmailOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="Enter 6-digit OTP"
                  className="w-40 rounded-xl border border-amber-300 bg-white px-3 py-2 text-center font-mono font-bold tracking-widest"
                />
                <button
                  type="button"
                  disabled={emailBusy || emailCooldown > 0}
                  onClick={() => void handleRequestEmailVerifyOtp()}
                  className="rounded-xl border border-amber-300 bg-white px-3 py-2 font-bold text-amber-900 disabled:opacity-50"
                >
                  {emailCooldown > 0 ? `Resend (${emailCooldown}s)` : 'Resend'}
                </button>
                <button
                  type="submit"
                  disabled={emailBusy || emailOtp.length !== 6}
                  className="inline-flex items-center gap-1 rounded-xl bg-emerald-800 px-4 py-2 font-bold text-white disabled:opacity-50"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {emailBusy ? 'Verifying...' : 'Verify Email'}
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      <div className="border-t border-stone-100 pt-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-bold text-stone-700">Change Account Password</div>
          <div className="flex gap-1 rounded-xl bg-stone-100 p-1 text-[11px] font-bold">
            <button
              type="button"
              onClick={() => switchTab('PASSWORD')}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 ${
                tab === 'PASSWORD' ? 'bg-white shadow-xs' : 'text-stone-500'
              }`}
            >
              <Lock className="h-3 w-3" /> Old Password
            </button>
            <button
              type="button"
              onClick={() => switchTab('EMAIL_OTP')}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 ${
                tab === 'EMAIL_OTP' ? 'bg-white shadow-xs' : 'text-stone-500'
              }`}
            >
              <Mail className="h-3 w-3" /> Email OTP
            </button>
            <button
              type="button"
              onClick={() => switchTab('SMS_OTP')}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 ${
                tab === 'SMS_OTP' ? 'bg-white shadow-xs' : 'text-stone-500'
              }`}
            >
              <Phone className="h-3 w-3" /> Phone OTP
            </button>
          </div>
        </div>

        {activeChannel && !activeChannelVerified ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            {tab === 'EMAIL_OTP'
              ? 'Verify your email address above first before changing password via Email OTP.'
              : 'This account does not have an OTP-verified mobile number yet. Use Old Password or Email OTP.'}
          </div>
        ) : (
          <form autoComplete="off" onSubmit={(e) => void handleChangePassword(e)} className="space-y-3 text-xs">
            {activeChannel && (
              <div className="flex flex-wrap items-center gap-2 rounded-xl bg-stone-50 p-2.5">
                <span className="font-semibold text-stone-700">
                  {tab === 'EMAIL_OTP' ? userEmail : (userPhone ?? 'Verified phone')}
                </span>
                <button
                  type="button"
                  disabled={pwdBusy || pwdCooldown > 0}
                  onClick={() => void handleRequestPwdOtp(activeChannel)}
                  className="rounded-lg bg-emerald-800 px-3 py-1.5 font-bold text-white disabled:opacity-50"
                >
                  {pwdCooldown > 0
                    ? `Resend (${pwdCooldown}s)`
                    : pwdOtpSent
                      ? 'Resend OTP'
                      : 'Send OTP'}
                </button>
                {pwdOtpSent && (
                  <span className="text-stone-600">
                    Sent to <strong>{pwdMaskedTarget}</strong>
                  </span>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-4">
              {tab === 'PASSWORD' ? (
                <input
                  type={showPasswords ? 'text' : 'password'}
                  name="dezzlr_merch_curr_secret"
                  autoComplete="one-time-code"
                  readOnly={!currUnlocked}
                  onFocus={() => setCurrUnlocked(true)}
                  onPointerDown={() => setCurrUnlocked(true)}
                  onMouseDown={() => setCurrUnlocked(true)}
                  onKeyDown={() => setCurrUnlocked(true)}
                  data-lpignore="true"
                  data-1p-ignore="true"
                  data-bwignore="true"
                  data-form-type="other"
                  required
                  value={currentPassword}
                  onChange={(e) => {
                    setCurrUnlocked(true);
                    setCurrentPassword(e.target.value);
                  }}
                  placeholder="Current password"
                  className="rounded-xl border border-stone-300 px-3 py-2"
                />
              ) : (
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  maxLength={6}
                  pattern="\d{6}"
                  value={pwdOtp}
                  onChange={(e) => setPwdOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="6-digit OTP"
                  className="rounded-xl border border-stone-300 px-3 py-2 font-mono font-bold tracking-widest"
                />
              )}
              <input
                type={showPasswords ? 'text' : 'password'}
                name="dezzlr_merch_new_secret"
                autoComplete="new-password"
                readOnly={!newUnlocked}
                onFocus={() => setNewUnlocked(true)}
                onPointerDown={() => setNewUnlocked(true)}
                onMouseDown={() => setNewUnlocked(true)}
                onKeyDown={() => setNewUnlocked(true)}
                data-lpignore="true"
                data-1p-ignore="true"
                data-bwignore="true"
                data-form-type="other"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => {
                  setNewUnlocked(true);
                  setNewPassword(e.target.value);
                }}
                placeholder="New password (min 8)"
                className="rounded-xl border border-stone-300 px-3 py-2"
              />
              <input
                type={showPasswords ? 'text' : 'password'}
                name="dezzlr_merch_confirm_secret"
                autoComplete="new-password"
                readOnly={!confirmUnlocked}
                onFocus={() => setConfirmUnlocked(true)}
                onPointerDown={() => setConfirmUnlocked(true)}
                onMouseDown={() => setConfirmUnlocked(true)}
                onKeyDown={() => setConfirmUnlocked(true)}
                data-lpignore="true"
                data-1p-ignore="true"
                data-bwignore="true"
                data-form-type="other"
                required
                minLength={8}
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmUnlocked(true);
                  setConfirmPassword(e.target.value);
                }}
                placeholder="Confirm new password"
                className="rounded-xl border border-stone-300 px-3 py-2"
              />
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowPasswords((v) => !v)}
                  aria-label={showPasswords ? 'Hide passwords' : 'Show passwords'}
                  className="rounded-xl border border-stone-300 px-2.5 py-2 text-stone-600 hover:bg-stone-50"
                >
                  {showPasswords ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
                <button
                  type="submit"
                  disabled={pwdBusy || (Boolean(activeChannel) && (!pwdOtpSent || pwdOtp.length !== 6))}
                  className="flex-1 rounded-xl bg-emerald-800 px-3 py-2 font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {pwdBusy ? 'Updating...' : activeChannel ? 'Verify & Save' : 'Update'}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
