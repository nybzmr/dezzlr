import { useState } from 'react';
import { CheckCircle2, KeyRound, LocateFixed, Mail, Phone, Store, X } from 'lucide-react';
import { BUSINESS_TYPES } from '@dezzlr/shared';
import { ApiError, apiFetch, MerchantSession } from '../lib/api';
import { detectStoreGpsAddress } from '../lib/location';

export function AuthMerchantPage({
  onAuth,
}: {
  onAuth: (session: MerchantSession) => void;
}) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('+919800000099');
  const [businessName, setBusinessName] = useState('');
  const [businessType, setBusinessType] = useState('BAKERY');
  const [fssaiLicenseNo, setFssaiLicenseNo] = useState('');
  const [locName, setLocName] = useState('Sadar Bazar Branch');
  const [addressLine1, setAddressLine1] = useState('Station Road, Sadar Bazar');
  const [neighborhood, setNeighborhood] = useState('Sadar Bazar');
  const [city, setCity] = useState('Lakhimpur');
  const [postalCode, setPostalCode] = useState('262701');
  const [lat, setLat] = useState(27.9462);
  const [lng, setLng] = useState(80.7787);
  const [fssaiValidUntil, setFssaiValidUntil] = useState('2028-12-31');
  const [pickupInstructions, setPickupInstructions] = useState(
    'Show QR or 6-digit pickup code at main counter (already prepaid online)',
  );
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);
  const [detectingGps, setDetectingGps] = useState(false);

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
      setNotice(
        `Store GPS pin captured (${detected.lat.toFixed(5)}, ${detected.lng.toFixed(5)}). Review address fields below before submitting.`,
      );
    } catch (e: any) {
      setError(
        e?.message ||
          'Unable to detect current location. Enter your address manually below.',
      );
    } finally {
      setDetectingGps(false);
    }
  };

  // Forgot Password state (Email OTP & Verified Phone OTP)
  const [forgotOpen, setForgotOpen] = useState(false);
  const [recChannel, setRecChannel] = useState<'EMAIL' | 'SMS'>('EMAIL');
  const [recIdentifier, setRecIdentifier] = useState('');
  const [recOtpSent, setRecOtpSent] = useState(false);
  const [recOtp, setRecOtp] = useState('');
  const [recResetToken, setRecResetToken] = useState<string | null>(null);
  const [recMaskedEmail, setRecMaskedEmail] = useState('');
  const [recNewPassword, setRecNewPassword] = useState('');
  const [recConfirmPassword, setRecConfirmPassword] = useState('');
  const [recBusy, setRecBusy] = useState(false);
  const [recError, setRecError] = useState('');
  const [recInfo, setRecInfo] = useState('');

  const openForgotModal = () => {
    setForgotOpen(true);
    setRecChannel('EMAIL');
    setRecIdentifier(email.trim());
    setRecOtpSent(false);
    setRecOtp('');
    setRecResetToken(null);
    setRecMaskedEmail('');
    setRecNewPassword('');
    setRecConfirmPassword('');
    setRecError('');
    setRecInfo('');
  };

  const handleRequestRecoveryOtp = async (e?: React.FormEvent) => {
    e?.preventDefault();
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
      setRecInfo(res.message);
    } catch (err) {
      setRecError(err instanceof ApiError ? err.message : 'Unable to send OTP');
    } finally {
      setRecBusy(false);
    }
  };

  const handleVerifyRecoveryOtp = async (e: React.FormEvent) => {
    e.preventDefault();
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
      setRecError(err instanceof ApiError ? err.message : 'Invalid or expired OTP');
    } finally {
      setRecBusy(false);
    }
  };

  const handleCompleteRecoveryReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recResetToken) return;
    if (recNewPassword.length < 8) {
      setRecError('Password must be at least 8 characters');
      return;
    }
    if (recNewPassword !== recConfirmPassword) {
      setRecError('Passwords do not match');
      return;
    }
    setRecBusy(true);
    setRecError('');
    try {
      const res = await apiFetch<{ reset: boolean; email: string }>('/auth/password/reset', {
        method: 'POST',
        auth: false,
        body: JSON.stringify({
          resetToken: recResetToken,
          newPassword: recNewPassword,
        }),
      });
      setForgotOpen(false);
      setMode('login');
      setEmail(res.email);
      setPassword('');
      setError('');
      setNotice('Password updated! You can now sign in with your new password.');
    } catch (err) {
      setRecError(err instanceof ApiError ? err.message : 'Could not reset password');
    } finally {
      setRecBusy(false);
    }
  };

  const loginWith = async (em: string, pw: string) => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<MerchantSession>('/auth/login', {
        method: 'POST',
        auth: false,
        body: JSON.stringify({ email: em, password: pw }),
      });
      if (!['MERCHANT_OWNER', 'MERCHANT_STAFF'].includes(res.user.role)) {
        setError('This account is not a merchant owner or staff account.');
        return;
      }
      setPassword('');
      onAuth(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Login failed');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'login') {
      await loginWith(email, password);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<MerchantSession>('/auth/register/merchant', {
        method: 'POST',
        auth: false,
        body: JSON.stringify({
          email,
          password,
          fullName,
          phone,
          businessName,
          businessType,
          fssaiLicenseNo,
          fssaiValidUntil,
          location: {
            name: locName,
            addressLine1,
            neighborhood,
            city,
            postalCode,
            lat: Number(lat),
            lng: Number(lng),
            pickupInstructions,
          },
        }),
      });
      setPassword('');
      onAuth(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Registration failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-stone-100 p-4">
      <div className="w-full max-w-lg rounded-3xl border border-stone-200 bg-white p-6 shadow-md">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-900 text-amber-300">
            <Store className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-extrabold text-stone-900">
              Dezzlr Merchant Portal
            </h1>
            <p className="text-xs text-stone-500">
              Manage surplus inventory, verify prepaid pickup QRs & track payouts
            </p>
          </div>
        </div>

        <div className="mt-5 flex rounded-xl bg-stone-100 p-1 text-xs font-bold">
          <button
            type="button"
            onClick={() => setMode('login')}
            className={`flex-1 rounded-lg py-2 ${
              mode === 'login' ? 'bg-white shadow-xs' : 'text-stone-500'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => setMode('register')}
            className={`flex-1 rounded-lg py-2 ${
              mode === 'register' ? 'bg-white shadow-xs' : 'text-stone-500'
            }`}
          >
            Register Business
          </button>
        </div>

        {error && (
          <div className="mt-3 rounded-xl bg-red-50 p-3 text-xs text-red-700">
            {error}
          </div>
        )}
        {notice && (
          <div className="mt-3 flex items-center gap-2 rounded-xl bg-emerald-50 p-3 text-xs font-semibold text-emerald-900">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-4 space-y-3 text-sm">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <input
              type="email"
              autoComplete={mode === 'login' ? 'username' : 'email'}
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Business Email"
              className="rounded-xl border border-stone-300 px-3 py-2"
            />
            <input
              type="password"
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password"
              className="rounded-xl border border-stone-300 px-3 py-2"
            />
          </div>

          {mode === 'register' && (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <input
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Owner Full Name"
                  className="rounded-xl border border-stone-300 px-3 py-2"
                />
                <input
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="Phone (+91...)"
                  className="rounded-xl border border-stone-300 px-3 py-2"
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <input
                  required
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  placeholder="Business Name"
                  className="rounded-xl border border-stone-300 px-3 py-2"
                />
                <select
                  value={businessType}
                  onChange={(e) => setBusinessType(e.target.value)}
                  className="rounded-xl border border-stone-300 px-3 py-2"
                >
                  {BUSINESS_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <input
                  required
                  value={fssaiLicenseNo}
                  onChange={(e) => setFssaiLicenseNo(e.target.value)}
                  placeholder="FSSAI License No (14 digits)"
                  className="w-full rounded-xl border border-stone-300 px-3 py-2"
                />
                <input
                  type="date"
                  required
                  value={fssaiValidUntil}
                  onChange={(e) => setFssaiValidUntil(e.target.value)}
                  className="w-full rounded-xl border border-stone-300 px-3 py-2"
                />
              </div>
              <div className="rounded-xl bg-stone-50 p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-bold text-stone-700">
                    First Pickup Location
                  </div>
                  <button
                    type="button"
                    disabled={detectingGps}
                    onClick={() => void handleUseCurrentLocation()}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-700 bg-white px-2.5 py-1 text-[11px] font-bold text-emerald-800 hover:bg-emerald-50 disabled:opacity-60"
                  >
                    <LocateFixed className="h-3 w-3" />
                    {detectingGps ? 'Detecting...' : 'Use Current Location'}
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <input
                    required
                    value={locName}
                    onChange={(e) => setLocName(e.target.value)}
                    placeholder="Branch Name"
                    className="rounded-lg border border-stone-300 px-2.5 py-1.5"
                  />
                  <input
                    required
                    value={neighborhood}
                    onChange={(e) => setNeighborhood(e.target.value)}
                    placeholder="Neighborhood"
                    className="rounded-lg border border-stone-300 px-2.5 py-1.5"
                  />
                  <input
                    required
                    value={addressLine1}
                    onChange={(e) => setAddressLine1(e.target.value)}
                    placeholder="Street Address"
                    className="col-span-2 rounded-lg border border-stone-300 px-2.5 py-1.5"
                  />
                  <input
                    required
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="City"
                    className="rounded-lg border border-stone-300 px-2.5 py-1.5"
                  />
                  <input
                    required
                    value={postalCode}
                    onChange={(e) => setPostalCode(e.target.value)}
                    placeholder="Postal Code"
                    className="rounded-lg border border-stone-300 px-2.5 py-1.5"
                  />
                  <input
                    type="number"
                    step="0.0001"
                    required
                    value={lat}
                    onChange={(e) => setLat(Number(e.target.value))}
                    placeholder="Latitude"
                    className="rounded-lg border border-stone-300 px-2.5 py-1.5"
                  />
                  <input
                    type="number"
                    step="0.0001"
                    required
                    value={lng}
                    onChange={(e) => setLng(Number(e.target.value))}
                    placeholder="Longitude"
                    className="rounded-lg border border-stone-300 px-2.5 py-1.5"
                  />
                  <input
                    required
                    value={pickupInstructions}
                    onChange={(e) => setPickupInstructions(e.target.value)}
                    placeholder="Pickup Instructions"
                    className="col-span-2 rounded-lg border border-stone-300 px-2.5 py-1.5"
                  />
                </div>
              </div>
            </>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-emerald-800 py-2.5 font-bold text-white hover:bg-emerald-700"
          >
            {loading
              ? 'Processing...'
              : mode === 'login'
                ? 'Sign In'
                : 'Submit Merchant Onboarding'}
          </button>
          {mode === 'login' && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={openForgotModal}
                className="text-xs font-bold text-emerald-800 hover:underline"
              >
                Forgot password?
              </button>
            </div>
          )}
        </form>

        {forgotOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="w-full max-w-md space-y-4 rounded-3xl bg-white p-6 shadow-xl">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-base font-extrabold text-stone-900">
                    Reset Merchant Password
                  </h3>
                  <p className="mt-0.5 text-xs text-stone-500">
                    Verify via business email OTP or a verified phone number.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setForgotOpen(false)}
                  className="rounded-full p-1 text-stone-500 hover:bg-stone-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {recError && (
                <div className="rounded-xl bg-red-50 p-3 text-xs text-red-700">
                  {recError}
                </div>
              )}
              {recInfo && !recResetToken && (
                <div className="rounded-xl bg-emerald-50 p-3 text-xs text-emerald-900">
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
                    value={recNewPassword}
                    onChange={(e) => setRecNewPassword(e.target.value)}
                    placeholder="New password (min 8 chars)"
                    className="w-full rounded-xl border border-stone-300 px-3 py-2"
                  />
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={recConfirmPassword}
                    onChange={(e) => setRecConfirmPassword(e.target.value)}
                    placeholder="Confirm new password"
                    className="w-full rounded-xl border border-stone-300 px-3 py-2"
                  />
                  <button
                    type="submit"
                    disabled={recBusy}
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-800 py-2.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    <KeyRound className="h-4 w-4" />
                    {recBusy ? 'Saving...' : 'Save New Password'}
                  </button>
                </form>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-1 rounded-xl bg-stone-100 p-1 text-xs font-bold">
                    <button
                      type="button"
                      onClick={() => {
                        setRecChannel('EMAIL');
                        setRecIdentifier(email.trim());
                        setRecOtpSent(false);
                        setRecOtp('');
                        setRecError('');
                        setRecInfo('');
                      }}
                      className={`flex items-center justify-center gap-1 rounded-lg py-2 ${
                        recChannel === 'EMAIL' ? 'bg-white shadow-xs' : 'text-stone-500'
                      }`}
                    >
                      <Mail className="h-3.5 w-3.5" /> Email OTP
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRecChannel('SMS');
                        setRecIdentifier('');
                        setRecOtpSent(false);
                        setRecOtp('');
                        setRecError('');
                        setRecInfo('');
                      }}
                      className={`flex items-center justify-center gap-1 rounded-lg py-2 ${
                        recChannel === 'SMS' ? 'bg-white shadow-xs' : 'text-stone-500'
                      }`}
                    >
                      <Phone className="h-3.5 w-3.5" /> Phone OTP
                    </button>
                  </div>

                  {!recOtpSent ? (
                    <form onSubmit={handleRequestRecoveryOtp} className="space-y-3 text-sm">
                      <input
                        type={recChannel === 'EMAIL' ? 'email' : 'tel'}
                        required
                        value={recIdentifier}
                        onChange={(e) => setRecIdentifier(e.target.value)}
                        placeholder={
                          recChannel === 'EMAIL'
                            ? 'Business / Staff Email'
                            : 'Verified mobile (+91...)'
                        }
                        className="w-full rounded-xl border border-stone-300 px-3 py-2"
                      />
                      <button
                        type="submit"
                        disabled={recBusy}
                        className="w-full rounded-xl bg-emerald-800 py-2.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        {recBusy ? 'Sending OTP...' : 'Send 6-Digit OTP'}
                      </button>
                    </form>
                  ) : (
                    <form onSubmit={handleVerifyRecoveryOtp} className="space-y-3 text-sm">
                      <input
                        type="text"
                        inputMode="numeric"
                        required
                        maxLength={6}
                        pattern="\d{6}"
                        value={recOtp}
                        onChange={(e) => setRecOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="Enter 6-digit OTP"
                        className="w-full rounded-xl border border-stone-300 px-3 py-2 text-center font-mono text-base font-bold tracking-widest"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={recBusy}
                          onClick={() => void handleRequestRecoveryOtp()}
                          className="rounded-xl border border-stone-300 px-3 py-2 text-xs font-bold text-stone-700"
                        >
                          Resend
                        </button>
                        <button
                          type="submit"
                          disabled={recBusy || recOtp.length !== 6}
                          className="flex-1 rounded-xl bg-emerald-800 py-2 text-xs font-bold text-white disabled:opacity-50"
                        >
                          {recBusy ? 'Verifying...' : 'Verify OTP'}
                        </button>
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
