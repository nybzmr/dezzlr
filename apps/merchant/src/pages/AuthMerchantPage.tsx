import { useState } from 'react';
import { Store } from 'lucide-react';
import { BUSINESS_TYPES } from '@dezzlr/shared';
import { ApiError, apiFetch, MerchantSession } from '../lib/api';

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
  const [loading, setLoading] = useState(false);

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

        <form onSubmit={handleSubmit} className="mt-4 space-y-3 text-sm">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Business Email"
              className="rounded-xl border border-stone-300 px-3 py-2"
            />
            <input
              type="password"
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
                <div className="text-xs font-bold text-stone-700">
                  First Pickup Location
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
        </form>

        {import.meta.env.DEV && (
          <div className="mt-4 space-y-2 border-t border-stone-100 pt-4">
            <div className="text-[11px] font-bold text-stone-500">
              Dev Quick Login
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => void loginWith('bakery@dezzlr.local', 'MerchantPass123!')}
                className="rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-900"
              >
                Verified Bakery Owner
              </button>
              <button
                type="button"
                onClick={() => void loginWith('staff@dezzlr.local', 'MerchantPass123!')}
                className="rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-xs font-bold text-stone-800"
              >
                Counter Staff (Sadar Bazar)
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
