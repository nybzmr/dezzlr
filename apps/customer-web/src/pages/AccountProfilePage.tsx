import { useState } from 'react';
import {
  ArrowLeft,
  BadgeCheck,
  CheckCircle2,
  Clipboard,
  ClipboardCheck,
  Gift,
  Mail,
  Save,
  User,
} from 'lucide-react';
import { USER_DIET_PREFERENCES, UserDietPreference } from '@dezzlr/shared';
import { Link, Navigate } from 'react-router-dom';
import { useAuthCart } from '../context/AuthCartContext';
import { ApiError, apiFetch } from '../lib/api';
import { t } from '../lib/translations';

export function AccountProfilePage() {
  const { session, locale, updateProfile, refreshProfile } = useAuthCart();
  const user = session?.user;

  const [fullName, setFullName] = useState(user?.fullName ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [dietPreference, setDietPreference] = useState<UserDietPreference>(
    user?.dietPreference ?? 'ALL',
  );
  const [inviteCode, setInviteCode] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);

  const [saving, setSaving] = useState(false);
  const [redeeming, setRedeeming] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  if (!user) {
    return <Navigate to="/account" replace />;
  }

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await updateProfile({
        fullName: fullName.trim(),
        email: email.trim(),
        dietPreference,
      });
      setNotice('Personal information saved.');
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Unable to save profile changes.',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleCopyInvite = async () => {
    if (!user.referralCode) return;
    try {
      await navigator.clipboard.writeText(user.referralCode);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleRedeemInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteCode.trim()) return;
    setRedeeming(true);
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{
        redeemed: boolean;
        code: string;
        referrerFirstName?: string;
      }>('/auth/referral/redeem', {
        method: 'POST',
        body: JSON.stringify({ code: inviteCode.trim().toUpperCase() }),
      });
      setInviteCode('');
      await refreshProfile();
      setNotice(
        `Invite code ${res.code} linked${res.referrerFirstName ? ` with ${res.referrerFirstName}` : ''}.`,
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not apply invite code.');
    } finally {
      setRedeeming(false);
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
          Personal Information
        </h1>
        <p className="text-xs text-stone-600">
          Update your name, contact email, dietary preferences, and invite code.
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

      <form
        onSubmit={handleSaveProfile}
        className="space-y-5 rounded-3xl border border-[#E6DFD1] bg-white p-5 sm:p-6"
      >
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#E3F2EA] text-[#0B5D3B]">
            <User className="h-4 w-4" />
          </div>
          <h2 className="text-base font-extrabold text-[#18221D]">
            Basic Details
          </h2>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="block text-xs font-bold text-[#18221D]">
            Full Name
            <input
              type="text"
              required
              minLength={2}
              maxLength={120}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-[#DDD4C4] bg-[#FBF9F4] px-3.5 py-2.5 text-sm font-medium"
            />
          </label>

          <label className="block text-xs font-bold text-[#18221D]">
            <span className="inline-flex items-center gap-1.5">
              Email Address
              {user.emailVerified && (
                <BadgeCheck className="h-3.5 w-3.5 text-[#0B5D3B]" />
              )}
            </span>
            <div className="relative mt-1.5">
              <Mail className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-stone-400" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-xl border border-[#DDD4C4] bg-[#FBF9F4] py-2.5 pr-3 pl-9 text-sm font-medium"
              />
            </div>
            {email.trim().toLowerCase() !== user.email.toLowerCase() && (
              <span className="mt-1 block text-[11px] font-medium text-amber-800">
                Changing your email resets verification until confirmed under Password & Security.
              </span>
            )}
          </label>
        </div>

        <div>
          <div className="text-xs font-bold text-[#18221D]">
            Default Dietary Preference
          </div>
          <p className="mt-0.5 text-[11px] text-stone-500">
            Helps tailor discovery defaults without hiding options permanently.
          </p>
          <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {USER_DIET_PREFERENCES.map((pref) => (
              <button
                key={pref}
                type="button"
                onClick={() => setDietPreference(pref)}
                className={`rounded-xl border px-3 py-2.5 text-xs font-bold transition ${
                  dietPreference === pref
                    ? 'border-[#0B5D3B] bg-[#0B5D3B] text-white'
                    : 'border-[#DDD4C4] bg-[#FBF9F4] text-[#18221D] hover:bg-stone-100'
                }`}
              >
                {t(locale, `dietPref_${pref}` as Parameters<typeof t>[1])}
              </button>
            ))}
          </div>
        </div>

        <div className="flex justify-end border-t border-[#EFEAE0] pt-4">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-2xl bg-[#0B5D3B] px-5 py-2.5 text-xs font-extrabold text-white hover:bg-[#08452B] disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            {saving ? t(locale, 'saving') : t(locale, 'save')}
          </button>
        </div>
      </form>

      {/* Referral / Invite Card */}
      <div className="space-y-4 rounded-3xl border border-[#E6DFD1] bg-white p-5 sm:p-6">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#FEF3D6] text-[#8A5A00]">
            <Gift className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-base font-extrabold text-[#18221D]">
              {t(locale, 'inviteCardTitle')}
            </h2>
            <p className="text-xs text-stone-500">
              {t(locale, 'inviteCardSubtitle')}
            </p>
          </div>
        </div>

        {user.referralCode && (
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#E6DFD1] bg-[#FAF7F2] px-4 py-3">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wide text-stone-500">
                Your Personal Code ({user.referralCount ?? 0} joined)
              </div>
              <div className="font-mono text-base font-extrabold text-[#0B5D3B]">
                {user.referralCode}
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleCopyInvite()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B5D3B] px-3.5 py-2 text-xs font-bold text-white"
            >
              {copiedCode ? (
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

        {!user.hasRedeemedReferral ? (
          <form onSubmit={handleRedeemInvite} className="flex gap-2">
            <input
              value={inviteCode}
              onChange={(e) => setInviteCode(e.target.value)}
              placeholder="Enter friend's invite code (e.g. DZ000003)"
              className="flex-1 rounded-xl border border-[#DDD4C4] bg-[#FBF9F4] px-3 py-2 text-xs font-mono uppercase"
            />
            <button
              type="submit"
              disabled={redeeming || !inviteCode.trim()}
              className="rounded-xl bg-[#18221D] px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
            >
              {redeeming ? 'Applying...' : t(locale, 'applyInviteCode')}
            </button>
          </form>
        ) : (
          <div className="text-xs font-semibold text-stone-600">
            Invite code applied
            {user.referredByFirstName ? ` (invited by ${user.referredByFirstName})` : ''}.
          </div>
        )}
      </div>
    </div>
  );
}
