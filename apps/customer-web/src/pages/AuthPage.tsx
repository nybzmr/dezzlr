import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bell,
  CheckCircle2,
  ChevronRight,
  FileText,
  KeyRound,
  LogOut,
  MapPin,
  ShieldCheck,
  Store,
  Trash2,
  User,
} from 'lucide-react';
import { PRIVACY_NOTICE_VERSION, formatInr, formatIstDate, orderSummary } from '@dezzlr/shared';
import { AsyncButton, CollapsibleSection, ConfirmDialog, useToast } from '@dezzlr/shared-ui';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { PasswordRecoveryModal } from '../components/PasswordRecoveryModal';
import { useAuthCart } from '../context/AuthCartContext';
import { ApiError, apiFetch, StoredSession } from '../lib/api';
import { mountGoogleSignInButton } from '../lib/googleGsi';
import { t } from '../lib/translations';

export function AuthPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const toast = useToast();
  const rawRedirect = searchParams.get('redirect') ?? '';
  const redirectTo =
    rawRedirect.startsWith('/') && !rawRedirect.startsWith('//')
      ? rawRedirect
      : '';
  const {
    session,
    setSession,
    refreshProfile,
    updateProfile,
    locale,
    coords,
    favorites,
    toggleFavorite,
    publicConfig,
    logout,
  } = useAuthCart();

  // Signed-out auth form state
  const [acknowledged, setAcknowledged] = useState(false);
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [forgotModalOpen, setForgotModalOpen] = useState(false);

  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [savingNotifs, setSavingNotifs] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [unfollowTarget, setUnfollowTarget] = useState<{
    locationId: string;
    businessName: string;
  } | null>(null);
  const [unfollowing, setUnfollowing] = useState(false);
  const [unfollowError, setUnfollowError] = useState('');

  // Google Sign-In
  const googleBtnRef = useRef<HTMLDivElement | null>(null);
  const [googleBusy, setGoogleBusy] = useState(false);

  const handleConfirmSignOut = async () => {
    setSigningOut(true);
    try {
      await logout();
      setConfirmSignOut(false);
      toast.info('Signed out.');
    } finally {
      setSigningOut(false);
    }
  };

  const handleConfirmUnfollow = async () => {
    if (!unfollowTarget || unfollowing) return;
    setUnfollowing(true);
    setUnfollowError('');
    try {
      await toggleFavorite(unfollowTarget.locationId);
      toast.info(`Unfollowed ${unfollowTarget.businessName}.`);
      setUnfollowTarget(null);
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : 'Unable to unfollow store right now.';
      setUnfollowError(msg);
      toast.error(msg);
    } finally {
      setUnfollowing(false);
    }
  };

  const handleGoogleIdToken = useCallback(
    async (idToken: string) => {
      setGoogleBusy(true);
      setError('');
      setNotice('');
      try {
        const res = await apiFetch<StoredSession>('/auth/google', {
          method: 'POST',
          auth: false,
          body: JSON.stringify({ idToken, noticeVersion:acknowledged ? PRIVACY_NOTICE_VERSION : undefined }),
        });
        setSession(res);
        await refreshProfile();
        toast.success('Signed in with Google.');
        if (redirectTo) {
          navigate(redirectTo, { replace: true });
        }
      } catch (err) {
        const msg = err instanceof ApiError ? err.message : 'Google Sign-In failed';
        setError(msg);
        toast.error(msg);
      } finally {
        setGoogleBusy(false);
      }
    },
    [setSession, refreshProfile, navigate, redirectTo, toast, acknowledged],
  );

  useEffect(() => {
    if (session?.user.id) void refreshProfile();
  }, [session?.user.id, refreshProfile]);

  useEffect(() => {
    const gAuth = publicConfig?.googleAuth;
    if (session || !gAuth?.enabled || gAuth.mode !== 'google' || !gAuth.clientId) {
      return undefined;
    }
    const gsiWidth =
      typeof window !== 'undefined'
        ? Math.min(280, Math.max(220, window.innerWidth - 96))
        : 280;
    return mountGoogleSignInButton(
      googleBtnRef.current,
      gAuth.clientId,
      (idToken) => {
        void handleGoogleIdToken(idToken);
      },
      { width: gsiWidth, text: 'continue_with' },
    );
  }, [session, publicConfig?.googleAuth, handleGoogleIdToken]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (authSubmitting) return;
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
        setPassword('');
        setSession(res);
        await refreshProfile();
        toast.success('Welcome back!');
        if (redirectTo) {
          navigate(redirectTo, { replace: true });
        }
      } else {
        if (!acknowledged) { setError('Read and acknowledge the privacy notice to sign up.'); return; }
        const res = await apiFetch<StoredSession>('/auth/register/customer', {
          method: 'POST',
          auth: false,
          body: JSON.stringify({
            email: email.trim(),
            password,
            noticeVersion: PRIVACY_NOTICE_VERSION,
            fullName: fullName.trim(),
            ...(phone.trim() ? { phone: phone.trim() } : {}),
          }),
        });
        setPassword('');
        setSession(res);
        await refreshProfile();
        toast.success('Account created. Verify your mobile number before checkout.');
        navigate(redirectTo || '/account/security', { replace: true });
      }
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Authentication failed';
      setError(msg);
      toast.error(msg);
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleToggleNotifications = async () => {
    if (!session || savingNotifs) return;
    const next = !(session.user.notificationsEnabled ?? false);
    setSavingNotifs(true);
    setError('');
    setNotice('');
    try {
      await updateProfile({ notificationsEnabled: next });
      const msg = next
        ? 'Notifications enabled for orders and followed stores.'
        : 'Notifications muted.';
      setNotice(msg);
      toast.success(msg);
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : 'Could not update notification preferences.';
      setError(msg);
      toast.error(msg);
    } finally {
      setSavingNotifs(false);
    }
  };

  if (!session && forgotModalOpen) {
    return (
      <PasswordRecoveryModal
        initialEmail={email}
        locale={locale}
        smsOtpEnabled={publicConfig?.smsOtpEnabled}
        emailOtpEnabled={publicConfig?.emailOtpEnabled}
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
    );
  }

  if (!session) {
    return (
      <div className="mx-auto grid max-w-4xl gap-6 p-4 md:grid-cols-12 md:p-0">
        <div className="order-2 space-y-4 rounded-3xl bg-[#0B5D3B] p-6 text-white md:order-1 md:col-span-5 md:p-7">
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
                Discover verified bakeries nearby and see exact pickup slots before ordering.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#F3C64F]" />
              <span>
                Pay online at checkout and show your pickup QR code at the store counter.
              </span>
            </li>
          </ul>
        </div>

        <div className="order-1 rounded-3xl border border-[#E6DFD1] bg-white p-6 shadow-xs md:order-2 md:col-span-7 md:p-7">
          <div className="grid grid-cols-2 rounded-2xl bg-[#F6F1E7] p-1">
            <button
              type="button"
              disabled={authSubmitting}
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
              disabled={authSubmitting}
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

          {(mode==='register' || publicConfig?.googleAuth?.enabled) && (
            <label className="mt-4 block text-sm">
              <input type="checkbox" checked={acknowledged} onChange={e=>setAcknowledged(e.target.checked)}/>
              {' '}I have read the <Link className="underline" to="/legal/privacy" target="_blank">privacy notice</Link> for account creation and ordering. Optional alerts start off.
            </label>)}
          <form onSubmit={(e) => void handleAuthSubmit(e)} className="mt-4 space-y-3">
            {mode === 'register' && (
              <>
                <div>
                  <label htmlFor="account-fullName" className="block text-[11px] font-bold uppercase tracking-wider text-[#5E6B63]">
                    Full Name
                  </label>
                  <input id="account-fullName"
                    type="text"
                    required
                    minLength={2}
                    disabled={authSubmitting}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="e.g. Aarav Sharma"
                    className="mt-1 w-full rounded-xl border border-[#DDD4C4] bg-[#FBF9F4] px-3 py-2.5 text-base font-medium sm:text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="account-phone" className="block text-[11px] font-bold uppercase tracking-wider text-[#5E6B63]">
                    Mobile Number (optional for sign-up)
                  </label>
                  <input id="account-phone"
                    type="tel"
                    disabled={authSubmitting}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+919800000000"
                    className="mt-1 w-full rounded-xl border border-[#DDD4C4] bg-[#FBF9F4] px-3 py-2.5 text-base font-medium sm:text-sm"
                  />
                </div>
              </>
            )}

            <div>
              <label htmlFor="account-email" className="block text-[11px] font-bold uppercase tracking-wider text-[#5E6B63]">
                Email
              </label>
              <input id="account-email"
                type="email"
                autoComplete={mode === 'login' ? 'username' : 'email'}
                required
                disabled={authSubmitting}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="mt-1 w-full rounded-xl border border-[#DDD4C4] bg-[#FBF9F4] px-3 py-2.5 text-base font-medium sm:text-sm"
              />
            </div>

            <div>
              <div className="flex items-center justify-between">
                <label htmlFor="account-password" className="block text-[11px] font-bold uppercase tracking-wider text-[#5E6B63]">
                  Password
                </label>
                {mode === 'login' && (
                  <button
                    type="button"
                    disabled={authSubmitting}
                    onClick={() => {
                      setError('');
                      setNotice('');
                      setForgotModalOpen(true);
                    }}
                    className="text-xs font-bold text-[#0B5D3B] hover:underline disabled:opacity-50"
                  >
                    {t(locale, 'forgotPasswordLink')}
                  </button>
                )}
              </div>
              <input id="account-password"
                type="password"
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                required
                minLength={8}
                disabled={authSubmitting}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 8 characters"
                className="mt-1 w-full rounded-xl border border-[#DDD4C4] bg-[#FBF9F4] px-3 py-2.5 text-base font-medium sm:text-sm"
              />
            </div>

            <AsyncButton
              type="submit"
              busy={authSubmitting}
              busyLabel={mode === 'login' ? 'Signing in...' : 'Creating account...'}
              className="w-full justify-center rounded-2xl bg-[#0B5D3B] py-3 text-sm font-extrabold text-white transition hover:bg-[#094C30]"
            >
              {mode === 'login' ? 'Sign In' : 'Create Customer Account'}
            </AsyncButton>
          </form>

          {publicConfig?.googleAuth?.enabled && publicConfig.googleAuth.mode === 'google' && (
            <div className="mt-4 space-y-3">
              <div className="flex items-center gap-3">
                <div className="h-px flex-1 bg-[#EFE8DA]" />
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#6E7A72]">
                  or
                </span>
                <div className="h-px flex-1 bg-[#EFE8DA]" />
              </div>
              <div className="flex justify-center">
                <div ref={googleBtnRef} />
              </div>
              {googleBusy && (
                <p className="text-center text-xs font-semibold text-[#5E6B63]">
                  Signing in with Google...
                </p>
              )}
            </div>
          )}
        </div>


      </div>
    );
  }

  const user = session.user;
  const initials = user.fullName?.trim().slice(0, 1).toUpperCase() || 'D';
  const memberSince = user.createdAt
    ? formatIstDate(user.createdAt, { includeYear: true })
    : 'recently';
  const notificationsOn = user.notificationsEnabled ?? false;

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 pt-4 md:px-0 md:pt-0">
      {/* User Summary Header */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-3xl bg-[#0B5D3B] p-6 text-white">
        <div className="flex min-w-0 items-center gap-4 [overflow-wrap:anywhere]">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[#F3C64F] text-xl font-extrabold text-[#18221D]">
            {initials}
          </div>
          <div>
            <h1 className="text-xl font-extrabold tracking-tight">{user.fullName}</h1>
            <p className="text-xs text-emerald-100">
              {user.email}
              {user.phone ? ` · ${user.phone}` : ''}
            </p>
            <p className="mt-1 text-[11px] font-semibold text-emerald-200/90">
              {user.stats ? orderSummary(user.stats, locale) + ' · ' : ''} {locale === 'hi' ? 'सदस्यता' : 'Member since'} {memberSince}
              {user.stats && user.stats.moneySavedPaise > 0
                ? ` · Saved ${formatInr(user.stats.moneySavedPaise)}`
                : ''}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setConfirmSignOut(true)}
          className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/10 px-4 py-2 text-xs font-bold text-white hover:bg-white/20"
        >
          <LogOut className="h-3.5 w-3.5" /> {t(locale, 'signOut')}
        </button>
      </section>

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

      {/* Primary Account Management Navigation (Dedicated Pages) */}
      <section className="divide-y divide-[#EFEAE0] overflow-hidden rounded-3xl border border-[#E6DFD1] bg-white">
        <Link
          to="/account/profile"
          className="flex items-center justify-between gap-4 px-5 py-4 transition hover:bg-[#FAF7F2]"
        >
          <div className="flex items-center gap-3.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#E3F2EA] text-[#0B5D3B]">
              <User className="h-4 w-4" />
            </div>
            <div>
              <div className="text-sm font-extrabold text-[#18221D]">
                Personal Information
              </div>
              <div className="text-xs text-stone-500">
                Name, email and diet preference
              </div>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 shrink-0 text-stone-400" />
        </Link>

        <Link
          to="/account/security"
          className="flex items-center justify-between gap-4 px-5 py-4 transition hover:bg-[#FAF7F2]"
        >
          <div className="flex items-center gap-3.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#E3F2EA] text-[#0B5D3B]">
              <KeyRound className="h-4 w-4" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2 text-sm font-extrabold text-[#18221D]">
                <span>Password & Security</span>
                {((publicConfig?.emailOtpEnabled && !user.emailVerified) || !user.phoneVerified) && (
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                    Verification needed
                  </span>
                )}
              </div>
              <div className="text-xs text-stone-500">
                Password and mobile verification
              </div>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 shrink-0 text-stone-400" />
        </Link>

        <Link
          to="/account/location"
          className="flex items-center justify-between gap-4 px-5 py-4 transition hover:bg-[#FAF7F2]"
        >
          <div className="flex items-center gap-3.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#E3F2EA] text-[#0B5D3B]">
              <MapPin className="h-4 w-4" />
            </div>
            <div>
              <div className="text-sm font-extrabold text-[#18221D]">
                Saved Location & Address
              </div>
              <div className="text-xs text-stone-500">
                Current: {coords.address || coords.labelEn}, {coords.city}
              </div>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 shrink-0 text-stone-400" />
        </Link>

        <div className="px-5 py-4 text-sm">
          <Link to="/legal/privacy" target="_blank" className="underline">Read privacy notice</Link>
          <button className="ml-4 font-bold" onClick={()=>void updateProfile({noticeVersion:PRIVACY_NOTICE_VERSION})
            .then(()=>toast.success('Notice acknowledged.')).catch(()=>toast.error('Could not record acknowledgement.'))}>
            Acknowledge notice for ordering
          </button>
        </div>
        <div className="flex items-center justify-between gap-4 px-5 py-4">
          <div className="flex items-center gap-3.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#FAF7F2] text-[#0B5D3B]">
              <Bell className="h-4 w-4" />
            </div>
            <div>
              <div className="text-sm font-extrabold text-[#18221D]">
                {t(locale, 'notificationsTitle')}
              </div>
              <div className="text-xs text-stone-500">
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
            disabled={savingNotifs}
            onClick={() => void handleToggleNotifications()}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition ${
              notificationsOn ? 'bg-[#0B5D3B]' : 'bg-stone-300'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white transition ${
                notificationsOn ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>
      </section>

      {/* Followed Stores */}
      {favorites.length > 0 && (
        <CollapsibleSection
          title={`Followed Stores (${favorites.length})`}
          badge={favorites.length}
          defaultOpen={favorites.length <= 3}
          action={<Store className="h-4 w-4 text-[#0B5D3B]" />}
        >
          <div className="divide-y divide-stone-100">
            {favorites.map((fav) => (
              <div
                key={fav.locationId}
                className="flex items-center justify-between gap-3 py-2.5 text-xs first:pt-0 last:pb-0"
              >
                <Link
                  to={`/stores/${fav.locationId}`}
                  className="font-bold text-[#18221D] hover:text-[#0B5D3B] hover:underline"
                >
                  {fav.businessName} · {fav.neighborhood}
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    setUnfollowError('');
                    setUnfollowTarget({
                      locationId: fav.locationId,
                      businessName: fav.businessName,
                    });
                  }}
                  className="rounded-lg px-2 py-1 text-xs font-semibold text-stone-500 hover:bg-red-50 hover:text-red-700"
                >
                  Unfollow
                </button>
              </div>
            ))}
          </div>
        </CollapsibleSection>
      )}

      {/* Legal Policies & Account Deletion (Dedicated Pages) */}
      <section className="divide-y divide-[#EFEAE0] overflow-hidden rounded-3xl border border-[#E6DFD1] bg-white">
        <Link
          to="/legal/privacy"
          className="flex items-center justify-between px-5 py-3.5 text-xs font-bold text-[#18221D] hover:bg-[#FAF7F2]"
        >
          <span className="inline-flex items-center gap-2.5">
            <ShieldCheck className="h-4 w-4 text-[#0B5D3B]" /> Privacy Policy
          </span>
          <ChevronRight className="h-4 w-4 text-stone-400" />
        </Link>
        <Link
          to="/legal/terms"
          className="flex items-center justify-between px-5 py-3.5 text-xs font-bold text-[#18221D] hover:bg-[#FAF7F2]"
        >
          <span className="inline-flex items-center gap-2.5">
            <FileText className="h-4 w-4 text-[#0B5D3B]" /> Terms & Conditions
          </span>
          <ChevronRight className="h-4 w-4 text-stone-400" />
        </Link>
        <Link
          to="/legal/refunds"
          className="flex items-center justify-between px-5 py-3.5 text-xs font-bold text-[#18221D] hover:bg-[#FAF7F2]"
        >
          <span className="inline-flex items-center gap-2.5">
            <FileText className="h-4 w-4 text-[#0B5D3B]" /> Cancellation & Refund Policy
          </span>
          <ChevronRight className="h-4 w-4 text-stone-400" />
        </Link>
        <Link
          to="/account/delete"
          className="flex items-center justify-between px-5 py-3.5 text-xs font-bold text-red-700 hover:bg-red-50/50"
        >
          <span className="inline-flex items-center gap-2.5">
            <Trash2 className="h-4 w-4" /> {t(locale, 'deleteMyAccount')}
          </span>
          <ChevronRight className="h-4 w-4 text-red-400" />
        </Link>
      </section>

      <ConfirmDialog
        open={confirmSignOut}
        title={t(locale, 'signOutTitle')}
        message={t(locale, 'signOutMessage')}
        confirmLabel={t(locale, 'signOut')}
        cancelLabel={t(locale, 'staySignedIn')}
        tone="danger"
        busy={signingOut}
        onConfirm={() => void handleConfirmSignOut()}
        onCancel={() => setConfirmSignOut(false)}
      />

      <ConfirmDialog
        open={Boolean(unfollowTarget)}
        title="Unfollow store?"
        message={
          unfollowTarget
            ? `Stop receiving surplus batch alerts from ${unfollowTarget.businessName}?`
            : 'Stop following this store?'
        }
        error={unfollowError}
        confirmLabel="Unfollow"
        cancelLabel="Keep following"
        tone="danger"
        busy={unfollowing}
        onConfirm={() => void handleConfirmUnfollow()}
        onCancel={() => {
          setUnfollowError('');
          setUnfollowTarget(null);
        }}
      />
    </div>
  );
}
