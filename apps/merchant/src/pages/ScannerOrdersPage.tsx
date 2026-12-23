import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  Calendar,
  Camera,
  CheckCircle2,
  Clock,
  HelpCircle,
  QrCode,
  RefreshCw,
  Search,
  ShieldAlert,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import {
  formatAllergenLabel,
  formatInr,
  formatIstDate,
  formatIstDateTime,
  formatIstTimeRange,
  formatOrderStatusLabel,
  ORDER_FILTER_OPTIONS,
} from '@dezzlr/shared';
import { ActionDialog, AsyncButton, useToast } from '@dezzlr/shared-ui';
import { ApiError, apiFetch } from '../lib/api';
import { useMerchantI18n } from '../lib/i18n';

interface MerchantOrder {
  id: string;
  orderNumber: string;
  customerName: string;
  locationName: string;
  status: string;
  originStatus?: string | null;
  displayStatus?: string;
  displayStatusLabel?: string;
  refundBadge?: 'Refunded' | 'Refunding' | null;
  statusSummaryNote?: string | null;
  foodSubtotalPaise: number;
  platformFeePaise?: number;
  platformFeeTaxPaise?: number;
  totalPayablePaise?: number;
  reservationFeePaise?: number;
  amountCollectedByDezzlrPaise: number;
  dezzlrReceiptNumber: string | null;
  pickupSlotStart?: string | null;
  pickupSlotEnd?: string | null;
  confirmedAt: string | null;
  collectedAt: string | null;
  createdAt: string;
  items: Array<{ id: string; listingId: string; title: string; quantity: number }>;
}

interface QrInspectResult {
  orderId: string;
  orderNumber: string;
  status: string;
  locationName: string;
  customerName: string;
  prepaid?: boolean;
  paymentStatusLabel?: string;
  foodSubtotalPaise: number;
  platformFeePaise?: number;
  amountChargedPaise?: number;
  reservationFeePaidPaise: number;
  dezzlrReceiptNumber: string | null;
  pickupSlotStart?: string | null;
  pickupSlotEnd?: string | null;
  items: Array<{
    listingId: string;
    title: string;
    quantity: number;
    lineTotalPaise: number;
    foodSafety?: { allergens?: string[]; storageInstructions?: string };
  }>;
}

interface CollectResult {
  orderId: string;
  orderNumber: string;
  status: string;
  settlementOutcome?: string;
  prepaid?: boolean;
  paymentStatusLabel?: string;
  collectedAt: string;
  customerName: string;
  foodSubtotalPaise: number;
  platformFeePaise?: number;
  amountChargedPaise?: number;
  items: Array<{ listingId: string; title: string; quantity: number }>;
}

function firstNameOnly(fullName: string): string {
  const part = fullName.trim().split(/\s+/)[0];
  return part || fullName;
}

function statusBadgeClass(displayStatus: string): string {
  switch (displayStatus) {
    case 'CONFIRMED':
      return 'bg-emerald-100 text-emerald-900';
    case 'COLLECTED':
      return 'bg-teal-100 text-teal-900';
    case 'RESERVED':
    case 'FEE_PENDING':
    case 'PAYMENT_PENDING':
      return 'bg-amber-100 text-amber-900';
    case 'NO_SHOW_FORFEITED':
      return 'bg-rose-100 text-rose-900';
    case 'MERCHANT_CANCELLED':
    case 'FOOD_SAFETY_BLOCKED':
      return 'bg-red-100 text-red-800';
    case 'REFUND_REQUIRED':
    case 'REFUNDED':
      return 'bg-sky-100 text-sky-900';
    default:
      return 'bg-stone-200 text-stone-700';
  }
}

