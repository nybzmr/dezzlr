import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bell,
  Check,
  CheckCircle2,
  ChevronRight,
  Clipboard,
  ClipboardCheck,
  FileText,
  Gift,
  KeyRound,
  LogOut,
  Mail,
  MapPin,
  Phone,
  Settings,
  ShieldCheck,
  Trash2,
  User,
  Utensils,
  X,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  formatInr,
  LAKHIMPUR_LOCALITIES,
  USER_DIET_PREFERENCES,
  UserDietPreference,
} from '@dezzlr/shared';
import { EmailVerificationGate } from '../components/EmailVerificationGate';
import {
  PasswordRecoveryModal,
  PasswordSecurityModal,
} from '../components/PasswordRecoveryModal';
import { PhoneVerificationGate } from '../components/PhoneVerificationGate';
import { useAuthCart } from '../context/AuthCartContext';
import { ApiError, apiFetch, StoredSession } from '../lib/api';
import { buildSimulatedGoogleToken, mountGoogleSignInButton } from '../lib/googleGsi';
import { t } from '../lib/translations';

type ProfileModalKind =
  | null
  | 'NAME_EMAIL'
  | 'PASSWORD_SECURITY'
  | 'EMAIL_VERIFY'
  | 'PHONE'
  | 'CITY_AREA'
  | 'USUALS'
  | 'DIET'
  | 'TERMS'
  | 'SETTINGS';

