import { useEffect, useState } from 'react';
import { Pause, Play, Plus, Trash2, X } from 'lucide-react';
import {
  ALLERGENS,
  DIETARY_TAGS,
  DIETARY_TYPES,
  DietaryType,
  formatAllergenLabel,
  formatDietaryTagLabel,
  formatInr,
  formatIstDateTime,
  formatListingCategoryLabel,
  formatListingStatusLabel,
  LISTING_CATEGORIES,
  LISTING_TYPE_LABELS,
  LISTING_TYPES,
  ListingType,
} from '@dezzlr/shared';
import { ConfirmDialog } from '@dezzlr/shared-ui';
import { ApiError, apiFetch } from '../lib/api';

interface MerchantListing {
  id: string;
  locationId: string;
  locationName?: string;
  title: string;
  description: string;
  category: string;
  listingType: string;
  dietaryType?: DietaryType;
  portionLabel?: string | null;
  imageUrl: string;
  originalPricePaise: number;
  discountedPricePaise: number;
  totalQty: number;
  availableQty: number;
  reservedQty: number;
  collectedQty: number;
  pickupStart: string;
  pickupEnd: string;
  bestBefore?: string;
  allergens: string[];
  dietaryTags: string[];
  storageInstructions: string;
  collectionInstructions: string;
  status: string;
  moderationReason: string | null;
}

interface LocationOption {
  id: string;
  name: string;
}

