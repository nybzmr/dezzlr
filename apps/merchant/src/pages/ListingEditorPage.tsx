import { listingPaise, listingRupees } from '../lib/listing-price';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ALLERGENS,
  Allergen,
  buildIstEndTimeOptions,
  buildIstQuarterHourOptions,
  calculateDiscountPercent,
  DIETARY_TAGS,
  DIETARY_TYPES,
  DietaryTag,
  DietaryType,
  extractIstSlotSelectionFromIso,
  formatAllergenLabel,
  formatDietaryTagLabel,
  formatDietaryTypeLabel,
  formatInr,
  formatIstDate,
  formatIstDateTime,
  formatIstTimeRange,
  formatListingCategoryLabel,
  formatListingStatusLabel,
  getIstDateKey,
  LISTING_CATEGORIES,
  LISTING_TYPE_LABELS,
  LISTING_TYPES,
  ListingType,
} from '@dezzlr/shared';
import { AsyncButton, CollapsibleSection, ConfirmDialog, useToast } from '@dezzlr/shared-ui';
import {
  AlertCircle,
  ArrowLeft,
  Archive,
  CheckCircle2,
  Clock,
  ImagePlus,
  Lock,
  Pause,
  Play,
  Rocket,
  RotateCcw,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  apiFetch,
  MerchantListingItem,
  MerchantLocationItem,
  MerchantMediaAsset,
  MerchantProductItem,
  uploadMerchantMedia,
} from '../lib/api';

const PRESET_FOOD_IMAGES = [
  { label: 'Bakery', url: '/assets/food-bakery.svg' },
  { label: 'Cafe', url: '/assets/food-cafe.svg' },
  { label: 'Desserts', url: '/assets/food-desserts.svg' },
  { label: 'Meals', url: '/assets/food-meals.svg' },
  { label: 'Groceries', url: '/assets/food-groceries.svg' },
];

function isListingExpired(item: MerchantListingItem): boolean {
  if (item.status === 'EXPIRED' || item.status === 'WITHDRAWN') return true;
  const nowMs = Date.now();
  const pickupEndMs = new Date(item.pickupEnd).getTime();
  const bestBeforeMs = item.bestBefore ? new Date(item.bestBefore).getTime() : NaN;
  return (
    (Number.isFinite(pickupEndMs) && pickupEndMs <= nowMs) ||
    (Number.isFinite(bestBeforeMs) && bestBeforeMs <= nowMs)
  );
}

function syncFoodSafetyTags(
  nextType: DietaryType,
  prevAllergens: Allergen[],
  prevTags: DietaryTag[],
): { allergens: Allergen[]; dietaryTags: DietaryTag[] } {
  const tags = new Set<DietaryTag>(
    prevTags.filter((t) => t !== 'VEG' && t !== 'EGG' && t !== 'NON_VEG'),
  );
  let allergens = [...prevAllergens];

  if (nextType === 'VEG') {
    tags.add('VEG');
    allergens = allergens.filter((a) => a !== 'EGGS' && a !== 'FISH' && a !== 'SHELLFISH');
  } else if (nextType === 'EGG') {
    tags.add('EGG');
    if (!allergens.includes('EGGS')) {
      allergens = [...allergens.filter((a) => a !== 'NONE'), 'EGGS'];
    }
  } else {
    tags.add('NON_VEG');
  }

  return {
    allergens: allergens.length > 0 ? allergens : ['NONE'],
    dietaryTags: [...tags],
  };
}

