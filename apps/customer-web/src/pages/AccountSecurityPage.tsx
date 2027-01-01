import { TaskPage } from '@dezzlr/shared-ui';
import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  BadgeCheck,
  CheckCircle2,
  KeyRound,
  Mail,
  Phone,
  ShieldCheck,
} from 'lucide-react';
import { useToast } from '@dezzlr/shared-ui';
import { Link, Navigate } from 'react-router-dom';
import { EmailVerificationGate } from '../components/EmailVerificationGate';
import { PasswordSecurityModal } from '../components/PasswordRecoveryModal';
import { PhoneVerificationGate } from '../components/PhoneVerificationGate';
import { useAuthCart } from '../context/AuthCartContext';

export function AccountSecurityPage() {
  const { session, setSession, refreshProfile, locale, publicConfig } = useAuthCart();
  const toast = useToast();
  const user = session?.user;

  const [verifyModal, setVerifyModal] = useState<'EMAIL' | 'PHONE' | null>(null);
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && verifyModal) {
        setVerifyModal(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [verifyModal]);

  if (!user) {
    return <Navigate to="/account" replace />;
  }

  const hasPasswordSet = user.hasPasswordSet !== false;
  const emailVerified = Boolean(user.emailVerified);
  const phoneVerified = Boolean(user.phoneVerified);

  if (verifyModal === 'EMAIL') {
    return (
      <TaskPage>
        <EmailVerificationGate
          initialEmail={user.email}
          locale={locale}
          onCancel={() => setVerifyModal(null)}
          onVerified={async () => {
            await refreshProfile();
            setVerifyModal(null);
            const msg = 'Email address verified.';
            setNotice(msg);
            toast.success(msg);
          }}
        />
      </TaskPage>
    );
  }

  if (verifyModal === 'PHONE') {
    return (
      <TaskPage>
        <PhoneVerificationGate
          smsOtpEnabled={publicConfig?.smsOtpEnabled}
          initialPhone={user.phone}
          locale={locale}
          submitLabel={locale === 'hi' ? 'मोबाइल सत्यापित करें' : 'Verify Mobile'}
          onCancel={() => setVerifyModal(null)}
          onVerified={async () => {
            await refreshProfile();
            setVerifyModal(null);
            const msg = 'Mobile number verified.';
            setNotice(msg);
            toast.success(msg);
          }}
        />
      </TaskPage>
    );
  }

  if (passwordModalOpen) {
    return (
      <PasswordSecurityModal
        userEmail={user.email}
        smsOtpEnabled={publicConfig?.smsOtpEnabled}
        emailOtpEnabled={publicConfig?.emailOtpEnabled}
        emailVerified={emailVerified}
        phoneVerified={phoneVerified}
        userPhone={user.phone}
        hasPasswordSet={hasPasswordSet}
        hasGoogleLinked={Boolean(user.hasGoogleLinked)}
        googleAuth={publicConfig?.googleAuth}
        onRequestVerifyEmail={() => {
          setPasswordModalOpen(false);
          setVerifyModal('EMAIL');
        }}
        onRequestVerifyPhone={() => {
          setPasswordModalOpen(false);
          setVerifyModal('PHONE');
        }}
        onClose={() => setPasswordModalOpen(false)}
        onChanged={(nextSession) => {
          setSession(nextSession);
          setPasswordModalOpen(false);
          const msg = 'Password updated. Other active sessions were signed out for safety.';
          setNotice(msg);
          toast.success(msg);
        }}
      />
    );
  }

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
          Manage your sign-in details and verify your mobile number.
        </p>
      </div>

      {notice && (
        <div className="flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-bold text-[#0B5D3B]">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Email & Phone Verification Status Cards */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <div className="flex flex-col justify-between gap-4 rounded-3xl border border-[#E6DFD1] bg-white p-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Mail className="h-4 w-4 text-[#0B5D3B]" />
                <h2 className="text-sm font-extrabold text-[#18221D]">
                  Email Verification
                </h2>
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
            <p className="mt-1.5 break-all text-xs font-semibold text-stone-700">
              {user.email}
            </p>
          </div>

          {!publicConfig?.emailOtpEnabled ? (
            <p className="text-sm text-stone-700">
              {publicConfig?.smsOtpEnabled === false ? (locale === 'hi' ? 'सत्यापित परीक्षण खाते से साइन इन करें।' : 'Use a verified test account for checkout.')
                : locale === 'hi' ? 'साइन इन के लिए ईमेल और सत्यापन के लिए मोबाइल का उपयोग करें।'
                : 'Use email for sign-in and your mobile number for verification.'}
            </p>
          ) : emailVerified ? (
            <div className="flex items-center gap-2 rounded-xl bg-[#FAF7F2] p-3 text-xs font-semibold text-[#0B5D3B]">
              <BadgeCheck className="h-4 w-4 shrink-0" />
              <span>Ready for receipts and security recovery codes.</span>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setVerifyModal('EMAIL')}
              className="w-full rounded-2xl bg-[#0B5D3B] px-4 py-2.5 text-xs font-extrabold text-white transition hover:bg-[#094C30]"
            >
              Verify Email via OTP
            </button>
          )}
        </div>

        <div className="flex flex-col justify-between gap-4 rounded-3xl border border-[#E6DFD1] bg-white p-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Phone className="h-4 w-4 text-[#0B5D3B]" />
                <h2 className="text-sm font-extrabold text-[#18221D]">
                  Mobile Number
                </h2>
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
            <p className="mt-1.5 text-xs font-semibold text-stone-700">
              {user.phone ?? 'No mobile number added yet'}
            </p>
          </div>

          {phoneVerified ? (
            <div className="flex items-center gap-2 rounded-xl bg-[#FAF7F2] p-3 text-xs font-semibold text-[#0B5D3B]">
              <ShieldCheck className="h-4 w-4 shrink-0" />
              <span>Verified mobile number ready for instant checkout.</span>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setVerifyModal('PHONE')}
              className="w-full rounded-2xl bg-[#0B5D3B] px-4 py-2.5 text-xs font-extrabold text-white transition hover:bg-[#094C30]"
            >
              Verify Mobile Number
            </button>
          )}
        </div>
      </div>

      {/* Password Management Summary Card */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-[#E6DFD1] bg-white p-5 sm:p-6">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#E3F2EA] text-[#0B5D3B]">
            <KeyRound className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-extrabold text-[#18221D]">
              {hasPasswordSet ? 'Account Password' : 'Set Account Password'}
            </h2>
            <p className="text-xs text-stone-500">
              {hasPasswordSet
                ? 'Use your current password or an available verification method.'
                : 'Your account uses Google Sign-In. Add a password anytime to sign in with email too.'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setPasswordModalOpen(true)}
          className="rounded-2xl border border-[#CBE2D2] bg-[#EFF7F1] px-4 py-2.5 text-xs font-extrabold text-[#0B5D3B] transition hover:bg-[#E3F2EA]"
        >
          {hasPasswordSet ? 'Change Password' : 'Set Password'}
        </button>
      </section>






    </div>
  );
}