export function ListingsPage({
  locations,
  verificationStatus,
}: {
  locations: LocationOption[];
  verificationStatus: string;
}) {
  const [listings, setListings] = useState<MerchantListing[]>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  // Create form state
  const [locationId, setLocationId] = useState(locations[0]?.id ?? '');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('BAKERY');
  const [listingType, setListingType] = useState<ListingType>('PASTRY');
  const [dietaryType, setDietaryType] = useState<DietaryType>('VEG');
  const [portionLabel, setPortionLabel] = useState('');
  const [imageUrl, setImageUrl] = useState('/assets/food-bakery.svg');
  const [originalRupees, setOriginalRupees] = useState(320);
  const [discountedRupees, setDiscountedRupees] = useState(149);
  const [totalQty, setTotalQty] = useState(8);
  const [pickupHours, setPickupHours] = useState(4);
  const [batchCode, setBatchCode] = useState('');
  const [withdrawTarget, setWithdrawTarget] = useState<MerchantListing | null>(null);
  const [withdrawing, setWithdrawing] = useState(false);

  const isListingExpired = (item: MerchantListing): boolean => {
    if (item.status === 'EXPIRED') return true;
    const nowMs = Date.now();
    const pickupEndMs = new Date(item.pickupEnd).getTime();
    const bestBeforeMs = item.bestBefore ? new Date(item.bestBefore).getTime() : NaN;
    return (
      (Number.isFinite(pickupEndMs) && pickupEndMs <= nowMs) ||
      (Number.isFinite(bestBeforeMs) && bestBeforeMs <= nowMs)
    );
  };
  const [allergens, setAllergens] = useState<string[]>(['GLUTEN']);
  const [dietaryTags, setDietaryTags] = useState<string[]>(['VEG']);
  const [storageInstructions, setStorageInstructions] = useState(
    'Keep in breathable paper bag at cool ambient temperature.',
  );
  const [collectionInstructions, setCollectionInstructions] = useState(
    'Present QR pickup ticket at store counter.',
  );

  const load = async () => {
    const rows = await apiFetch<MerchantListing[]>('/merchant/listings');
    setListings(rows);
  };

  useEffect(() => {
    if (!locationId && locations[0]?.id) setLocationId(locations[0].id);
  }, [locations]);

  useEffect(() => {
    void load();
  }, []);

  const toggleChip = (
    list: string[],
    setList: (next: string[]) => void,
    item: string,
  ) => {
    if (item === 'NONE') {
      setList(['NONE']);
      return;
    }
    const filtered = list.filter((x) => x !== 'NONE');
    setList(
      filtered.includes(item)
        ? filtered.filter((x) => x !== item)
        : [...filtered, item],
    );
  };

  const handleDietaryTypeSelect = (next: DietaryType) => {
    setDietaryType(next);
    if (next === 'VEG') {
      setAllergens((prev) => prev.filter((a) => a !== 'EGGS'));
      setDietaryTags((prev) => {
        const cleaned = prev.filter((t) => t !== 'EGG' && t !== 'NON_VEG');
        return cleaned.length > 0 ? cleaned : ['VEG'];
      });
    } else if (next === 'EGG') {
      setAllergens((prev) => {
        const cleaned = prev.filter((a) => a !== 'NONE');
        return cleaned.includes('EGGS') ? cleaned : [...cleaned, 'EGGS'];
      });
      setDietaryTags((prev) => {
        const cleaned = prev.filter(
          (t) => t !== 'VEG' && t !== 'VEGAN' && t !== 'JAIN' && t !== 'NON_VEG',
        );
        return cleaned.includes('EGG') ? cleaned : ['EGG', ...cleaned];
      });
    } else {
      setDietaryTags((prev) => {
        const cleaned = prev.filter(
          (t) => t !== 'VEG' && t !== 'VEGAN' && t !== 'JAIN' && t !== 'EGG',
        );
        return cleaned.includes('NON_VEG') ? cleaned : ['NON_VEG', ...cleaned];
      });
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setMsg('');
    const now = Date.now();
    try {
      await apiFetch('/merchant/listings', {
        method: 'POST',
        body: JSON.stringify({
          locationId,
          title,
          description,
          category,
          listingType,
          dietaryType,
          portionLabel: portionLabel.trim() || undefined,
          imageUrl,
          originalPricePaise: Math.round(originalRupees * 100),
          discountedPricePaise: Math.round(discountedRupees * 100),
          totalQty,
          maxPerOrder: Math.min(5, totalQty),
          pickupStart: new Date(now - 10 * 60_000).toISOString(),
          pickupEnd: new Date(now + pickupHours * 3600_000).toISOString(),
          preparedAt: new Date(now - 2 * 3600_000).toISOString(),
          bestBefore: new Date(now + (pickupHours + 8) * 3600_000).toISOString(),
          allergens: allergens.length ? allergens : ['NONE'],
          dietaryTags: dietaryTags.length ? dietaryTags : ['VEG'],
          storageInstructions,
          collectionInstructions,
          batchCode: batchCode.trim() || undefined,
          publishImmediately: verificationStatus === 'VERIFIED',
        }),
      });
      setShowCreate(false);
      setTitle('');
      setDescription('');
      setMsg(
        verificationStatus === 'VERIFIED'
          ? 'Listing published live to nearby customers!'
          : 'Saved as a draft (listing can go live once partner verification is approved).',
      );
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to create listing');
    }
  };

  const handleAction = async (id: string, action: 'pause' | 'resume' | 'withdraw') => {
    setError('');
    try {
      await apiFetch(`/merchant/listings/${id}/${action}`, { method: 'POST' });
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Action failed');
    }
  };

  const confirmWithdraw = async () => {
    if (!withdrawTarget) return;
    setWithdrawing(true);
    try {
      await handleAction(withdrawTarget.id, 'withdraw');
      setWithdrawTarget(null);
    } finally {
      setWithdrawing(false);
    }
  };

  const handleAdjustStock = async (item: MerchantListing, delta: number) => {
    setError('');
    const nextTotal = item.totalQty + delta;
    if (nextTotal < item.reservedQty + item.collectedQty || nextTotal < 1) {
      setError('Cannot reduce total below reserved + collected quantity.');
      return;
    }
    try {
      await apiFetch(`/merchant/listings/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ totalQty: nextTotal }),
      });
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Update failed');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-extrabold text-stone-900">
            Itemized Surplus Listings
          </h2>
          <p className="text-xs text-stone-500">
            List exact pastries, cakes, breads, or meals with clear veg, egg, or non-veg details.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate(true)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-800 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
        >
          <Plus className="h-4 w-4" /> New Listing
        </button>
      </div>

      {msg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
          {msg}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {listings.map((item) => {
          const expired = isListingExpired(item);
          const displayStatus = expired ? 'EXPIRED' : item.status;
          const actionsDisabled =
            expired ||
            item.status === 'WITHDRAWN' ||
            item.status === 'MODERATED_BLOCKED';

          return (
          <div
            key={item.id}
            className="flex flex-col justify-between rounded-2xl border border-stone-200 bg-white p-4 shadow-xs"
          >
            <div>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-[11px] font-bold text-emerald-800">
                    {item.locationName} · {formatListingCategoryLabel(item.category)} ·{' '}
                    {LISTING_TYPE_LABELS[item.listingType as ListingType] ??
                      item.listingType}
                  </span>
                  <h3 className="text-base font-bold text-stone-900">{item.title}</h3>
                  {item.portionLabel && (
                    <div className="text-[11px] font-medium text-stone-500">
                      {item.portionLabel}
                    </div>
                  )}
                </div>
                <div className="flex flex-col items-end gap-1">
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                      expired
                        ? 'bg-stone-200 text-stone-700'
                        : 'bg-stone-100 text-stone-800'
                    }`}
                  >
                    {formatListingStatusLabel(displayStatus)}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                      item.dietaryType === 'EGG'
                        ? 'bg-amber-100 text-amber-900'
                        : item.dietaryType === 'NON_VEG'
                          ? 'bg-red-100 text-red-800'
                          : 'bg-emerald-100 text-emerald-900'
                    }`}
                  >
                    {item.dietaryType === 'EGG'
                      ? 'Contains Egg'
                      : item.dietaryType === 'NON_VEG'
                        ? 'Non-Veg'
                        : 'Veg (Eggless)'}
                  </span>
                </div>
              </div>

              <div className="mt-2 flex items-center gap-3 text-sm">
                <span className="font-extrabold text-emerald-800">
                  {formatInr(item.discountedPricePaise)}
                </span>
                <span className="text-xs text-stone-400 line-through">
                  {formatInr(item.originalPricePaise)}
                </span>
                <span className="text-xs text-stone-500">
                  Pickup ends {formatIstDateTime(item.pickupEnd)}
                </span>
              </div>

              <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
                <span className="rounded bg-amber-50 px-2 py-0.5 text-amber-900">
                  Allergens:{' '}
                  {item.allergens.length > 0
                    ? item.allergens.map((a) => formatAllergenLabel(a)).join(', ')
                    : 'None'}
                </span>
                <span className="rounded bg-emerald-50 px-2 py-0.5 text-emerald-900">
                  {item.dietaryTags.map((d) => formatDietaryTagLabel(d)).join(', ')}
                </span>
              </div>

              {item.moderationReason && (
                <div className="mt-2 rounded bg-red-50 p-2 text-xs text-red-700">
                  Moderation note: {item.moderationReason}
                </div>
              )}
              {expired && (
                <div className="mt-2 rounded bg-stone-100 px-2.5 py-1.5 text-[11px] font-medium text-stone-600">
                  Pickup window ended. Expired stock is excluded from live inventory and actions are disabled.
                </div>
              )}
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 pt-3">
              <div className="flex items-center gap-2 text-xs">
                <span className="font-semibold text-stone-700">
                  Avail: <strong>{expired ? 0 : item.availableQty}</strong> · Res:{' '}
                  <strong>{expired ? 0 : item.reservedQty}</strong> · Coll:{' '}
                  <strong>{item.collectedQty}</strong>
                </span>
                <button
                  type="button"
                  disabled={actionsDisabled}
                  onClick={() => void handleAdjustStock(item, -1)}
                  className="rounded border border-stone-300 px-1.5 py-0.5 font-bold disabled:cursor-not-allowed disabled:opacity-40"
                >
                  −1
                </button>
                <button
                  type="button"
                  disabled={actionsDisabled}
                  onClick={() => void handleAdjustStock(item, 1)}
                  className="rounded border border-stone-300 px-1.5 py-0.5 font-bold disabled:cursor-not-allowed disabled:opacity-40"
                >
                  +1
                </button>
              </div>

              <div className="flex gap-1.5 text-xs">
                {item.status === 'ACTIVE' && (
                  <button
                    type="button"
                    disabled={actionsDisabled}
                    onClick={() => void handleAction(item.id, 'pause')}
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 font-semibold text-amber-900 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Pause className="h-3 w-3" /> Pause
                  </button>
                )}
                {(item.status === 'PAUSED' || item.status === 'DRAFT') && (
                  <button
                    type="button"
                    disabled={actionsDisabled}
                    onClick={() => void handleAction(item.id, 'resume')}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-900 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Play className="h-3 w-3" /> Publish
                  </button>
                )}
                {item.status !== 'WITHDRAWN' && (
                  <button
                    type="button"
                    disabled={actionsDisabled}
                    onClick={() => setWithdrawTarget(item)}
                    className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 font-semibold text-red-700 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Trash2 className="h-3 w-3" /> Withdraw
                  </button>
                )}
              </div>
            </div>
          </div>
          );
        })}
      </div>

      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-3xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-stone-200 pb-3">
              <h3 className="text-base font-extrabold text-stone-900">
                Publish Surplus Food Listing
              </h3>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="rounded-full bg-stone-100 p-1.5"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreate} className="mt-4 space-y-3 text-xs">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <select
                  value={locationId}
                  onChange={(e) => setLocationId(e.target.value)}
                  className="rounded-xl border border-stone-300 p-2"
                >
                  {locations.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="rounded-xl border border-stone-300 p-2"
                >
                  {LISTING_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {formatListingCategoryLabel(c)}
                    </option>
                  ))}
                </select>
                <select
                  value={listingType}
                  onChange={(e) => setListingType(e.target.value as ListingType)}
                  className="rounded-xl border border-stone-300 p-2"
                >
                  {LISTING_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {LISTING_TYPE_LABELS[t] ?? t}
                    </option>
                  ))}
                </select>
              </div>

              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3">
                <div className="font-extrabold text-emerald-950">
                  Veg / Egg / Non-Veg Classification (Mandatory for Bakeries)
                </div>
                <div className="mt-2 grid grid-cols-3 gap-2">
                  {DIETARY_TYPES.map((dt) => {
                    const active = dietaryType === dt;
                    return (
                      <button
                        key={dt}
                        type="button"
                        onClick={() => handleDietaryTypeSelect(dt)}
                        className={`rounded-xl border px-3 py-2 text-xs font-extrabold transition ${
                          active
                            ? dt === 'EGG'
                              ? 'border-amber-600 bg-amber-100 text-amber-950'
                              : dt === 'NON_VEG'
                                ? 'border-red-700 bg-red-100 text-red-900'
                                : 'border-emerald-700 bg-emerald-700 text-white'
                            : 'border-stone-300 bg-white text-stone-700'
                        }`}
                      >
                        {dt === 'VEG'
                          ? 'Veg (Eggless)'
                          : dt === 'EGG'
                            ? 'Contains Egg'
                            : 'Non-Veg'}
                      </button>
                    );
                  })}
                </div>
              </div>

              <input
                value={portionLabel}
                onChange={(e) => setPortionLabel(e.target.value)}
                placeholder="Exact portion label (e.g. Box of 2 pastries · ~250g)"
                className="w-full rounded-xl border border-stone-300 p-2.5 text-xs"
              />

              <input
                required
                minLength={3}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Product Title (e.g. Multigrain Sourdough Loaf)"
                className="w-full rounded-xl border border-stone-300 p-2.5 text-sm"
              />
              <textarea
                required
                minLength={10}
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe contents, portion size, and freshness..."
                className="w-full rounded-xl border border-stone-300 p-2.5"
              />
              <input
                type="text"
                required
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
                placeholder="Image URL or /assets/food-bakery.svg"
                className="w-full rounded-xl border border-stone-300 p-2"
              />

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div>
                  <label className="font-semibold text-stone-600">Original (₹)</label>
                  <input
                    type="number"
                    min={10}
                    required
                    value={originalRupees}
                    onChange={(e) => setOriginalRupees(Number(e.target.value))}
                    className="mt-1 w-full rounded-xl border border-stone-300 p-2"
                  />
                </div>
                <div>
                  <label className="font-semibold text-stone-600">Discounted (₹)</label>
                  <input
                    type="number"
                    min={5}
                    required
                    value={discountedRupees}
                    onChange={(e) => setDiscountedRupees(Number(e.target.value))}
                    className="mt-1 w-full rounded-xl border border-stone-300 p-2"
                  />
                </div>
                <div>
                  <label className="font-semibold text-stone-600">Total Qty</label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={totalQty}
                    onChange={(e) => setTotalQty(Number(e.target.value))}
                    className="mt-1 w-full rounded-xl border border-stone-300 p-2"
                  />
                </div>
                <div>
                  <label className="font-semibold text-stone-600">Window (hrs)</label>
                  <input
                    type="number"
                    min={1}
                    max={12}
                    required
                    value={pickupHours}
                    onChange={(e) => setPickupHours(Number(e.target.value))}
                    className="mt-1 w-full rounded-xl border border-stone-300 p-2"
                  />
                </div>
              </div>

              <div>
                <div className="font-bold text-stone-700">
                  Mandatory Allergens Declaration
                </div>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {ALLERGENS.map((a) => (
                    <button
                      key={a}
                      type="button"
                      onClick={() => toggleChip(allergens, setAllergens, a)}
                      className={`rounded-lg border px-2 py-1 font-semibold ${
                        allergens.includes(a)
                          ? 'border-amber-600 bg-amber-100 text-amber-950'
                          : 'border-stone-200 bg-white'
                      }`}
                    >
                      {formatAllergenLabel(a)}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="font-bold text-stone-700">Dietary Tags</div>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {DIETARY_TAGS.map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => toggleChip(dietaryTags, setDietaryTags, d)}
                      className={`rounded-lg border px-2 py-1 font-semibold ${
                        dietaryTags.includes(d)
                          ? 'border-emerald-600 bg-emerald-100 text-emerald-950'
                          : 'border-stone-200 bg-white'
                      }`}
                    >
                      {formatDietaryTagLabel(d)}
                    </button>
                  ))}
                </div>
              </div>

              <input
                required
                value={storageInstructions}
                onChange={(e) => setStorageInstructions(e.target.value)}
                placeholder="Storage & Reheating Instructions"
                className="w-full rounded-xl border border-stone-300 p-2"
              />
              <input
                required
                value={collectionInstructions}
                onChange={(e) => setCollectionInstructions(e.target.value)}
                placeholder="Store Counter Collection Instructions"
                className="w-full rounded-xl border border-stone-300 p-2"
              />
              <input
                value={batchCode}
                onChange={(e) => setBatchCode(e.target.value)}
                placeholder="Optional Batch / Lot Code for traceability (e.g. PM-2026-01)"
                className="w-full rounded-xl border border-stone-300 p-2"
              />
              <div className="rounded-xl bg-emerald-50 p-2.5 text-[11px] text-emerald-950">
                Customers pay the{' '}
                <strong>₹{discountedRupees} discounted food price + platform fee</strong> online when reserving.
              </div>

              <button
                type="submit"
                className="w-full rounded-xl bg-emerald-800 py-3 text-sm font-bold text-white hover:bg-emerald-700"
              >
                {verificationStatus === 'VERIFIED'
                  ? 'Publish Live Listing'
                  : 'Save Draft Listing'}
              </button>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(withdrawTarget)}
        title="Withdraw listing?"
        message={
          withdrawTarget
            ? `"${withdrawTarget.title}" will be permanently closed and removed from live offers.`
            : 'Withdraw this listing?'
        }
        confirmLabel="Withdraw"
        cancelLabel="Cancel"
        tone="danger"
        busy={withdrawing}
        onConfirm={() => void confirmWithdraw()}
        onCancel={() => setWithdrawTarget(null)}
      />
    </div>
  );
}
