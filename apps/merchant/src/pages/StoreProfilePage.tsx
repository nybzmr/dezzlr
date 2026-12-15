import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  ExternalLink,
  LocateFixed,
  MapPin,
  Plus,
  Store,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import {
  buildGoogleMapsDirectionsUrl,
  formatIstDateTime,
  formatListingCategoryLabel,
  formatProfileRequestStatusLabel,
  formatVerificationStatusLabel,
} from '@dezzlr/shared';
import {
  AsyncButton,
  CollapsibleSection,
  ConfirmDialog,
  useToast,
} from '@dezzlr/shared-ui';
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
  const toast = useToast();

  const [editingStorefront, setEditingStorefront] = useState(false);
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
  const [confirmOverwriteReq, setConfirmOverwriteReq] = useState(false);

  const [editingLocId, setEditingLocId] = useState<string | null>(
    profile.locations[0]?.id ?? null,
  );
  const editingLoc =
    profile.locations.find((l) => l.id === editingLocId) ?? profile.locations[0] ?? null;

  const [editingBranchMode, setEditingBranchMode] = useState(false);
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
  const [confirmDeactivateLoc, setConfirmDeactivateLoc] = useState(false);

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
  const [addBranchErr, setAddBranchErr] = useState('');

  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const syncStorefrontFromProfile = () => {
    setBusinessName(profile.merchant.businessName);
    setPublicDescription(profile.merchant.publicDescription ?? '');
    setOpeningHoursText(
      profile.merchant.openingHoursText ?? 'Daily 8:00 am – 10:00 pm IST',
    );
    setPublicContactPhone(
      profile.merchant.publicContactPhone ?? profile.merchant.contactPhone ?? '',
    );
    setLogoUrl(profile.merchant.logoUrl ?? '');
    setCoverImageUrl(profile.merchant.coverImageUrl ?? '/assets/food-bakery.svg');
  };

  useEffect(() => {
    if (!editingStorefront) {
      syncStorefrontFromProfile();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile.merchant]);

  const selectLocationToEdit = (loc: MerchantLocationItem, openEdit = false) => {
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
    setEditingBranchMode(openEdit);
  };

  useEffect(() => {
    if (!editingBranchMode && editingLoc) {
      selectLocationToEdit(editingLoc, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile.locations]);

  useEffect(() => {
    if (!showAddBranch) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !addingBranch) {
        setShowAddBranch(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showAddBranch, addingBranch]);

  const detectCurrentStoreLocation = async (mode: 'EDIT' | 'NEW') => {
    setErr('');
    setMsg('');
    if (mode === 'NEW') setAddBranchErr('');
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
        const text = `GPS coordinates captured (${detected.lat.toFixed(5)}, ${detected.lng.toFixed(5)}). Review address fields and save.`;
        setMsg(text);
        toast.info('Current GPS pin captured.');
      } else {
        setNewBranchLat(detected.lat);
        setNewBranchLng(detected.lng);
        if (detected.addressLine1) setNewBranchAddress(detected.addressLine1);
        if (detected.neighborhood) setNewBranchNeighborhood(detected.neighborhood);
        if (detected.city) setNewBranchCity(detected.city);
        if (detected.postalCode) setNewBranchPostal(detected.postalCode);
        toast.info('Current GPS location captured for the new branch.');
      }
    } catch (e: any) {
      const text =
        e?.message ||
        'Unable to detect current location. Please allow location permission or enter the address manually.';
      if (mode === 'NEW') setAddBranchErr(text);
      else setErr(text);
      toast.error(text);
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
      const readyText =
        kind === 'LOGO'
          ? 'Logo uploaded. Save changes below to apply.'
          : 'Cover photo uploaded. Save changes below to apply.';
      setMsg(readyText);
      toast.success(readyText);
    } catch (error: any) {
      const text = error?.message || 'Unable to upload storefront image.';
      setErr(text);
      toast.error(text);
    } finally {
      setUploadingAsset(null);
    }
  };

  const pendingReq = profile.profileRequests?.find((pr) => pr.status === 'PENDING');

  const performSaveProfile = async () => {
    if (savingProfile || uploadingAsset !== null) return;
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
      await onReload();
      setConfirmOverwriteReq(false);
      setEditingStorefront(false);
      const successText = res.requiresApproval
        ? 'Profile update submitted for admin review. Your live storefront stays unchanged until approved.'
        : 'Storefront profile saved.';
      setMsg(successText);
      toast.success(successText);
    } catch (error) {
      const text =
        error instanceof ApiError
          ? error.message
          : 'Could not save store profile request.';
      setErr(text);
      toast.error(text);
    } finally {
      setSavingProfile(false);
    }
  };

  const submitProfileChanges = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingProfile || uploadingAsset !== null) return;
    if (pendingReq && isVerified) {
      setConfirmOverwriteReq(true);
      return;
    }
    await performSaveProfile();
  };

  const performSaveLocation = async () => {
    if (!editingLoc || savingLoc || detectingLocGps) return;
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
      await onReload();
      setConfirmDeactivateLoc(false);
      setEditingBranchMode(false);
      const successText = `Saved branch details for "${locName.trim()}".`;
      setMsg(successText);
      toast.success(successText);
    } catch (error) {
      const text =
        error instanceof ApiError ? error.message : 'Unable to save store location.';
      setErr(text);
      toast.error(text);
    } finally {
      setSavingLoc(false);
    }
  };

  const handleSaveLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLoc || savingLoc || detectingLocGps) return;
    if (editingLoc.isActive && !locActive) {
      setConfirmDeactivateLoc(true);
      return;
    }
    await performSaveLocation();
  };

  const handleAddBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (addingBranch || detectingNewBranchGps) return;
    setAddingBranch(true);
    setAddBranchErr('');
    setErr('');
    setMsg('');
    try {
      const created = await apiFetch<{ id?: string }>('/merchant/locations', {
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
      await onReload();
      setShowAddBranch(false);
      setNewBranchName('');
      setNewBranchAddress('');
      setNewBranchNeighborhood('');
      setNewBranchPhone('');
      if (created?.id) setEditingLocId(created.id);
      setMsg('New store location added.');
      toast.success('New store location added.');
    } catch (error) {
      const text = error instanceof ApiError ? error.message : 'Failed to add branch.';
      setAddBranchErr(text);
      toast.error(text);
    } finally {
      setAddingBranch(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-[#18221D]">
            Store Profile & Locations
          </h1>
          <p className="text-xs text-stone-600">
            Manage how customers see your shop, branch addresses, and pickup counter pins.
          </p>
        </div>
        <span className="rounded-full border border-[#D8D0C2] bg-white px-3 py-1 text-[11px] font-bold text-[#0B5D3B]">
          {formatVerificationStatusLabel(m.verificationStatus)}
        </span>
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

      {/* Storefront Profile: View-first with Edit Storefront toggle + Live Card Preview */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="rounded-2xl border border-[#E4DDD0] bg-white p-5 lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-extrabold text-[#18221D]">
                Public Storefront Details
              </h2>
              <p className="text-xs text-stone-500">
                {isVerified
                  ? 'Verified storefront edits are reviewed briefly while your approved listing page stays live.'
                  : 'Changes update your draft storefront directly before verification.'}
              </p>
            </div>
            {!editingStorefront ? (
              <button
                type="button"
                onClick={() => {
                  syncStorefrontFromProfile();
                  setEditingStorefront(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#0B5D3B] bg-white px-3.5 py-2 text-xs font-bold text-[#0B5D3B] hover:bg-emerald-50"
              >
                <Edit3 className="h-3.5 w-3.5" /> Edit Storefront
              </button>
            ) : (
              <button
                type="button"
                disabled={savingProfile || uploadingAsset !== null}
                onClick={() => {
                  syncStorefrontFromProfile();
                  setEditingStorefront(false);
                }}
                className="rounded-xl border border-[#D8D0C2] bg-white px-3.5 py-1.5 text-xs font-bold text-stone-700 hover:bg-stone-50 disabled:opacity-50"
              >
                Cancel Editing
              </button>
            )}
          </div>

          {pendingReq && (
            <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
              <strong>Pending approval:</strong> Requested name/photo update from{' '}
              {formatIstDateTime(pendingReq.createdAt)} is awaiting review.
            </div>
          )}

          {!editingStorefront ? (
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="rounded-xl border border-[#E4DDD0] bg-[#FAF7F2] p-3.5 text-xs">
                <div className="text-[11px] font-bold uppercase tracking-wide text-stone-500">
                  Public Store Name
                </div>
                <div className="mt-1 text-sm font-extrabold text-[#18221D]">
                  {m.businessName}
                </div>
                <div className="mt-1 inline-flex rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-[#0B5D3B]">
                  {formatListingCategoryLabel(m.businessType)}
                </div>
              </div>

              <div className="rounded-xl border border-[#E4DDD0] bg-[#FAF7F2] p-3.5 text-xs">
                <div className="text-[11px] font-bold uppercase tracking-wide text-stone-500">
                  Hours & Contact
                </div>
                <div className="mt-1 font-semibold text-[#18221D]">
                  {m.openingHoursText || 'Daily 8:00 am – 10:00 pm IST'}
                </div>
                <div className="mt-0.5 text-stone-600">
                  {m.publicContactPhone || m.contactPhone || 'No public phone set'}
                </div>
              </div>

              <div className="rounded-xl border border-[#E4DDD0] bg-[#FAF7F2] p-3.5 text-xs sm:col-span-2">
                <div className="text-[11px] font-bold uppercase tracking-wide text-stone-500">
                  Public Description
                </div>
                <p className="mt-1 leading-relaxed text-stone-700">
                  {m.publicDescription || 'Add a short description so customers recognize your bakery and surplus boxes.'}
                </p>
              </div>
            </div>
          ) : (
            <form onSubmit={submitProfileChanges} className="mt-4 space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block text-xs font-bold text-[#18221D]">
                  Public Store Name
                  <input
                    required
                    minLength={2}
                    maxLength={160}
                    disabled={savingProfile}
                    value={businessName}
                    onChange={(e) => setBusinessName(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 text-xs font-semibold disabled:opacity-60"
                  />
                </label>
                <label className="block text-xs font-bold text-[#18221D]">
                  Opening & Pickup Hours
                  <input
                    maxLength={200}
                    disabled={savingProfile}
                    value={openingHoursText}
                    onChange={(e) => setOpeningHoursText(e.target.value)}
                    placeholder="e.g. Daily 8:00 am – 10:00 pm IST"
                    className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 text-xs font-medium disabled:opacity-60"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block text-xs font-bold text-[#18221D]">
                  Public Store Contact Phone
                  <input
                    maxLength={20}
                    disabled={savingProfile}
                    value={publicContactPhone}
                    onChange={(e) => setPublicContactPhone(e.target.value)}
                    placeholder="+919800000000"
                    className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 text-xs font-medium disabled:opacity-60"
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
                  disabled={savingProfile}
                  value={publicDescription}
                  onChange={(e) => setPublicDescription(e.target.value)}
                  placeholder="Tell customers about your bakery, kitchen standards, and evening surplus offerings..."
                  className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 text-xs font-medium disabled:opacity-60"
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
                        disabled={uploadingAsset !== null || savingProfile}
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
                        disabled={uploadingAsset !== null || savingProfile}
                        onChange={(e) => void handleUploadStoreAsset(e, 'COVER')}
                        className="sr-only"
                      />
                    </label>
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={savingProfile || uploadingAsset !== null}
                  onClick={() => {
                    syncStorefrontFromProfile();
                    setEditingStorefront(false);
                  }}
                  className="rounded-xl border border-[#D8D0C2] bg-white px-4 py-2 text-xs font-bold text-stone-700 hover:bg-stone-50 disabled:opacity-50"
                >
                  Cancel
                </button>
                <AsyncButton
                  type="submit"
                  busy={savingProfile}
                  busyLabel={isVerified ? 'Submitting...' : 'Saving...'}
                  disabled={uploadingAsset !== null}
                  className="rounded-xl bg-[#0B5D3B] px-5 py-2 text-xs font-bold text-white hover:bg-[#08452B]"
                >
                  {isVerified ? 'Submit Update for Review' : 'Save Storefront Profile'}
                </AsyncButton>
              </div>
            </form>
          )}
        </div>

        {/* Live Storefront Preview & Collapsible Request History */}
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
            <CollapsibleSection
              title="Recent Profile Requests"
              badge={profile.profileRequests.length}
              defaultOpen={false}
            >
              <div className="space-y-2">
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
            </CollapsibleSection>
          )}
        </div>
      </div>

      {/* Store Locations & Branches */}
      <div className="rounded-2xl border border-[#E4DDD0] bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-extrabold text-[#18221D]">
              Store Locations & Branches ({profile.locations.length})
            </h2>
            <p className="text-xs text-stone-500">
              Each branch keeps its own address, directions pin, and active inventory.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setAddBranchErr('');
              setShowAddBranch(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B5D3B] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#08452B]"
          >
            <Plus className="h-3.5 w-3.5" /> Add Store Branch
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Branch Switcher */}
          <div className="space-y-2 lg:col-span-4">
            {profile.locations.map((loc) => (
              <button
                key={loc.id}
                type="button"
                onClick={() => selectLocationToEdit(loc, false)}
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
              </button>
            ))}
          </div>

          {/* Selected Branch Summary or Edit Form */}
          {editingLoc && !editingBranchMode && (
            <div className="space-y-4 rounded-2xl border border-[#E4DDD0] bg-[#FAF7F2] p-4 text-xs lg:col-span-8">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-sm font-extrabold text-[#18221D]">
                    {editingLoc.name}
                  </div>
                  <div className="mt-0.5 text-stone-600">
                    {editingLoc.addressLine1}, {editingLoc.neighborhood}, {editingLoc.city}{' '}
                    {editingLoc.postalCode}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => selectLocationToEdit(editingLoc, true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#0B5D3B] bg-white px-3.5 py-2 font-bold text-[#0B5D3B] hover:bg-emerald-50"
                >
                  <Edit3 className="h-3.5 w-3.5" /> Edit Branch Details
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-[#E4DDD0] bg-white p-3">
                  <div className="text-[11px] font-bold uppercase text-stone-400">
                    Counter Phone & Status
                  </div>
                  <div className="mt-1 font-semibold text-[#18221D]">
                    {editingLoc.phone || 'Not set'} ·{' '}
                    {editingLoc.isActive ? 'Accepting orders' : 'Paused'}
                  </div>
                </div>
                <div className="rounded-xl border border-[#E4DDD0] bg-white p-3">
                  <div className="text-[11px] font-bold uppercase text-stone-400">
                    Directions Pin
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] text-stone-600">
                      {editingLoc.lat.toFixed(4)}, {editingLoc.lng.toFixed(4)}
                    </span>
                    <a
                      href={
                        buildGoogleMapsDirectionsUrl({
                          lat: editingLoc.lat,
                          lng: editingLoc.lng,
                          addressQuery: [
                            editingLoc.name,
                            editingLoc.addressLine1,
                            editingLoc.neighborhood,
                            editingLoc.city,
                          ]
                            .filter(Boolean)
                            .join(', '),
                        }) ?? '#'
                      }
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-bold text-[#0B5D3B] hover:underline"
                    >
                      Open Maps <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-[#E4DDD0] bg-white p-3">
                <div className="text-[11px] font-bold uppercase text-stone-400">
                  Customer Pickup Instructions
                </div>
                <p className="mt-1 text-stone-700">{editingLoc.pickupInstructions}</p>
              </div>
            </div>
          )}

          {editingLoc && editingBranchMode && (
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
                    disabled={savingLoc}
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
                    disabled={savingLoc}
                    value={locName}
                    onChange={(e) => setLocName(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-white px-3 py-2"
                  />
                </label>
                <label className="font-bold text-[#18221D]">
                  Counter Phone
                  <input
                    disabled={savingLoc}
                    value={locPhone}
                    onChange={(e) => setLocPhone(e.target.value)}
                    placeholder="+91..."
                    className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-white px-3 py-2"
                  />
                </label>
                <label className="font-bold text-[#18221D] sm:col-span-2">
                  Street Address
                  <input
                    required
                    disabled={savingLoc}
                    value={locAddress}
                    onChange={(e) => setLocAddress(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-white px-3 py-2"
                  />
                </label>
                <label className="font-bold text-[#18221D]">
                  Locality / Area
                  <input
                    required
                    disabled={savingLoc}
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
                      disabled={savingLoc}
                      value={locCity}
                      onChange={(e) => setLocCity(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-white px-3 py-2"
                    />
                  </label>
                  <label className="font-bold text-[#18221D]">
                    PIN Code
                    <input
                      required
                      disabled={savingLoc}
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
                  disabled={savingLoc}
                  value={locInstructions}
                  onChange={(e) => setLocInstructions(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-white px-3 py-2"
                />
              </label>

              {/* Store Map Pin + Collapsible Manual Coordinates */}
              <div className="space-y-3 rounded-xl border border-[#D8D0C2] bg-white p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-extrabold text-[#18221D]">
                      Store Map Location & Directions Pin
                    </div>
                    <p className="text-[11px] text-stone-500">
                      Captured pin: <span className="font-mono">{locLat.toFixed(5)}, {locLng.toFixed(5)}</span>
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
                    <AsyncButton
                      type="button"
                      busy={detectingLocGps}
                      busyLabel="Detecting..."
                      icon={<LocateFixed className="h-3.5 w-3.5" />}
                      disabled={savingLoc}
                      onClick={() => void detectCurrentStoreLocation('EDIT')}
                      className="rounded-xl border border-[#0B5D3B] bg-[#EFF7F1] px-3 py-1.5 text-[11px] font-bold text-[#0B5D3B] hover:bg-[#E3F2EA]"
                    >
                      Use Current Location
                    </AsyncButton>
                  </div>
                </div>

                <CollapsibleSection
                  title="Edit Coordinates Manually"
                  defaultOpen={false}
                >
                  <div className="grid grid-cols-2 gap-3">
                    <label className="font-bold text-[#18221D]">
                      Latitude
                      <input
                        type="number"
                        step="0.00001"
                        required
                        disabled={savingLoc}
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
                        disabled={savingLoc}
                        value={locLng}
                        onChange={(e) => setLocLng(Number(e.target.value))}
                        className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 font-mono text-xs"
                      />
                    </label>
                  </div>
                </CollapsibleSection>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={savingLoc || detectingLocGps}
                  onClick={() => selectLocationToEdit(editingLoc, false)}
                  className="rounded-xl border border-[#D8D0C2] bg-white px-4 py-2 font-bold text-stone-700 hover:bg-stone-50 disabled:opacity-50"
                >
                  Cancel
                </button>
                <AsyncButton
                  type="submit"
                  busy={savingLoc}
                  busyLabel="Saving Branch..."
                  disabled={detectingLocGps}
                  className="rounded-xl bg-[#0B5D3B] px-5 py-2 font-bold text-white hover:bg-[#08452B]"
                >
                  Save Branch Details
                </AsyncButton>
              </div>
            </form>
          )}
        </div>
      </div>

      {/* Add Store Branch Modal */}
      {showAddBranch && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-branch-modal-title"
          onClick={() => {
            if (!addingBranch) setShowAddBranch(false);
          }}
        >
          <div
            className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-[#E4DDD0] bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="add-branch-modal-title" className="text-base font-extrabold text-[#18221D]">
                  Add Store Counter / Branch
                </h2>
                <p className="mt-0.5 text-xs text-stone-500">
                  Use current GPS while at the counter or enter the street address manually.
                </p>
              </div>
              <button
                type="button"
                disabled={addingBranch}
                onClick={() => setShowAddBranch(false)}
                aria-label="Close modal"
                className="rounded-lg p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {addBranchErr && (
              <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">
                {addBranchErr}
              </div>
            )}

            <form onSubmit={handleAddBranch} className="mt-4 space-y-3 text-xs">
              <div className="flex justify-end">
                <AsyncButton
                  type="button"
                  busy={detectingNewBranchGps}
                  busyLabel="Detecting..."
                  icon={<LocateFixed className="h-3.5 w-3.5" />}
                  disabled={addingBranch}
                  onClick={() => void detectCurrentStoreLocation('NEW')}
                  className="rounded-xl border border-[#0B5D3B] bg-[#EFF7F1] px-3 py-1.5 text-[11px] font-bold text-[#0B5D3B] hover:bg-[#E3F2EA]"
                >
                  Use Current Location (GPS)
                </AsyncButton>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block font-bold text-[#18221D]">
                  Branch / Counter Name
                  <input
                    required
                    minLength={2}
                    disabled={addingBranch}
                    value={newBranchName}
                    onChange={(e) => setNewBranchName(e.target.value)}
                    placeholder="e.g. Station Road Counter"
                    className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2"
                  />
                </label>
                <label className="block font-bold text-[#18221D]">
                  Counter Phone (optional)
                  <input
                    disabled={addingBranch}
                    value={newBranchPhone}
                    onChange={(e) => setNewBranchPhone(e.target.value)}
                    placeholder="+91..."
                    className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2"
                  />
                </label>
                <label className="block font-bold text-[#18221D] sm:col-span-2">
                  Street Address
                  <input
                    required
                    minLength={4}
                    disabled={addingBranch}
                    value={newBranchAddress}
                    onChange={(e) => setNewBranchAddress(e.target.value)}
                    placeholder="Shop number, street, landmark"
                    className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2"
                  />
                </label>
                <label className="block font-bold text-[#18221D]">
                  Locality / Area
                  <input
                    required
                    disabled={addingBranch}
                    value={newBranchNeighborhood}
                    onChange={(e) => setNewBranchNeighborhood(e.target.value)}
                    placeholder="Sadar Bazaar"
                    className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2"
                  />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block font-bold text-[#18221D]">
                    City
                    <input
                      required
                      disabled={addingBranch}
                      value={newBranchCity}
                      onChange={(e) => setNewBranchCity(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2"
                    />
                  </label>
                  <label className="block font-bold text-[#18221D]">
                    PIN Code
                    <input
                      required
                      disabled={addingBranch}
                      value={newBranchPostal}
                      onChange={(e) => setNewBranchPostal(e.target.value)}
                      placeholder="262701"
                      className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2"
                    />
                  </label>
                </div>
              </div>

              <label className="block font-bold text-[#18221D]">
                Customer Counter Pickup Instructions
                <input
                  required
                  minLength={5}
                  disabled={addingBranch}
                  value={newBranchInstructions}
                  onChange={(e) => setNewBranchInstructions(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2"
                />
              </label>

              <CollapsibleSection title="Manual GPS Coordinates" defaultOpen={false}>
                <div className="grid grid-cols-2 gap-3">
                  <label className="block font-bold text-[#18221D]">
                    Latitude
                    <input
                      type="number"
                      step="0.0001"
                      required
                      disabled={addingBranch}
                      value={newBranchLat}
                      onChange={(e) => setNewBranchLat(Number(e.target.value))}
                      className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 font-mono"
                    />
                  </label>
                  <label className="block font-bold text-[#18221D]">
                    Longitude
                    <input
                      type="number"
                      step="0.0001"
                      required
                      disabled={addingBranch}
                      value={newBranchLng}
                      onChange={(e) => setNewBranchLng(Number(e.target.value))}
                      className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 font-mono"
                    />
                  </label>
                </div>
              </CollapsibleSection>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={addingBranch || detectingNewBranchGps}
                  onClick={() => setShowAddBranch(false)}
                  className="rounded-xl border border-[#D8D0C2] bg-white px-4 py-2 font-bold text-stone-700 hover:bg-stone-50 disabled:opacity-50"
                >
                  Cancel
                </button>
                <AsyncButton
                  type="submit"
                  busy={addingBranch}
                  busyLabel="Adding Branch..."
                  disabled={detectingNewBranchGps}
                  className="rounded-xl bg-[#0B5D3B] px-5 py-2 font-bold text-white hover:bg-[#08452B]"
                >
                  Save New Branch
                </AsyncButton>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmOverwriteReq}
        title="Replace pending storefront request?"
        message="You already have a storefront edit waiting for admin review. Submitting this form will replace that pending request."
        confirmLabel="Replace & Submit"
        cancelLabel="Keep Pending Request"
        busy={savingProfile}
        onConfirm={() => void performSaveProfile()}
        onCancel={() => setConfirmOverwriteReq(false)}
      />

      <ConfirmDialog
        open={confirmDeactivateLoc}
        title={`Pause branch "${locName || editingLoc?.name}"?`}
        message="Inactive branches stop accepting new surplus listings and pickups until reactivated."
        confirmLabel="Pause Branch"
        cancelLabel="Keep Active"
        tone="danger"
        busy={savingLoc}
        onConfirm={() => void performSaveLocation()}
        onCancel={() => setConfirmDeactivateLoc(false)}
      />
    </div>
  );
}
