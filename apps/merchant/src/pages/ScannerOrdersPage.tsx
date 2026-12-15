import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  QrCode,
  RefreshCw,
  ShieldAlert,
  Upload,
  XCircle,
} from 'lucide-react';
import {
  formatAllergenLabel,
  formatInr,
  formatIstDate,
  formatIstTimeRange,
  formatOrderStatusLabel,
} from '@dezzlr/shared';
import { ActionDialog } from '@dezzlr/shared-ui';
import { ApiError, apiFetch } from '../lib/api';
import { useMerchantI18n } from '../lib/i18n';

interface MerchantOrder {
  id: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string | null;
  locationName: string;
  status: string;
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
  items: Array<{ id: string; title: string; quantity: number }>;
}

interface QrInspectResult {
  orderId: string;
  orderNumber: string;
  status: string;
  locationName: string;
  customerName: string;
  customerPhone: string | null;
  prepaid?: boolean;
  paymentStatusLabel?: string;
  foodSubtotalPaise: number;
  platformFeePaise?: number;
  amountChargedPaise?: number;
  reservationFeePaidPaise: number;
  dezzlrReceiptNumber: string | null;
  pickupCode: string;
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

export function ScannerOrdersPage() {
  const { t } = useMerchantI18n();
  const [orders, setOrders] = useState<MerchantOrder[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(true);
  const [statusFilter, setStatusFilter] = useState('');
  const [tokenOrCode, setTokenOrCode] = useState('');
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
  } | null>(null);
  const [cancellingOrder, setCancellingOrder] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const loadOrders = async () => {
    setLoadingOrders(true);
    try {
      const qs = statusFilter ? `?status=${encodeURIComponent(statusFilter)}` : '';
      const data = await apiFetch<MerchantOrder[]>(`/merchant/orders${qs}`);
      setOrders(data);
    } catch (err) {
      setScanError(
        err instanceof ApiError ? err.message : 'Unable to load store bookings right now.',
      );
    } finally {
      setLoadingOrders(false);
    }
  };

  useEffect(() => {
    void loadOrders();
  }, [statusFilter]);

  const inspectQrCredential = async (rawValue: string) => {
    const trimmed = rawValue.trim();
    if (!trimmed) return;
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
      setScanError(err instanceof ApiError ? err.message : 'Could not verify pickup code.');
    }
  };

