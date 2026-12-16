import { useEffect, useState } from 'react';
import { CheckCircle2, KeyRound, LocateFixed, Mail, Phone, Store, X } from 'lucide-react';
import { BUSINESS_TYPES, formatListingCategoryLabel } from '@dezzlr/shared';
import { AsyncButton, CollapsibleSection, useToast } from '@dezzlr/shared-ui';
import { ApiError, apiFetch, MerchantSession } from '../lib/api';
import { detectStoreGpsAddress } from '../lib/location';

export function AuthMerchantPage({
  onAuth,
}: {
  onAuth: (session: MerchantSession) => void;
}) {
  const toast = useToast();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [registerStep, setRegisterStep] = useState<1 | 2>(1);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [businessType, setBusinessType] = useState('BAKERY');
  const [fssaiLicenseNo, setFssaiLicenseNo] = useState('');
  const [fssaiValidUntil, setFssaiValidUntil] = useState('');

  const [locName, setLocName] = useState('');
  const [addressLine1, setAddressLine1] = useState('');
  const [neighborhood, setNeighborhood] = useState('');
  const [city, setCity] = useState('Lakhimpur');
  const [postalCode, setPostalCode] = useState('');
  const [lat, setLat] = useState(27.9462);
  const [lng, setLng] = useState(80.7787);
  const [pickupInstructions, setPickupInstructions] = useState(
    'Show QR or 6-digit pickup code at main counter (already prepaid online)',
  );

  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);
  const [detectingGps, setDetectingGps] = useState(false);

  // Forgot Password state (Email OTP & Verified Phone OTP)
  const [forgotOpen, setForgotOpen] = useState(false);
  const [recChannel, setRecChannel] = useState<'EMAIL' | 'SMS'>('SMS');
  const [emailOtpEnabled, setEmailOtpEnabled] = useState(false);
  useEffect(() => {
    if (!forgotOpen) return;
    let active = true;
    void apiFetch<{ emailOtpEnabled?: boolean }>('/config/public', { auth: false })
      .then(config => { if (active) setEmailOtpEnabled(config.emailOtpEnabled === true); })
      .catch(() => { if (active) setEmailOtpEnabled(false); });
    return () => { active = false; };
  }, [forgotOpen]);
  const [recIdentifier, setRecIdentifier] = useState('');
  const [recOtpSent, setRecOtpSent] = useState(false);
  const [recOtp, setRecOtp] = useState('');
  const [recResetToken, setRecResetToken] = useState<string | null>(null);
  const [recMaskedEmail, setRecMaskedEmail] = useState('');
  const [recNewPassword, setRecNewPassword] = useState('');
  const [recConfirmPassword, setRecConfirmPassword] = useState('');
  const [recBusy, setRecBusy] = useState(false);
  const [recCooldown, setRecCooldown] = useState(0);
  const [recError, setRecError] = useState('');
  const [recInfo, setRecInfo] = useState('');

  useEffect(() => {
    if (recCooldown <= 0) return;
    const t = window.setTimeout(() => setRecCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [recCooldown]);

  useEffect(() => {
    if (!forgotOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !recBusy) {
        setForgotOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [forgotOpen, recBusy]);

  const handleUseCurrentLocation = async () => {
    setError('');
    setNotice('');
    setDetectingGps(true);
    try {
      const detected = await detectStoreGpsAddress();
      setLat(detected.lat);
      setLng(detected.lng);
      if (detected.addressLine1) setAddressLine1(detected.addressLine1);
      if (detected.neighborhood) setNeighborhood(detected.neighborhood);
      if (detected.city) setCity(detected.city);
      if (detected.postalCode) setPostalCode(detected.postalCode);
      const msgText = `GPS pin captured (${detected.lat.toFixed(5)}, ${detected.lng.toFixed(5)}). Review address fields below.`;
      setNotice(msgText);
      toast.info('Current GPS pin captured.');
    } catch (e: any) {
      const msgText =
        e?.message ||
        'Unable to detect current location. Enter your store address manually below.';
      setError(msgText);
      toast.error(msgText);
    } finally {
      setDetectingGps(false);
    }
  };

  const openForgotModal = () => {
    setForgotOpen(true);
    setRecChannel('SMS');
    setRecIdentifier('');
    setRecOtpSent(false);
    setRecOtp('');
    setRecResetToken(null);
    setRecMaskedEmail('');
    setRecNewPassword('');
    setRecConfirmPassword('');
    setRecError('');
    setRecInfo('');
    setRecCooldown(0);
  };

  const handleRequestRecoveryOtp = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (recBusy) return;
    setRecBusy(true);
    setRecError('');
    setRecInfo('');
    try {
      const res = await apiFetch<{
        accepted: boolean;
        message: string;
      }>('/auth/password/forgot/request-otp', {
        method: 'POST',
        auth: false,
        body: JSON.stringify({
          channel: recChannel,
          identifier: recIdentifier.trim(),
        }),
      });
      setRecOtpSent(true);
      setRecCooldown(30);
      setRecInfo(res.message);
    } catch (err) {
      setRecError(err instanceof ApiError ? err.message : 'Unable to send recovery OTP.');
    } finally {
      setRecBusy(false);
    }
  };

  const handleVerifyRecoveryOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (recBusy) return;
    setRecBusy(true);
    setRecError('');
    try {
      const res = await apiFetch<{
        resetToken: string;
        maskedEmail: string;
      }>('/auth/password/forgot/verify-otp', {
        method: 'POST',
        auth: false,
        body: JSON.stringify({
          channel: recChannel,
          identifier: recIdentifier.trim(),
          otp: recOtp.trim(),
        }),
      });
      setRecResetToken(res.resetToken);
      setRecMaskedEmail(res.maskedEmail);
      setRecInfo('');
    } catch (err) {
      setRecError(err instanceof ApiError ? err.message : 'Invalid or expired OTP.');
    } finally {
      setRecBusy(false);
    }
  };

  const handleCompleteRecoveryReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (recBusy || !recResetToken) return;
    if (recNewPassword.length < 8) {
      setRecError('New password must be at least 8 characters.');
      return;
    }
    if (recNewPassword !== recConfirmPassword) {
      setRecError('Passwords do not match.');
      return;
    }
    setRecBusy(true);
    setRecError('');
    try {
      await apiFetch('/auth/password/reset', {
        method: 'POST',
        auth: false,
        body: JSON.stringify({
          resetToken: recResetToken,
          newPassword: recNewPassword,
        }),
      });
      setForgotOpen(false);
      setNotice('Password reset successful. Sign in with your new password.');
      toast.success('Password reset complete.');
    } catch (err) {
      setRecError(err instanceof ApiError ? err.message : 'Unable to reset password.');
    } finally {
      setRecBusy(false);
    }
  };

  const handleContinueStepTwo = () => {
    setError('');
    if (!email.trim() || password.length < 8 || !fullName.trim() || !phone.trim() || !businessName.trim() || fssaiLicenseNo.trim().length < 10) {
      setError('Please fill in your email, password (min 8 chars), owner name, mobile number, business name, and FSSAI licence number.');
      return;
    }
    setRegisterStep(2);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError('');
    setNotice('');

    if (mode === 'register' && registerStep === 1) {
      handleContinueStepTwo();
      return;
    }

    setLoading(true);
    try {
      if (mode === 'login') {
        const res = await apiFetch<MerchantSession>('/auth/login', {
          method: 'POST',
          auth: false,
          body: JSON.stringify({ email: email.trim(), password }),
        });
        if (!['MERCHANT_OWNER', 'MERCHANT_STAFF'].includes(res.user.role)) {
          setError('Please sign in with a Merchant Owner or Staff account.');
          return;
        }
        setPassword('');
        toast.success('Signed in to Dezzlr Partner.');
        onAuth(res);
        return;
      }

      if (!locName.trim() || !addressLine1.trim() || !neighborhood.trim() || !city.trim() || !postalCode.trim()) {
        setError('Complete your store branch address fields before submitting.');
        return;
      }

      const res = await apiFetch<MerchantSession>('/auth/register/merchant', {
        method: 'POST',
        auth: false,
        body: JSON.stringify({
          email: email.trim(),
          password,
          fullName: fullName.trim(),
          phone: phone.trim(),
          businessName: businessName.trim(),
          businessType,
          fssaiLicenseNo: fssaiLicenseNo.trim(),
          ...(fssaiValidUntil ? { fssaiValidUntil } : {}),
          location: {
            name: locName.trim(),
            addressLine1: addressLine1.trim(),
            neighborhood: neighborhood.trim(),
            city: city.trim(),
            postalCode: postalCode.trim(),
            lat: Number(lat),
            lng: Number(lng),
            pickupInstructions: pickupInstructions.trim(),
          },
        }),
      });
      setPassword('');
      toast.success('Merchant partner account created!');
      onAuth(res);
    } catch (err) {
      const text = err instanceof ApiError ? err.message : 'Authentication failed';
      setError(text);
      toast.error(text);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F6F1E7] p-4">
      <div className="w-full max-w-xl rounded-3xl border border-[#E4DDD0] bg-white p-6 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0B5D3B] text-[#F3C64F]">
            <Store className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-extrabold text-[#18221D]">
              Dezzlr Partner Portal
            </h1>
            <p className="text-xs text-stone-500">
              Manage surplus inventory, verify prepaid pickup QRs & track payouts
            </p>
          </div>
        </div>

        <div className="mt-5 flex rounded-xl border border-[#E4DDD0] bg-[#FAF7F2] p-1 text-xs font-bold">
          <button
            type="button"
            disabled={loading}
            onClick={() => {
              setMode('login');
              setError('');
            }}
            className={`flex-1 rounded-lg py-2 transition ${
              mode === 'login' ? 'bg-[#0B5D3B] text-white shadow-xs' : 'text-stone-600'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => {
              setMode('register');
              setRegisterStep(1);
              setError('');
            }}
            className={`flex-1 rounded-lg py-2 transition ${
              mode === 'register' ? 'bg-[#0B5D3B] text-white shadow-xs' : 'text-stone-600'
            }`}
          >
            Register Business
          </button>
        </div>

        {error && (
          <div className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-800">
            {error}
          </div>
        )}
        {notice && (
          <div className="mt-3 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-950">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[#0B5D3B]" />
            <span>{notice}</span>
          </div>
        )}

        <form noValidate onSubmit={handleSubmit} className="mt-4 space-y-3 text-xs">
          {mode === 'login' ? (
            <>
              <label className="block font-bold text-[#18221D]">
                Partner Email
                <input
                  type="email"
                  autoComplete="username"
                  required
                  disabled={loading}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="owner@yourbakery.in"
                  className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2.5 text-sm sm:text-xs"
                />
              </label>
              <label className="block font-bold text-[#18221D]">
                Password
                <input
                  type="password"
                  autoComplete="current-password"
                  required
                  minLength={8}
                  disabled={loading}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2.5 text-sm sm:text-xs"
                />
              </label>
            </>
          ) : (
            <>
              {/* Step Indicator */}
              <div className="flex items-center justify-between rounded-xl bg-[#FAF7F2] px-3 py-2 text-[11px] font-bold">
                <span className={registerStep === 1 ? 'text-[#0B5D3B]' : 'text-stone-500'}>
                  1. Business & FSSAI Details
                </span>
                <span className="text-stone-300">→</span>
                <span className={registerStep === 2 ? 'text-[#0B5D3B]' : 'text-stone-500'}>
                  2. First Pickup Location
                </span>
              </div>

              {registerStep === 1 ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="block font-bold text-[#18221D]">
                      Business Email
                      <input
                        type="email"
                        autoComplete="email"
                        required
                        disabled={loading}
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="owner@bakery.in"
                        className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 text-sm sm:text-xs"
                      />
                    </label>
                    <label className="block font-bold text-[#18221D]">
                      Password
                      <input
                        type="password"
                        autoComplete="new-password"
                        required
                        minLength={8}
                        disabled={loading}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Min 8 characters"
                        className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 text-sm sm:text-xs"
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="block font-bold text-[#18221D]">
                      Owner Full Name
                      <input
                        required
                        disabled={loading}
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="e.g. Riya Sharma"
                        className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 text-sm sm:text-xs"
                      />
                    </label>
                    <label className="block font-bold text-[#18221D]">
                      Owner Mobile Number
                      <input
                        required
                        disabled={loading}
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="+9198XXXXXXXX"
                        className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 text-sm sm:text-xs"
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="block font-bold text-[#18221D]">
                      Store / Brand Name
                      <input
                        required
                        disabled={loading}
                        value={businessName}
                        onChange={(e) => setBusinessName(e.target.value)}
                        placeholder="e.g. Sadar Artisan Bakehouse"
                        className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 text-sm sm:text-xs"
                      />
                    </label>
                    <label className="block font-bold text-[#18221D]">
                      Store Category
                      <select
                        disabled={loading}
                        value={businessType}
                        onChange={(e) => setBusinessType(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 font-semibold"
                      >
                        {BUSINESS_TYPES.map((t) => (
                          <option key={t} value={t}>
                            {formatListingCategoryLabel(t)}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="block font-bold text-[#18221D]">
                      FSSAI Licence Number
                      <input
                        required
                        disabled={loading}
                        value={fssaiLicenseNo}
                        onChange={(e) => setFssaiLicenseNo(e.target.value)}
                        placeholder="14-digit FSSAI number"
                        className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 font-mono text-sm sm:text-xs"
                      />
                    </label>
                    <label className="block font-bold text-[#18221D]">
                      FSSAI Valid Until (optional)
                      <input
                        type="date"
                        disabled={loading}
                        value={fssaiValidUntil}
                        onChange={(e) => setFssaiValidUntil(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2"
                      />
                    </label>
                  </div>
                </div>
              ) : (
                <div className="space-y-3 rounded-2xl border border-[#E4DDD0] bg-[#FAF7F2] p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-extrabold text-[#18221D]">
                      First Pickup Location
                    </span>
                    <AsyncButton
                      type="button"
                      busy={detectingGps}
                      busyLabel="Detecting..."
                      icon={<LocateFixed className="h-3.5 w-3.5" />}
                      disabled={loading}
                      onClick={() => void handleUseCurrentLocation()}
                      className="rounded-xl border border-[#0B5D3B] bg-white px-3 py-1.5 text-[11px] font-bold text-[#0B5D3B] hover:bg-[#EFF7F1]"
                    >
                      Use Current Location
                    </AsyncButton>
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <label className="block font-bold text-[#18221D]">
                      Branch Name
                      <input
                        required
                        disabled={loading}
                        value={locName}
                        onChange={(e) => setLocName(e.target.value)}
                        placeholder="e.g. Main Counter"
                        className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-white px-3 py-2 text-sm sm:text-xs"
                      />
                    </label>
                    <label className="block font-bold text-[#18221D]">
                      Locality / Area
                      <input
                        required
                        disabled={loading}
                        value={neighborhood}
                        onChange={(e) => setNeighborhood(e.target.value)}
                        placeholder="e.g. Sadar Bazar"
                        className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-white px-3 py-2 text-sm sm:text-xs"
                      />
                    </label>
                    <label className="block font-bold text-[#18221D] sm:col-span-2">
                      Street Address
                      <input
                        required
                        disabled={loading}
                        value={addressLine1}
                        onChange={(e) => setAddressLine1(e.target.value)}
                        placeholder="Shop number, street, landmark"
                        className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-white px-3 py-2 text-sm sm:text-xs"
                      />
                    </label>
                    <label className="block font-bold text-[#18221D]">
                      City
                      <input
                        required
                        disabled={loading}
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-white px-3 py-2 text-sm sm:text-xs"
                      />
                    </label>
                    <label className="block font-bold text-[#18221D]">
                      PIN Code
                      <input
                        required
                        disabled={loading}
                        value={postalCode}
                        onChange={(e) => setPostalCode(e.target.value)}
                        placeholder="262701"
                        className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-white px-3 py-2 text-sm sm:text-xs"
                      />
                    </label>
                    <label className="block font-bold text-[#18221D] sm:col-span-2">
                      Customer Pickup Instructions
                      <input
                        required
                        disabled={loading}
                        value={pickupInstructions}
                        onChange={(e) => setPickupInstructions(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-white px-3 py-2 text-sm sm:text-xs"
                      />
                    </label>
                  </div>

                  <CollapsibleSection title="GPS Coordinates (Optional)" defaultOpen={false}>
                    <div className="grid grid-cols-2 gap-2.5">
                      <label className="block font-bold text-[#18221D]">
                        Latitude
                        <input
                          type="number"
                          step="0.0001"
                          required
                          disabled={loading}
                          value={lat}
                          onChange={(e) => setLat(Number(e.target.value))}
                          className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-white px-3 py-2 font-mono text-xs"
                        />
                      </label>
                      <label className="block font-bold text-[#18221D]">
                        Longitude
                        <input
                          type="number"
                          step="0.0001"
                          required
                          disabled={loading}
                          value={lng}
                          onChange={(e) => setLng(Number(e.target.value))}
                          className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-white px-3 py-2 font-mono text-xs"
                        />
                      </label>
                    </div>
                  </CollapsibleSection>
                </div>
              )}
            </>
          )}

          {mode === 'register' && registerStep === 2 ? (
            <div className="flex gap-2">
              <button
                type="button"
                disabled={loading}
                onClick={() => setRegisterStep(1)}
                className="rounded-xl border border-[#D8D0C2] bg-white px-4 py-2.5 font-bold text-stone-700 hover:bg-stone-50 disabled:opacity-50"
              >
                Back
              </button>
              <AsyncButton
                type="submit"
                busy={loading}
                busyLabel="Creating Account..."
                disabled={detectingGps}
                className="flex-1 rounded-xl bg-[#0B5D3B] py-2.5 font-bold text-white hover:bg-[#08452B]"
              >
                Submit Merchant Onboarding
              </AsyncButton>
            </div>
          ) : (
            <AsyncButton
              type="submit"
              busy={loading}
              busyLabel="Signing In..."
              className="w-full rounded-xl bg-[#0B5D3B] py-2.5 font-bold text-white hover:bg-[#08452B]"
            >
              {mode === 'login' ? 'Sign In' : 'Continue to Store Location'}
            </AsyncButton>
          )}

          {mode === 'login' && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={openForgotModal}
                className="text-xs font-bold text-[#0B5D3B] hover:underline"
              >
                Forgot password?
              </button>
            </div>
          )}
        </form>

        {forgotOpen && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="merchant-forgot-title"
            onClick={() => {
              if (!recBusy) setForgotOpen(false);
            }}
          >
            <div
              className="w-full max-w-md space-y-4 rounded-3xl border border-[#E4DDD0] bg-white p-6 shadow-xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 id="merchant-forgot-title" className="text-base font-extrabold text-[#18221D]">
                    Reset Merchant Password
                  </h3>
                  <p className="mt-0.5 text-xs text-stone-500">
                    {emailOtpEnabled ? 'Use your email or verified phone number.' : 'Use your verified phone number.'}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={recBusy}
                  onClick={() => setForgotOpen(false)}
                  aria-label="Close modal"
                  className="rounded-full p-1 text-stone-500 hover:bg-stone-100 disabled:opacity-40"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {recError && (
                <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-800">
                  {recError}
                </div>
              )}
              {recInfo && !recResetToken && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-900">
                  {recInfo}
                </div>
              )}

              {recResetToken ? (
                <form onSubmit={handleCompleteRecoveryReset} className="space-y-3 text-sm">
                  <div className="rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-900">
                    Verified for <strong>{recMaskedEmail}</strong>
                  </div>
                  <input
                    type="password"
                    required
                    minLength={8}
                    disabled={recBusy}
                    value={recNewPassword}
                    onChange={(e) => setRecNewPassword(e.target.value)}
                    placeholder="New password (min 8 chars)"
                    className="w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2"
                  />
                  <input
                    type="password"
                    required
                    minLength={8}
                    disabled={recBusy}
                    value={recConfirmPassword}
                    onChange={(e) => setRecConfirmPassword(e.target.value)}
                    placeholder="Confirm new password"
                    className="w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2"
                  />
                  <AsyncButton
                    type="submit"
                    busy={recBusy}
                    busyLabel="Saving Password..."
                    icon={<KeyRound className="h-4 w-4" />}
                    className="w-full rounded-xl bg-[#0B5D3B] py-2.5 text-xs font-bold text-white hover:bg-[#08452B]"
                  >
                    Save New Password
                  </AsyncButton>
                </form>
              ) : (
                <>
                  {emailOtpEnabled && (
                    <div className="grid grid-cols-2 gap-1 rounded-xl border border-[#E4DDD0] bg-[#FAF7F2] p-1 text-xs font-bold">
                      <button
                        type="button"
                        disabled={recBusy}
                        onClick={() => {
                          setRecChannel('EMAIL');
                          setRecIdentifier(email.trim());
                          setRecOtpSent(false);
                          setRecOtp('');
                          setRecError('');
                          setRecInfo('');
                        }}
                        className={`flex items-center justify-center gap-1 rounded-lg py-2 ${
                          recChannel === 'EMAIL' ? 'bg-white text-[#18221D] shadow-xs' : 'text-stone-500'
                        }`}
                      >
                        <Mail className="h-3.5 w-3.5" /> Email OTP
                      </button>
                      <button
                        type="button"
                        disabled={recBusy}
                        onClick={() => {
                          setRecChannel('SMS');
                          setRecIdentifier('');
                          setRecOtpSent(false);
                          setRecOtp('');
                          setRecError('');
                          setRecInfo('');
                        }}
                        className={`flex items-center justify-center gap-1 rounded-lg py-2 ${
                          recChannel === 'SMS' ? 'bg-white text-[#18221D] shadow-xs' : 'text-stone-500'
                        }`}
                      >
                        <Phone className="h-3.5 w-3.5" /> Phone OTP
                      </button>
                    </div>
                  )}

                  {!recOtpSent ? (
                    <form onSubmit={handleRequestRecoveryOtp} className="space-y-3 text-sm">
                      <input
                        type={recChannel === 'EMAIL' ? 'email' : 'tel'}
                        required
                        disabled={recBusy}
                        value={recIdentifier}
                        onChange={(e) => setRecIdentifier(e.target.value)}
                        placeholder={
                          recChannel === 'EMAIL'
                            ? 'Business / Staff Email'
                            : 'Verified mobile (+91...)'
                        }
                        className="w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2"
                      />
                      <AsyncButton
                        type="submit"
                        busy={recBusy}
                        busyLabel="Sending OTP..."
                        className="w-full rounded-xl bg-[#0B5D3B] py-2.5 text-xs font-bold text-white hover:bg-[#08452B]"
                      >
                        Send 6-Digit OTP
                      </AsyncButton>
                    </form>
                  ) : (
                    <form onSubmit={handleVerifyRecoveryOtp} className="space-y-3 text-sm">
                      <input
                        type="text"
                        inputMode="numeric"
                        required
                        maxLength={6}
                        pattern="\d{6}"
                        disabled={recBusy}
                        value={recOtp}
                        onChange={(e) => setRecOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="Enter 6-digit OTP"
                        className="w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 text-center font-mono text-base font-bold tracking-widest"
                      />
                      <div className="flex gap-2">
                        <AsyncButton
                          type="button"
                          busy={recBusy && recCooldown === 0}
                          busyLabel="Sending..."
                          disabled={recCooldown > 0}
                          onClick={() => void handleRequestRecoveryOtp()}
                          className="rounded-xl border border-[#D8D0C2] bg-white px-3 py-2 text-xs font-bold text-stone-700"
                        >
                          {recCooldown > 0 ? `Resend (${recCooldown}s)` : 'Resend'}
                        </AsyncButton>
                        <AsyncButton
                          type="submit"
                          busy={recBusy}
                          busyLabel="Verifying..."
                          disabled={recOtp.length !== 6}
                          className="flex-1 rounded-xl bg-[#0B5D3B] py-2 text-xs font-bold text-white"
                        >
                          Verify OTP
                        </AsyncButton>
                      </div>
                    </form>
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
