import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  BadgeCheck,
  CheckCircle2,
  Edit3,
  Mail,
  Save,
  User,
} from 'lucide-react';
import { USER_DIET_PREFERENCES, UserDietPreference } from '@dezzlr/shared';
import { AsyncButton, useToast } from '@dezzlr/shared-ui';
import { Link, Navigate } from 'react-router-dom';
import { useAuthCart } from '../context/AuthCartContext';
import { ApiError } from '../lib/api';
import { t } from '../lib/translations';

export function AccountProfilePage() {
  const { session, locale, updateProfile } = useAuthCart();
  const toast = useToast();
  const user = session?.user;

  const [editing, setEditing] = useState(false);
  const [fullName, setFullName] = useState(user?.fullName ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [dietPreference, setDietPreference] = useState<UserDietPreference>(
    user?.dietPreference ?? 'ALL',
  );

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!user || editing) return;
    setFullName(user.fullName ?? '');
    setEmail(user.email ?? '');
    setDietPreference(user.dietPreference ?? 'ALL');
  }, [user, editing]);

  if (!user) {
    return <Navigate to="/account" replace />;
  }

  const handleCancelEdit = () => {
    setFullName(user.fullName ?? '');
    setEmail(user.email ?? '');
    setDietPreference(user.dietPreference ?? 'ALL');
    setError('');
    setEditing(false);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (fullName.trim().length < 2) {
      const msg = 'Full name must be at least 2 characters.';
      setError(msg);
      toast.error(msg);
      return;
    }
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await updateProfile({
        fullName: fullName.trim(),
        email: email.trim(),
        dietPreference,
      });
      setEditing(false);
      const msg = 'Personal information saved.';
      setNotice(msg);
      toast.success(msg);
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : 'Unable to save profile changes.';
      setError(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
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
          Review your profile details and dietary preferences.
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-900"
        >
          {error}
        </div>
      )}
      {notice && (
        <div className="flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-bold text-[#0B5D3B]">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {!editing ? (
        <section className="space-y-4 rounded-3xl border border-[#E6DFD1] bg-white p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#E3F2EA] text-[#0B5D3B]">
                <User className="h-4 w-4" />
              </div>
              <h2 className="text-base font-extrabold text-[#18221D]">
                Basic Details
              </h2>
            </div>
            <button
              type="button"
              onClick={() => {
                setError('');
                setNotice('');
                setEditing(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#CBE2D2] bg-[#EFF7F1] px-3.5 py-2 text-xs font-extrabold text-[#0B5D3B] hover:bg-[#E3F2EA]"
            >
              <Edit3 className="h-3.5 w-3.5" />
              Edit Profile
            </button>
          </div>

          <dl className="grid grid-cols-1 gap-4 rounded-2xl border border-[#EFE8DA] bg-[#FAF7F2] p-4 sm:grid-cols-3">
            <div>
              <dt className="text-[11px] font-bold uppercase tracking-wider text-stone-500">
                Full Name
              </dt>
              <dd className="mt-0.5 text-sm font-extrabold text-[#18221D]">
                {user.fullName}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-bold uppercase tracking-wider text-stone-500">
                Email Address
              </dt>
              <dd className="mt-0.5 flex flex-wrap items-center gap-1.5 text-sm font-bold text-[#18221D]">
                <span className="break-all">{user.email}</span>
                {user.emailVerified && (
                  <BadgeCheck
                    className="h-4 w-4 shrink-0 text-[#0B5D3B]"
                    aria-label="Verified"
                  />
                )}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-bold uppercase tracking-wider text-stone-500">
                Dietary Default
              </dt>
              <dd className="mt-0.5 text-sm font-extrabold text-[#0B5D3B]">
                {t(locale, `dietPref_${user.dietPreference ?? 'ALL'}` as Parameters<typeof t>[1])}
              </dd>
            </div>
          </dl>
        </section>
      ) : (
        <form
          noValidate
          onSubmit={handleSaveProfile}
          className="space-y-5 rounded-3xl border border-[#E6DFD1] bg-white p-5 sm:p-6"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#E3F2EA] text-[#0B5D3B]">
                <User className="h-4 w-4" />
              </div>
              <h2 className="text-base font-extrabold text-[#18221D]">
                Edit Basic Details
              </h2>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block text-xs font-bold text-[#18221D]">
              Full Name
              <input
                type="text"
                required
                minLength={2}
                maxLength={120}
                disabled={saving}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-[#DDD4C4] bg-[#FBF9F4] px-3.5 py-2.5 text-base font-medium sm:text-sm"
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
                  disabled={saving}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-xl border border-[#DDD4C4] bg-[#FBF9F4] py-2.5 pr-3 pl-9 text-base font-medium sm:text-sm"
                />
              </div>
              {email.trim().toLowerCase() !== user.email.toLowerCase() && (
                <span className="mt-1 block text-[11px] font-medium text-amber-800">
                  This will change your sign-in email and reset its verification status.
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
                  disabled={saving}
                  onClick={() => setDietPreference(pref)}
                  className={`rounded-xl border px-3 py-2.5 text-xs font-bold transition ${
                    dietPreference === pref
                      ? 'border-[#0B5D3B] bg-[#0B5D3B] text-white'
                      : 'border-[#DDD4C4] bg-[#FBF9F4] text-[#18221D] hover:bg-stone-100'
                  } disabled:opacity-60`}
                >
                  {t(locale, `dietPref_${pref}` as Parameters<typeof t>[1])}
                </button>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-[#EFEAE0] pt-4">
            <button
              type="button"
              disabled={saving}
              onClick={handleCancelEdit}
              className="rounded-2xl border border-[#DDD4C4] px-4 py-2.5 text-xs font-bold text-stone-700 hover:bg-stone-50 disabled:opacity-50"
            >
              Cancel
            </button>
            <AsyncButton
              type="submit"
              busy={saving}
              busyLabel={t(locale, 'saving')}
              className="inline-flex items-center gap-2 rounded-2xl bg-[#0B5D3B] px-5 py-2.5 text-xs font-extrabold text-white hover:bg-[#08452B]"
            >
              <Save className="h-4 w-4" />
              {t(locale, 'save')}
            </AsyncButton>
          </div>
        </form>
      )}

    </div>
  );
}