  const confirmHandover = async () => {
    if (!inspected || !activeLookupPayload) return;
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
      await loadOrders();
    } catch (err) {
      setScanError(err instanceof ApiError ? err.message : 'Failed to confirm handover.');
    } finally {
      setCollecting(false);
    }
  };

  const submitMerchantCancel = async (reason: string) => {
    if (!cancelDialogTarget) return;
    const { order, unsafeFood } = cancelDialogTarget;
    setCancellingOrder(true);
    setScanError('');
    setOrderActionMsg('');
    try {
      const res = await apiFetch<{ status: string; refundQueued: boolean }>(
        `/merchant/orders/${order.id}/cancel`,
        {
          method: 'POST',
          body: JSON.stringify({ reason: reason.trim(), unsafeFood }),
        },
      );
      setOrderActionMsg(
        `Order ${order.orderNumber} updated to ${formatOrderStatusLabel(res.status)} (${
          res.refundQueued ? 'full refund queued' : 'no charge'
        }).`,
      );
      setCancelDialogTarget(null);
      await loadOrders();
    } catch (err) {
      setScanError(err instanceof ApiError ? err.message : 'Order cancellation failed.');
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
        setScanError('Camera access unavailable; enter the 6-character pickup code or upload a QR image below.');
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
    const img = new Image();
    img.onload = () => {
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
    };
    img.src = URL.createObjectURL(file);
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-extrabold tracking-tight text-[#18221D]">
          Orders & Pickup Handover
        </h1>
        <p className="text-xs text-stone-600">
          Verify customer QR tickets or 6-character pickup codes and manage store reservations.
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
                value={tokenOrCode}
                onChange={(e) => setTokenOrCode(e.target.value)}
                placeholder={t('qrPlaceholder')}
                className="flex-1 rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2.5 font-mono text-xs"
              />
              <button
                type="submit"
                className="rounded-xl bg-[#0B5D3B] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#08452B]"
              >
                {t('inspectQr')}
              </button>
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
                  <button
                    type="button"
                    disabled={collecting}
                    onClick={() => void confirmHandover()}
                    className="flex-1 rounded-xl bg-[#0B5D3B] px-5 py-3 text-sm font-extrabold text-white hover:bg-[#08452B] disabled:opacity-50"
                  >
                    {collecting ? t('recordingHandover') : t('prepaidHandOverBtn')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setInspected(null);
                      setActiveLookupPayload(null);
                    }}
                    className="rounded-xl border border-[#D8D0C2] bg-white px-4 py-3 text-xs font-semibold text-stone-700"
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
              <div className="mt-4 flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-semibold text-amber-950">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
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
              <h2 className="text-base font-extrabold text-[#18221D]">
                {t('storeBookingsTitle')}
              </h2>
              <div className="flex items-center gap-2">
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-1.5 text-xs font-semibold"
                >
                  <option value="">{t('allStatuses')}</option>
                  <option value="CONFIRMED">{formatOrderStatusLabel('CONFIRMED')}</option>
                  <option value="COLLECTED">{formatOrderStatusLabel('COLLECTED')}</option>
                  <option value="NO_SHOW">{formatOrderStatusLabel('NO_SHOW')}</option>
                  <option value="NO_SHOW_FORFEITED">
                    {formatOrderStatusLabel('NO_SHOW_FORFEITED')}
                  </option>
                  <option value="FEE_PENDING">{formatOrderStatusLabel('FEE_PENDING')}</option>
                  <option value="PAYMENT_PENDING">
                    {formatOrderStatusLabel('PAYMENT_PENDING')}
                  </option>
                  <option value="EXPIRED">{formatOrderStatusLabel('EXPIRED')}</option>
                  <option value="MERCHANT_CANCELLED">
                    {formatOrderStatusLabel('MERCHANT_CANCELLED')}
                  </option>
                  <option value="FOOD_SAFETY_BLOCKED">
                    {formatOrderStatusLabel('FOOD_SAFETY_BLOCKED')}
                  </option>
                  <option value="REFUNDED">{formatOrderStatusLabel('REFUNDED')}</option>
                </select>
                <button
                  type="button"
                  onClick={() => void loadOrders()}
                  className="inline-flex items-center gap-1 rounded-xl border border-[#D8D0C2] bg-white px-3 py-1.5 text-xs font-semibold"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loadingOrders ? 'animate-spin' : ''}`} />
                  {t('refresh')}
                </button>
              </div>
            </div>

            {loadingOrders ? (
              <div className="mt-4 h-48 animate-pulse rounded-xl bg-[#FAF7F2]" />
            ) : orders.length === 0 ? (
              <div className="mt-4 rounded-xl border border-dashed border-[#D8D0C2] bg-[#FAF7F2] p-8 text-center text-xs text-stone-600">
                No store bookings found for this status filter.
              </div>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#E4DDD0] text-stone-500">
                    <tr>
                      <th className="py-2 pr-3">{t('colOrder')}</th>
                      <th className="py-2 pr-3">{t('colCustomer')}</th>
                      <th className="py-2 pr-3">{t('colItems')}</th>
                      <th className="py-2 pr-3">Pickup Slot</th>
                      <th className="py-2 pr-3">{t('colFoodPrice')}</th>
                      <th className="py-2 pr-3">{t('colStatus')}</th>
                      <th className="py-2">{t('colActions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {orders.map((o) => (
                      <tr key={o.id}>
                        <td className="py-2.5 pr-3 font-mono font-semibold text-[#18221D]">
                          {o.orderNumber}
                        </td>
                        <td className="py-2.5 pr-3">{firstNameOnly(o.customerName)}</td>
                        <td className="py-2.5 pr-3">
                          {o.items.map((i) => `${i.quantity}× ${i.title}`).join(', ')}
                        </td>
                        <td className="py-2.5 pr-3 text-stone-600">
                          {o.pickupSlotStart && o.pickupSlotEnd
                            ? `${formatIstDate(o.pickupSlotStart)}, ${formatIstTimeRange(
                                o.pickupSlotStart,
                                o.pickupSlotEnd,
                              )}`
                            : '—'}
                        </td>
                        <td className="py-2.5 pr-3 font-bold text-[#0B5D3B]">
                          {formatInr(o.foodSubtotalPaise)}
                        </td>
                        <td className="py-2.5 pr-3">
                          <span className="rounded-full bg-stone-100 px-2.5 py-0.5 text-[11px] font-bold">
                            {formatOrderStatusLabel(o.status)}
                          </span>
                        </td>
                        <td className="py-2.5">
                          {o.status === 'CONFIRMED' && (
                            <div className="flex gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  setCancelDialogTarget({ order: o, unsafeFood: false })
                                }
                                className="rounded-lg border border-[#D8D0C2] px-2.5 py-1 text-[11px] font-semibold text-stone-700 hover:bg-stone-50"
                              >
                                {t('cancel')}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setCancelDialogTarget({ order: o, unsafeFood: true })
                                }
                                className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-700"
                              >
                                <ShieldAlert className="h-3 w-3" /> {t('unsafeStop')}
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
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
            ? `Order ${cancelDialogTarget.order.orderNumber} will be cancelled, the listing blocked, and a full refund queued for the customer.`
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
        confirmLabel={cancelDialogTarget?.unsafeFood ? 'Stop & Refund Customer' : 'Cancel & Refund'}
        tone="danger"
        busy={cancellingOrder}
        onConfirm={(reason) => void submitMerchantCancel(reason)}
        onCancel={() => setCancelDialogTarget(null)}
      />
    </div>
  );
}
