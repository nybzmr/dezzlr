import { useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  LocateFixed,
  MapPin,
  Save,
} from 'lucide-react';
import { LAKHIMPUR_LOCALITIES } from '@dezzlr/shared';
import { Link, useNavigate } from 'react-router-dom';
import { useAuthCart } from '../context/AuthCartContext';
import { ApiError } from '../lib/api';

function estimateDistanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * 111.32;
  const dLng = (lng2 - lng1) * 111.32 * Math.cos(lat1 * rad);
  return Math.sqrt(dLat * dLat + dLng * dLng);
}

export function AccountLocationPage() {
  const navigate = useNavigate();
  const { session, coords, setCoords, updateProfile } = useAuthCart();

  // Pending GPS detection awaiting explicit customer confirmation (never overwrites automatically)
  const [detectedGps, setDetectedGps] = useState<{
    lat: number;
    lng: number;
    suggestedAddress: string;
    suggestedCity: string;
  } | null>(null);
  const [detectingGps, setDetectingGps] = useState(false);

  // Manual address entry (freeform — not restricted to hardcoded dropdowns)
  const [manualAddress, setManualAddress] = useState(
    coords.address ?? (coords.id === 'gps' ? '' : coords.labelEn),
  );
  const [manualCity, setManualCity] = useState(coords.city || 'Lakhimpur');
  const [manualLat, setManualLat] = useState(coords.lat);
  const [manualLng, setManualLng] = useState(coords.lng);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const handleRequestGps = () => {
    setError('');
    setNotice('');
    if (!navigator.geolocation) {
      setError('Location detection is unavailable in this browser. Enter your address manually below.');
      return;
    }
    setDetectingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(5));
        const lng = Number(pos.coords.longitude.toFixed(5));

        const nearest = [...LAKHIMPUR_LOCALITIES].sort(
          (a, b) =>
            estimateDistanceKm(lat, lng, a.lat, a.lng) -
            estimateDistanceKm(lat, lng, b.lat, b.lng),
        )[0];
        const nearDistKm = nearest
          ? estimateDistanceKm(lat, lng, nearest.lat, nearest.lng)
          : Infinity;

        setDetectedGps({
          lat,
          lng,
          suggestedAddress:
            nearest && nearDistKm <= 15
              ? `${nearest.labelEn} (GPS detected)`
              : `GPS Pin (${lat.toFixed(4)}, ${lng.toFixed(4)})`,
          suggestedCity:
            nearest && nearDistKm <= 15 ? nearest.city : manualCity || 'Lakhimpur',
        });
        setDetectingGps(false);
      },
      () => {
        setDetectingGps(false);
        setError(
          'Location permission was declined or unavailable. Your existing saved address is unchanged—you can enter your address manually below.',
        );
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  const persistLocationSelection = async (next: {
    label: string;
    city: string;
    lat: number;
    lng: number;
    localityId?: string | null;
    labelHi?: string;
  }) => {
    setSaving(true);
    setError('');
    setNotice('');
    try {
      setCoords({
        id: next.localityId ?? 'custom',
        labelEn: next.label,
        labelHi: next.labelHi ?? next.label,
        city: next.city,
        lat: next.lat,
        lng: next.lng,
        address: next.label,
      });

      if (session) {
        await updateProfile({
          preferredCity: next.city,
          preferredLocalityId: next.localityId ?? null,
          preferredAddress: next.label,
          preferredLat: next.lat,
          preferredLng: next.lng,
        });
      }

      setDetectedGps(null);
      setNotice(`Location updated to ${next.label}, ${next.city}.`);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Unable to save selected location.',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmGps = async () => {
    if (!detectedGps) return;
    const addr = detectedGps.suggestedAddress.trim();
    if (addr.length < 3) {
      setError('Enter a clear locality or street label before confirming.');
      return;
    }
    await persistLocationSelection({
      label: addr,
      city: detectedGps.suggestedCity.trim() || 'Lakhimpur',
      lat: detectedGps.lat,
      lng: detectedGps.lng,
      localityId: null,
    });
  };

  const handleSaveManualAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    const addr = manualAddress.trim();
    const city = manualCity.trim();
    if (addr.length < 3 || city.length < 2) {
      setError('Enter both your street address or locality and city.');
      return;
    }

    // If manual address matches a known area name, refine coordinates automatically;
    // otherwise keep selected or default area coordinates cleanly so nearby stores still sort accurately.
    const matchedPreset = LAKHIMPUR_LOCALITIES.find(
      (l) =>
        addr.toLowerCase().includes(l.labelEn.toLowerCase()) &&
        city.toLowerCase() === l.city.toLowerCase(),
    );

    await persistLocationSelection({
      label: addr,
      city,
      lat: matchedPreset?.lat ?? manualLat,
      lng: matchedPreset?.lng ?? manualLng,
      localityId: matchedPreset?.id ?? null,
      labelHi: matchedPreset?.labelHi ?? addr,
    });
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 pt-4 md:px-0 md:pt-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0B5D3B] hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Stores
          </Link>
          <h1 className="mt-2 text-2xl font-extrabold tracking-tight text-[#18221D]">
            Your Location
          </h1>
          <p className="text-xs text-stone-600">
            Used to discover nearby bakeries and shops and calculate pickup distance.
          </p>
        </div>

        <button
          type="button"
          onClick={() => navigate('/')}
          className="rounded-full bg-[#0B5D3B] px-4 py-2 text-xs font-bold text-white"
        >
          Browse Stores Here
        </button>
      </div>

      {/* Currently Saved Location */}
      <div className="flex items-start gap-3 rounded-3xl border border-[#D8E7DC] bg-[#EBF5EE] p-4">
        <MapPin className="mt-0.5 h-5 w-5 shrink-0 text-[#0B5D3B]" />
        <div className="text-xs">
          <div className="font-extrabold uppercase tracking-wide text-[#0B5D3B]">
            Currently Active Location
          </div>
          <div className="mt-0.5 text-sm font-extrabold text-[#18221D]">
            {coords.address || coords.labelEn}, {coords.city}
          </div>
          <div className="mt-0.5 text-[11px] text-[#355644]">
            Coordinates: {coords.lat.toFixed(4)}, {coords.lng.toFixed(4)}
          </div>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-900">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-bold text-[#0B5D3B]">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Option 1: Optional GPS Detection with Confirmation Step */}
      <section className="space-y-4 rounded-3xl border border-[#E6DFD1] bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-extrabold text-[#18221D]">
              Use Current Location
            </h2>
            <p className="text-xs text-stone-500">
              Detect your device position and confirm before updating your saved address.
            </p>
          </div>
          <button
            type="button"
            disabled={detectingGps}
            onClick={handleRequestGps}
            className="inline-flex items-center gap-2 rounded-2xl bg-[#0B5D3B] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#08452B] disabled:opacity-50"
          >
            <LocateFixed className="h-4 w-4" />
            {detectingGps ? 'Detecting GPS...' : 'Detect My Location'}
          </button>
        </div>

        {detectedGps && (
          <div className="space-y-3 rounded-2xl border border-emerald-300 bg-emerald-50/60 p-4 text-xs">
            <div className="font-extrabold text-[#0B5D3B]">
              Detected position ({detectedGps.lat.toFixed(4)}, {detectedGps.lng.toFixed(4)}) — Confirm to apply
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="font-bold text-[#18221D]">
                Street / Locality Label
                <input
                  value={detectedGps.suggestedAddress}
                  onChange={(e) =>
                    setDetectedGps({ ...detectedGps, suggestedAddress: e.target.value })
                  }
                  className="mt-1 w-full rounded-xl border border-[#DDD4C4] bg-white px-3 py-2 text-xs font-medium"
                />
              </label>
              <label className="font-bold text-[#18221D]">
                City
                <input
                  value={detectedGps.suggestedCity}
                  onChange={(e) =>
                    setDetectedGps({ ...detectedGps, suggestedCity: e.target.value })
                  }
                  className="mt-1 w-full rounded-xl border border-[#DDD4C4] bg-white px-3 py-2 text-xs font-medium"
                />
              </label>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleConfirmGps()}
                className="rounded-xl bg-[#0B5D3B] px-4 py-2 font-bold text-white"
              >
                {saving ? 'Saving...' : 'Confirm Detected Location'}
              </button>
              <button
                type="button"
                onClick={() => setDetectedGps(null)}
                className="rounded-xl border border-[#DDD4C4] bg-white px-4 py-2 font-bold text-stone-700"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Option 2: Manual Address Entry */}
      <form
        onSubmit={handleSaveManualAddress}
        className="space-y-4 rounded-3xl border border-[#E6DFD1] bg-white p-5 sm:p-6"
      >
        <div>
          <h2 className="text-base font-extrabold text-[#18221D]">
            Enter Address or Locality Manually
          </h2>
          <p className="text-xs text-stone-500">
            Type your street, landmark, neighborhood, or full address directly.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="block text-xs font-bold text-[#18221D] sm:col-span-2">
            Address or Neighborhood
            <input
              type="text"
              required
              minLength={3}
              maxLength={240}
              value={manualAddress}
              onChange={(e) => setManualAddress(e.target.value)}
              placeholder="e.g. House 42, Hospital Road, Near Sadar Chowk"
              className="mt-1.5 w-full rounded-xl border border-[#DDD4C4] bg-[#FBF9F4] px-3.5 py-2.5 text-sm font-medium"
            />
          </label>

          <label className="block text-xs font-bold text-[#18221D]">
            City / Town
            <input
              type="text"
              required
              minLength={2}
              maxLength={80}
              value={manualCity}
              onChange={(e) => setManualCity(e.target.value)}
              placeholder="e.g. Lakhimpur"
              className="mt-1.5 w-full rounded-xl border border-[#DDD4C4] bg-[#FBF9F4] px-3.5 py-2.5 text-sm font-medium"
            />
          </label>
        </div>

        {LAKHIMPUR_LOCALITIES.length > 0 && (
          <div>
            <div className="text-[11px] font-bold text-stone-500">
              Quick Area Suggestions (optional):
            </div>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {LAKHIMPUR_LOCALITIES.map((loc) => (
                <button
                  key={loc.id}
                  type="button"
                  onClick={() => {
                    setManualAddress(loc.labelEn);
                    setManualCity(loc.city);
                    setManualLat(loc.lat);
                    setManualLng(loc.lng);
                  }}
                  className="rounded-full border border-[#DDD4C4] bg-[#FAF7F2] px-3 py-1 text-[11px] font-semibold text-[#18221D] hover:border-[#0B5D3B]"
                >
                  {loc.labelEn}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="flex justify-end border-t border-[#EFEAE0] pt-4">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-2xl bg-[#0B5D3B] px-5 py-2.5 text-xs font-extrabold text-white hover:bg-[#08452B] disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            {saving ? 'Saving...' : 'Save Location'}
          </button>
        </div>
      </form>
    </div>
  );
}