export function ScannerOrdersPage({
  onOrdersChanged,
}: {
  onOrdersChanged?: () => void;
} = {}) {
  const { t } = useMerchantI18n();
  const toast = useToast();
  const [orders, setOrders] = useState<MerchantOrder[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(true);
  const [ordersError, setOrdersError] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [showStatusGuide, setShowStatusGuide] = useState(false);
  const [tokenOrCode, setTokenOrCode] = useState('');
  const [inspecting, setInspecting] = useState(false);
  const [inspected, setInspected] = useState<QrInspectResult | null>(null);
  const [activeLookupPayload, setActiveLookupPayload] = useState<{
    qrToken?: string;
    pickupCode?: string;
  } | null>(null);

  const [collecting, setCollecting] = useState(false);
  const [collectResult, setCollectResult] = useState<CollectResult | null>(null);
  const [scanError, setScanError] = useState('');
  const [orderActionMsg, setOrderActionMsg] = useState('');
  const [cameraOn, setCameraOn] = useState(false);

  const [cancelDialogTarget, setCancelDialogTarget] = useState<{
    order: MerchantOrder;
    unsafeFood: boolean;
    listingId?: string;
  } | null>(null);
  const [cancellingOrder, setCancellingOrder] = useState(false);
  const [cancelDialogErr, setCancelDialogErr] = useState('');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const loadOrders = async (overrides?: {
    status?: string;
    q?: string;
    from?: string;
    to?: string;
  }) => {
    setLoadingOrders(true);
    setOrdersError('');
    try {
      const params = new URLSearchParams();
      const s = overrides?.status ?? statusFilter;
      const q = (overrides?.q ?? searchQuery).trim();
      const fd = overrides?.from ?? fromDate;
      const td = overrides?.to ?? toDate;
      if (s) params.set('status', s);
      if (q) params.set('q', q);
      if (fd) params.set('fromDate', fd);
      if (td) params.set('toDate', td);
      const qs = params.toString() ? `?${params.toString()}` : '';
      const data = await apiFetch<MerchantOrder[]>(`/merchant/orders${qs}`);
      setOrders(data);
    } catch (err) {
      setOrdersError(
        err instanceof ApiError ? err.message : 'Unable to load store bookings right now.',
      );
    } finally {
      setLoadingOrders(false);
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadOrders();
    }, searchQuery.trim() ? 250 : 0);
    return () => window.clearTimeout(timer);
  }, [statusFilter, searchQuery, fromDate, toDate]);

  const inspectQrCredential = async (rawValue: string) => {
    const trimmed = rawValue.trim();
    if (!trimmed || inspecting) return;
    setInspecting(true);
    setTokenOrCode('');
    setActiveLookupPayload(null);
    setScanError('');
    setCollectResult(null);
    setInspected(null);
    const body = trimmed.startsWith('DZ1.')
      ? { qrToken: trimmed }
      : { pickupCode: trimmed.toUpperCase() };
    try {
      const res = await apiFetch<QrInspectResult>('/merchant/qr/inspect', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setInspected(res);
      setActiveLookupPayload(body);
      setCameraOn(false);
    } catch (err) {
      const text = err instanceof ApiError ? err.message : 'Could not verify pickup code.';
      setScanError(text);
      toast.error(text);
      setCameraOn(false);
    } finally {
      setInspecting(false);
    }
  };

  const confirmHandover = async () => {
    if (!inspected || !activeLookupPayload || collecting) return;
    setScanError('');
    setCollecting(true);
    try {
      const res = await apiFetch<CollectResult>('/merchant/qr/collect', {
        method: 'POST',
        body: JSON.stringify({
          ...activeLookupPayload,
          foodHandedOverConfirmed: true,
        }),
      });
      setCollectResult(res);
      setInspected(null);
      setActiveLookupPayload(null);
      setTokenOrCode('');
      toast.success(`Collected ${res.orderNumber}`);
      onOrdersChanged?.();
      void loadOrders();
    } catch (err) {
      const text = err instanceof ApiError ? err.message : 'Failed to confirm handover.';
      setScanError(text);
      toast.error(text);
    } finally {
      setCollecting(false);
    }
  };

  const submitMerchantCancel = async (reason: string) => {
    if (!cancelDialogTarget || cancellingOrder) return;
    const { order, unsafeFood } = cancelDialogTarget;
    setCancellingOrder(true);
    setCancelDialogErr('');
    setScanError('');
    setOrderActionMsg('');
    try {
      const res = await apiFetch<{
        status: string;
        displayStatus?: string;
        refundQueued: boolean;
      }>(`/merchant/orders/${order.id}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason: reason.trim(), unsafeFood, listingId:cancelDialogTarget.listingId }),
      });
      const msgText = unsafeFood
        ? `Order ${order.orderNumber} stopped for food safety & cancelled. Full customer refund initiated automatically.`
        : res.refundQueued
          ? `Order ${order.orderNumber} cancelled by partner. Full customer refund (${formatInr(
              order.foodSubtotalPaise + (order.platformFeePaise ?? 0),
            )}) initiated automatically.`
          : `Order ${order.orderNumber} cancelled (no customer payment was charged).`;
      setOrderActionMsg(msgText);
      setCancelDialogTarget(null);
      toast.success(`Order ${order.orderNumber} cancelled.`);
      onOrdersChanged?.();
      void loadOrders();
    } catch (err) {
      const text = err instanceof ApiError ? err.message : 'Order cancellation failed.';
      setCancelDialogErr(text);
      toast.error(text);
    } finally {
      setCancellingOrder(false);
    }
  };

  useEffect(() => {
    if (!cameraOn) return;
    let stream: MediaStream | null = null;
    let rafId = 0;
    let stopped = false;

    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: 'environment' } })
      .then((s) => {
        if (stopped) {
          s.getTracks().forEach((tr) => tr.stop());
          return;
        }
        stream = s;
        if (videoRef.current) {
          videoRef.current.srcObject = s;
          void videoRef.current.play();
        }
        const scanFrame = () => {
          if (stopped) return;
          const video = videoRef.current;
          const canvas = canvasRef.current;
          if (video && canvas && video.readyState === video.HAVE_ENOUGH_DATA) {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
              const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
              const code = jsQR(img.data, img.width, img.height);
              if (code?.data) {
                void inspectQrCredential(code.data);
                return;
              }
            }
          }
          rafId = requestAnimationFrame(scanFrame);
        };
        rafId = requestAnimationFrame(scanFrame);
      })
      .catch(() => {
        setScanError('Camera access unavailable; enter the pickup code or upload a QR image below.');
        setCameraOn(false);
      });

    return () => {
      stopped = true;
      cancelAnimationFrame(rafId);
      stream?.getTracks().forEach((tr) => tr.stop());
    };
  }, [cameraOn]);

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0);
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const decoded = jsQR(data.data, data.width, data.height);
        if (decoded?.data) {
          void inspectQrCredential(decoded.data);
        } else {
          setScanError('No readable QR code was detected in the uploaded image.');
        }
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      setScanError('Could not read the uploaded image file.');
    };
    img.src = objectUrl;
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-extrabold tracking-tight text-[#18221D]">
          Orders & Pickup Handover
        </h1>
        <p className="text-xs text-stone-600">
          Verify customer QR tickets or pickup codes and manage store reservations.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Scanner Panel */}
        <div className="xl:col-span-5">
          <div className="rounded-2xl border border-[#E4DDD0] bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <QrCode className="h-5 w-5 text-[#0B5D3B]" />
                <div>
                  <h2 className="text-sm font-extrabold text-[#18221D]">
                    {t('scannerTitle')}
                  </h2>
                  <p className="text-xs text-stone-500">{t('scannerSubtitle')}</p>
                </div>
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setCameraOn((c) => !c)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B5D3B] px-3 py-2 text-xs font-bold text-white hover:bg-[#08452B]"
                >
                  <Camera className="h-4 w-4" />
                  {cameraOn ? t('stopCamera') : t('startWebcam')}
                </button>
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 text-xs font-semibold text-[#18221D]">
                  <Upload className="h-4 w-4" /> {t('uploadQrImage')}
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleImageUpload}
                    className="hidden"
                  />
                </label>
              </div>
            </div>

            {cameraOn && (
              <div className="mt-4 flex flex-col items-center">
                <video
                  ref={videoRef}
                  className="max-h-64 rounded-2xl border border-emerald-300"
                  muted
                  playsInline
                />
                <canvas ref={canvasRef} className="hidden" />
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void inspectQrCredential(tokenOrCode);
              }}
              className="mt-4 flex gap-2"
            >
              <input
                disabled={inspecting}
                type="password" autoComplete="off" spellCheck={false}
                value={tokenOrCode}
                onChange={(e) => setTokenOrCode(e.target.value)}
                placeholder={t('qrPlaceholder')}
                className="flex-1 rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2.5 font-mono text-xs disabled:opacity-60"
              />
              <AsyncButton
                type="submit"
                busy={inspecting}
                busyLabel="Checking..."
                disabled={!tokenOrCode.trim()}
                className="rounded-xl bg-[#0B5D3B] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#08452B]"
              >
                {t('inspectQr')}
              </AsyncButton>
            </form>

            {inspected && (
              <div className="mt-4 space-y-4 rounded-2xl border-2 border-[#0B5D3B] bg-emerald-50/70 p-4 text-xs">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="font-mono text-xs font-bold uppercase tracking-wide text-[#0B5D3B]">
                      {inspected.orderNumber}
                      {inspected.dezzlrReceiptNumber ? ` · ${inspected.dezzlrReceiptNumber}` : ''}
                    </div>
                    <div className="mt-0.5 text-lg font-extrabold text-[#18221D]">
                      {t('customerFirstNameLabel')}: {firstNameOnly(inspected.customerName)}
                    </div>
                    <div className="text-xs font-semibold text-stone-600">
                      {inspected.locationName} · {t('colFoodPrice')}:{' '}
                      <strong>{formatInr(inspected.foodSubtotalPaise)}</strong>
                    </div>
                    {inspected.pickupSlotStart && inspected.pickupSlotEnd && (
                      <div className="mt-1 inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-bold text-[#0B5D3B]">
                        <Clock className="h-3 w-3" />
                        Confirmed slot: {formatIstDate(inspected.pickupSlotStart)},{' '}
                        {formatIstTimeRange(inspected.pickupSlotStart, inspected.pickupSlotEnd)}
                      </div>
                    )}
                  </div>
                  <div className="rounded-xl bg-[#0B5D3B] px-3 py-1.5 text-[11px] font-extrabold text-white">
                    {t('prepaidHandoverBadge')}
                  </div>
                </div>

                <div className="rounded-xl border border-emerald-200 bg-white p-3.5">
                  <div className="font-extrabold text-[#18221D]">
                    {t('itemsAndAllergens')}
                  </div>
                  <ul className="mt-2 space-y-2">
                    {inspected.items.map((item) => {
                      const itemAllergens = item.foodSafety?.allergens ?? [];
                      return (
                        <li
                          key={item.listingId}
                          className="flex flex-wrap items-start justify-between gap-2 border-b border-stone-100 pb-2 last:border-b-0 last:pb-0"
                        >
                          <div>
                            <div className="text-sm font-bold text-[#18221D]">
                              {item.quantity} × {item.title}
                            </div>
                            {itemAllergens.length > 0 && (
                              <div className="mt-1 inline-block rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-950">
                                {t('allergensPrefix')}:{' '}
                                {itemAllergens.map((a) => formatAllergenLabel(a)).join(', ')}
                              </div>
                            )}
                            {item.foodSafety?.storageInstructions && (
                              <div className="mt-0.5 text-[11px] text-stone-500">
                                {t('storagePrefix')}: {item.foodSafety.storageInstructions}
                              </div>
                            )}
                          </div>
                          <span className="text-sm font-extrabold text-[#18221D]">
                            {formatInr(item.lineTotalPaise)}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>

                <div className="flex flex-wrap gap-2">
                  <AsyncButton
                    type="button"
                    busy={collecting}
                    busyLabel={t('recordingHandover')}
                    onClick={() => void confirmHandover()}
                    className="flex-1 rounded-xl bg-[#0B5D3B] px-5 py-3 text-sm font-extrabold text-white hover:bg-[#08452B]"
                  >
                    {t('prepaidHandOverBtn')}
                  </AsyncButton>
                  <button
                    type="button"
                    disabled={collecting}
                    onClick={() => {
                      setInspected(null);
                      setActiveLookupPayload(null);
                    }}
                    className="rounded-xl border border-[#D8D0C2] bg-white px-4 py-3 text-xs font-semibold text-stone-700 disabled:opacity-50"
                  >
                    {t('cancel')}
                  </button>
                </div>
              </div>
            )}

            {collectResult && (
              <div className="mt-4 flex items-start gap-3 rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-xs text-emerald-950">
                <CheckCircle2 className="h-5 w-5 shrink-0 text-[#0B5D3B]" />
                <div>
                  <div className="text-sm font-extrabold">
                    {t('collectedTitle')} — {collectResult.orderNumber}
                  </div>
                  <div className="mt-1">
                    {t('customerFirstNameLabel')}:{' '}
                    <strong>{firstNameOnly(collectResult.customerName)}</strong> ·{' '}
                    {t('colFoodPrice')}:{' '}
                    <strong>{formatInr(collectResult.foodSubtotalPaise)}</strong>
                  </div>
                  <p className="mt-1 text-[11px] text-emerald-900">
                    {t('collectedPrepaidNote')}
                  </p>
                </div>
              </div>
            )}

            {orderActionMsg && (
              <div className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-xs font-semibold text-[#0B5D3B]">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-[#0B5D3B]" />
                <span>{orderActionMsg}</span>
              </div>
            )}

            {scanError && (
              <div className="mt-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-800">
                <XCircle className="h-4 w-4 shrink-0 text-red-600" />
                <span>{scanError}</span>
              </div>
            )}
          </div>
        </div>

        {/* Store Bookings List */}
        <div className="xl:col-span-7">
          <div className="rounded-2xl border border-[#E4DDD0] bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="text-base font-extrabold text-[#18221D]">
                  {t('storeBookingsTitle')}
                </h2>
                <button
                  type="button"
                  onClick={() => setShowStatusGuide((prev) => !prev)}
                  className="inline-flex items-center gap-1 rounded-full border border-[#D8D0C2] bg-[#FAF7F2] px-2.5 py-0.5 text-[11px] font-bold text-[#0B5D3B] hover:bg-[#E3F2EA]"
                >
                  <HelpCircle className="h-3 w-3" />
                  Status guide
                </button>
              </div>
              <div className="flex items-center gap-2">
                {(statusFilter || searchQuery || fromDate || toDate) && (
                  <button
                    type="button"
                    onClick={() => {
                      setStatusFilter('');
                      setSearchQuery('');
                      setFromDate('');
                      setToDate('');
                    }}
                    className="inline-flex items-center gap-1 rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-2.5 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-100"
                  >
                    <X className="h-3.5 w-3.5" /> Clear
                  </button>
                )}
                <button
                  type="button"
                  disabled={loadingOrders}
                  onClick={() => void loadOrders()}
                  className="inline-flex items-center gap-1 rounded-xl border border-[#D8D0C2] bg-white px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loadingOrders ? 'animate-spin' : ''}`} />
                  {loadingOrders ? 'Refreshing...' : t('refresh')}
                </button>
              </div>
            </div>

            {showStatusGuide && (
              <div className="mt-3 grid gap-2 rounded-2xl border border-[#E4DDD0] bg-[#FAF7F2] p-3 text-[11px] sm:grid-cols-2">
                {ORDER_FILTER_OPTIONS.map((opt) => (
                  <div key={opt.value}>
                    <span className="font-extrabold text-[#18221D]">{opt.label}: </span>
                    <span className="text-stone-600">{opt.description}</span>
                  </div>
                ))}
              </div>
            )}

            {/* Search, Narrowed Status, and IST Date Range Filters */}
            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-12">
              <div className="relative sm:col-span-5">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search first name or order ID..."
                  aria-label="Search first name or order ID"
                  className="w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] py-1.5 pr-3 pl-8 text-xs text-[#18221D] placeholder:text-stone-400 focus:border-[#0B5D3B] focus:bg-white focus:outline-none"
                />
              </div>
              <div className="sm:col-span-3">
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  aria-label="Filter bookings by status"
                  className="w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-1.5 text-xs font-semibold text-[#18221D]"
                >
                  <option value="">{t('allStatuses')}</option>
                  {ORDER_FILTER_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-center gap-1.5 sm:col-span-4">
                <Calendar className="h-3.5 w-3.5 shrink-0 text-stone-400" />
                <input
                  type="date"
                  value={fromDate}
                  max={toDate || undefined}
                  onChange={(e) => setFromDate(e.target.value)}
                  aria-label="From order date (IST)"
                  title="From order date (IST)"
                  className="min-w-0 flex-1 rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-2 py-1.5 text-[11px] font-medium text-[#18221D]"
                />
                <span className="text-[11px] text-stone-400">–</span>
                <input
                  type="date"
                  value={toDate}
                  min={fromDate || undefined}
                  onChange={(e) => setToDate(e.target.value)}
                  aria-label="To order date (IST)"
                  title="To order date (IST)"
                  className="min-w-0 flex-1 rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-2 py-1.5 text-[11px] font-medium text-[#18221D]"
                />
              </div>
            </div>

            {ordersError && (
              <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-semibold text-red-800">
                <span role="alert">{ordersError}</span>
                <button
                  type="button"
                  onClick={() => void loadOrders()}
                  className="rounded-lg bg-white px-2.5 py-1 font-bold text-red-800 hover:bg-red-100"
                >
                  Retry
                </button>
              </div>
            )}

            {ordersError ? null : loadingOrders ? (
              <div className="mt-4 h-48 animate-pulse rounded-xl bg-[#FAF7F2]" />
            ) : orders.length === 0 ? (
              <div className="mt-4 rounded-xl border border-dashed border-[#D8D0C2] bg-[#FAF7F2] p-8 text-center text-xs text-stone-600">
                No store bookings matched your search or filters.
              </div>
            ) : (
              <>
                {/* Mobile Bookings Cards */}
                <div className="mt-4 space-y-2.5 md:hidden">
                  {orders.map((o) => {
                    const shownStatus = o.displayStatus ?? o.status;
                    return (
                      <div
                        key={o.id}
                        className="space-y-2 rounded-xl border border-[#E4DDD0] bg-[#FAF7F2] p-3 text-xs"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="font-mono font-bold text-[#18221D]">
                              {o.orderNumber}
                            </div>
                            <div className="text-[11px] text-stone-500">
                              {firstNameOnly(o.customerName)} · {formatIstDateTime(o.createdAt)}
                            </div>
                          </div>
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${statusBadgeClass(
                              shownStatus,
                            )}`}
                          >
                            {formatOrderStatusLabel(shownStatus)}
                          </span>
                        </div>
                        <div className="font-semibold text-[#18221D]">
                          {o.items.map((i) => `${i.quantity}× ${i.title}`).join(', ')}
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-stone-600">
                          <span>
                            {o.pickupSlotStart && o.pickupSlotEnd
                              ? `${formatIstDate(o.pickupSlotStart)}, ${formatIstTimeRange(
                                  o.pickupSlotStart,
                                  o.pickupSlotEnd,
                                )}`
                              : '—'}
                          </span>
                          <span className="font-extrabold text-[#0B5D3B]">
                            {formatInr(o.foodSubtotalPaise)}
                          </span>
                        </div>
                        {o.status === 'CONFIRMED' && (
                          <div className="flex gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => {
                                setCancelDialogErr('');
                                setCancelDialogTarget({ order: o, unsafeFood: false });
                              }}
                              className="flex-1 rounded-lg border border-[#D8D0C2] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-stone-700"
                            >
                              {t('cancel')}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setCancelDialogErr('');
                                setCancelDialogTarget({ order: o, unsafeFood: true });
                              }}
                              className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] font-semibold text-red-700"
                            >
                              <ShieldAlert className="h-3 w-3" /> {t('unsafeStop')}
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Desktop Table */}
                <div className="mt-4 hidden overflow-x-auto md:block">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#E4DDD0] text-stone-500">
                      <tr>
                        <th className="py-2 pr-2">{t('colOrder')}</th>
                        <th className="py-2 pr-2">{t('colCustomer')}</th>
                        <th className="py-2 pr-2">{t('colItems')}</th>
                        <th className="py-2 pr-2">Pickup Slot</th>
                        <th className="py-2 pr-2">{t('colFoodPrice')}</th>
                        <th className="py-2 pr-2">{t('colStatus')}</th>
                        <th className="py-2">{t('colActions')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {orders.map((o) => {
                        const shownStatus = o.displayStatus ?? o.status;
                        return (
                          <tr key={o.id}>
                            <td className="py-2.5 pr-2">
                              <div className="font-mono font-semibold text-[#18221D]">
                                {o.orderNumber}
                              </div>
                              <div className="text-[10px] text-stone-500">
                                {formatIstDateTime(o.createdAt)}
                              </div>
                            </td>
                            <td className="py-2.5 pr-2">{firstNameOnly(o.customerName)}</td>
                            <td className="max-w-[160px] py-2.5 pr-2">
                              {o.items.map((i) => `${i.quantity}× ${i.title}`).join(', ')}
                            </td>
                            <td className="py-2.5 pr-2 text-stone-600">
                              {o.pickupSlotStart && o.pickupSlotEnd
                                ? `${formatIstDate(o.pickupSlotStart)}, ${formatIstTimeRange(
                                    o.pickupSlotStart,
                                    o.pickupSlotEnd,
                                  )}`
                                : '—'}
                            </td>
                            <td className="py-2.5 pr-2 font-bold whitespace-nowrap text-[#0B5D3B]">
                              {formatInr(o.foodSubtotalPaise)}
                            </td>
                            <td className="py-2.5 pr-2">
                              <div className="flex flex-col items-start gap-1">
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${statusBadgeClass(
                                    shownStatus,
                                  )}`}
                                >
                                  {formatOrderStatusLabel(shownStatus)}
                                </span>
                                {o.refundBadge && shownStatus !== 'REFUNDED' && shownStatus !== 'REFUND_REQUIRED' && (
                                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-[#0B5D3B]">
                                    {o.refundBadge === 'Refunded' ? 'Auto-refunded' : 'Refunding'}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-2.5">
                              {o.status === 'CONFIRMED' && (
                                <div className="flex flex-wrap gap-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setCancelDialogErr('');
                                      setCancelDialogTarget({ order: o, unsafeFood: false });
                                    }}
                                    className="rounded-lg border border-[#D8D0C2] px-2 py-1 text-[11px] font-semibold whitespace-nowrap text-stone-700 hover:bg-stone-50"
                                  >
                                    {t('cancel')}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setCancelDialogErr('');
                                      setCancelDialogTarget({ order: o, unsafeFood: true });
                                    }}
                                    className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-semibold whitespace-nowrap text-red-700"
                                  >
                                    <ShieldAlert className="h-3 w-3" /> {t('unsafeStop')}
                                  </button>
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      <ActionDialog
        open={Boolean(cancelDialogTarget)}
        title={
          cancelDialogTarget?.unsafeFood
            ? 'Stop handover for food safety?'
            : 'Cancel customer reservation?'
        }
        message={
          cancelDialogTarget?.unsafeFood
            ? <>This blocks the listing and cancels every uncollected order containing it. Paid orders get a full refund.
              {cancelDialogTarget.order.items.length>1 && <label className="mt-2 block">Unsafe item
                <select required className="block w-full rounded border p-2" value={cancelDialogTarget.listingId ?? ''}
                  onChange={e=>setCancelDialogTarget({...cancelDialogTarget,listingId:e.target.value})}>
                  <option value="">Select item</option>
                  {cancelDialogTarget.order.items.map(i=><option key={i.listingId} value={i.listingId}>{i.title}</option>)}
                </select>
              </label>}</>
            : `Order ${cancelDialogTarget?.order.orderNumber ?? ''} will be cancelled and a full refund queued for the customer.`
        }
        inputLabel="Reason for customer & audit log"
        inputPlaceholder="Explain briefly (minimum 5 characters)..."
        initialValue={
          cancelDialogTarget?.unsafeFood
            ? 'Food batch did not pass freshness check before pickup'
            : 'Store unable to fulfill surplus reservation'
        }
        minLength={5}
        maxLength={250}
        required
        confirmLabel={cancelDialogTarget?.unsafeFood ? 'Block batch & refund orders' : 'Cancel & Refund'}
        tone="danger"
        busy={cancellingOrder}
        error={cancelDialogErr || undefined}
        onConfirm={(reason) => void submitMerchantCancel(reason)}
        onCancel={() => {
          setCancelDialogErr('');
          setCancelDialogTarget(null);
        }}
      />
    </div>
  );
}
