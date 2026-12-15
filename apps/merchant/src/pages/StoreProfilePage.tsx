import { useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { buildGoogleMapsDirectionsUrl } from '@dezzlr/shared';
import {
  CheckCircle2,
  LocateFixed,
  MapPin,
  Plus,
  Save,
  Store,
  Upload,
  XCircle,
} from 'lucide-react';
import {
  formatIstDateTime,
  formatListingCategoryLabel,
  formatProfileRequestStatusLabel,
  formatVerificationStatusLabel,
} from '@dezzlr/shared';
import {
  ApiError,
  apiFetch,
  MerchantLocationItem,
  MerchantProfileRequestItem,
  uploadMerchantMedia,
} from '../lib/api';
import { detectStoreGpsAddress } from '../lib/location';

interface MerchantProfilePayload {
  merchant: {
    id: string;
    businessName: string;
    businessType: string;
    publicDescription?: string | null;
    logoUrl?: string | null;
    coverImageUrl?: string | null;
    openingHoursText?: string | null;
    publicContactPhone?: string | null;
    contactPhone: string | null;
    verificationStatus: string;
    fssaiStatus: string;
  };
  locations: MerchantLocationItem[];
  profileRequests?: MerchantProfileRequestItem[];
}

export function StoreProfilePage({
  profile,
  onReload,
}: {
  profile: MerchantProfilePayload;
  onReload: () => Promise<void>;
}) {
  const m = profile.merchant;
  const isVerified = m.verificationStatus === 'VERIFIED';

  // Storefront profile request state
  const [businessName, setBusinessName] = useState(m.businessName);
  const [publicDescription, setPublicDescription] = useState(
    m.publicDescription ?? '',
  );
  const [openingHoursText, setOpeningHoursText] = useState(
    m.openingHoursText ?? 'Daily 8:00 am – 10:00 pm IST',
  );
  const [publicContactPhone, setPublicContactPhone] = useState(
    m.publicContactPhone ?? m.contactPhone ?? '',
  );
  const [logoUrl, setLogoUrl] = useState(m.logoUrl ?? '');
  const [coverImageUrl, setCoverImageUrl] = useState(
    m.coverImageUrl ?? '/assets/food-bakery.svg',
  );

  const [uploadingAsset, setUploadingAsset] = useState<'LOGO' | 'COVER' | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);

  // Selected location editor state
  const [editingLocId, setEditingLocId] = useState<string | null>(
    profile.locations[0]?.id ?? null,
  );
  const editingLoc =
    profile.locations.find((l) => l.id === editingLocId) ?? profile.locations[0] ?? null;

  const [locName, setLocName] = useState(editingLoc?.name ?? '');
  const [locAddress, setLocAddress] = useState(editingLoc?.addressLine1 ?? '');
  const [locNeighborhood, setLocNeighborhood] = useState(editingLoc?.neighborhood ?? '');
  const [locCity, setLocCity] = useState(editingLoc?.city ?? '');
  const [locPostal, setLocPostal] = useState(editingLoc?.postalCode ?? '');
  const [locLat, setLocLat] = useState<number>(editingLoc?.lat ?? 27.9462);
  const [locLng, setLocLng] = useState<number>(editingLoc?.lng ?? 80.7787);
  const [locPhone, setLocPhone] = useState(editingLoc?.phone ?? '');
  const [locInstructions, setLocInstructions] = useState(
    editingLoc?.pickupInstructions ?? '',
  );
  const [locActive, setLocActive] = useState(editingLoc?.isActive ?? true);
  const [detectingLocGps, setDetectingLocGps] = useState(false);
  const [savingLoc, setSavingLoc] = useState(false);

  // Add new branch counter modal/card toggle
  const [showAddBranch, setShowAddBranch] = useState(false);
  const [newBranchName, setNewBranchName] = useState('');
  const [newBranchAddress, setNewBranchAddress] = useState('');
  const [newBranchNeighborhood, setNewBranchNeighborhood] = useState('');
  const [newBranchCity, setNewBranchCity] = useState(editingLoc?.city ?? 'Lakhimpur');
  const [newBranchPostal, setNewBranchPostal] = useState(editingLoc?.postalCode ?? '');
  const [newBranchLat, setNewBranchLat] = useState(editingLoc?.lat ?? 27.9462);
  const [newBranchLng, setNewBranchLng] = useState(editingLoc?.lng ?? 80.7794);
  const [newBranchPhone, setNewBranchPhone] = useState('');
  const [newBranchInstructions, setNewBranchInstructions] = useState(
    'Present your Dezzlr QR pickup code at the billing counter.',
  );
  const [detectingNewBranchGps, setDetectingNewBranchGps] = useState(false);
  const [addingBranch, setAddingBranch] = useState(false);

  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const selectLocationToEdit = (loc: MerchantLocationItem) => {
    setEditingLocId(loc.id);
    setLocName(loc.name);
    setLocAddress(loc.addressLine1);
    setLocNeighborhood(loc.neighborhood);
    setLocCity(loc.city);
    setLocPostal(loc.postalCode);
    setLocLat(loc.lat);
    setLocLng(loc.lng);
    setLocPhone(loc.phone ?? '');
    setLocInstructions(loc.pickupInstructions);
    setLocActive(loc.isActive);
  };

  const detectCurrentStoreLocation = async (mode: 'EDIT' | 'NEW') => {
    setErr('');
    setMsg('');
    if (mode === 'EDIT') setDetectingLocGps(true);
    else setDetectingNewBranchGps(true);

    try {
      const detected = await detectStoreGpsAddress();
      if (mode === 'EDIT') {
        setLocLat(detected.lat);
        setLocLng(detected.lng);
        if (detected.addressLine1) setLocAddress(detected.addressLine1);
        if (detected.neighborhood) setLocNeighborhood(detected.neighborhood);
        if (detected.city) setLocCity(detected.city);
        if (detected.postalCode) setLocPostal(detected.postalCode);
        setMsg(
          `Current GPS location captured (${detected.lat.toFixed(5)}, ${detected.lng.toFixed(5)}). Review address fields and click Save Branch Details.`,
        );
      } else {
        setNewBranchLat(detected.lat);
        setNewBranchLng(detected.lng);
        if (detected.addressLine1) setNewBranchAddress(detected.addressLine1);
        if (detected.neighborhood) setNewBranchNeighborhood(detected.neighborhood);
        if (detected.city) setNewBranchCity(detected.city);
        if (detected.postalCode) setNewBranchPostal(detected.postalCode);
        setMsg(
          `Current GPS location captured (${detected.lat.toFixed(5)}, ${detected.lng.toFixed(5)}) for your new branch.`,
        );
      }
    } catch (e: any) {
      setErr(
        e?.message ||
          'Unable to detect current location. Please allow location permission or enter the address manually.',
      );
    } finally {
      if (mode === 'EDIT') setDetectingLocGps(false);
      else setDetectingNewBranchGps(false);
    }
  };

  const handleUploadStoreAsset = async (
    e: React.ChangeEvent<HTMLInputElement>,
    kind: 'LOGO' | 'COVER',
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingAsset(kind);
    setErr('');
    try {
      const asset = await uploadMerchantMedia(
        file,
        kind === 'LOGO' ? 'STORE_LOGO' : 'STORE_COVER',
      );
      if (kind === 'LOGO') setLogoUrl(asset.url);
      else setCoverImageUrl(asset.url);
      setMsg(
        kind === 'LOGO'
          ? 'Store logo ready. Submit profile changes below to publish or queue review.'
          : 'Cover photograph ready. Submit profile changes below to publish or queue review.',
      );
    } catch (error: any) {
      setErr(error?.message || 'Unable to upload storefront image.');
    } finally {
      setUploadingAsset(null);
    }
  };

  const submitProfileChanges = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setErr('');
    setMsg('');
    try {
      const res = await apiFetch<{ status: string; requiresApproval: boolean }>(
        '/merchant/profile-requests',
        {
          method: 'POST',
          body: JSON.stringify({
            businessName: businessName.trim(),
            publicDescription: publicDescription.trim() || undefined,
            logoUrl: logoUrl.trim() || null,
            coverImageUrl: coverImageUrl.trim() || null,
            openingHoursText: openingHoursText.trim() || null,
            publicContactPhone: publicContactPhone.trim() || null,
          }),
        },
      );
      setMsg(
        res.requiresApproval
          ? 'Profile update request submitted for admin review. Your currently approved storefront remains live until approved.'
          : 'Storefront profile updated.',
      );
      await onReload();
    } catch (error) {
      setErr(
        error instanceof ApiError
          ? error.message
          : 'Could not save store profile request.',
      );
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSaveLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLoc) return;
    setSavingLoc(true);
    setErr('');
    setMsg('');
    try {
      await apiFetch(`/merchant/locations/${editingLoc.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: locName.trim(),
          addressLine1: locAddress.trim(),
          neighborhood: locNeighborhood.trim(),
          city: locCity.trim(),
          postalCode: locPostal.trim(),
          lat: Number(locLat),
          lng: Number(locLng),
          phone: locPhone.trim() || null,
          pickupInstructions: locInstructions.trim(),
          isActive: locActive,
        }),
      });
      setMsg(`Saved address and GPS pin for "${locName.trim()}".`);
      await onReload();
    } catch (error) {
      setErr(
        error instanceof ApiError ? error.message : 'Unable to save store location.',
      );
    } finally {
      setSavingLoc(false);
    }
  };

  const handleAddBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddingBranch(true);
    setErr('');
    setMsg('');
    try {
      await apiFetch('/merchant/locations', {
        method: 'POST',
        body: JSON.stringify({
          name: newBranchName.trim(),
          addressLine1: newBranchAddress.trim(),
          neighborhood: newBranchNeighborhood.trim(),
          city: newBranchCity.trim(),
          postalCode: newBranchPostal.trim(),
          lat: Number(newBranchLat),
          lng: Number(newBranchLng),
          phone: newBranchPhone.trim() || undefined,
          pickupInstructions: newBranchInstructions.trim(),
        }),
      });
      setShowAddBranch(false);
      setNewBranchName('');
      setNewBranchAddress('');
      setNewBranchNeighborhood('');
      setMsg('New store location added.');
      await onReload();
    } catch (error) {
      setErr(error instanceof ApiError ? error.message : 'Failed to add branch.');
    } finally {
      setAddingBranch(false);
    }
  };

  const pendingReq = profile.profileRequests?.find((pr) => pr.status === 'PENDING');

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-extrabold tracking-tight text-[#18221D]">
          Store Profile & Locations
        </h1>
        <p className="text-xs text-stone-600">
          Customize how customers see your shop and manage branch addresses and GPS locations for directions.
        </p>
      </div>

      {msg && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-950">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-[#0B5D3B]" />
          <span>{msg}</span>
        </div>
      )}
      {err && (
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-800">
          <XCircle className="h-4 w-4 shrink-0" />
          <span>{err}</span>
        </div>
      )}

      {/* Storefront Profile Editor + Live Card Preview */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <form
          onSubmit={submitProfileChanges}
          className="space-y-4 rounded-2xl border border-[#E4DDD0] bg-white p-5 lg:col-span-8"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-extrabold text-[#18221D]">
                Public Storefront Details
              </h2>
              <p className="text-xs text-stone-500">
                {isVerified
                  ? 'Verified stores submit public name and photo updates for brief admin review while keeping your approved page live.'
                  : 'Changes update your draft storefront directly before verification.'}
              </p>
            </div>
            <span className="rounded-full bg-[#FAF7F2] px-3 py-1 text-[11px] font-bold text-[#0B5D3B]">
              {formatVerificationStatusLabel(m.verificationStatus)}
            </span>
          </div>

          {pendingReq && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
              <strong>Pending approval:</strong> Requested name/photo update from{' '}
              {formatIstDateTime(pendingReq.createdAt)} is awaiting review. Submitting a new edit replaces that pending request.
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block text-xs font-bold text-[#18221D]">
              Public Store Name
              <input
                required
                minLength={2}
                maxLength={160}
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 text-xs font-semibold"
              />
            </label>
            <label className="block text-xs font-bold text-[#18221D]">
              Opening & Pickup Hours
              <input
                maxLength={200}
                value={openingHoursText}
                onChange={(e) => setOpeningHoursText(e.target.value)}
                placeholder="e.g. Daily 8:00 am – 10:00 pm IST"
                className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 text-xs font-medium"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block text-xs font-bold text-[#18221D]">
              Public Store Contact Phone
              <input
                maxLength={20}
                value={publicContactPhone}
                onChange={(e) => setPublicContactPhone(e.target.value)}
                placeholder="+919800000000"
                className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 text-xs font-medium"
              />
            </label>
            <div className="text-xs font-bold text-[#18221D]">
              Store Category
              <div className="mt-1 rounded-xl border border-[#E4DDD0] bg-[#FAF7F2] px-3 py-2 text-xs font-semibold text-stone-600">
                {formatListingCategoryLabel(m.businessType)}
              </div>
            </div>
          </div>

          <label className="block text-xs font-bold text-[#18221D]">
            Store Description
            <textarea
              rows={3}
              minLength={10}
              maxLength={1000}
              value={publicDescription}
              onChange={(e) => setPublicDescription(e.target.value)}
              placeholder="Tell customers about your bakery, kitchen standards, and evening surplus offerings..."
              className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 text-xs font-medium"
            />
          </label>

          {/* Logo & Cover Uploads */}
          <div className="grid grid-cols-1 gap-4 rounded-2xl border border-[#E4DDD0] bg-[#FAF7F2] p-4 sm:grid-cols-2">
            <div className="space-y-2">
              <div className="text-xs font-bold text-[#18221D]">Store Logo</div>
              <div className="flex items-center gap-3">
                <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#D8D0C2] bg-white">
                  {logoUrl ? (
                    <img src={logoUrl} alt="Store logo" className="h-full w-full object-cover" />
                  ) : (
                    <Store className="h-6 w-6 text-stone-400" />
                  )}
                </div>
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#D8D0C2] bg-white px-3 py-2 text-xs font-bold text-[#18221D] hover:bg-stone-50">
                  <Upload className="h-3.5 w-3.5" />
                  {uploadingAsset === 'LOGO' ? 'Uploading...' : 'Upload Logo'}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    disabled={uploadingAsset !== null}
                    onChange={(e) => void handleUploadStoreAsset(e, 'LOGO')}
                    className="sr-only"
                  />
                </label>
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-bold text-[#18221D]">Cover Photograph</div>
              <div className="flex items-center gap-3">
                <div className="h-14 w-24 shrink-0 overflow-hidden rounded-xl border border-[#D8D0C2] bg-white">
                  <img
                    src={coverImageUrl || '/assets/food-bakery.svg'}
                    alt="Store cover"
                    className="h-full w-full object-cover"
                  />
                </div>
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#D8D0C2] bg-white px-3 py-2 text-xs font-bold text-[#18221D] hover:bg-stone-50">
                  <Upload className="h-3.5 w-3.5" />
                  {uploadingAsset === 'COVER' ? 'Uploading...' : 'Upload Cover'}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    disabled={uploadingAsset !== null}
                    onChange={(e) => void handleUploadStoreAsset(e, 'COVER')}
                    className="sr-only"
                  />
                </label>
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingProfile}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B5D3B] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#08452B] disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              {savingProfile
                ? 'Submitting...'
                : isVerified
                  ? 'Submit Profile Update for Review'
                  : 'Save Storefront Profile'}
            </button>
          </div>
        </form>

        {/* Live Storefront Preview & Request History */}
        <div className="space-y-4 lg:col-span-4">
          <div className="rounded-2xl border border-[#E4DDD0] bg-white p-4">
            <div className="text-[11px] font-bold uppercase tracking-wider text-stone-400">
              Customer Store Card Preview
            </div>
            <div className="mt-3 overflow-hidden rounded-2xl border border-[#E4DDD0] bg-[#FAF7F2]">
              <div className="relative h-32 bg-stone-100">
                <img
                  src={coverImageUrl || '/assets/food-bakery.svg'}
                  alt={businessName}
                  className="h-full w-full object-cover"
                />
                {logoUrl && (
                  <img
                    src={logoUrl}
                    alt={businessName}
                    className="absolute bottom-2.5 left-3 h-12 w-12 rounded-xl border-2 border-white bg-white object-cover shadow-sm"
                  />
                )}
              </div>
              <div className="space-y-1.5 p-3.5">
                <div className="text-[11px] font-bold uppercase tracking-wide text-[#0B5D3B]">
                  {formatListingCategoryLabel(m.businessType)}
                </div>
                <div className="text-sm font-extrabold text-[#18221D]">
                  {businessName || 'Your Store Name'}
                </div>
                <p className="line-clamp-2 text-xs text-stone-600">
                  {publicDescription || 'Your public store description appears here.'}
                </p>
                {openingHoursText && (
                  <div className="pt-1 text-[11px] font-semibold text-stone-500">
                    {openingHoursText}
                  </div>
                )}
              </div>
            </div>
          </div>

          {profile.profileRequests && profile.profileRequests.length > 0 && (
            <div className="rounded-2xl border border-[#E4DDD0] bg-white p-4">
              <h3 className="text-xs font-extrabold uppercase tracking-wide text-stone-500">
                Recent Profile Change Requests
              </h3>
              <div className="mt-2.5 space-y-2">
                {profile.profileRequests.slice(0, 5).map((pr) => (
                  <div
                    key={pr.id}
                    className="rounded-xl border border-[#E4DDD0] bg-[#FAF7F2] p-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-[#18221D]">
                        {pr.businessName ?? 'Profile update'}
                      </span>
                      <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-[#0B5D3B]">
                        {formatProfileRequestStatusLabel(pr.status)}
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] text-stone-500">
                      Submitted {formatIstDateTime(pr.createdAt)}
                    </div>
                    {pr.reviewNotes && (
                      <div className="mt-1 text-[11px] text-stone-700">{pr.reviewNotes}</div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Multi-Location Counter & 1-Hour Slot Management */}
      <div className="rounded-2xl border border-[#E4DDD0] bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-extrabold text-[#18221D]">
              Store Locations & Branches
            </h2>
            <p className="text-xs text-stone-500">
              Each branch keeps its own address, GPS coordinates for customer directions, and inventory.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowAddBranch((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B5D3B] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#08452B]"
          >
            <Plus className="h-3.5 w-3.5" />
            {showAddBranch ? 'Close New Branch Form' : 'Add Store Branch'}
          </button>
        </div>

        {showAddBranch && (
          <form
            onSubmit={handleAddBranch}
            className="mt-4 space-y-3 rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-extrabold text-[#18221D]">New Counter / Branch</div>
              <button
                type="button"
                disabled={detectingNewBranchGps}
                onClick={() => detectCurrentStoreLocation('NEW')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#0B5D3B] bg-white px-3 py-1.5 text-[11px] font-bold text-[#0B5D3B] hover:bg-[#E3F2EA] disabled:opacity-60"
              >
                <LocateFixed className="h-3.5 w-3.5" />
                {detectingNewBranchGps ? 'Detecting location...' : 'Use Current Location (GPS)'}
              </button>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <input
                required
                minLength={2}
                value={newBranchName}
                onChange={(e) => setNewBranchName(e.target.value)}
                placeholder="Branch / Counter Name"
                className="rounded-xl border border-[#D8D0C2] bg-white px-3 py-2"
              />
              <input
                required
                minLength={4}
                value={newBranchAddress}
                onChange={(e) => setNewBranchAddress(e.target.value)}
                placeholder="Street Address"
                className="rounded-xl border border-[#D8D0C2] bg-white px-3 py-2 sm:col-span-2"
              />
              <input
                required
                value={newBranchNeighborhood}
                onChange={(e) => setNewBranchNeighborhood(e.target.value)}
                placeholder="Locality / Area"
                className="rounded-xl border border-[#D8D0C2] bg-white px-3 py-2"
              />
              <input
                required
                value={newBranchCity}
                onChange={(e) => setNewBranchCity(e.target.value)}
                placeholder="City"
                className="rounded-xl border border-[#D8D0C2] bg-white px-3 py-2"
              />
              <input
                required
                value={newBranchPostal}
                onChange={(e) => setNewBranchPostal(e.target.value)}
                placeholder="PIN Code"
                className="rounded-xl border border-[#D8D0C2] bg-white px-3 py-2"
              />
              <input
                type="number"
                step="0.0001"
                required
                value={newBranchLat}
                onChange={(e) => setNewBranchLat(Number(e.target.value))}
                placeholder="Latitude"
                className="rounded-xl border border-[#D8D0C2] bg-white px-3 py-2"
              />
              <input
                type="number"
                step="0.0001"
                required
                value={newBranchLng}
                onChange={(e) => setNewBranchLng(Number(e.target.value))}
                placeholder="Longitude"
                className="rounded-xl border border-[#D8D0C2] bg-white px-3 py-2"
              />
              <input
                value={newBranchPhone}
                onChange={(e) => setNewBranchPhone(e.target.value)}
                placeholder="Counter Phone (optional)"
                className="rounded-xl border border-[#D8D0C2] bg-white px-3 py-2"
              />
            </div>
            <input
              required
              minLength={5}
              value={newBranchInstructions}
              onChange={(e) => setNewBranchInstructions(e.target.value)}
              placeholder="Customer counter pickup instructions"
              className="w-full rounded-xl border border-[#D8D0C2] bg-white px-3 py-2"
            />
            <button
              type="submit"
              disabled={addingBranch}
              className="rounded-xl bg-[#0B5D3B] px-4 py-2 font-bold text-white hover:bg-[#08452B]"
            >
              {addingBranch ? 'Adding...' : 'Save New Branch'}
            </button>
          </form>
        )}

        <div className="mt-4 grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Branch Switcher */}
          <div className="space-y-2 lg:col-span-4">
            {profile.locations.map((loc) => (
              <button
                key={loc.id}
                type="button"
                onClick={() => selectLocationToEdit(loc)}
                className={`w-full rounded-xl border p-3.5 text-left text-xs transition ${
                  editingLoc?.id === loc.id
                    ? 'border-[#0B5D3B] bg-emerald-50/70'
                    : 'border-[#E4DDD0] bg-[#FAF7F2] hover:bg-stone-100'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-extrabold text-[#18221D]">
                    <MapPin className="h-3.5 w-3.5 text-[#0B5D3B]" />
                    {loc.name}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      loc.isActive
                        ? 'bg-emerald-100 text-[#0B5D3B]'
                        : 'bg-stone-200 text-stone-600'
                    }`}
                  >
                    {loc.isActive ? 'Active' : 'Inactive'}
                  </span>
                </div>
                <div className="mt-1 text-[11px] text-stone-600">
                  {loc.addressLine1}, {loc.neighborhood}, {loc.city}
                </div>
                <div className="mt-1 text-[10px] font-medium text-stone-500">
                  Pin: {loc.lat.toFixed(4)}, {loc.lng.toFixed(4)}
                </div>
              </button>
            ))}
          </div>

          {/* Branch Address & 1-Hour Slot Config */}
          {editingLoc && (
            <form
              onSubmit={handleSaveLocation}
              className="space-y-4 rounded-2xl border border-[#E4DDD0] bg-[#FAF7F2] p-4 text-xs lg:col-span-8"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-extrabold text-[#18221D]">
                  Edit Branch: {editingLoc.name}
                </div>
                <label className="inline-flex cursor-pointer items-center gap-2 font-bold text-[#18221D]">
                  <input
                    type="checkbox"
                    checked={locActive}
                    onChange={(e) => setLocActive(e.target.checked)}
                    className="h-4 w-4 accent-[#0B5D3B]"
                  />
                  Accepting listings & orders
                </label>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="font-bold text-[#18221D]">
                  Branch Name
                  <input
                    required
                    value={locName}
                    onChange={(e) => setLocName(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-white px-3 py-2"
                  />
                </label>
                <label className="font-bold text-[#18221D]">
                  Counter Phone
                  <input
                    value={locPhone}
                    onChange={(e) => setLocPhone(e.target.value)}
                    placeholder="+91..."
                    className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-white px-3 py-2"
                  />
                </label>
                <div className="sm:col-span-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label htmlFor="edit-branch-address" className="font-bold text-[#18221D]">
                      Address
                    </label>
                    <button
                      type="button"
                      disabled={detectingLocGps}
                      onClick={() => detectCurrentStoreLocation('EDIT')}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#0B5D3B]/40 bg-[#EFF7F1] px-2.5 py-1 text-[11px] font-bold text-[#0B5D3B] hover:bg-[#E3F2EA] disabled:opacity-60"
                    >
                      <LocateFixed className="h-3 w-3" />
                      {detectingLocGps ? 'Detecting location...' : 'Use Current Location'}
                    </button>
                  </div>
                  <input
                    id="edit-branch-address"
                    required
                    value={locAddress}
                    onChange={(e) => setLocAddress(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-white px-3 py-2"
                  />
                </div>
                <label className="font-bold text-[#18221D]">
                  Locality / Area
                  <input
                    required
                    value={locNeighborhood}
                    onChange={(e) => setLocNeighborhood(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-white px-3 py-2"
                  />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="font-bold text-[#18221D]">
                    City
                    <input
                      required
                      value={locCity}
                      onChange={(e) => setLocCity(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-white px-3 py-2"
                    />
                  </label>
                  <label className="font-bold text-[#18221D]">
                    PIN Code
                    <input
                      required
                      value={locPostal}
                      onChange={(e) => setLocPostal(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-white px-3 py-2"
                    />
                  </label>
                </div>
              </div>

              <label className="block font-bold text-[#18221D]">
                Customer Pickup Instructions
                <input
                  required
                  value={locInstructions}
                  onChange={(e) => setLocInstructions(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-white px-3 py-2"
                />
              </label>

              {/* Current GPS Coordinates & Storefront Directions Pin */}
              <div className="space-y-2.5 rounded-xl border border-[#D8D0C2] bg-white p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-extrabold text-[#18221D]">
                      Store Map Location & Directions Pin
                    </div>
                    <p className="text-[11px] text-stone-500">
                      Record your current GPS location while at the store so customers open exact turn-by-turn directions in one click.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {(locLat !== 0 || locLng !== 0 || locAddress.trim() || locCity.trim()) && (
                      <a
                        href={
                          buildGoogleMapsDirectionsUrl({
                            lat: locLat,
                            lng: locLng,
                            addressQuery: [locName, locAddress, locNeighborhood, locCity]
                              .filter(Boolean)
                              .join(', '),
                          }) ?? '#'
                        }
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-1.5 text-[11px] font-bold text-[#18221D] hover:bg-[#EFE9DC]"
                      >
                        Preview in Maps <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                    <button
                      type="button"
                      disabled={detectingLocGps}
                      onClick={() => detectCurrentStoreLocation('EDIT')}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#0B5D3B] bg-[#EFF7F1] px-3 py-1.5 text-[11px] font-bold text-[#0B5D3B] hover:bg-[#E3F2EA] disabled:opacity-60"
                    >
                      <LocateFixed className="h-3.5 w-3.5" />
                      {detectingLocGps ? 'Detecting location...' : 'Use Current Location'}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <label className="font-bold text-[#18221D]">
                    Latitude
                    <input
                      type="number"
                      step="0.00001"
                      required
                      value={locLat}
                      onChange={(e) => setLocLat(Number(e.target.value))}
                      className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 font-mono text-xs"
                    />
                  </label>
                  <label className="font-bold text-[#18221D]">
                    Longitude
                    <input
                      type="number"
                      step="0.00001"
                      required
                      value={locLng}
                      onChange={(e) => setLocLng(Number(e.target.value))}
                      className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 font-mono text-xs"
                    />
                  </label>
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingLoc}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B5D3B] px-5 py-2.5 font-bold text-white hover:bg-[#08452B] disabled:opacity-50"
                >
                  <Save className="h-4 w-4" />
                  {savingLoc ? 'Saving...' : 'Save Branch Details'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
