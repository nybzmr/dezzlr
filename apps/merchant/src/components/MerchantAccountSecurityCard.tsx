import { useEmailOtpEnabled } from '../lib/useEmailOtpEnabled';
import { useEffect, useState } from 'react';
import {
  AlertCircle,
  BadgeCheck,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  PencilLine,
  Phone,
  ShieldCheck,
} from 'lucide-react';
import { AsyncButton, CollapsibleSection } from '@dezzlr/shared-ui';
import {
  ApiError,
  apiFetch,
  getMerchantSession,
  MerchantSession,
  setMerchantSession,
} from '../lib/api';

type SecurityTab = 'PASSWORD' | 'EMAIL_OTP' | 'SMS_OTP';
type EmailPanelMode = 'VIEW' | 'VERIFY' | 'CHANGE';
type PhonePanelMode = 'VIEW' | 'VERIFY_CURRENT' | 'CHANGE';

function useCountdown() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (seconds <= 0) return undefined;
    const timer = window.setInterval(() => {
      setSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [seconds]);
  return [seconds, setSeconds] as const;
}

function MaskedPasswordInput({
  name,
  value,
  onChange,
  placeholder,
  showText,
  required = true,
  minLength,
  className = '',
}: {
  name: string;
  value: string;
  onChange: (next: string) => void;
  placeholder: string;
  showText: boolean;
  required?: boolean;
  minLength?: number;
  className?: string;
}) {
  const [unlocked, setUnlocked] = useState(false);

  useEffect(() => {
    if (!value) setUnlocked(false);
  }, [value]);

  return (
    <input
      type={showText ? 'text' : 'password'}
      name={name}
      autoComplete="new-password"
      readOnly={!unlocked}
      onFocus={() => setUnlocked(true)}
      onPointerDown={() => setUnlocked(true)}
      onMouseDown={() => setUnlocked(true)}
      onKeyDown={() => setUnlocked(true)}
      data-lpignore="true"
      data-1p-ignore="true"
      data-bwignore="true"
      data-form-type="other"
      required={required}
      minLength={minLength}
      value={value}
      onChange={(e) => {
        setUnlocked(true);
        onChange(e.target.value);
      }}
      placeholder={placeholder}
      className={className}
    />
  );
}