export function ListingEditorPage({
  locations,
  verificationStatus,
}: {
  locations: MerchantLocationItem[];
  verificationStatus: string;
}) {
  const { id } = useParams<{ id?: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();

  const isCreateMode = !id || id === 'new';
  const initialProductId = searchParams.get('productId') ?? '';
  const initialReuseListingId = searchParams.get('reuseListingId') ?? '';
  const isRepublishMode = isCreateMode && Boolean(initialReuseListingId);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [dedupNotice, setDedupNotice] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [safetyExpanded, setSafetyExpanded] = useState(false);
  const errorBannerRef = useRef<HTMLDivElement | null>(null);

  const [products, setProducts] = useState<MerchantProductItem[]>([]);
  const [mediaLibrary, setMediaLibrary] = useState<MerchantMediaAsset[]>([]);
  const [allListings, setAllListings] = useState<MerchantListingItem[]>([]);
  const [existingListing, setExistingListing] = useState<MerchantListingItem | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const idTimer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 15_000);
    return () => window.clearInterval(idTimer);
  }, []);

  // Create mode: Reuse existing product vs create new product
  const [creationMode, setCreationMode] = useState<'REUSE' | 'NEW'>(
    initialProductId ? 'REUSE' : 'NEW',
  );
  const [selectedProductId, setSelectedProductId] = useState(initialProductId);
  const [updateSavedProductTemplate, setUpdateSavedProductTemplate] = useState(false);

  // Product Identity fields
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('BAKERY');
  const [listingType, setListingType] = useState<ListingType>('PASTRY');
  const [dietaryType, setDietaryType] = useState<DietaryType>('VEG');
  const [portionLabel, setPortionLabel] = useState('');
  const [imageUrl, setImageUrl] = useState('/assets/food-bakery.svg');
  const [allergens, setAllergens] = useState<Allergen[]>(['GLUTEN']);
  const [dietaryTags, setDietaryTags] = useState<DietaryTag[]>(['VEG']);
  const [storageInstructions, setStorageInstructions] = useState(
    'Keep in breathable paper bag in a cool, dry place.',
  );
  const [collectionInstructions, setCollectionInstructions] = useState(
    'Present your Dezzlr QR ticket at the main store counter.',
  );

  // Daily listing fields
  const [locationId, setLocationId] = useState(locations[0]?.id ?? '');
  const [originalRupees, setOriginalRupees] = useState('320');
  const [discountedRupees, setDiscountedRupees] = useState('149');
  const originalPricePaise = listingPaise(originalRupees);
  const discountedPricePaise = listingPaise(discountedRupees);
  const [totalQty, setTotalQty] = useState(8);
  const [maxPerOrder, setMaxPerOrder] = useState(5);
  const [batchCode, setBatchCode] = useState('');
  const [publishImmediately, setPublishImmediately] = useState(
    verificationStatus === 'VERIFIED',
  );

  // 15-minute interval IST pickup window selection (Start + End time)
  const todayKey = useMemo(() => getIstDateKey(0), []);
  const tomorrowKey = useMemo(() => getIstDateKey(1), []);
  const [slotDateKey, setSlotDateKey] = useState<string>(todayKey);
  const [selectedSlotStartTime, setSelectedSlotStartTime] = useState<string>('');
  const [selectedDurationMinutes, setSelectedDurationMinutes] = useState<number>(60);
  const [slotChangeEnabled, setSlotChangeEnabled] = useState(true);

  // Dialogs
  const [confirmWithdrawOpen, setConfirmWithdrawOpen] = useState(false);
  const [confirmArchiveOpen, setConfirmArchiveOpen] = useState(false);
  const [dialogError, setDialogError] = useState('');

  const selectedLocation = useMemo(
    () => locations.find((l) => l.id === locationId) ?? locations[0] ?? null,
    [locations, locationId],
  );

  const quarterHourStartOptions = useMemo(
    () => buildIstQuarterHourOptions(slotDateKey, nowMs + 60_000),
    [slotDateKey, nowMs],
  );

  const selectableStartOptions = useMemo(
    () => quarterHourStartOptions.filter((o) => o.isFuture),
    [quarterHourStartOptions],
  );

  const endTimeOptions = useMemo(
    () =>
      selectedSlotStartTime
        ? buildIstEndTimeOptions(slotDateKey, selectedSlotStartTime)
        : [],
    [slotDateKey, selectedSlotStartTime],
  );

  // Default to next valid 15-minute start time when creating/republishing or editing slot
  useEffect(() => {
    if (!isCreateMode && !slotChangeEnabled) return;
    if (slotDateKey === todayKey && selectableStartOptions.length === 0) {
      setSlotDateKey(tomorrowKey);
      return;
    }

    const currentValid = selectableStartOptions.find(
      (s) => s.value === selectedSlotStartTime,
    );
    if (!currentValid) {
      const eveningDefault = selectableStartOptions.find((s) => s.value >= '17:00');
      setSelectedSlotStartTime(
        (eveningDefault ?? selectableStartOptions[0])?.value ?? '',
      );
    }
  }, [
    isCreateMode,
    slotChangeEnabled,
    slotDateKey,
    todayKey,
    tomorrowKey,
    selectableStartOptions,
    selectedSlotStartTime,
  ]);

  useEffect(() => {
    if (!locationId && locations[0]?.id) {
      setLocationId(locations[0].id);
    }
  }, [locationId, locations]);

  const applyProductFields = useCallback((p: {
    title: string;
    description: string;
    category: string;
    listingType: string;
    dietaryType: DietaryType;
    portionLabel: string | null;
    imageUrl: string;
    allergens: string[];
    dietaryTags: string[];
    storageInstructions: string;
    collectionInstructions: string;
  }) => {
    setTitle(p.title);
    setDescription(p.description);
    setCategory(p.category);
    setListingType((p.listingType as ListingType) || 'PASTRY');
    setDietaryType(p.dietaryType || 'VEG');
    setPortionLabel(p.portionLabel ?? '');
    setImageUrl(p.imageUrl || '/assets/food-bakery.svg');
    setAllergens((p.allergens as Allergen[]) || ['NONE']);
    setDietaryTags((p.dietaryTags as DietaryTag[]) || ['VEG']);
    setStorageInstructions(p.storageInstructions);
    setCollectionInstructions(p.collectionInstructions);
  }, []);

  const loadEditorData = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    setError('');
    try {
      const [productRows, mediaRows, listingRows] = await Promise.all([
        apiFetch<MerchantProductItem[]>('/merchant/products?includeArchived=false'),
        apiFetch<MerchantMediaAsset[]>('/merchant/media?purpose=PRODUCT_IMAGE').catch(() => []),
        apiFetch<MerchantListingItem[]>('/merchant/listings?includeArchived=true'),
      ]);
      setProducts(productRows);
      setMediaLibrary(mediaRows);
      setAllListings(listingRows);

      if (!isCreateMode && id) {
        const found = listingRows.find((l) => l.id === id);
        if (!found) {
          setLoadError('Listing not found for this merchant.');
          setExistingListing(null);
          return;
        }
        setExistingListing(found);
        setSelectedProductId(found.productId ?? '');
        setLocationId(found.locationId);
        applyProductFields(found);
        setOriginalRupees(listingRupees(found.originalPricePaise));
        setDiscountedRupees(listingRupees(found.discountedPricePaise));
        setTotalQty(found.totalQty);
        setMaxPerOrder(found.maxPerOrder);
        setBatchCode(found.batchCode ?? '');
        const existingWindow = extractIstSlotSelectionFromIso(
          found.pickupStart,
          found.pickupEnd,
        );
        if (existingWindow) {
          setSlotDateKey(existingWindow.dateKey);
          setSelectedSlotStartTime(existingWindow.startTime);
          setSelectedDurationMinutes(existingWindow.durationMinutes);
        }
        setSlotChangeEnabled(false);
        return;
      }

      if (initialReuseListingId) {
        const source = listingRows.find((l) => l.id === initialReuseListingId);
        if (!source) {
          setLoadError('This earlier batch is unavailable. Choose another batch from Listings.');
          return;
        }
        applyProductFields(source);
        setLocationId(source.locationId);
        setOriginalRupees(listingRupees(source.originalPricePaise));
        setDiscountedRupees(listingRupees(source.discountedPricePaise));
        setTotalQty(Math.max(1, source.totalQty));
        setMaxPerOrder(source.maxPerOrder);
        setBatchCode(source.batchCode ?? '');
        if (source.productId && productRows.some((p) => p.id === source.productId)) {
          setCreationMode('REUSE');
          setSelectedProductId(source.productId);
        }
        return;
      }

      if (initialProductId) {
        const chosen = productRows.find((p) => p.id === initialProductId);
        if (!chosen) {
          setLoadError('This saved product is unavailable. Choose another product from Listings.');
          return;
        }
        setCreationMode('REUSE');
        setSelectedProductId(chosen.id);
        applyProductFields(chosen);
      }
    } catch (e: any) {
      setLoadError(e?.message || 'Unable to load product and listing data.');
    } finally {
      setLoading(false);
    }
  }, [id, isCreateMode, initialProductId, initialReuseListingId, applyProductFields]);

  useEffect(() => {
    void loadEditorData();
  }, [loadEditorData]);

  const handleSelectSavedProduct = (pid: string) => {
    setSelectedProductId(pid);
    const chosen = products.find((p) => p.id === pid);
    if (chosen) {
      applyProductFields(chosen);
      setUpdateSavedProductTemplate(false);
    }
  };

  const handleSwitchDietaryType = (nextType: DietaryType) => {
    setDietaryType(nextType);
    const synced = syncFoodSafetyTags(nextType, allergens, dietaryTags);
    setAllergens(synced.allergens);
    setDietaryTags(synced.dietaryTags);
  };

  const toggleAllergen = (a: Allergen) => {
    if (a === 'NONE') {
      setAllergens(['NONE']);
      return;
    }
    const base = allergens.filter((x) => x !== 'NONE');
    const next = base.includes(a) ? base.filter((x) => x !== a) : [...base, a];
    setAllergens(next.length > 0 ? next : ['NONE']);
  };

  const toggleDietaryTag = (tag: DietaryTag) => {
    const next = dietaryTags.includes(tag)
      ? dietaryTags.filter((t) => t !== tag)
      : [...dietaryTags, tag];
    setDietaryTags(next.length > 0 ? next : [dietaryType]);
  };

  const handleImageFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingImage(true);
    setError('');
    setDedupNotice('');
    try {
      const uploaded = await uploadMerchantMedia(file, 'PRODUCT_IMAGE');
      setImageUrl(uploaded.url);
      setDedupNotice(
        uploaded.deduplicated
          ? 'Reused matching image from your photo library (no duplicate file stored).'
          : 'Product photo uploaded cleanly.',
      );
      const refreshed = await apiFetch<MerchantMediaAsset[]>('/merchant/media?purpose=PRODUCT_IMAGE').catch(
        () => mediaLibrary,
      );
      setMediaLibrary(refreshed);
    } catch (err: any) {
      const text = err?.message || 'Image upload failed. Please upload a JPEG, PNG, or WebP under 5 MB.';
      setError(text);
      toast.error(text);
    } finally {
      setUploadingImage(false);
    }
  };

  const selectedSlotWindow = useMemo(() => {
    const startOpt = selectableStartOptions.find((s) => s.value === selectedSlotStartTime);
    const endOpt = endTimeOptions.find(
      (e) => e.durationMinutes === selectedDurationMinutes,
    ) ?? endTimeOptions[0];
    if (!startOpt || !endOpt) return null;
    return {
      pickupStart: endOpt.pickupStart,
      pickupEnd: endOpt.pickupEnd,
      label: endOpt.rangeLabel,
      durationLabel: endOpt.durationLabel,
      isFuture: startOpt.isFuture,
    };
  }, [selectableStartOptions, selectedSlotStartTime, endTimeOptions, selectedDurationMinutes]);

  const conflictingListing = useMemo(() => {
    const checkWindow =
      isCreateMode || slotChangeEnabled
        ? selectedSlotWindow
        : existingListing
          ? {
              pickupStart: existingListing.pickupStart,
              pickupEnd: existingListing.pickupEnd,
            }
          : null;
    if (!checkWindow || !locationId) return null;

    const startMs = Date.parse(checkWindow.pickupStart);
    const endMs = Date.parse(checkWindow.pickupEnd);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return null;

    const normTitle = title.trim().toLowerCase();
    const matchProductId =
      creationMode === 'REUSE'
        ? selectedProductId
        : existingListing?.productId ?? '';

    return (
      allListings.find((l) => {
        if (l.archivedAt) return false;
        if (!['DRAFT', 'ACTIVE', 'PAUSED', 'SOLD_OUT'].includes(l.status)) {
          return false;
        }
        if (existingListing && l.id === existingListing.id) return false;
        if (initialReuseListingId && l.id === initialReuseListingId) return false;
        if (l.locationId !== locationId) return false;

        const sameProduct =
          (matchProductId && l.productId === matchProductId) ||
          (normTitle.length >= 3 && l.title.trim().toLowerCase() === normTitle);
        if (!sameProduct) return false;

        const otherStartMs = Date.parse(l.pickupStart);
        const otherEndMs = Date.parse(l.pickupEnd);
        if (!Number.isFinite(otherStartMs) || !Number.isFinite(otherEndMs)) return false;
        if (otherEndMs <= nowMs) return false;

        return otherStartMs < endMs && otherEndMs > startMs;
      }) ?? null
    );
  }, [
    allListings,
    isCreateMode,
    slotChangeEnabled,
    selectedSlotWindow,
    existingListing,
    locationId,
    title,
    creationMode,
    selectedProductId,
    initialReuseListingId,
    nowMs,
  ]);

  const showValidationError = (message: string, focusId?: string) => {
    setError(message);
    toast.error(message);
    requestAnimationFrame(() => {
      if (focusId) {
        const el = document.getElementById(focusId);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          if ('focus' in el && typeof (el as HTMLElement).focus === 'function') {
            (el as HTMLElement).focus();
          }
          return;
        }
      }
      errorBannerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  };

  const validateProductAndPricing = (minQty: number): boolean => {
    const cleanTitle = title.trim();
    const cleanDesc = description.trim();
    const cleanStorage = storageInstructions.trim();
    const cleanCollect = collectionInstructions.trim();

    if (isCreateMode && !locationId) {
      showValidationError('Select a store location first.', 'listing-location-select');
      return false;
    }
    if (isCreateMode && creationMode === 'REUSE' && !selectedProductId) {
      showValidationError('Choose a saved product or switch to Create New Product.', 'listing-saved-product');
      return false;
    }
    if (cleanTitle.length < 3 || cleanTitle.length > 120) {
      showValidationError('Product name must be between 3 and 120 characters.', 'listing-title-input');
      return false;
    }
    if (cleanDesc.length < 10 || cleanDesc.length > 800) {
      showValidationError('Description must be at least 10 characters so customers know what is included.', 'listing-description-input');
      return false;
    }
    if (cleanStorage.length < 5 || cleanStorage.length > 300) {
      setSafetyExpanded(true);
      showValidationError('Storage instructions must be between 5 and 300 characters.', 'listing-storage-input');
      return false;
    }
    if (cleanCollect.length < 5 || cleanCollect.length > 300) {
      setSafetyExpanded(true);
      showValidationError('Counter collection instructions must be between 5 and 300 characters.', 'listing-collection-input');
      return false;
    }
    if (!Number.isFinite(originalPricePaise) || originalPricePaise < 1100 || originalPricePaise > 1_000_000) {
      showValidationError('Original price must be between ₹11 and ₹10,000.', 'listing-original-price');
      return false;
    }
    if (!Number.isFinite(discountedPricePaise) || discountedPricePaise < 1000 || discountedPricePaise >= originalPricePaise) {
      showValidationError('Selling price must be at least ₹10 and strictly lower than original price.', 'listing-selling-price');
      return false;
    }
    if (!Number.isInteger(totalQty) || totalQty < minQty || totalQty > 1000) {
      showValidationError(`Total quantity must be a whole number of at least ${minQty}.`, 'listing-total-qty');
      return false;
    }
    if (!Number.isInteger(maxPerOrder) || maxPerOrder < 1 || maxPerOrder > 20) {
      showValidationError('Max per order must be between 1 and 20.', 'listing-max-order');
      return false;
    }
    return true;
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || uploadingImage) return;
    setError('');
    setSuccess('');

    if (!validateProductAndPricing(1)) return;
    const freshNowMs = Date.now();
    setNowMs(freshNowMs);
    if (!selectedSlotWindow || Date.parse(selectedSlotWindow.pickupStart) <= freshNowMs) {
      showValidationError(
        'Selected pickup start time is no longer in the future. Please pick the next available start time.',
        'listing-slot-start',
      );
      return;
    }
    if (conflictingListing) {
      showValidationError(
        `"${conflictingListing.title}" already has an active or draft listing for this pickup window at this counter. Edit the existing listing or choose a non-overlapping slot.`,
        'listing-slot-conflict',
      );
      return;
    }

    setSaving(true);
    try {
      const pickupStartMs = Date.parse(selectedSlotWindow.pickupStart);
      const pickupEndMs = Date.parse(selectedSlotWindow.pickupEnd);
      const preparedAt = new Date(
        Math.min(Date.now() - 5 * 60_000, pickupStartMs - 15 * 60_000),
      ).toISOString();
      const bestBefore = new Date(pickupEndMs + 2 * 3600_000).toISOString();
      const flashMsg = isRepublishMode
        ? `"${title.trim()}" is back live for the new pickup window.`
        : publishImmediately && verificationStatus === 'VERIFIED'
          ? `"${title.trim()}" published live.`
          : `"${title.trim()}" saved as draft.`;

      if (creationMode === 'REUSE' && selectedProductId) {
        if (updateSavedProductTemplate) {
          await apiFetch(`/merchant/products/${selectedProductId}`, {
            method: 'PATCH',
            body: JSON.stringify({
              title: title.trim(),
              description: description.trim(),
              category,
              listingType,
              dietaryType,
              portionLabel: portionLabel.trim() || null,
              imageUrl,
              allergens,
              dietaryTags,
              storageInstructions: storageInstructions.trim(),
              collectionInstructions: collectionInstructions.trim(),
            }),
          });
        }

        const createEndpoint = isRepublishMode
          ? `/merchant/listings/${initialReuseListingId}/republish`
          : '/merchant/listings';
        await apiFetch<{ id: string }>(createEndpoint, {
          method: 'POST',
          body: JSON.stringify({
            productId: selectedProductId,
            locationId,
            originalPricePaise,
            discountedPricePaise,
            totalQty,
            maxPerOrder,
            pickupStart: selectedSlotWindow.pickupStart,
            pickupEnd: selectedSlotWindow.pickupEnd,
            preparedAt,
            bestBefore,
            batchCode: batchCode.trim() || undefined,
            publishImmediately: publishImmediately && verificationStatus === 'VERIFIED',
          }),
        });
        navigate('/listings', {
          replace: true,
          state: { flash: flashMsg },
        });
        return;
      }

      const createEndpoint = isRepublishMode
        ? `/merchant/listings/${initialReuseListingId}/republish`
        : '/merchant/listings';
      await apiFetch<{ id: string }>(createEndpoint, {
        method: 'POST',
        body: JSON.stringify({
          locationId,
          title: title.trim(),
          description: description.trim(),
          category,
          listingType,
          dietaryType,
          portionLabel: portionLabel.trim() || undefined,
          imageUrl,
          originalPricePaise,
          discountedPricePaise,
          totalQty,
          maxPerOrder,
          pickupStart: selectedSlotWindow.pickupStart,
          pickupEnd: selectedSlotWindow.pickupEnd,
          preparedAt,
          bestBefore,
          allergens,
          dietaryTags,
          storageInstructions: storageInstructions.trim(),
          collectionInstructions: collectionInstructions.trim(),
          batchCode: batchCode.trim() || undefined,
          publishImmediately: publishImmediately && verificationStatus === 'VERIFIED',
        }),
      });
      navigate('/listings', {
        replace: true,
        state: { flash: flashMsg },
      });
    } catch (err: any) {
      showValidationError(err?.message || 'Unable to publish listing right now.');
    } finally {
      setSaving(false);
    }
  };

  const handleEditSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!existingListing || saving || uploadingImage) return;
    setError('');
    setSuccess('');

    const minQty = Math.max(1, existingListing.reservedQty + existingListing.collectedQty);
    if (!validateProductAndPricing(minQty)) return;

    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        title: title.trim(),
        description: description.trim(),
        category,
        listingType,
        portionLabel: portionLabel.trim() || undefined,
        imageUrl,
        originalPricePaise,
        discountedPricePaise,
        totalQty,
        maxPerOrder,
        storageInstructions: storageInstructions.trim(),
        collectionInstructions: collectionInstructions.trim(),
        batchCode: batchCode.trim() || undefined,
      };

      if (existingListing.reservedQty === 0) {
        payload.dietaryType = dietaryType;
        payload.allergens = allergens;
        payload.dietaryTags = dietaryTags;
      }

      if (slotChangeEnabled && selectedSlotWindow) {
        const freshNowMs = Date.now();
        setNowMs(freshNowMs);
        if (Date.parse(selectedSlotWindow.pickupStart) <= freshNowMs) {
          showValidationError(
            'Selected pickup start time is no longer in the future. Please choose a later slot.',
            'listing-slot-start',
          );
          setSaving(false);
          return;
        }
        const pickupEndMs = Date.parse(selectedSlotWindow.pickupEnd);
        payload.pickupStart = selectedSlotWindow.pickupStart;
        payload.pickupEnd = selectedSlotWindow.pickupEnd;
        payload.bestBefore = new Date(pickupEndMs + 2 * 3600_000).toISOString();
      }
      if (conflictingListing) {
        showValidationError(
          `"${conflictingListing.title}" already has an overlapping listing at this counter. Choose another slot instead of duplicating.`,
          'listing-slot-conflict',
        );
        setSaving(false);
        return;
      }

      await apiFetch(`/merchant/listings/${existingListing.id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });

      if (existingListing.productId && updateSavedProductTemplate) {
        await apiFetch(`/merchant/products/${existingListing.productId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            title: title.trim(),
            description: description.trim(),
            category,
            listingType,
            dietaryType,
            portionLabel: portionLabel.trim() || null,
            imageUrl,
            allergens,
            dietaryTags,
            storageInstructions: storageInstructions.trim(),
            collectionInstructions: collectionInstructions.trim(),
          }),
        });
      }

      const flashMsg = `"${title.trim()}" changes saved.`;
      navigate('/listings', {
        replace: true,
        state: { flash: flashMsg },
      });
    } catch (err: any) {
      showValidationError(err?.message || 'Unable to save changes to this listing.');
    } finally {
      setSaving(false);
    }
  };

  const handleLifecycleAction = async (
    action: 'publish' | 'pause' | 'resume' | 'withdraw' | 'archive',
  ) => {
    if (!existingListing || saving) return;
    setSaving(true);
    setDialogError('');
    setError('');
    setSuccess('');
    try {
      await apiFetch(`/merchant/listings/${existingListing.id}/${action}`, {
        method: 'POST',
      });
      setConfirmWithdrawOpen(false);
      setConfirmArchiveOpen(false);
      if (action === 'archive') {
        const msgText = `"${existingListing.title}" archived.`;
        toast.success(msgText);
        navigate('/listings', { replace: true, state: { flash: msgText } });
        return;
      }
      const msgText =
        action === 'publish'
          ? 'Listing published live.'
          : action === 'pause'
            ? 'Listing paused.'
            : action === 'resume'
              ? 'Listing resumed live.'
              : 'Listing withdrawn.';
      setSuccess(msgText);
      toast.success(msgText);
      await loadEditorData();
    } catch (err: any) {
      const text = err?.message || `Could not ${action} listing.`;
      setDialogError(text);
      setError(text);
      toast.error(text);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-10 w-48 animate-pulse rounded-xl bg-white" />
        <div className="h-96 animate-pulse rounded-2xl border border-[#E4DDD0] bg-white" />
      </div>
    );
  }

  if (loadError) {
    return (
      <div role="alert" className="space-y-4 rounded-2xl bg-white p-6 text-sm">
        <p>{loadError}</p>
        <button type="button" className="rounded-xl bg-[#0B5D3B] px-4 py-3 font-bold text-white"
          onClick={() => void loadEditorData()}>Retry</button>
        <Link className="ml-4 underline" to="/listings">Back to Listings</Link>
      </div>
    );
  }

  const discountPct =
    originalPricePaise > 0 && discountedPricePaise < originalPricePaise
      ? calculateDiscountPercent(originalPricePaise, discountedPricePaise)
      : 0;

  const isExpiredOrArchivedEdit = Boolean(
    existingListing && (isListingExpired(existingListing) || existingListing.archivedAt),
  );
  const slotLockedByOrders = Boolean(existingListing && existingListing.reservedQty > 0);

  return (
    <div className="space-y-6">
      {/* Top Breadcrumb & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            to="/listings"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#D8D0C2] bg-white px-3 py-2 text-xs font-bold text-[#18221D] hover:bg-stone-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Listings
          </Link>
          <div>
            <h1 className="text-xl font-extrabold tracking-tight text-[#18221D]">
              {isRepublishMode
                ? 'Schedule New Batch'
                : isCreateMode
                  ? 'Create Surplus Listing'
                  : existingListing?.title ?? 'Manage Listing'}
            </h1>
            <p className="text-xs text-stone-600">
              {isRepublishMode
                ? 'Creates a new offer from this past batch for an upcoming pickup window.'
                : isCreateMode
                  ? 'Reuse a saved product or create a new item and set any start and end time in 15-minute intervals.'
                  : 'Update stock, price, or product details while protecting confirmed customer reservations.'}
            </p>
          </div>
        </div>

        {!isCreateMode && existingListing && !isExpiredOrArchivedEdit && (
          <div className="flex flex-wrap items-center gap-2">
            {existingListing.status === 'DRAFT' && verificationStatus === 'VERIFIED' && (
              <AsyncButton
                type="button"
                busy={saving}
                busyLabel="Publishing..."
                icon={<Rocket className="h-3.5 w-3.5" />}
                onClick={() => void handleLifecycleAction('publish')}
                className="rounded-xl bg-[#0B5D3B] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#08452B]"
              >
                Publish Live
              </AsyncButton>
            )}
            {existingListing.status !== 'DRAFT' && existingListing.status !== 'MODERATED_BLOCKED' && (
              <AsyncButton
                type="button"
                busy={saving}
                busyLabel={existingListing.status === 'PAUSED' ? 'Resuming...' : 'Pausing...'}
                icon={
                  existingListing.status === 'PAUSED' ? (
                    <Play className="h-3.5 w-3.5 text-[#0B5D3B]" />
                  ) : (
                    <Pause className="h-3.5 w-3.5 text-amber-700" />
                  )
                }
                onClick={() =>
                  void handleLifecycleAction(
                    existingListing.status === 'PAUSED' ? 'resume' : 'pause',
                  )
                }
                className="rounded-xl border border-[#D8D0C2] bg-white px-3.5 py-2 text-xs font-bold text-[#18221D] hover:bg-stone-50"
              >
                {existingListing.status === 'PAUSED' ? 'Resume Live' : 'Pause Listing'}
              </AsyncButton>
            )}
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                setDialogError('');
                setConfirmWithdrawOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-white px-3.5 py-2 text-xs font-bold text-red-700 hover:bg-red-50 disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" /> Withdraw
            </button>
          </div>
        )}
      </div>

      {error && (
        <div
          ref={errorBannerRef}
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-900"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {success && (
        <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-950">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#0B5D3B]" />
          <span>{success}</span>
        </div>
      )}

      {/* Read-Only + Republish Mode for Expired / Archived Historical Listings */}
      {!isCreateMode && existingListing && isExpiredOrArchivedEdit ? (
        <div className="rounded-2xl border border-[#E4DDD0] bg-white p-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-stone-100 pb-5">
            <div className="flex gap-4">
              <img
                src={existingListing.imageUrl}
                alt={existingListing.title}
                className="h-24 w-24 rounded-2xl border border-stone-200 bg-[#FAF7F2] object-cover"
              />
              <div>
                <span className="rounded-full bg-stone-100 px-2.5 py-0.5 text-[11px] font-bold text-stone-700">
                  {formatListingStatusLabel(
                    existingListing.archivedAt ? 'WITHDRAWN' : existingListing.status,
                  )}
                  {existingListing.archivedAt ? ' · Archived' : ''}
                </span>
                <h2 className="mt-1.5 text-lg font-extrabold text-[#18221D]">
                  {existingListing.title}
                </h2>
                <p className="mt-0.5 text-xs text-stone-600">{existingListing.description}</p>
                <div className="mt-2 flex flex-wrap gap-3 text-xs text-stone-500">
                  <span>{existingListing.locationName ?? 'Store counter'}</span>
                  <span>
                    {formatIstDate(existingListing.pickupStart)},{' '}
                    {formatIstTimeRange(existingListing.pickupStart, existingListing.pickupEnd)}
                  </span>
                  <span>
                    {existingListing.collectedQty} collected · {existingListing.reservedQty} reserved
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {!existingListing.archivedAt && (
                <button
                  type="button"
                  onClick={() => setConfirmArchiveOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#D8D0C2] bg-white px-4 py-2.5 text-xs font-bold text-stone-700 hover:bg-stone-50"
                >
                  <Archive className="h-4 w-4" /> Archive Old Listing
                </button>
              )}
              <Link
                to={`/listings/new?reuseListingId=${existingListing.id}`}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B5D3B] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#08452B]"
              >
                <RotateCcw className="h-4 w-4" /> Bring Live Again for a New Pickup Slot
              </Link>
            </div>
          </div>

              <div className="mt-4 rounded-xl bg-[#FAF7F2] p-4 text-xs text-stone-700">
            Finished pickup batches stay locked to preserve historical customer orders and financial records. Click{' '}
            <strong>Schedule Again</strong> above to create a new offer using the same saved product name and image.
          </div>
        </div>
      ) : (
        <form
          noValidate
          onSubmit={isCreateMode ? handleCreateSubmit : handleEditSave}
          className="grid grid-cols-1 gap-6 lg:grid-cols-12"
        >
          {/* Main Structured Form */}
          <div className="space-y-5 lg:col-span-8">
            {isRepublishMode && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#CBE2D2] bg-[#EFF7F1] px-4 py-3 text-xs text-[#0B5D3B]">
                <span>
                  Scheduling a fresh pickup window using this saved batch’s product details. Past orders remain intact.
                </span>
                <Link
                  to="/listings/new"
                  className="font-bold underline underline-offset-2 hover:text-[#08452B]"
                >
                  Create a separate new listing instead
                </Link>
              </div>
            )}

            {/* Mode Switcher when creating (not republishing) */}
            {isCreateMode && !isRepublishMode && (
              <section className="rounded-2xl border border-[#E4DDD0] bg-white p-5">
                <h2 className="text-sm font-extrabold text-[#18221D]">
                  1. Product Selection
                </h2>
                <p className="mt-0.5 text-xs text-stone-500">
                  Select a saved product to reuse its photo and description, or create a new item for your catalogue.
                </p>

                <div className="mt-3 grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={products.length === 0}
                    onClick={() => {
                      setCreationMode('REUSE');
                      if (!selectedProductId && products[0]) {
                        handleSelectSavedProduct(products[0].id);
                      }
                    }}
                    className={`rounded-xl border px-4 py-3 text-left transition ${
                      creationMode === 'REUSE'
                        ? 'border-[#0B5D3B] bg-emerald-50/70 text-[#0B5D3B]'
                        : 'border-[#E4DDD0] bg-[#FAF7F2] text-stone-700 hover:bg-stone-100 disabled:opacity-50'
                    }`}
                  >
                    <div className="text-xs font-extrabold">Reuse Existing Product</div>
                    <div className="mt-0.5 text-[11px] text-stone-500">
                      {products.length > 0
                        ? `${products.length} saved product${products.length === 1 ? '' : 's'} ready`
                        : 'No saved products yet'}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setCreationMode('NEW');
                      setSelectedProductId('');
                    }}
                    className={`rounded-xl border px-4 py-3 text-left transition ${
                      creationMode === 'NEW'
                        ? 'border-[#0B5D3B] bg-emerald-50/70 text-[#0B5D3B]'
                        : 'border-[#E4DDD0] bg-[#FAF7F2] text-stone-700 hover:bg-stone-100'
                    }`}
                  >
                    <div className="text-xs font-extrabold">Create New Product</div>
                    <div className="mt-0.5 text-[11px] text-stone-500">
                      Save details & image for daily reuse
                    </div>
                  </button>
                </div>

                {creationMode === 'REUSE' && products.length > 0 && (
                  <div className="mt-4 space-y-3">
                    <label className="block text-xs font-bold text-[#18221D]">
                      Choose Saved Product
                      <select
                        id="listing-saved-product"
                        value={selectedProductId}
                        onChange={(e) => handleSelectSavedProduct(e.target.value)}
                        className="mt-1.5 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2.5 text-xs font-semibold text-[#18221D]"
                      >
                        <option value="">Select a product...</option>
                        {products.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.title}
                            {p.portionLabel ? ` (${p.portionLabel})` : ''} ·{' '}
                            {formatListingCategoryLabel(p.category)}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-stone-700">
                      <input
                        type="checkbox"
                        checked={updateSavedProductTemplate}
                        onChange={(e) => setUpdateSavedProductTemplate(e.target.checked)}
                        className="h-3.5 w-3.5 accent-[#0B5D3B]"
                      />
                      Edit saved product details & photo too
                    </label>
                  </div>
                )}
              </section>
            )}

            {/* Existing Listing Inventory Summary */}
            {!isCreateMode && existingListing && (
              <section className="rounded-2xl border border-[#E4DDD0] bg-white p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-extrabold text-[#18221D]">
                      Live Inventory Summary
                    </h2>
                    <p className="text-xs text-stone-500">
                      Confirmed pickup window: {formatIstDate(existingListing.pickupStart)},{' '}
                      {formatIstTimeRange(existingListing.pickupStart, existingListing.pickupEnd)}
                    </p>
                  </div>
                  <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-[#0B5D3B]">
                    {formatListingStatusLabel(existingListing.status)}
                  </span>
                </div>
                <div className="mt-3 grid grid-cols-4 gap-2 text-center">
                  <div className="rounded-xl bg-[#FAF7F2] p-2.5">
                    <div className="text-[11px] font-semibold text-stone-500">Available</div>
                    <div className="text-base font-extrabold text-[#0B5D3B]">
                      {existingListing.availableQty}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#FAF7F2] p-2.5">
                    <div className="text-[11px] font-semibold text-stone-500">Reserved</div>
                    <div className="text-base font-extrabold text-[#18221D]">
                      {existingListing.reservedQty}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#FAF7F2] p-2.5">
                    <div className="text-[11px] font-semibold text-stone-500">Collected</div>
                    <div className="text-base font-extrabold text-[#18221D]">
                      {existingListing.collectedQty}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#FAF7F2] p-2.5">
                    <div className="text-[11px] font-semibold text-stone-500">Total</div>
                    <div className="text-base font-extrabold text-[#18221D]">
                      {existingListing.totalQty}
                    </div>
                  </div>
                </div>
                {existingListing.productId && (
                  <label className="mt-3 inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-stone-700">
                    <input
                      type="checkbox"
                      checked={updateSavedProductTemplate}
                      onChange={(e) => setUpdateSavedProductTemplate(e.target.checked)}
                      className="h-3.5 w-3.5 accent-[#0B5D3B]"
                    />
                    Also update the reusable product template for future listings (does not affect past orders)
                  </label>
                )}
              </section>
            )}

            {/* Section 2: Product Identity & Food Safety */}
            {(!isCreateMode || creationMode === 'NEW' || updateSavedProductTemplate || !selectedProductId) && (
              <section className="space-y-4 rounded-2xl border border-[#E4DDD0] bg-white p-5">
                <div>
                  <h2 className="text-sm font-extrabold text-[#18221D]">
                    {isCreateMode ? '2. Product Details & Photo' : 'Product Details & Photo'}
                  </h2>
                  <p className="text-xs text-stone-500">
                    Clear itemized food names, portions, allergens, and photos build customer trust.
                  </p>
                </div>

                {/* Dietary Classification */}
                <div>
                  <div className="text-xs font-bold text-[#18221D]">Food Classification</div>
                  <div className="mt-1.5 grid grid-cols-3 gap-2">
                    {DIETARY_TYPES.map((dt) => (
                      <button
                        key={dt}
                        type="button"
                        disabled={slotLockedByOrders}
                        onClick={() => handleSwitchDietaryType(dt)}
                        className={`rounded-xl border px-3 py-2 text-xs font-bold transition disabled:opacity-60 ${
                          dietaryType === dt
                            ? dt === 'VEG'
                              ? 'border-[#0B5D3B] bg-[#0B5D3B] text-white'
                              : dt === 'EGG'
                                ? 'border-amber-600 bg-amber-500 text-white'
                                : 'border-red-700 bg-red-700 text-white'
                            : 'border-[#D8D0C2] bg-[#FAF7F2] text-stone-700'
                        }`}
                      >
                        {formatDietaryTypeLabel(dt)}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block text-xs font-bold text-[#18221D]">
                    Product Name
                    <input
                      id="listing-title-input"
                      required
                      minLength={3}
                      maxLength={120}
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="e.g. Black Forest Pastries"
                      className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2.5 text-xs font-medium"
                    />
                  </label>
                  <label className="block text-xs font-bold text-[#18221D]">
                    Portion Size
                    <input
                      value={portionLabel}
                      onChange={(e) => setPortionLabel(e.target.value)}
                      placeholder="e.g. Box of 2 slices (~250g)"
                      className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2.5 text-xs font-medium"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block text-xs font-bold text-[#18221D]">
                    Category
                    <select
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2.5 text-xs font-semibold"
                    >
                      {LISTING_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {formatListingCategoryLabel(c)}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block text-xs font-bold text-[#18221D]">
                    Item Format
                    <select
                      value={listingType}
                      onChange={(e) => setListingType(e.target.value as ListingType)}
                      className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2.5 text-xs font-semibold"
                    >
                      {LISTING_TYPES.map((lt) => (
                        <option key={lt} value={lt}>
                          {LISTING_TYPE_LABELS[lt]}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <label className="block text-xs font-bold text-[#18221D]">
                  Description
                  <textarea
                    id="listing-description-input"
                    required
                    minLength={10}
                    maxLength={800}
                    rows={3}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Describe contents, freshness, and exact items included..."
                    className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 text-xs font-medium"
                  />
                </label>

                {/* Image Upload & Deduplicated Media Library */}
                <div className="space-y-3 rounded-2xl border border-[#E4DDD0] bg-[#FAF7F2] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold text-[#18221D]">
                        Product Photograph
                      </div>
                      <div className="text-[11px] text-stone-500">
                        Upload once (JPEG, PNG, or WebP) or select from your saved gallery below.
                      </div>
                    </div>
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[#0B5D3B] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#08452B]">
                      <Upload className="h-3.5 w-3.5" />
                      {uploadingImage ? 'Uploading...' : 'Upload Photo'}
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        disabled={uploadingImage}
                        onChange={(e) => void handleImageFileSelect(e)}
                        className="sr-only"
                      />
                    </label>
                  </div>

                  {dedupNotice && (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] font-semibold text-emerald-900">
                      {dedupNotice}
                    </div>
                  )}

                  {mediaLibrary.length > 0 && (
                    <div>
                      <div className="text-[11px] font-bold text-stone-600">
                        Your Uploaded Photos
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-2">
                        {mediaLibrary.slice(0, 10).map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => setImageUrl(m.url)}
                            className={`overflow-hidden rounded-xl border-2 transition ${
                              imageUrl === m.url
                                ? 'border-[#0B5D3B] ring-2 ring-[#0B5D3B]/30'
                                : 'border-transparent opacity-85 hover:opacity-100'
                            }`}
                            title={m.originalFilename}
                          >
                            <img
                              src={m.url}
                              alt={m.originalFilename}
                              className="h-14 w-14 bg-white object-cover"
                            />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div>
                    <div className="text-[11px] font-bold text-stone-600">
                      Or Quick Category Illustrations
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-2">
                      {PRESET_FOOD_IMAGES.map((preset) => (
                        <button
                          key={preset.url}
                          type="button"
                          onClick={() => setImageUrl(preset.url)}
                          className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-semibold ${
                            imageUrl === preset.url
                              ? 'border-[#0B5D3B] bg-emerald-50 text-[#0B5D3B]'
                              : 'border-[#D8D0C2] bg-white text-stone-700'
                          }`}
                        >
                          <ImagePlus className="h-3.5 w-3.5" />
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Collapsible Food Safety, Allergens & Instructions */}
                <CollapsibleSection
                  title="Allergens, Dietary Labels & Storage Instructions"
                  subtitle="Defaults pre-filled cleanly — expand to adjust allergens or instructions."
                  badge={`${allergens.length} allergens`}
                  open={safetyExpanded}
                  onToggle={setSafetyExpanded}
                >
                  <div className="space-y-4">
                    <div>
                      <div className="flex items-center justify-between text-xs font-bold text-[#18221D]">
                        <span>Allergens</span>
                        {slotLockedByOrders && (
                          <span className="text-[11px] font-medium text-amber-700">
                            Locked while active orders exist
                          </span>
                        )}
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {ALLERGENS.map((a) => (
                          <button
                            key={a}
                            type="button"
                            disabled={slotLockedByOrders}
                            onClick={() => toggleAllergen(a)}
                            className={`rounded-lg border px-2.5 py-1 text-xs font-semibold disabled:opacity-60 ${
                              allergens.includes(a)
                                ? 'border-amber-600 bg-amber-100 text-amber-950'
                                : 'border-[#D8D0C2] bg-white text-stone-700'
                            }`}
                          >
                            {formatAllergenLabel(a)}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <div className="text-xs font-bold text-[#18221D]">Dietary Labels</div>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {DIETARY_TAGS.map((tag) => (
                          <button
                            key={tag}
                            type="button"
                            disabled={slotLockedByOrders}
                            onClick={() => toggleDietaryTag(tag)}
                            className={`rounded-lg border px-2.5 py-1 text-xs font-semibold disabled:opacity-60 ${
                              dietaryTags.includes(tag)
                                ? 'border-[#0B5D3B] bg-emerald-100 text-[#0B5D3B]'
                                : 'border-[#D8D0C2] bg-white text-stone-700'
                            }`}
                          >
                            {formatDietaryTagLabel(tag)}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <label className="block text-xs font-bold text-[#18221D]">
                        Storage Instructions
                        <input
                          id="listing-storage-input"
                          required
                          minLength={5}
                          maxLength={300}
                          value={storageInstructions}
                          onChange={(e) => setStorageInstructions(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 text-xs font-medium"
                        />
                      </label>
                      <label className="block text-xs font-bold text-[#18221D]">
                        Counter Collection Instructions
                        <input
                          id="listing-collection-input"
                          required
                          minLength={5}
                          maxLength={300}
                          value={collectionInstructions}
                          onChange={(e) => setCollectionInstructions(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 text-xs font-medium"
                        />
                      </label>
                    </div>
                  </div>
                </CollapsibleSection>
              </section>
            )}

            {/* Section 3: Daily Pricing, Quantity & Pickup Window */}
            <section className="space-y-4 rounded-2xl border border-[#E4DDD0] bg-white p-5">
              <div>
                <h2 className="text-sm font-extrabold text-[#18221D]">
                  {isCreateMode ? '3. Daily Pricing, Stock & Pickup Slot' : 'Pricing, Stock & Pickup Slot'}
                </h2>
                <p className="text-xs text-stone-500">
                  Choose a pickup window from 15 minutes to 12 hours, in 15-minute steps. The window locks once an order is confirmed.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block text-xs font-bold text-[#18221D]">
                  Store Location
                  <select
                    id="listing-location-select"
                    disabled={!isCreateMode}
                    value={locationId}
                    onChange={(e) => setLocationId(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2.5 text-xs font-semibold disabled:opacity-70"
                  >
                    {locations.map((loc) => (
                      <option key={loc.id} value={loc.id}>
                        {loc.name} · {loc.neighborhood}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block text-xs font-bold text-[#18221D]">
                  Optional Batch / Lot Code
                  <input
                    value={batchCode}
                    onChange={(e) => setBatchCode(e.target.value)}
                    placeholder="e.g. EVENING-01"
                    className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2.5 text-xs font-medium"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <label className="block text-xs font-bold text-[#18221D]">
                  Selling Price (₹)
                  <input
                    id="listing-selling-price"
                    type="number"
                    min={10}
                    max={10000}
                    step="0.01"
                    required
                    value={discountedRupees}
                    onChange={(e) => setDiscountedRupees(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 text-xs font-bold text-[#0B5D3B]"
                  />
                </label>
                <label className="block text-xs font-bold text-[#18221D]">
                  Original Price (₹)
                  <input
                    id="listing-original-price"
                    type="number"
                    min={11}
                    max={10000}
                    step="0.01"
                    required
                    value={originalRupees}
                    onChange={(e) => setOriginalRupees(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 text-xs font-semibold"
                  />
                </label>
                <label className="block text-xs font-bold text-[#18221D]">
                  Total Quantity
                  <input
                    id="listing-total-qty"
                    type="number"
                    min={existingListing ? Math.max(1, existingListing.reservedQty + existingListing.collectedQty) : 1}
                    max={1000}
                    required
                    value={totalQty}
                    onChange={(e) => setTotalQty(Number(e.target.value))}
                    className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 text-xs font-bold"
                  />
                </label>
                <label className="block text-xs font-bold text-[#18221D]">
                  Max Per Order
                  <input
                    id="listing-max-order"
                    type="number"
                    min={1}
                    max={20}
                    required
                    value={maxPerOrder}
                    onChange={(e) => setMaxPerOrder(Number(e.target.value))}
                    className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 text-xs font-semibold"
                  />
                </label>
              </div>

              {/* 15-Minute Interval IST Pickup Start & End Time Selector */}
              <div className="space-y-3 rounded-2xl border border-[#E4DDD0] bg-[#FAF7F2] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-extrabold text-[#18221D]">
                      Pickup Window (15-minute intervals · IST)
                    </div>
                    <div className="text-[11px] text-stone-500">
                      Set any pickup start time and end time on 15-minute intervals.
                    </div>
                  </div>

                  {!isCreateMode && existingListing && (
                    slotLockedByOrders ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-3 py-1 text-[11px] font-bold text-amber-900">
                        <Lock className="h-3 w-3" /> Locked by reservation
                      </span>
                    ) : (
                      <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-bold text-[#0B5D3B]">
                        <input
                          type="checkbox"
                          checked={slotChangeEnabled}
                          onChange={(e) => setSlotChangeEnabled(e.target.checked)}
                          className="h-3.5 w-3.5 accent-[#0B5D3B]"
                        />
                        Change pickup slot
                      </label>
                    )
                  )}
                </div>

                {!isCreateMode && !slotChangeEnabled && existingListing && (
                  <div className="rounded-xl border border-[#D8D0C2] bg-white px-3.5 py-2.5 text-xs font-semibold text-[#18221D]">
                    Current pickup window{' '}
                    <strong>
                      {formatIstDateTime(existingListing.pickupStart)} –{' '}
                      {formatIstTimeRange(existingListing.pickupStart, existingListing.pickupEnd)}
                    </strong>
                    {slotLockedByOrders && (
                      <span className="mt-1 block text-[11px] font-normal text-stone-600">
                        A customer has reserved this batch. You cannot change the pickup time while it is reserved.
                      </span>
                    )}
                  </div>
                )}

                {(isCreateMode || (slotChangeEnabled && !slotLockedByOrders)) && (
                  <>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setSlotDateKey(todayKey)}
                        className={`rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
                          slotDateKey === todayKey
                            ? 'bg-[#0B5D3B] text-white'
                            : 'border border-[#D8D0C2] bg-white text-stone-700'
                        }`}
                      >
                        Today ({formatIstDate(new Date())})
                      </button>
                      <button
                        type="button"
                        onClick={() => setSlotDateKey(tomorrowKey)}
                        className={`rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
                          slotDateKey === tomorrowKey
                            ? 'bg-[#0B5D3B] text-white'
                            : 'border border-[#D8D0C2] bg-white text-stone-700'
                        }`}
                      >
                        Tomorrow ({formatIstDate(new Date(Date.now() + 86400_000))})
                      </button>
                    </div>

                    {selectableStartOptions.length === 0 ? (
                      <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                        All 15-minute start intervals for today have passed. Switch to Tomorrow above.
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <label className="block text-xs font-bold text-[#18221D]">
                          Start Time (IST · 15-min steps)
                          <select
                            id="listing-slot-start"
                            value={selectedSlotStartTime}
                            onChange={(e) => setSelectedSlotStartTime(e.target.value)}
                            className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-white px-3 py-2 text-xs font-bold text-[#18221D]"
                          >
                            {selectableStartOptions.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="block text-xs font-bold text-[#18221D]">
                          End Time (IST · 15-min steps)
                          <select
                            value={selectedDurationMinutes}
                            onChange={(e) => setSelectedDurationMinutes(Number(e.target.value))}
                            className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-white px-3 py-2 text-xs font-bold text-[#0B5D3B]"
                          >
                            {endTimeOptions.map((opt) => (
                              <option key={opt.durationMinutes} value={opt.durationMinutes}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                    )}

                    {selectedSlotWindow && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#CBE2D2] bg-[#EFF7F1] px-3.5 py-2 text-xs font-bold text-[#0B5D3B]">
                        <span className="inline-flex items-center gap-1.5">
                          <Clock className="h-3.5 w-3.5 shrink-0" />
                          Selected window:{' '}
                          {slotDateKey === todayKey
                            ? `Today (${formatIstDate(new Date())})`
                            : `Tomorrow (${formatIstDate(new Date(Date.now() + 86400_000))})`}
                          , {selectedSlotWindow.label}
                        </span>
                        <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-extrabold text-[#0B5D3B]">
                          {selectedSlotWindow.durationLabel}
                        </span>
                      </div>
                    )}

                    {conflictingListing && (
                      <div
                        id="listing-slot-conflict"
                        role="alert"
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="font-extrabold">
                            Duplicate slot detected for this counter
                          </div>
                          <p className="mt-0.5 text-[11px]">
                            "{conflictingListing.title}" is already scheduled at{' '}
                            {formatIstTimeRange(
                              conflictingListing.pickupStart,
                              conflictingListing.pickupEnd,
                            )}
                            . Update the existing listing instead of creating a duplicate, or choose another time/branch.
                          </p>
                        </div>
                        <Link
                          to={`/listings/${conflictingListing.id}`}
                          className="shrink-0 rounded-lg bg-[#0B5D3B] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#08452B]"
                        >
                          Edit Existing Listing →
                        </Link>
                      </div>
                    )}
                  </>
                )}
              </div>

              {isCreateMode && verificationStatus === 'VERIFIED' && (
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-[#18221D]">
                  <input
                    type="checkbox"
                    checked={publishImmediately}
                    onChange={(e) => setPublishImmediately(e.target.checked)}
                    className="h-4 w-4 accent-[#0B5D3B]"
                  />
                  Publish live immediately after saving (uncheck to save as Draft)
                </label>
              )}

              {error && (
                <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-900">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-3 border-t border-stone-100 pt-4">
                <Link
                  to="/listings"
                  className={`rounded-xl border border-[#D8D0C2] bg-white px-4 py-2.5 text-xs font-bold text-stone-700 hover:bg-stone-50 ${
                    saving ? 'pointer-events-none opacity-50' : ''
                  }`}
                >
                  Cancel
                </Link>
                <AsyncButton
                  type="submit"
                  busy={saving}
                  busyLabel={
                    isRepublishMode
                      ? publishImmediately && verificationStatus === 'VERIFIED'
                        ? 'Republishing...'
                        : 'Saving Draft...'
                      : isCreateMode
                        ? publishImmediately && verificationStatus === 'VERIFIED'
                          ? 'Publishing...'
                          : 'Saving Draft...'
                        : 'Saving Changes...'
                  }
                  disabled={uploadingImage}
                  icon={<Save className="h-4 w-4" />}
                  className="rounded-xl bg-[#0B5D3B] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#08452B]"
                >
                  {isRepublishMode
                    ? publishImmediately && verificationStatus === 'VERIFIED'
                      ? 'Publish New Slot'
                      : 'Save Draft Listing'
                    : isCreateMode
                      ? publishImmediately && verificationStatus === 'VERIFIED'
                        ? 'Publish Listing'
                        : 'Save Draft Listing'
                      : 'Save Changes'}
                </AsyncButton>
              </div>
            </section>
          </div>

          {/* Right Column: Live Storefront Product Preview */}
          <div className="lg:col-span-4">
            <div className="sticky top-6 space-y-4 rounded-2xl border border-[#E4DDD0] bg-white p-5">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-stone-400">
                  Customer Listing Preview
                </div>
                <p className="text-xs text-stone-500">
                  How this item appears inside your public storefront.
                </p>
              </div>

              <div className="overflow-hidden rounded-2xl border border-[#E4DDD0] bg-[#FAF7F2]">
                <div className="relative h-44 bg-stone-100">
                  <img
                    src={imageUrl || '/assets/food-bakery.svg'}
                    alt={title || 'Product preview'}
                    className="h-full w-full object-cover"
                  />
                  {discountPct > 0 && (
                    <span className="absolute top-3 left-3 rounded-full bg-[#0B5D3B] px-2.5 py-1 text-[11px] font-extrabold text-white">
                      {discountPct}% off
                    </span>
                  )}
                  <span className="absolute top-3 right-3 rounded-full bg-white/95 px-2.5 py-1 text-[11px] font-bold text-[#18221D]">
                    {totalQty} left
                  </span>
                </div>

                <div className="space-y-2.5 p-4">
                  <div className="flex items-center justify-between gap-2 text-[11px] font-bold">
                    <span className="text-[#0B5D3B]">
                      {formatListingCategoryLabel(category)}
                    </span>
                    <span className="rounded-full bg-white px-2 py-0.5 text-stone-700">
                      {formatDietaryTypeLabel(dietaryType)}
                    </span>
                  </div>

                  <div>
                    <h3 className="text-base font-extrabold text-[#18221D]">
                      {title.trim() || 'Product Name'}
                    </h3>
                    {portionLabel.trim() && (
                      <p className="text-xs text-stone-600">{portionLabel}</p>
                    )}
                  </div>

                  <p className="line-clamp-2 text-xs text-stone-600">
                    {description.trim() || 'Product description appears here.'}
                  </p>

                  <div className="flex items-baseline justify-between border-t border-[#E4DDD0] pt-3">
                    <div>
                      <span className="text-lg font-extrabold text-[#0B5D3B]">
                        {formatInr(Math.max(0, discountedPricePaise || 0))}
                      </span>
                      {originalPricePaise > discountedPricePaise && (
                        <span className="ml-1.5 text-xs text-stone-400 line-through">
                          {formatInr(originalPricePaise)}
                        </span>
                      )}
                      <div className="text-[10px] text-stone-500">
                        + platform fee at checkout
                      </div>
                    </div>

                    <div className="text-right text-[11px] font-semibold text-stone-700">
                      {selectedSlotWindow && (isCreateMode || slotChangeEnabled)
                        ? selectedSlotWindow.label
                        : existingListing
                          ? formatIstTimeRange(
                              existingListing.pickupStart,
                              existingListing.pickupEnd,
                            )
                          : 'Select slot'}
                    </div>
                  </div>
                </div>
              </div>

              <div className="rounded-xl bg-[#FAF7F2] p-3 text-[11px] text-stone-600">
                <div>
                  <strong>Counter:</strong> {selectedLocation?.name ?? 'Select store location'}
                </div>
                <div className="mt-1">
                  <strong>Allergens:</strong>{' '}
                  {allergens.map((a) => formatAllergenLabel(a)).join(', ')}
                </div>
              </div>
            </div>
          </div>
        </form>
      )}

      <ConfirmDialog
        open={confirmWithdrawOpen}
        title="Withdraw this listing?"
        message="This removes the listing from customer discovery immediately. Already confirmed orders stay active for pickup."
        confirmLabel="Withdraw Listing"
        cancelLabel="Cancel"
        tone="danger"
        busy={saving}
        error={dialogError || undefined}
        onConfirm={() => void handleLifecycleAction('withdraw')}
        onCancel={() => {
          setDialogError('');
          setConfirmWithdrawOpen(false);
        }}
      />

      <ConfirmDialog
        open={confirmArchiveOpen}
        title="Archive this historical listing?"
        message="Archived listings stay out of your daily inventory while keeping historical order records intact."
        confirmLabel="Archive"
        cancelLabel="Cancel"
        tone="primary"
        busy={saving}
        error={dialogError || undefined}
        onConfirm={() => void handleLifecycleAction('archive')}
        onCancel={() => {
          setDialogError('');
          setConfirmArchiveOpen(false);
        }}
      />
    </div>
  );
}