export function AuthPage() {
  const {
    session,
    setSession,
    refreshProfile,
    updateProfile,
    locale,
    setLocale,
    coords,
    setCoords,
    favorites,
    toggleFavorite,
    publicConfig,
    logout,
    deleteAccount,
  } = useAuthCart();

  // Signed-out auth form state
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [forgotModalOpen, setForgotModalOpen] = useState(false);

  // Shared feedback
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Signed-in profile modals & forms
  const [activeModal, setActiveModal] = useState<ProfileModalKind>(null);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  const [inviteCodeInput, setInviteCodeInput] = useState('');
  const [redeemingInvite, setRedeemingInvite] = useState(false);
  const [copiedReferral, setCopiedReferral] = useState(false);
  const [confirmDeleteText, setConfirmDeleteText] = useState('');
  const [deleting, setDeleting] = useState(false);

  // Google Sign-In state
  const googleBtnRef = useRef<HTMLDivElement | null>(null);
  const [googleChooserOpen, setGoogleChooserOpen] = useState(false);
  const [googleEmailInput, setGoogleEmailInput] = useState('diya.google@gmail.com');
  const [googleNameInput, setGoogleNameInput] = useState('Diya Verma');
  const [googleBusy, setGoogleBusy] = useState(false);

  useEffect(() => {
    if (session?.user) {
      setEditName(session.user.fullName);
      setEditEmail(session.user.email);
    }
  }, [session?.user]);

  const handleGoogleIdToken = useCallback(
    async (idToken: string) => {
      setGoogleBusy(true);
      setError('');
      setNotice('');
      try {
        const res = await apiFetch<StoredSession>('/auth/google', {
          method: 'POST',
          auth: false,
          body: JSON.stringify({ idToken }),
        });
        setSession(res);
        setGoogleChooserOpen(false);
        await refreshProfile();
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Google Sign-In failed');
      } finally {
        setGoogleBusy(false);
      }
    },
    [refreshProfile, setSession],
  );

  const handleSimulatedGooglePick = async (pickEmail: string, pickName: string) => {
    await handleGoogleIdToken(buildSimulatedGoogleToken(pickEmail, pickName));
  };

  useEffect(() => {
    if (session) return undefined;
    const gCfg = publicConfig?.googleAuth;
    if (!gCfg || gCfg.mode !== 'google' || !gCfg.clientId) return undefined;
    return mountGoogleSignInButton(
      googleBtnRef.current,
      gCfg.clientId,
      (idToken) => {
        void handleGoogleIdToken(idToken);
      },
      { width: 340, text: 'continue_with' },
    );
  }, [session, publicConfig?.googleAuth, handleGoogleIdToken]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthSubmitting(true);
    setError('');
    setNotice('');
    try {
      if (mode === 'login') {
        const res = await apiFetch<StoredSession>('/auth/login', {
          method: 'POST',
          auth: false,
          body: JSON.stringify({ email: email.trim(), password }),
        });
        setSession(res);
      } else {
        const res = await apiFetch<StoredSession>('/auth/register/customer', {
          method: 'POST',
          auth: false,
          body: JSON.stringify({
            email: email.trim(),
            password,
            fullName: fullName.trim(),
            ...(phone.trim() ? { phone: phone.trim() } : {}),
          }),
        });
        setSession(res);
        setActiveModal('EMAIL_VERIFY');
      }
      await refreshProfile();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Authentication failed');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleSaveNameEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setError('');
    setNotice('');
    try {
      await updateProfile({
        fullName: editName.trim(),
        email: editEmail.trim(),
      });
      setActiveModal(null);
      setNotice('Profile name & email updated.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not update profile');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSelectLocality = async (locId: string) => {
    const loc = LAKHIMPUR_LOCALITIES.find((l) => l.id === locId);
    if (!loc) return;
    setCoords({
      id: loc.id,
      labelEn: loc.labelEn,
      labelHi: loc.labelHi,
      city: loc.city,
      lat: loc.lat,
      lng: loc.lng,
    });
    setSavingProfile(true);
    setError('');
    try {
      await updateProfile({
        preferredCity: loc.city,
        preferredLocalityId: loc.id,
      });
      setActiveModal(null);
      setNotice(`Location updated to ${loc.labelEn}, ${loc.city}.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save area');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleToggleNotifications = async () => {
    if (!session) return;
    const next = !(session.user.notificationsEnabled ?? true);
    setSavingProfile(true);
    setError('');
    try {
      await updateProfile({ notificationsEnabled: next });
      setNotice(
        next ? 'Notifications enabled for your usuals & orders.' : 'Notifications muted.',
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not toggle notifications');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSelectDiet = async (diet: UserDietPreference) => {
    setSavingProfile(true);
    setError('');
    try {
      await updateProfile({ dietPreference: diet });
      setActiveModal(null);
      setNotice(`Diet preference updated to ${t(locale, `dietPref_${diet}` as Parameters<typeof t>[1])}.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not update diet');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleRedeemInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteCodeInput.trim()) return;
    setRedeemingInvite(true);
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{
        redeemed: boolean;
        code: string;
        referrerFirstName?: string;
      }>('/auth/referral/redeem', {
        method: 'POST',
        body: JSON.stringify({ code: inviteCodeInput.trim().toUpperCase() }),
      });
      setInviteCodeInput('');
      await refreshProfile();
      setNotice(
        `Invite code ${res.code} linked${res.referrerFirstName ? ` with ${res.referrerFirstName}` : ''}!`,
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not redeem invite code');
    } finally {
      setRedeemingInvite(false);
    }
  };

  const handleCopyReferral = async () => {
    const code = session?.user.referralCode;
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopiedReferral(true);
      window.setTimeout(() => setCopiedReferral(false), 2000);
    } catch {
      // Ignore clipboard error
    }
  };

  const handleDeleteAccount = async () => {
    if (confirmDeleteText.trim().toUpperCase() !== 'DELETE') return;
    setDeleting(true);
    setError('');
    try {
      await deleteAccount();
      setActiveModal(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not delete account');
    } finally {
      setDeleting(false);
    }
  };

  if (!session) {
    return (
      <div className="mx-auto grid max-w-4xl gap-6 p-4 md:grid-cols-12 md:p-0">
        <div className="space-y-4 rounded-3xl bg-[#0B5D3B] p-6 text-white md:col-span-5 md:p-7">
          <div className="inline-flex rounded-full bg-[#F3C64F] px-3 py-1 text-[11px] font-extrabold text-[#18221D]">
            Dezzlr · Fresh Surplus Food
          </div>
          <h1 className="text-2xl font-extrabold leading-tight">
            Reserve exact bakery & kitchen items at up to 60% off
          </h1>
          <ul className="space-y-2.5 text-xs text-emerald-100">
            <li className="flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#F3C64F]" />
              <span>
                Every bakery item clearly marks <strong>Veg (Eggless)</strong>,{' '}
                <strong>Contains Egg</strong>, or <strong>Non-Veg</strong>.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#F3C64F]" />
              <span>
                No surprise bags — see the exact pastry, cake, or meal + pickup slot before paying.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#F3C64F]" />
              <span>
                Prepay online once; show your single-use QR ticket or 6-character code at the counter.
              </span>
            </li>
          </ul>
        </div>

        <div className="rounded-3xl border border-[#E6DFD1] bg-white p-6 shadow-xs md:col-span-7 md:p-7">
          <div className="grid grid-cols-2 rounded-2xl bg-[#F6F1E7] p-1">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError('');
              }}
              className={`rounded-xl py-2 text-xs font-extrabold transition ${
                mode === 'login'
                  ? 'bg-[#0B5D3B] text-white shadow-xs'
                  : 'text-[#5E6B63]'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError('');
              }}
              className={`rounded-xl py-2 text-xs font-extrabold transition ${
                mode === 'register'
                  ? 'bg-[#0B5D3B] text-white shadow-xs'
                  : 'text-[#5E6B63]'
              }`}
            >
              Create Account
            </button>
          </div>

          {error && (
            <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
              {error}
            </div>
          )}
          {notice && (
            <div className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-[#0B5D3B]">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          <form onSubmit={(e) => void handleAuthSubmit(e)} className="mt-4 space-y-3">
            {mode === 'register' && (
              <>
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5E6B63]">
                    Full Name
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="e.g. Nayaab Zameer"
                    className="mt-1 w-full rounded-xl border border-[#DDD4C4] bg-[#FBF9F4] px-3 py-2.5 text-sm font-medium"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5E6B63]">
                    Mobile Number (optional for sign-up)
                  </label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+919800000000"
                    className="mt-1 w-full rounded-xl border border-[#DDD4C4] bg-[#FBF9F4] px-3 py-2.5 text-sm font-medium"
                  />
                </div>
              </>
            )}

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5E6B63]">
                Email
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="mt-1 w-full rounded-xl border border-[#DDD4C4] bg-[#FBF9F4] px-3 py-2.5 text-sm font-medium"
              />
            </div>

            <div>
              <div className="flex items-center justify-between">
                <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5E6B63]">
                  Password
                </label>
                {mode === 'login' && (
                  <button
                    type="button"
                    onClick={() => {
                      setError('');
                      setNotice('');
                      setForgotModalOpen(true);
                    }}
                    className="text-xs font-bold text-[#0B5D3B] hover:underline"
                  >
                    {t(locale, 'forgotPasswordLink')}
                  </button>
                )}
              </div>
              <input
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 8 characters"
                className="mt-1 w-full rounded-xl border border-[#DDD4C4] bg-[#FBF9F4] px-3 py-2.5 text-sm font-medium"
              />
            </div>

            <button
              type="submit"
              disabled={authSubmitting}
              className="w-full rounded-2xl bg-[#0B5D3B] py-3 text-sm font-extrabold text-white transition hover:bg-[#094C30] disabled:opacity-50"
            >
              {authSubmitting
                ? 'Please wait...'
                : mode === 'login'
                  ? 'Sign In'
                  : 'Create Customer Account'}
            </button>
          </form>

          {publicConfig?.googleAuth?.enabled && (
            <div className="mt-4 space-y-3">
              <div className="flex items-center gap-3">
                <div className="h-px flex-1 bg-[#EFE8DA]" />
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#6E7A72]">
                  or
                </span>
                <div className="h-px flex-1 bg-[#EFE8DA]" />
              </div>

              {publicConfig.googleAuth.mode === 'google' ? (
                <div className="flex justify-center">
                  <div ref={googleBtnRef} />
                </div>
              ) : (
                <button
                  type="button"
                  disabled={googleBusy}
                  onClick={() => setGoogleChooserOpen(true)}
                  className="flex w-full items-center justify-center gap-2.5 rounded-2xl border border-[#DDD4C4] bg-white px-4 py-2.5 text-sm font-extrabold text-[#18221D] shadow-xs transition hover:bg-[#FBF9F4] disabled:opacity-50"
                >
                  <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.09.73-2.49 1.16-4.22 1.16-3.24 0-5.99-2.19-6.97-5.13H1.03v3.14C3.05 21.17 7.21 24 12 24z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.03 14.02A7.2 7.2 0 0 1 4.65 12c0-.7.13-1.38.38-2.02V6.84H1.03A12 12 0 0 0 0 12c0 1.93.46 3.76 1.03 5.16l4-3.14z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.75c1.8 0 3.41.62 4.68 1.84l3.51-3.51C18.07 1.19 15.3 0 12 0 7.21 0 3.05 2.83 1.03 6.84l4 3.14C6.01 6.94 8.76 4.75 12 4.75z"
                    />
                  </svg>
                  <span>Continue with Google</span>
                </button>
              )}
            </div>
          )}

          {import.meta.env.DEV && mode === 'login' && (
            <div className="mt-5 rounded-2xl border border-[#EFE8DA] bg-[#FBF9F4] p-3.5">
              <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#0B5D3B]">
                Dev Quick Fill
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setEmail('customer@dezzlr.local');
                    setPassword('CustomerPass123!');
                  }}
                  className="rounded-xl border border-[#CBE2D2] bg-white px-3 py-1.5 text-xs font-bold text-[#0B5D3B] hover:bg-[#E3F2EA]"
                >
                  Diya (Customer)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEmail('rahul@dezzlr.local');
                    setPassword('CustomerPass123!');
                  }}
                  className="rounded-xl border border-[#CBE2D2] bg-white px-3 py-1.5 text-xs font-bold text-[#0B5D3B] hover:bg-[#E3F2EA]"
                >
                  Rahul (Customer 2)
                </button>
              </div>
            </div>
          )}
        </div>

        {forgotModalOpen && (
          <PasswordRecoveryModal
            initialEmail={email}
            locale={locale}
            googleAuth={publicConfig?.googleAuth}
            onClose={() => setForgotModalOpen(false)}
            onRecovered={(recoveredEmail) => {
              setForgotModalOpen(false);
              setMode('login');
              setEmail(recoveredEmail);
              setPassword('');
              setError('');
              setNotice('Password updated! You can now sign in with your new password.');
            }}
          />
        )}

        {googleChooserOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="w-full max-w-md space-y-4 rounded-3xl bg-white p-6 shadow-xl">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-extrabold text-[#18221D]">
                  Choose Google Account (Dev Mode)
                </h3>
                <button
                  type="button"
                  onClick={() => setGoogleChooserOpen(false)}
                  className="rounded-full p-1 text-[#5E6B63] hover:bg-[#F6F1E7]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <p className="text-xs text-[#5E6B63]">
                Set <code className="rounded bg-[#F6F1E7] px-1">GOOGLE_CLIENT_ID</code> in{' '}
                <code className="rounded bg-[#F6F1E7] px-1">.env</code> for live Google Identity Services.
              </p>
              <div className="space-y-2">
                <button
                  type="button"
                  disabled={googleBusy}
                  onClick={() =>
                    void handleSimulatedGooglePick('diya.google@gmail.com', 'Diya Verma')
                  }
                  className="flex w-full items-center justify-between rounded-2xl border border-[#EFE8DA] bg-[#FBF9F4] px-4 py-3 text-left text-xs font-extrabold text-[#18221D] hover:border-[#0B5D3B]"
                >
                  <span>Diya Verma · diya.google@gmail.com</span>
                  <span className="text-[#0B5D3B]">Use</span>
                </button>
                <button
                  type="button"
                  disabled={googleBusy}
                  onClick={() =>
                    void handleSimulatedGooglePick('nayaab.dev@gmail.com', 'Nayaab Zameer')
                  }
                  className="flex w-full items-center justify-between rounded-2xl border border-[#EFE8DA] bg-[#FBF9F4] px-4 py-3 text-left text-xs font-extrabold text-[#18221D] hover:border-[#0B5D3B]"
                >
                  <span>Nayaab Zameer · nayaab.dev@gmail.com</span>
                  <span className="text-[#0B5D3B]">Use</span>
                </button>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSimulatedGooglePick(googleEmailInput, googleNameInput);
                }}
                className="space-y-2 border-t border-[#EFE8DA] pt-3"
              >
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#5E6B63]">
                  Or enter custom Google test account
                </div>
                <input
                  type="email"
                  required
                  value={googleEmailInput}
                  onChange={(e) => setGoogleEmailInput(e.target.value)}
                  placeholder="name@gmail.com"
                  className="w-full rounded-xl border border-[#DDD4C4] bg-[#FBF9F4] px-3 py-2 text-xs font-semibold"
                />
                <input
                  type="text"
                  required
                  value={googleNameInput}
                  onChange={(e) => setGoogleNameInput(e.target.value)}
                  placeholder="Display name"
                  className="w-full rounded-xl border border-[#DDD4C4] bg-[#FBF9F4] px-3 py-2 text-xs font-semibold"
                />
                <button
                  type="submit"
                  disabled={googleBusy}
                  className="w-full rounded-xl bg-[#0B5D3B] py-2 text-xs font-extrabold text-white"
                >
                  {googleBusy ? 'Signing in...' : 'Continue with Google Account'}
                </button>
              </form>
            </div>
          </div>
        )}
      </div>
    );
  }

  const user = session.user;
  const initials = user.fullName?.trim().slice(0, 1).toUpperCase() || 'D';
  const memberSince = user.createdAt
    ? new Date(user.createdAt).toLocaleDateString([], {
        day: 'numeric',
        month: 'long',
      })
    : 'recently';
  const currentDiet: UserDietPreference = user.dietPreference ?? 'ALL';
  const currentDietLabel = t(
    locale,
    `dietPref_${currentDiet}` as Parameters<typeof t>[1],
  );
  const notificationsOn = user.notificationsEnabled ?? true;

  return (
    <div className="space-y-5">
      {/* Emerald Top Strip */}
      <section className="bg-[#0B5D3B] px-4 pt-5 pb-6 text-white md:rounded-3xl md:px-7 md:py-6">
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-extrabold tracking-tight md:text-3xl">
            {t(locale, 'navYou')}
          </h1>
          <button
            type="button"
            onClick={() => {
              const nextLocale = locale === 'en' ? 'hi' : 'en';
              setLocale(nextLocale);
              void updateProfile({ preferredLocale: nextLocale });
            }}
            className="rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-bold text-[#F3C64F] hover:bg-white/20"
          >
            {t(locale, 'langToggleLabel')}
          </button>
        </div>
      </section>

      {error && (
        <div className="mx-4 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700 md:mx-0">
          {error}
        </div>
      )}
      {notice && (
        <div className="mx-4 flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-bold text-[#0B5D3B] md:mx-0">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {!user.emailVerified && (
        <div className="mx-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950 md:mx-0">
          <div className="flex items-start gap-2.5">
            <Mail className="mt-0.5 h-4 w-4 shrink-0 text-amber-800" />
            <div>
              <div className="font-extrabold">
                {t(locale, 'verifyEmailPromptTitle')}
              </div>
              <p className="mt-0.5 text-amber-900">
                Verify <strong>{user.email}</strong> via 6-digit OTP to unlock Email OTP password changes and security alerts.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setActiveModal('EMAIL_VERIFY')}
            className="rounded-xl bg-[#0B5D3B] px-3.5 py-2 text-xs font-extrabold text-white hover:bg-[#094C30]"
          >
            Verify Email
          </button>
        </div>
      )}

      <div className="grid gap-5 px-4 md:px-0 lg:grid-cols-12">
        {/* Left Column: Dark Profile Hero Card + Invite / Bring Inside Profile ONLY */}
        <div className="space-y-4 lg:col-span-5">
          {/* Dark Emerald Hero Card (Screenshot 6 style) */}
          <button
            type="button"
            onClick={() => setActiveModal('NAME_EMAIL')}
            className="w-full rounded-3xl bg-[#0F2F20] p-5 text-left text-white shadow-sm transition hover:bg-[#143B28]"
          >
            <div className="flex items-center gap-4">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-[#A8D5BA] text-xl font-extrabold text-[#0F2F20]">
                {initials}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="truncate text-lg font-extrabold">
                    {user.fullName}
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-emerald-200" />
                </div>
                <div className="mt-0.5 truncate text-xs text-emerald-100/85">
                  {user.phone ? `${user.phone} · ` : ''}
                  {user.email}
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-3 text-xs font-bold text-[#A8D5BA]">
                  <span>
                    {user.stats?.collectedOrders ?? 0} orders · since {memberSince}
                  </span>
                  {(user.stats?.moneySavedPaise ?? 0) > 0 && (
                    <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] text-[#F3C64F]">
                      Saved {formatInr(user.stats?.moneySavedPaise ?? 0)}
                    </span>
                  )}
                </div>
              </div>
            </div>
          </button>

          {/* INVITE / BRING SECTION — INSIDE PROFILE ONLY */}
          <div className="space-y-3 rounded-3xl border border-[#E6DFD1] bg-white p-5 shadow-xs">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#FEF3D6] text-[#9A6300]">
                <Gift className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-extrabold text-[#18221D]">
                  {t(locale, 'inviteCardTitle')}
                </div>
                <p className="text-xs text-[#5E6B63]">
                  {t(locale, 'inviteCardSubtitle')}
                </p>
              </div>
            </div>

            {user.referralCode && (
              <div className="flex items-center justify-between gap-2 rounded-2xl border border-[#EFE8DA] bg-[#FBF9F4] px-3.5 py-2.5">
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#5E6B63]">
                    Your Invite Code ({user.referralCount ?? 0} joined)
                  </div>
                  <div className="font-mono text-base font-extrabold tracking-widest text-[#0B5D3B]">
                    {user.referralCode}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyReferral()}
                  className="inline-flex items-center gap-1 rounded-xl bg-[#0B5D3B] px-3 py-1.5 text-xs font-extrabold text-white hover:bg-[#094C30]"
                >
                  {copiedReferral ? (
                    <>
                      <ClipboardCheck className="h-3.5 w-3.5" /> Copied
                    </>
                  ) : (
                    <>
                      <Clipboard className="h-3.5 w-3.5" /> Copy
                    </>
                  )}
                </button>
              </div>
            )}

            <div className="border-t border-[#EFE8DA] pt-3">
              {user.hasRedeemedReferral ? (
                <div className="flex items-center gap-2 rounded-2xl bg-[#EFF7F1] px-3 py-2 text-xs font-bold text-[#0B5D3B]">
                  <Check className="h-4 w-4 shrink-0" />
                  <span>
                    Invited by{' '}
                    <strong>{user.referredByFirstName ?? 'a friend'}</strong>
                  </span>
                </div>
              ) : (
                <form onSubmit={(e) => void handleRedeemInvite(e)} className="space-y-2">
                  <div>
                    <div className="text-xs font-extrabold text-[#18221D]">
                      {t(locale, 'redeemInviteTitle')}
                    </div>
                    <p className="text-[11px] text-[#5E6B63]">
                      {t(locale, 'redeemInviteSubtitle')}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={inviteCodeInput}
                      onChange={(e) => setInviteCodeInput(e.target.value.toUpperCase())}
                      placeholder="e.g. DZ000003"
                      className="flex-1 rounded-xl border border-[#DDD4C4] bg-[#FBF9F4] px-3 py-2 font-mono text-xs font-bold uppercase"
                    />
                    <button
                      type="submit"
                      disabled={redeemingInvite || inviteCodeInput.trim().length < 4}
                      className="rounded-xl bg-[#0B5D3B] px-3.5 py-2 text-xs font-extrabold text-white hover:bg-[#094C30] disabled:opacity-50"
                    >
                      {t(locale, 'applyInviteCode')}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>

        {/* Right Column: Profile Controls (Name/Email, Phone, City/Area, Notifications, Usuals, Diet, Terms, Settings, Sign Out) */}
        <div className="space-y-4 lg:col-span-7">
          {/* Group 1: Account & Preferences */}
          <div className="divide-y divide-[#EFE8DA] overflow-hidden rounded-3xl border border-[#E6DFD1] bg-white shadow-xs">
            {/* Name and Email */}
            <button
              type="button"
              onClick={() => setActiveModal('NAME_EMAIL')}
              className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-[#FBF9F4]"
            >
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#E3F2EA] text-[#0B5D3B]">
                  <User className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-sm font-extrabold text-[#18221D]">
                    {t(locale, 'nameAndEmailTitle')}
                  </div>
                  <div className="text-xs text-[#5E6B63]">
                    {t(locale, 'nameAndEmailSubtitle')}
                  </div>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 text-[#6E7A72]" />
            </button>

            {/* Password & Security */}
            <button
              type="button"
              onClick={() => setActiveModal('PASSWORD_SECURITY')}
              className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-[#FBF9F4]"
            >
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#E3F2EA] text-[#0B5D3B]">
                  <KeyRound className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-sm font-extrabold text-[#18221D]">
                    {t(locale, 'passwordSecurityTitle')}
                  </div>
                  <div className="text-xs text-[#5E6B63]">
                    {user.hasPasswordSet === false
                      ? t(locale, 'passwordSecuritySubtitleUnset')
                      : t(locale, 'passwordSecuritySubtitleSet')}
                  </div>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 text-[#6E7A72]" />
            </button>

            {/* Email OTP Verification */}
            <button
              type="button"
              onClick={() => {
                if (!user.emailVerified) {
                  setActiveModal('EMAIL_VERIFY');
                }
              }}
              className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-[#FBF9F4]"
            >
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#E3F2EA] text-[#0B5D3B]">
                  <Mail className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-sm font-extrabold text-[#18221D]">
                    {t(locale, 'emailVerificationTitle')}
                  </div>
                  <div className="text-xs text-[#5E6B63]">{user.email}</div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-extrabold ${
                    user.emailVerified
                      ? 'bg-[#E3F2EA] text-[#0B5D3B]'
                      : 'bg-[#FEF3D6] text-[#8A5A00]'
                  }`}
                >
                  {user.emailVerified ? 'Verified' : 'Verify'}
                </span>
                {!user.emailVerified && (
                  <ChevronRight className="h-4 w-4 text-[#6E7A72]" />
                )}
              </div>
            </button>

            {/* Phone Verification */}
            <button
              type="button"
              onClick={() => setActiveModal('PHONE')}
              className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-[#FBF9F4]"
            >
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#E3F2EA] text-[#0B5D3B]">
                  <Phone className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-sm font-extrabold text-[#18221D]">
                    Phone OTP verification
                  </div>
                  <div className="text-xs text-[#5E6B63]">
                    {user.phone ?? 'No phone added yet'}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-extrabold ${
                    user.phoneVerified
                      ? 'bg-[#E3F2EA] text-[#0B5D3B]'
                      : 'bg-[#FEF3D6] text-[#8A5A00]'
                  }`}
                >
                  {user.phoneVerified ? 'Verified' : 'Verify'}
                </span>
                <ChevronRight className="h-4 w-4 text-[#6E7A72]" />
              </div>
            </button>

            {/* City and Area */}
            <button
              type="button"
              onClick={() => setActiveModal('CITY_AREA')}
              className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-[#FBF9F4]"
            >
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#E3F2EA] text-[#0B5D3B]">
                  <MapPin className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-sm font-extrabold text-[#18221D]">
                    {t(locale, 'cityAndAreaTitle')}
                  </div>
                  <div className="text-xs text-[#5E6B63]">
                    {locale === 'hi' ? coords.labelHi : coords.labelEn}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-[#3D4B43]">
                  {user.preferredCity ?? coords.city}
                </span>
                <ChevronRight className="h-4 w-4 text-[#6E7A72]" />
              </div>
            </button>

            {/* Notifications */}
            <div className="flex items-center justify-between gap-3 px-4 py-3.5">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FEF3D6] text-[#9A6300]">
                  <Bell className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-sm font-extrabold text-[#18221D]">
                    {t(locale, 'notificationsTitle')}
                  </div>
                  <div className="text-xs text-[#5E6B63]">
                    {notificationsOn
                      ? t(locale, 'notificationsOnSubtitle')
                      : t(locale, 'notificationsOffSubtitle')}
                  </div>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={notificationsOn}
                disabled={savingProfile}
                onClick={() => void handleToggleNotifications()}
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition ${
                  notificationsOn
                    ? 'border-[#0B5D3B] bg-[#0B5D3B]'
                    : 'border-[#D5CCB9] bg-[#E8E0D1]'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition ${
                    notificationsOn ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {/* Your Usuals */}
            <button
              type="button"
              onClick={() => setActiveModal('USUALS')}
              className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-[#FBF9F4]"
            >
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#E3F2EA] text-[#0B5D3B]">
                  <Bell className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-sm font-extrabold text-[#18221D]">
                    {t(locale, 'yourUsualsTitle')}
                  </div>
                  <div className="text-xs text-[#5E6B63]">
                    {t(locale, 'yourUsualsSubtitle')}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {favorites.length > 0 && (
                  <span className="rounded-full bg-[#E3F2EA] px-2.5 py-0.5 text-xs font-extrabold text-[#0B5D3B]">
                    {favorites.length}
                  </span>
                )}
                <ChevronRight className="h-4 w-4 text-[#6E7A72]" />
              </div>
            </button>

            {/* Diet */}
            <button
              type="button"
              onClick={() => setActiveModal('DIET')}
              className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-[#FBF9F4]"
            >
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FCEBE6] text-[#C85A32]">
                  <Utensils className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-sm font-extrabold text-[#18221D]">
                    {t(locale, 'dietPrefLabel')}
                  </div>
                  <div className="text-xs text-[#5E6B63]">
                    Eggless veg, contains egg, or non-veg priority
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-[#18221D]">
                  {currentDietLabel}
                </span>
                <ChevronRight className="h-4 w-4 text-[#6E7A72]" />
              </div>
            </button>
          </div>

          {/* Group 2: Terms & Settings (Help lives on main menu now!) */}
          <div className="divide-y divide-[#EFE8DA] overflow-hidden rounded-3xl border border-[#E6DFD1] bg-white shadow-xs">
            <button
              type="button"
              onClick={() => setActiveModal('TERMS')}
              className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-[#FBF9F4]"
            >
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#F4EFE4] text-[#4F5B54]">
                  <FileText className="h-5 w-5" />
                </div>
                <div className="text-sm font-extrabold text-[#18221D]">
                  {t(locale, 'termsPrivacyRefunds')}
                </div>
              </div>
              <ChevronRight className="h-4 w-4 text-[#6E7A72]" />
            </button>

            <button
              type="button"
              onClick={() => {
                setConfirmDeleteText('');
                setActiveModal('SETTINGS');
              }}
              className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-[#FBF9F4]"
            >
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#F4EFE4] text-[#4F5B54]">
                  <Settings className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-sm font-extrabold text-[#18221D]">
                    {t(locale, 'settingsTitle')}
                  </div>
                  <div className="text-xs text-[#5E6B63]">
                    {t(locale, 'settingsSubtitle')}
                  </div>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 text-[#6E7A72]" />
            </button>
          </div>

          {/* Sign Out */}
          <button
            type="button"
            onClick={() => void logout()}
            className="flex w-full items-center gap-3 rounded-3xl border border-[#E6DFD1] bg-white px-4 py-3.5 text-left shadow-xs transition hover:bg-red-50/40"
          >
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FCEBE6] text-[#C85A32]">
              <LogOut className="h-5 w-5" />
            </div>
            <span className="text-sm font-extrabold text-[#C85A32]">
              {t(locale, 'signOut')}
            </span>
          </button>
        </div>
      </div>

      {/* Modal: Edit Name & Email */}
      {activeModal === 'NAME_EMAIL' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={(e) => void handleSaveNameEmail(e)}
            className="w-full max-w-md space-y-4 rounded-3xl bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-[#18221D]">
                {t(locale, 'nameAndEmailTitle')}
              </h3>
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="rounded-full p-1 text-[#5E6B63] hover:bg-[#F6F1E7]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-bold text-[#4F5B54]">
                Full Name
              </label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={120}
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#DDD4C4] bg-[#FBF9F4] px-3 py-2 text-sm font-medium"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#4F5B54]">
                Email Address
              </label>
              <input
                type="email"
                required
                value={editEmail}
                onChange={(e) => setEditEmail(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#DDD4C4] bg-[#FBF9F4] px-3 py-2 text-sm font-medium"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="rounded-xl px-4 py-2 text-xs font-bold text-[#5E6B63]"
              >
                {t(locale, 'cancel')}
              </button>
              <button
                type="submit"
                disabled={savingProfile}
                className="rounded-xl bg-[#0B5D3B] px-5 py-2 text-xs font-extrabold text-white hover:bg-[#094C30] disabled:opacity-50"
              >
                {savingProfile ? t(locale, 'saving') : t(locale, 'save')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Password & Security */}
      {activeModal === 'PASSWORD_SECURITY' && (
        <PasswordSecurityModal
          userEmail={user.email}
          emailVerified={Boolean(user.emailVerified)}
          phoneVerified={Boolean(user.phoneVerified)}
          userPhone={user.phone}
          hasPasswordSet={user.hasPasswordSet !== false}
          hasGoogleLinked={Boolean(user.hasGoogleLinked)}
          googleAuth={publicConfig?.googleAuth}
          onRequestVerifyEmail={() => setActiveModal('EMAIL_VERIFY')}
          onRequestVerifyPhone={() => setActiveModal('PHONE')}
          onClose={() => setActiveModal(null)}
          onChanged={(nextSession) => {
            setSession(nextSession);
            setActiveModal(null);
            setError('');
            setNotice('Password updated and other active sessions signed out.');
          }}
        />
      )}

      {/* Modal: Email Verification */}
      {activeModal === 'EMAIL_VERIFY' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md">
            <EmailVerificationGate
              initialEmail={user.email}
              locale={locale}
              cancelLabel={t(locale, 'verifyLater')}
              onCancel={() => setActiveModal(null)}
              onVerified={async () => {
                await refreshProfile();
                setActiveModal(null);
                setNotice('Email address verified!');
              }}
            />
          </div>
        </div>
      )}

      {/* Modal: Phone Verification */}
      {activeModal === 'PHONE' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md">
            <PhoneVerificationGate
              initialPhone={user.phone}
              locale={locale}
              onCancel={() => setActiveModal(null)}
              onVerified={async () => {
                await refreshProfile();
                setActiveModal(null);
                setNotice('Phone number verified!');
              }}
            />
          </div>
        </div>
      )}

      {/* Modal: City & Area */}
      {activeModal === 'CITY_AREA' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md space-y-4 rounded-3xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-[#18221D]">
                {t(locale, 'cityAndAreaTitle')}
              </h3>
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="rounded-full p-1 text-[#5E6B63] hover:bg-[#F6F1E7]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-2">
              {LAKHIMPUR_LOCALITIES.map((loc) => {
                const selected = coords.id === loc.id;
                return (
                  <button
                    key={loc.id}
                    type="button"
                    disabled={savingProfile}
                    onClick={() => void handleSelectLocality(loc.id)}
                    className={`flex w-full items-center justify-between rounded-2xl border px-4 py-3 text-left text-xs font-extrabold transition ${
                      selected
                        ? 'border-[#0B5D3B] bg-[#EFF7F1] text-[#0B5D3B]'
                        : 'border-[#EFE8DA] bg-[#FBF9F4] text-[#18221D] hover:border-[#0B5D3B]'
                    }`}
                  >
                    <span>
                      {locale === 'hi' ? loc.labelHi : loc.labelEn} · {loc.city}
                    </span>
                    {selected && <Check className="h-4 w-4" />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Modal: Your Usuals */}
      {activeModal === 'USUALS' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md space-y-4 rounded-3xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-[#18221D]">
                {t(locale, 'yourUsualsTitle')}
              </h3>
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="rounded-full p-1 text-[#5E6B63] hover:bg-[#F6F1E7]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {favorites.length === 0 ? (
              <div className="space-y-3 rounded-2xl bg-[#FBF9F4] p-4 text-center">
                <p className="text-xs text-[#5E6B63]">
                  You haven’t tapped the bell on any bakery or kitchen yet.
                </p>
                <Link
                  to="/"
                  onClick={() => setActiveModal(null)}
                  className="inline-flex rounded-xl bg-[#0B5D3B] px-4 py-2 text-xs font-extrabold text-white"
                >
                  Browse Tonight
                </Link>
              </div>
            ) : (
              <div className="max-h-80 space-y-2 overflow-y-auto">
                {favorites.map((fav) => (
                  <div
                    key={fav.locationId}
                    className="flex items-center justify-between gap-2 rounded-2xl border border-[#EFE8DA] bg-[#FBF9F4] p-3"
                  >
                    <div>
                      <div className="text-xs font-extrabold text-[#18221D]">
                        {fav.businessName}
                      </div>
                      <div className="text-[11px] text-[#5E6B63]">
                        {fav.neighborhood} · {fav.activeListingCount} active tonight
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void toggleFavorite(fav.locationId)}
                      className="rounded-xl border border-[#DDD4C4] bg-white px-2.5 py-1 text-[11px] font-bold text-[#C85A32] hover:bg-red-50"
                    >
                      Unfollow
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal: Diet Preference */}
      {activeModal === 'DIET' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md space-y-4 rounded-3xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-[#18221D]">
                {t(locale, 'dietPrefLabel')}
              </h3>
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="rounded-full p-1 text-[#5E6B63] hover:bg-[#F6F1E7]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-[#5E6B63]">
              {t(locale, 'dietPrefHelper')}
            </p>
            <div className="space-y-2">
              {USER_DIET_PREFERENCES.map((opt) => {
                const active = currentDiet === opt;
                return (
                  <button
                    key={opt}
                    type="button"
                    disabled={savingProfile}
                    onClick={() => void handleSelectDiet(opt)}
                    className={`flex w-full items-center justify-between rounded-2xl border px-4 py-3 text-left text-xs font-extrabold transition ${
                      active
                        ? 'border-[#0B5D3B] bg-[#EFF7F1] text-[#0B5D3B]'
                        : 'border-[#EFE8DA] bg-[#FBF9F4] text-[#18221D] hover:border-[#0B5D3B]'
                    }`}
                  >
                    <div>
                      <div>
                        {t(locale, `dietPref_${opt}` as Parameters<typeof t>[1])}
                      </div>
                      <div className="mt-0.5 text-[11px] font-normal text-[#5E6B63]">
                        {opt === 'VEG' && 'Shows strictly eggless vegetarian items only'}
                        {opt === 'EGG' && 'Shows eggless veg + contains egg bakery items'}
                        {opt === 'NON_VEG' && 'Shows non-veg, egg, and vegetarian items'}
                        {opt === 'ALL' && 'Shows all verified bakeries and kitchens'}
                      </div>
                    </div>
                    {active && <Check className="h-4 w-4 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Modal: Terms, Privacy, Refunds */}
      {activeModal === 'TERMS' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg space-y-4 rounded-3xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-[#0B5D3B]" />
                <h3 className="text-base font-extrabold text-[#18221D]">
                  {t(locale, 'termsPrivacyRefunds')}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="rounded-full p-1 text-[#5E6B63] hover:bg-[#F6F1E7]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="max-h-80 space-y-3 overflow-y-auto text-xs text-[#3D4B43]">
              <div className="rounded-2xl border border-[#EFE8DA] bg-[#FBF9F4] p-3">
                <div className="font-extrabold text-[#18221D]">
                  1. Cancellation & Refund Policy
                </div>
                <p className="mt-1">
                  {publicConfig?.policies?.cancellationPolicyText ??
                    'Cancel before the pickup cutoff window for an automated refund.'}
                </p>
              </div>
              <div className="rounded-2xl border border-[#EFE8DA] bg-[#FBF9F4] p-3">
                <div className="font-extrabold text-[#18221D]">
                  2. Missed Pickup (No-Show) Policy
                </div>
                <p className="mt-1">
                  {publicConfig?.policies?.noShowPolicyText ??
                    'If you miss your pickup slot, the store decides within the settlement window whether to refund the food amount. The platform fee is non-refundable on no-shows.'}
                </p>
              </div>
              <div className="rounded-2xl border border-[#EFE8DA] bg-[#FBF9F4] p-3">
                <div className="font-extrabold text-[#18221D]">
                  3. Data Privacy & Account Deletion
                </div>
                <p className="mt-1">
                  Your name, email, verified phone, and dietary preference are used strictly for order receipts, FSSAI safety alerts, and OTP security. You can anonymize and delete your account anytime in Settings.
                </p>
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="rounded-xl bg-[#0B5D3B] px-5 py-2 text-xs font-extrabold text-white"
              >
                {t(locale, 'close')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Settings (Language & Delete Account) */}
      {activeModal === 'SETTINGS' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md space-y-4 rounded-3xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-[#18221D]">
                {t(locale, 'settingsTitle')}
              </h3>
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="rounded-full p-1 text-[#5E6B63] hover:bg-[#F6F1E7]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex items-center justify-between rounded-2xl border border-[#EFE8DA] bg-[#FBF9F4] p-3.5">
              <div>
                <div className="text-xs font-extrabold text-[#18221D]">Language</div>
                <div className="text-[11px] text-[#5E6B63]">
                  English or हिन्दी across menus & tickets
                </div>
              </div>
              <div className="flex gap-1.5">
                {(['en', 'hi'] as const).map((lang) => (
                  <button
                    key={lang}
                    type="button"
                    onClick={() => {
                      setLocale(lang);
                      void updateProfile({ preferredLocale: lang });
                    }}
                    className={`rounded-xl px-3 py-1.5 text-xs font-extrabold ${
                      locale === lang
                        ? 'bg-[#0B5D3B] text-white'
                        : 'bg-white text-[#4F5B54]'
                    }`}
                  >
                    {lang === 'en' ? 'English' : 'हिन्दी'}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2 rounded-2xl border border-red-200 bg-red-50/70 p-4">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-red-800">
                <Trash2 className="h-4 w-4" />
                <span>{t(locale, 'deleteMyAccount')}</span>
              </div>
              <p className="text-[11px] text-red-700">
                This permanently anonymizes your account and clears personal preferences. Active orders must finish or cancel first. Type{' '}
                <strong>DELETE</strong> to confirm.
              </p>
              <input
                type="text"
                value={confirmDeleteText}
                onChange={(e) => setConfirmDeleteText(e.target.value)}
                placeholder="Type DELETE"
                className="w-full rounded-xl border border-red-200 bg-white px-3 py-2 text-xs font-bold uppercase"
              />
              <button
                type="button"
                disabled={deleting || confirmDeleteText.trim().toUpperCase() !== 'DELETE'}
                onClick={() => void handleDeleteAccount()}
                className="w-full rounded-xl bg-red-600 py-2 text-xs font-extrabold text-white transition hover:bg-red-700 disabled:opacity-40"
              >
                {deleting ? t(locale, 'deletingAccount') : t(locale, 'deleteMyAccount')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