function PasswordConfirmField({
  label,
  name,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  name: string;
  value: string;
  onChange: (next: string) => void;
  placeholder: string;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <label className="block font-bold text-[#18221D]">
      {label}
      <div className="relative mt-1">
        <MaskedPasswordInput
          name={name}
          value={value}
          onChange={onChange}
          placeholder={placeholder}
          showText={visible}
          className="w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] py-2 pr-9 pl-3"
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? 'Hide password' : 'Show password'}
          className="absolute top-1/2 right-2.5 -translate-y-1/2 text-stone-500 hover:text-[#18221D]"
        >
          {visible ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
        </button>
      </div>
    </label>
  );
}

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

  const emailOtpEnabled = useEmailOtpEnabled();
  const [emailVerified, setEmailVerified] = useState(Boolean(user?.emailVerified));
  const [phoneVerified, setPhoneVerified] = useState(Boolean(user?.phoneVerified));
  const [userEmail, setUserEmail] = useState(user?.email ?? '');
  const [userPhone, setUserPhone] = useState(user?.phone ?? null);

  // Email verification & change workflow state
  const [emailMode, setEmailMode] = useState<EmailPanelMode>('VIEW');
  const [emailOtp, setEmailOtp] = useState('');
  const [emailCooldown, setEmailCooldown] = useCountdown();
  const [emailBusy, setEmailBusy] = useState(false);
  const [nextEmailInput, setNextEmailInput] = useState('');
  const [emailChangePassword, setEmailChangePassword] = useState('');
  const [emailChangeOtpSent, setEmailChangeOtpSent] = useState(false);
  const [pendingNewEmail, setPendingNewEmail] = useState('');
  const [emailChangeOtp, setEmailChangeOtp] = useState('');

  // Phone verification & change workflow state
  const [phoneMode, setPhoneMode] = useState<PhonePanelMode>('VIEW');
  const [phoneCooldown, setPhoneCooldown] = useCountdown();
  const [phoneBusy, setPhoneBusy] = useState(false);
  const [verifyPhoneOtp, setVerifyPhoneOtp] = useState('');
  const [nextPhoneInput, setNextPhoneInput] = useState('');
  const [phoneChangePassword, setPhoneChangePassword] = useState('');
  const [phoneChangeOtpSent, setPhoneChangeOtpSent] = useState(false);
  const [pendingNewPhone, setPendingNewPhone] = useState('');
  const [phoneChangeOtp, setPhoneChangeOtp] = useState('');

  // Change password state
  const [tab, setTab] = useState<SecurityTab>('PASSWORD');
  const [currentPassword, setCurrentPassword] = useState('');
  const [pwdOtpSent, setPwdOtpSent] = useState(false);
  const [pwdMaskedTarget, setPwdMaskedTarget] = useState('');
  const [pwdOtp, setPwdOtp] = useState('');
  const [pwdCooldown, setPwdCooldown] = useCountdown();
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [pwdBusy, setPwdBusy] = useState(false);

  const [localMsg, setLocalMsg] = useState('');
  const [localErr, setLocalErr] = useState('');

  const resetEmailWorkflow = () => {
    setEmailMode('VIEW');
    setEmailOtp('');
    setNextEmailInput('');
    setEmailChangePassword('');
    setEmailChangeOtpSent(false);
    setPendingNewEmail('');
    setEmailChangeOtp('');
  };

  const resetPhoneWorkflow = () => {
    setPhoneMode('VIEW');
    setVerifyPhoneOtp('');
    setNextPhoneInput('');
    setPhoneChangePassword('');
    setPhoneChangeOtpSent(false);
    setPendingNewPhone('');
    setPhoneChangeOtp('');
  };

  const resetPasswordInputs = () => {
    setCurrentPassword('');
    setPwdOtp('');
    setPwdOtpSent(false);
    setPwdMaskedTarget('');
    setPwdCooldown(0);
    setNewPassword('');
    setConfirmPassword('');
    setShowPasswords(false);
  };

  useEffect(() => {
    setEmailVerified(Boolean(user?.emailVerified));
    setPhoneVerified(Boolean(user?.phoneVerified));
    setUserEmail(user?.email ?? '');
    setUserPhone(user?.phone ?? null);
    resetPasswordInputs();
  }, [user?.email, user?.emailVerified, user?.phone, user?.phoneVerified]);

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

  const updateSessionContact = (patch: Partial<MerchantSession['user']>) => {
    const curr = getMerchantSession();
    if (!curr) return;
    setMerchantSession({
      ...curr,
      user: { ...curr.user, ...patch },
    });
  };

  // --- Email Verification & Change Handlers ---
  const handleRequestCurrentEmailOtp = async () => {
    setEmailBusy(true);
    setLocalErr('');
    try {
      const res = await apiFetch<{ sent: boolean; email: string }>('/auth/email/request-otp', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setEmailMode('VERIFY');
      setEmailCooldown(30);
      reportSuccess(`Verification OTP sent to ${res.email}.`);
    } catch (e) {
      reportError(e instanceof ApiError ? e.message : 'Unable to send email OTP.');
    } finally {
      setEmailBusy(false);
    }
  };

  const handleVerifyCurrentEmailOtp = async (e: React.FormEvent) => {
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
      resetEmailWorkflow();
      updateSessionContact({ email: res.email, emailVerified: true });
      reportSuccess('Account email verified.');
      onVerified?.();
    } catch (e) {
      reportError(e instanceof ApiError ? e.message : 'Email OTP verification failed.');
    } finally {
      setEmailBusy(false);
    }
  };

  const handleRequestEmailChangeOtp = async (e?: React.FormEvent, overrideEmail?: string) => {
    e?.preventDefault();
    const targetEmail = (overrideEmail ?? nextEmailInput).trim().toLowerCase();
    if (!targetEmail) {
      reportError('Enter your new email address.');
      return;
    }
    if (user?.hasPasswordSet !== false && !emailChangePassword) {
      reportError('Enter your current password to verify email changes.');
      return;
    }
    setEmailBusy(true);
    setLocalErr('');
    try {
      const res = await apiFetch<{ sent: boolean; email: string }>(
        '/auth/email/change/request-otp',
        {
          method: 'POST',
          body: JSON.stringify({
            email: targetEmail,
            ...(user?.hasPasswordSet !== false ? { currentPassword: emailChangePassword } : {}),
          }),
        },
      );
      setPendingNewEmail(res.email);
      setNextEmailInput(res.email);
      setEmailChangeOtpSent(true);
      setEmailCooldown(30);
      reportSuccess(`Verification code sent to ${res.email}. Enter it below to finish updating.`);
    } catch (e2) {
      reportError(e2 instanceof ApiError ? e2.message : 'Unable to send verification code.');
    } finally {
      setEmailBusy(false);
    }
  };

  const handleConfirmEmailChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingNewEmail || emailChangeOtp.trim().length !== 6) {
      reportError('Enter the 6-digit verification code sent to your new email.');
      return;
    }
    setEmailBusy(true);
    setLocalErr('');
    try {
      const nextSession = await apiFetch<MerchantSession>('/auth/email/change/confirm', {
        method: 'POST',
        body: JSON.stringify({
          email: pendingNewEmail,
          otp: emailChangeOtp.trim(),
        }),
      });
      setMerchantSession(nextSession);
      setUserEmail(nextSession.user.email);
      setEmailVerified(Boolean(nextSession.user.emailVerified));
      resetEmailWorkflow();
      reportSuccess(
        `Login email updated to ${nextSession.user.email} and verified. Other active sessions were signed out.`,
      );
      onVerified?.();
    } catch (e2) {
      reportError(e2 instanceof ApiError ? e2.message : 'Unable to verify new email address.');
    } finally {
      setEmailBusy(false);
    }
  };

  // --- Phone Verification & Change Handlers ---
  const handleRequestCurrentPhoneOtp = async () => {
    if (!userPhone) return;
    setPhoneBusy(true);
    setLocalErr('');
    try {
      const res = await apiFetch<{ sent: boolean; phone: string }>('/auth/phone/request-otp', {
        method: 'POST',
        body: JSON.stringify({ phone: userPhone }),
      });
      setPhoneMode('VERIFY_CURRENT');
      setPhoneCooldown(30);
      reportSuccess(`SMS verification OTP sent to ${res.phone}.`);
    } catch (e) {
      reportError(e instanceof ApiError ? e.message : 'Unable to send SMS OTP.');
    } finally {
      setPhoneBusy(false);
    }
  };

  const handleVerifyCurrentPhoneOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userPhone) return;
    setPhoneBusy(true);
    setLocalErr('');
    try {
      const res = await apiFetch<{ phone: string; phoneVerified: boolean }>(
        '/auth/phone/verify-otp',
        {
          method: 'POST',
          body: JSON.stringify({ phone: userPhone, otp: verifyPhoneOtp.trim() }),
        },
      );
      setUserPhone(res.phone);
      setPhoneVerified(true);
      resetPhoneWorkflow();
      updateSessionContact({ phone: res.phone, phoneVerified: true });
      reportSuccess(`Mobile number ${res.phone} verified.`);
      onVerified?.();
    } catch (e2) {
      reportError(e2 instanceof ApiError ? e2.message : 'Mobile OTP verification failed.');
    } finally {
      setPhoneBusy(false);
    }
  };

  const handleRequestPhoneChangeOtp = async (e?: React.FormEvent, overridePhone?: string) => {
    e?.preventDefault();
    const targetPhone = (overridePhone ?? nextPhoneInput).trim();
    if (!targetPhone) {
      reportError('Enter your new mobile number.');
      return;
    }
    if (user?.hasPasswordSet !== false && !phoneChangePassword) {
      reportError('Enter your current password to verify mobile number changes.');
      return;
    }
    setPhoneBusy(true);
    setLocalErr('');
    try {
      const res = await apiFetch<{ sent: boolean; phone: string }>(
        '/auth/phone/change/request-otp',
        {
          method: 'POST',
          body: JSON.stringify({
            phone: targetPhone,
            ...(user?.hasPasswordSet !== false ? { currentPassword: phoneChangePassword } : {}),
          }),
        },
      );
      setPendingNewPhone(res.phone);
      setNextPhoneInput(res.phone);
      setPhoneChangeOtpSent(true);
      setPhoneCooldown(30);
      reportSuccess(`SMS OTP sent to ${res.phone}. Enter the 6-digit code to confirm.`);
    } catch (e2) {
      reportError(e2 instanceof ApiError ? e2.message : 'Unable to send SMS OTP.');
    } finally {
      setPhoneBusy(false);
    }
  };

  const handleConfirmPhoneChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingNewPhone || phoneChangeOtp.trim().length !== 6) {
      reportError('Enter the 6-digit SMS OTP sent to your new mobile number.');
      return;
    }
    setPhoneBusy(true);
    setLocalErr('');
    try {
      const res = await apiFetch<{ phone: string; phoneVerified: boolean }>(
        '/auth/phone/change/confirm',
        {
          method: 'POST',
          body: JSON.stringify({
            phone: pendingNewPhone,
            otp: phoneChangeOtp.trim(),
          }),
        },
      );
      setUserPhone(res.phone);
      setPhoneVerified(true);
      resetPhoneWorkflow();
      updateSessionContact({ phone: res.phone, phoneVerified: true });
      reportSuccess(`Account mobile number updated to ${res.phone} and verified.`);
      onVerified?.();
    } catch (e2) {
      reportError(e2 instanceof ApiError ? e2.message : 'Unable to verify new mobile number.');
    } finally {
      setPhoneBusy(false);
    }
  };

  // --- Password Change Handlers ---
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
      reportError(e instanceof ApiError ? e.message : 'Unable to send password change OTP.');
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
      reportError(e instanceof ApiError ? e.message : 'Password update failed.');
    } finally {
      setPwdBusy(false);
    }
  };

  const activeChannel = tab === 'EMAIL_OTP' ? 'EMAIL' : tab === 'SMS_OTP' ? 'SMS' : null;
  const activeChannelVerified =
    tab === 'EMAIL_OTP' ? emailVerified : tab === 'SMS_OTP' ? phoneVerified : true;

  return (
    <div className="space-y-5 rounded-2xl border border-[#E4DDD0] bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 space-y-0.5">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-[#0B5D3B]" />
            <h3 className="text-base font-extrabold text-[#18221D]">
              Account Security & Verification
            </h3>
          </div>
          {user && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-stone-600">
              <span className="font-semibold text-[#18221D]">{user.fullName}</span>
              <span>·</span>
              <span>{userEmail}</span>
              {userPhone && (
                <>
                  <span>·</span>
                  <span>{userPhone}</span>
                </>
              )}
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
              emailVerified
                ? 'bg-[#E3F2EA] text-[#0B5D3B]'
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
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
              phoneVerified
                ? 'bg-[#E3F2EA] text-[#0B5D3B]'
                : 'bg-amber-50 text-amber-800'
            }`}
          >
            {phoneVerified ? (
              <>
                <BadgeCheck className="h-3.5 w-3.5" /> Phone Verified
              </>
            ) : (
              <>
                <AlertCircle className="h-3.5 w-3.5" /> Phone Unverified
              </>
            )}
          </span>
        </div>
      </div>

      {!onError && localErr && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-2.5 text-xs font-semibold text-red-700">
          {localErr}
        </div>
      )}
      {!onNotice && localMsg && (
        <div className="rounded-xl border border-emerald-200 bg-[#EFF7F1] p-2.5 text-xs font-semibold text-[#0B5D3B]">
          {localMsg}
        </div>
      )}

      {/* Email & Mobile Credentials Management */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {/* Login Email */}
        <div className="space-y-3 rounded-2xl border border-[#E4DDD0] bg-[#FAF7F2] p-4 text-xs">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 font-extrabold text-[#18221D]">
                <Mail className="h-3.5 w-3.5 text-[#0B5D3B]" />
                Login Email
              </div>
              <div className="mt-1 truncate text-sm font-bold text-[#18221D]">{userEmail}</div>
              <p className="mt-0.5 text-[11px] text-stone-500">
                Use this email to sign in to the partner portal.
              </p>
            </div>
            {emailOtpEnabled && emailMode === 'VIEW' && (
              <div className="flex flex-wrap gap-1.5">
                {!emailVerified && (
                  <button
                    type="button"
                    disabled={emailBusy}
                    onClick={() => void handleRequestCurrentEmailOtp()}
                    className="rounded-xl bg-[#0B5D3B] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#08452B] disabled:opacity-50"
                  >
                    {emailBusy ? 'Sending...' : 'Verify Email'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    resetEmailWorkflow();
                    setEmailMode('CHANGE');
                    setLocalErr('');
                  }}
                  className="inline-flex items-center gap-1 rounded-xl border border-[#0B5D3B]/40 bg-white px-3 py-1.5 text-[11px] font-bold text-[#0B5D3B] hover:bg-[#EFF7F1]"
                >
                  <PencilLine className="h-3 w-3" /> Change Email
                </button>
              </div>
            )}
          </div>

          {emailMode === 'VERIFY' && (
            <form
              onSubmit={(e) => void handleVerifyCurrentEmailOtp(e)}
              className="space-y-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3"
            >
              <div className="font-bold text-amber-950">
                Enter the 6-digit OTP sent to {userEmail}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  maxLength={6}
                  pattern="\d{6}"
                  value={emailOtp}
                  onChange={(e) => setEmailOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="6-digit OTP"
                  className="w-36 rounded-xl border border-amber-300 bg-white px-3 py-2 text-center font-mono font-bold tracking-widest"
                />
                <button
                  type="button"
                  disabled={emailBusy || emailCooldown > 0}
                  onClick={() => void handleRequestCurrentEmailOtp()}
                  className="rounded-xl border border-amber-300 bg-white px-3 py-2 font-bold text-amber-900 disabled:opacity-50"
                >
                  {emailBusy && emailCooldown === 0
                    ? 'Sending...'
                    : emailCooldown > 0
                      ? `Resend (${emailCooldown}s)`
                      : 'Resend'}
                </button>
                <button
                  type="submit"
                  disabled={emailBusy || emailOtp.length !== 6}
                  className="inline-flex items-center gap-1 rounded-xl bg-[#0B5D3B] px-3.5 py-2 font-bold text-white disabled:opacity-50"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {emailBusy ? 'Verifying...' : 'Verify'}
                </button>
                <button
                  type="button"
                  onClick={resetEmailWorkflow}
                  className="px-2 py-2 font-semibold text-stone-600 hover:text-stone-900"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          {emailMode === 'CHANGE' && (
            <div className="space-y-3 rounded-xl border border-[#D8D0C2] bg-white p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-extrabold text-[#18221D]">
                  {emailChangeOtpSent ? 'Step 2: Verify New Email' : 'Step 1: Enter New Email'}
                </span>
                <button
                  type="button"
                  onClick={resetEmailWorkflow}
                  className="text-[11px] font-bold text-stone-500 hover:text-[#18221D]"
                >
                  Cancel
                </button>
              </div>

              {!emailChangeOtpSent ? (
                <form onSubmit={(e) => void handleRequestEmailChangeOtp(e)} className="space-y-2.5">
                  {user?.hasPasswordSet !== false && (
                    <PasswordConfirmField
                      label="Current Password"
                      name="dezzlr_merch_email_curr_pwd"
                      value={emailChangePassword}
                      onChange={setEmailChangePassword}
                      placeholder="Confirm your current password"
                    />
                  )}
                  <label className="block font-bold text-[#18221D]">
                    New Email Address
                    <input
                      type="email"
                      autoComplete="off"
                      required
                      value={nextEmailInput}
                      onChange={(e) => setNextEmailInput(e.target.value)}
                      placeholder="owner@yourbakery.com"
                      className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2"
                    />
                  </label>
                  <p className="text-[11px] text-stone-500">
                    Your current login email stays active until you confirm the OTP sent to the new address.
                  </p>
                  <button
                    type="submit"
                    disabled={emailBusy}
                    className="w-full rounded-xl bg-[#0B5D3B] px-3.5 py-2 font-bold text-white hover:bg-[#08452B] disabled:opacity-50"
                  >
                    {emailBusy ? 'Sending Verification OTP...' : 'Send Verification OTP'}
                  </button>
                </form>
              ) : (
                <form onSubmit={(e) => void handleConfirmEmailChange(e)} className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-600">
                    <span>
                      Code sent to <strong className="text-[#18221D]">{pendingNewEmail}</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setEmailChangeOtpSent(false);
                        setEmailChangeOtp('');
                        setLocalErr('');
                      }}
                      className="font-bold text-[#0B5D3B] hover:underline"
                    >
                      Edit email
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      inputMode="numeric"
                      required
                      maxLength={6}
                      pattern="\d{6}"
                      value={emailChangeOtp}
                      onChange={(e) =>
                        setEmailChangeOtp(e.target.value.replace(/\D/g, '').slice(0, 6))
                      }
                      placeholder="6-digit OTP"
                      className="w-36 rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 text-center font-mono font-bold tracking-widest"
                    />
                    <button
                      type="button"
                      disabled={emailBusy || emailCooldown > 0}
                      onClick={() => void handleRequestEmailChangeOtp(undefined, pendingNewEmail)}
                      className="rounded-xl border border-[#D8D0C2] bg-white px-3 py-2 font-bold text-[#18221D] disabled:opacity-50"
                    >
                      {emailCooldown > 0 ? `Resend (${emailCooldown}s)` : 'Resend OTP'}
                    </button>
                    <button
                      type="submit"
                      disabled={emailBusy || emailChangeOtp.length !== 6}
                      className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-[#0B5D3B] px-3.5 py-2 font-bold text-white hover:bg-[#08452B] disabled:opacity-50"
                    >
                      <ShieldCheck className="h-3.5 w-3.5" />
                      {emailBusy ? 'Updating...' : 'Verify & Update Email'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </div>

        {/* Mobile Number */}
        <div className="space-y-3 rounded-2xl border border-[#E4DDD0] bg-[#FAF7F2] p-4 text-xs">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 font-extrabold text-[#18221D]">
                <Phone className="h-3.5 w-3.5 text-[#0B5D3B]" />
                Mobile Number
              </div>
              <div className="mt-1 truncate text-sm font-bold text-[#18221D]">
                {userPhone ?? 'No mobile number set'}
              </div>
              <p className="mt-0.5 text-[11px] text-stone-500">
                Used for SMS OTP verification. Store public contact is edited under Store Profile.
              </p>
            </div>
            {phoneMode === 'VIEW' && (
              <div className="flex flex-wrap gap-1.5">
                {!phoneVerified && userPhone && (
                  <button
                    type="button"
                    disabled={phoneBusy}
                    onClick={() => void handleRequestCurrentPhoneOtp()}
                    className="rounded-xl bg-[#0B5D3B] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#08452B] disabled:opacity-50"
                  >
                    {phoneBusy ? 'Sending...' : 'Verify Number'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    resetPhoneWorkflow();
                    setPhoneMode('CHANGE');
                    setLocalErr('');
                  }}
                  className="inline-flex items-center gap-1 rounded-xl border border-[#0B5D3B]/40 bg-white px-3 py-1.5 text-[11px] font-bold text-[#0B5D3B] hover:bg-[#EFF7F1]"
                >
                  <PencilLine className="h-3 w-3" /> {userPhone ? 'Change Number' : 'Add Number'}
                </button>
              </div>
            )}
          </div>

          {phoneMode === 'VERIFY_CURRENT' && userPhone && (
            <form
              onSubmit={(e) => void handleVerifyCurrentPhoneOtp(e)}
              className="space-y-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3"
            >
              <div className="font-bold text-amber-950">
                Enter the 6-digit SMS OTP sent to {userPhone}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  maxLength={6}
                  pattern="\d{6}"
                  value={verifyPhoneOtp}
                  onChange={(e) => setVerifyPhoneOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="6-digit OTP"
                  className="w-36 rounded-xl border border-amber-300 bg-white px-3 py-2 text-center font-mono font-bold tracking-widest"
                />
                <button
                  type="button"
                  disabled={phoneBusy || phoneCooldown > 0}
                  onClick={() => void handleRequestCurrentPhoneOtp()}
                  className="rounded-xl border border-amber-300 bg-white px-3 py-2 font-bold text-amber-900 disabled:opacity-50"
                >
                  {phoneCooldown > 0 ? `Resend (${phoneCooldown}s)` : 'Resend'}
                </button>
                <button
                  type="submit"
                  disabled={phoneBusy || verifyPhoneOtp.length !== 6}
                  className="inline-flex items-center gap-1 rounded-xl bg-[#0B5D3B] px-3.5 py-2 font-bold text-white disabled:opacity-50"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {phoneBusy ? 'Verifying...' : 'Verify'}
                </button>
                <button
                  type="button"
                  onClick={resetPhoneWorkflow}
                  className="px-2 py-2 font-semibold text-stone-600 hover:text-stone-900"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          {phoneMode === 'CHANGE' && (
            <div className="space-y-3 rounded-xl border border-[#D8D0C2] bg-white p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-extrabold text-[#18221D]">
                  {phoneChangeOtpSent
                    ? 'Step 2: Verify New Mobile'
                    : 'Step 1: Enter New Mobile'}
                </span>
                <button
                  type="button"
                  onClick={resetPhoneWorkflow}
                  className="text-[11px] font-bold text-stone-500 hover:text-[#18221D]"
                >
                  Cancel
                </button>
              </div>

              {!phoneChangeOtpSent ? (
                <form onSubmit={(e) => void handleRequestPhoneChangeOtp(e)} className="space-y-2.5">
                  {user?.hasPasswordSet !== false && (
                    <PasswordConfirmField
                      label="Current Password"
                      name="dezzlr_merch_phone_curr_pwd"
                      value={phoneChangePassword}
                      onChange={setPhoneChangePassword}
                      placeholder="Confirm your current password"
                    />
                  )}
                  <label className="block font-bold text-[#18221D]">
                    New Mobile Number
                    <input
                      type="tel"
                      autoComplete="off"
                      required
                      value={nextPhoneInput}
                      onChange={(e) => setNextPhoneInput(e.target.value)}
                      placeholder="+91 98765 43210"
                      className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2"
                    />
                  </label>
                  <p className="text-[11px] text-stone-500">
                    Your current mobile number stays unchanged until you confirm the SMS code on the new number.
                  </p>
                  <button
                    type="submit"
                    disabled={phoneBusy}
                    className="w-full rounded-xl bg-[#0B5D3B] px-3.5 py-2 font-bold text-white hover:bg-[#08452B] disabled:opacity-50"
                  >
                    {phoneBusy ? 'Sending SMS OTP...' : 'Send SMS OTP'}
                  </button>
                </form>
              ) : (
                <form onSubmit={(e) => void handleConfirmPhoneChange(e)} className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-600">
                    <span>
                      SMS code sent to <strong className="text-[#18221D]">{pendingNewPhone}</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setPhoneChangeOtpSent(false);
                        setPhoneChangeOtp('');
                        setLocalErr('');
                      }}
                      className="font-bold text-[#0B5D3B] hover:underline"
                    >
                      Edit number
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      inputMode="numeric"
                      required
                      maxLength={6}
                      pattern="\d{6}"
                      value={phoneChangeOtp}
                      onChange={(e) =>
                        setPhoneChangeOtp(e.target.value.replace(/\D/g, '').slice(0, 6))
                      }
                      placeholder="6-digit OTP"
                      className="w-36 rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 text-center font-mono font-bold tracking-widest"
                    />
                    <button
                      type="button"
                      disabled={phoneBusy || phoneCooldown > 0}
                      onClick={() => void handleRequestPhoneChangeOtp(undefined, pendingNewPhone)}
                      className="rounded-xl border border-[#D8D0C2] bg-white px-3 py-2 font-bold text-[#18221D] disabled:opacity-50"
                    >
                      {phoneCooldown > 0 ? `Resend (${phoneCooldown}s)` : 'Resend OTP'}
                    </button>
                    <button
                      type="submit"
                      disabled={phoneBusy || phoneChangeOtp.length !== 6}
                      className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-[#0B5D3B] px-3.5 py-2 font-bold text-white hover:bg-[#08452B] disabled:opacity-50"
                    >
                      <ShieldCheck className="h-3.5 w-3.5" />
                      {phoneBusy ? 'Updating...' : 'Verify & Update Mobile'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Collapsible Password Management */}
      <CollapsibleSection
        title="Password Management"
        subtitle="Use your current password or an available verification code."
        defaultOpen={false}
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-extrabold text-[#18221D]">Choose Verification Method</div>
          <div className="flex gap-1 rounded-xl bg-[#F6F1E7] p-1 text-[11px] font-bold">
            <button
              type="button"
              disabled={pwdBusy}
              onClick={() => switchTab('PASSWORD')}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 ${
                tab === 'PASSWORD' ? 'bg-white text-[#18221D] shadow-xs' : 'text-stone-600'
              }`}
            >
              <Lock className="h-3 w-3" /> Old Password
            </button>
            {emailOtpEnabled && (<button
              type="button"
              disabled={pwdBusy}
              onClick={() => switchTab('EMAIL_OTP')}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 ${
                tab === 'EMAIL_OTP' ? 'bg-white text-[#18221D] shadow-xs' : 'text-stone-600'
              }`}
            >
              <Mail className="h-3 w-3" /> Email OTP
            </button>)}
            <button
              type="button"
              disabled={pwdBusy}
              onClick={() => switchTab('SMS_OTP')}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 ${
                tab === 'SMS_OTP' ? 'bg-white text-[#18221D] shadow-xs' : 'text-stone-600'
              }`}
            >
              <Phone className="h-3 w-3" /> Phone OTP
            </button>
          </div>
        </div>

        {activeChannel && !activeChannelVerified ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            {tab === 'EMAIL_OTP'
              ? 'Verify your login email above first before changing your password via Email OTP.'
              : 'Verify a mobile number above first before changing your password via Phone OTP.'}
          </div>
        ) : (
          <form autoComplete="off" onSubmit={(e) => void handleChangePassword(e)} className="space-y-3 text-xs">
            {activeChannel && (
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#EFEAE0] bg-[#FAF7F2] p-2.5">
                <span className="font-semibold text-[#18221D]">
                  {tab === 'EMAIL_OTP' ? userEmail : (userPhone ?? 'Verified phone')}
                </span>
                <button
                  type="button"
                  disabled={pwdBusy || pwdCooldown > 0}
                  onClick={() => void handleRequestPwdOtp(activeChannel)}
                  className="rounded-lg bg-[#0B5D3B] px-3 py-1.5 font-bold text-white hover:bg-[#08452B] disabled:opacity-50"
                >
                  {pwdBusy && pwdCooldown === 0
                    ? 'Sending...'
                    : pwdCooldown > 0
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
                <MaskedPasswordInput
                  name="dezzlr_merch_curr_secret"
                  value={currentPassword}
                  onChange={setCurrentPassword}
                  placeholder="Current password"
                  showText={showPasswords}
                  className="rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2"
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
                  className="rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 font-mono font-bold tracking-widest"
                />
              )}
              <MaskedPasswordInput
                name="dezzlr_merch_new_secret"
                value={newPassword}
                onChange={setNewPassword}
                minLength={8}
                placeholder="New password (min 8)"
                showText={showPasswords}
                className="rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2"
              />
              <MaskedPasswordInput
                name="dezzlr_merch_confirm_secret"
                value={confirmPassword}
                onChange={setConfirmPassword}
                minLength={8}
                placeholder="Confirm new password"
                showText={showPasswords}
                className="rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2"
              />
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowPasswords((v) => !v)}
                  aria-label={showPasswords ? 'Hide passwords' : 'Show passwords'}
                  className="rounded-xl border border-[#D8D0C2] bg-white px-2.5 py-2 text-stone-600 hover:bg-[#FAF7F2]"
                >
                  {showPasswords ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
                <AsyncButton
                  type="submit"
                  busy={pwdBusy}
                  busyLabel="Updating..."
                  disabled={Boolean(activeChannel) && (!pwdOtpSent || pwdOtp.length !== 6)}
                  className="flex-1 rounded-xl bg-[#0B5D3B] px-3 py-2 font-bold text-white hover:bg-[#08452B]"
                >
                  {activeChannel ? 'Verify & Save' : 'Update'}
                </AsyncButton>
              </div>
            </div>
          </form>
        )}
      </CollapsibleSection>
    </div>
  );
}
