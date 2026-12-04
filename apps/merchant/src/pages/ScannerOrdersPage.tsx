import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  QrCode,
  RefreshCw,
  ShieldAlert,
  Upload,
  XCircle,
} from 'lucide-react';
import { formatInr, OFFLINE_PAYMENT_METHODS, OfflinePaymentMethod } from '@dezzlr/shared';
import { ApiError, apiFetch } from '../lib/api';

interface MerchantOrder {
  id: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string | null;
  locationName: string;
  status: string;
  foodSubtotalPaise: number;
  amountCollectedByDezzlrPaise: number;
  merchantPaymentStatus: string;
  merchantConfirmedPaymentMethod: string | null;
  merchantConfirmedAmountPaise: number | null;
  dezzlrReceiptNumber: string | null;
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
  foodPayableAtMerchantPaise: number;
  reservationFeePaidPaise: number;
  dezzlrReceiptNumber: string | null;
  pickupCode: string;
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
  merchantPaymentStatus: string;
  offlinePaymentMethod: string;
  merchantConfirmedAmountPaise: number;
  paymentVerificationNote: string;
  collectedAt: string;
  customerName: string;
  foodPayableAtMerchantPaise: number;
  items: Array<{ listingId: string; title: string; quantity: number }>;
}

export function ScannerOrdersPage() {
  const [orders, setOrders] = useState<MerchantOrder[]>([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [tokenOrCode, setTokenOrCode] = useState('');
  const [inspected, setInspected] = useState<QrInspectResult | null>(null);
  const [activeLookupPayload, setActiveLookupPayload] = useState<{
    qrToken?: string;
    pickupCode?: string;
  } | null>(null);

  const [paymentMethod, setPaymentMethod] = useState<OfflinePaymentMethod>('UPI');
  const [confirmedRupees, setConfirmedRupees] = useState('');
  const [paymentRef, setPaymentRef] = useState('');
  const [paymentReceivedConfirmed, setPaymentReceivedConfirmed] = useState(false);
  const [foodHandedOverConfirmed, setFoodHandedOverConfirmed] = useState(false);
  const [collecting, setCollecting] = useState(false);

  const [collectResult, setCollectResult] = useState<CollectResult | null>(null);
  const [scanError, setScanError] = useState('');
  const [orderActionMsg, setOrderActionMsg] = useState('');
  const [cameraOn, setCameraOn] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const loadOrders = async () => {
    const qs = statusFilter ? `?status=${encodeURIComponent(statusFilter)}` : '';
    const data = await apiFetch<MerchantOrder[]>(`/merchant/orders${qs}`);
    setOrders(data);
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
      setConfirmedRupees(String(Math.round(res.foodPayableAtMerchantPaise / 100)));
      setPaymentMethod('UPI');
      setPaymentRef('');
      setPaymentReceivedConfirmed(false);
      setFoodHandedOverConfirmed(false);
      setCameraOn(false);
    } catch (err) {
      setScanError(
        err instanceof ApiError ? `${err.code}: ${err.message}` : 'QR inspect failed',
      );
    }
  };

  const confirmDirectPaymentAndCollect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inspected || !activeLookupPayload) return;
    setScanError('');
    setCollecting(true);
    try {
      const confirmedAmountPaise = Math.round(Number(confirmedRupees) * 100);
      const res = await apiFetch<CollectResult>('/merchant/qr/collect', {
        method: 'POST',
        body: JSON.stringify({
          ...activeLookupPayload,
          offlinePaymentMethod: paymentMethod,
          confirmedAmountPaise,
          paymentReceivedConfirmed,
          foodHandedOverConfirmed,
          paymentReference: paymentRef.trim() || undefined,
        }),
      });
      setCollectResult(res);
      setInspected(null);
      setActiveLookupPayload(null);
      setTokenOrCode('');
      await loadOrders();
    } catch (err) {
      setScanError(
        err instanceof ApiError
          ? `${err.code}: ${err.message}`
          : 'Failed to record direct payment & collection',
      );
    } finally {
      setCollecting(false);
    }
  };

  const handleMerchantCancel = async (order: MerchantOrder, unsafeFood: boolean) => {
    const defaultReason = unsafeFood
      ? 'Food batch did not pass freshness / temperature check prior to pickup'
      : 'Store unable to fulfill surplus reservation';
    const reason = window.prompt(
      unsafeFood
        ? 'Stop collection for UNSAFE FOOD (pauses listing + refunds Dezzlr reservation fee). Reason:'
        : 'Cancel reservation & refund customer reservation fee. Reason:',
      defaultReason,
    );
    if (!reason || reason.trim().length < 5) return;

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
        `Order ${order.orderNumber} -> ${res.status} (${
          res.refundQueued ? 'reservation fee refund queued' : 'no fee charged'
        })`,
      );
      await loadOrders();
    } catch (err) {
      setScanError(err instanceof ApiError ? err.message : 'Cancellation failed');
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
          s.getTracks().forEach((t) => t.stop());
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
        setScanError('Camera access unavailable; paste QR token or upload screenshot below.');
        setCameraOn(false);
      });

    return () => {
      stopped = true;
      cancelAnimationFrame(rafId);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [cameraOn]);

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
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
        setScanError('No QR code detected inside uploaded image.');
      }
    };
    img.src = URL.createObjectURL(file);
  };

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-emerald-200 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <QrCode className="h-5 w-5 text-emerald-800" />
            <div>
              <h2 className="text-base font-extrabold text-stone-900">
                2-Step Counter Verification & Direct Payment Collector
              </h2>
              <p className="text-xs text-stone-500">
                Step 1: Inspect customer QR to view food amount due. Step 2: Collect food
                payment directly (UPI / cash) & confirm handover.
              </p>
            </div>
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setCameraOn((c) => !c)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-800 px-3 py-2 text-xs font-bold text-white"
            >
              <Camera className="h-4 w-4" />
              {cameraOn ? 'Stop Camera' : 'Start Webcam Scan'}
            </button>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-xs font-semibold text-stone-700">
              <Upload className="h-4 w-4" /> Upload QR Image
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
            placeholder="Paste signed QR token (DZ1....) or 6-character pickup code (e.g. A7K9M2)"
            className="flex-1 rounded-xl border border-stone-300 px-3 py-2.5 font-mono text-xs"
          />
          <button
            type="submit"
            className="rounded-xl bg-emerald-900 px-5 py-2.5 text-xs font-bold text-white hover:bg-emerald-800"
          >
            Inspect QR
          </button>
        </form>

        {/* Step 2 confirmation form */}
        {inspected && (
          <form
            onSubmit={confirmDirectPaymentAndCollect}
            className="mt-4 space-y-4 rounded-2xl border-2 border-amber-400 bg-amber-50/70 p-4 text-xs"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="text-sm font-extrabold text-stone-900">
                  Reservation Verified for {inspected.customerName} ({inspected.orderNumber})
                </div>
                <div className="text-stone-600">
                  Dezzlr Reservation Fee Paid:{' '}
                  <strong>{formatInr(inspected.reservationFeePaidPaise)}</strong>{' '}
                  {inspected.dezzlrReceiptNumber ? `(${inspected.dezzlrReceiptNumber})` : ''}
                </div>
              </div>
              <div className="rounded-xl bg-amber-900 px-3 py-2 text-right text-white">
                <div className="text-[10px] uppercase text-amber-200">Collect at Counter</div>
                <div className="text-base font-extrabold">
                  {formatInr(inspected.foodPayableAtMerchantPaise)}
                </div>
              </div>
            </div>

            <div className="rounded-xl bg-white p-3">
              <div className="font-bold text-stone-700">Reserved Items & Food Safety</div>
              <ul className="mt-1 space-y-1">
                {inspected.items.map((item) => (
                  <li key={item.listingId} className="flex justify-between">
                    <span>
                      {item.quantity} × {item.title}
                      {item.foodSafety?.allergens?.length
                        ? ` [Allergens: ${item.foodSafety.allergens.join(', ')}]`
                        : ''}
                    </span>
                    <span className="font-semibold">{formatInr(item.lineTotalPaise)}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="font-bold text-stone-700">Direct Payment Method</label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as OfflinePaymentMethod)}
                  className="mt-1 w-full rounded-xl border border-stone-300 bg-white p-2"
                >
                  {OFFLINE_PAYMENT_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="font-bold text-stone-700">Confirmed Food Amount (₹)</label>
                <input
                  type="number"
                  required
                  min={1}
                  value={confirmedRupees}
                  onChange={(e) => setConfirmedRupees(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-stone-300 bg-white p-2"
                />
              </div>
              <div>
                <label className="font-bold text-stone-700">UPI / Receipt Note (Optional)</label>
                <input
                  value={paymentRef}
                  onChange={(e) => setPaymentRef(e.target.value)}
                  placeholder="UTR / cash note"
                  className="mt-1 w-full rounded-xl border border-stone-300 bg-white p-2"
                />
              </div>
            </div>

            <div className="space-y-2 rounded-xl bg-white p-3 font-semibold text-stone-800">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={paymentReceivedConfirmed}
                  onChange={(e) => setPaymentReceivedConfirmed(e.target.checked)}
                />
                I confirm ₹{confirmedRupees} direct food payment was received at the store.
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={foodHandedOverConfirmed}
                  onChange={(e) => setFoodHandedOverConfirmed(e.target.checked)}
                />
                I confirm the reserved food items were inspected and handed over to the customer.
              </label>
            </div>

            <div className="flex gap-2">
              <button
                type="submit"
                disabled={collecting || !paymentReceivedConfirmed || !foodHandedOverConfirmed}
                className="rounded-xl bg-emerald-800 px-5 py-2.5 font-bold text-white disabled:opacity-50"
              >
                {collecting ? 'Recording...' : 'Confirm Payment & Mark Collected'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setInspected(null);
                  setActiveLookupPayload(null);
                }}
                className="rounded-xl border border-stone-300 bg-white px-4 py-2.5 font-semibold text-stone-700"
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {collectResult && (
          <div className="mt-4 flex items-start gap-3 rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-xs text-emerald-950">
            <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-700" />
            <div>
              <div className="text-sm font-extrabold">
                Collected — {collectResult.orderNumber}
              </div>
              <div className="mt-1">
                Customer: <strong>{collectResult.customerName}</strong> · Direct Food Paid:{' '}
                <strong>
                  {formatInr(collectResult.merchantConfirmedAmountPaise)} (
                  {collectResult.offlinePaymentMethod})
                </strong>
              </div>
              <p className="mt-1 text-[11px] text-emerald-800">
                {collectResult.paymentVerificationNote}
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
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-red-300 bg-red-50 p-3 text-xs font-semibold text-red-800">
            <XCircle className="h-4 w-4 shrink-0 text-red-600" />
            <span>{scanError}</span>
          </div>
        )}
      </div>

      {/* Bookings Table */}
      <div className="rounded-2xl border border-stone-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-extrabold text-stone-900">Store Bookings</h3>
          <div className="flex items-center gap-2">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-xl border border-stone-300 px-3 py-1.5 text-xs font-semibold"
            >
              <option value="">All Statuses</option>
              <option value="CONFIRMED">CONFIRMED (Ready for Pickup)</option>
              <option value="COLLECTED">COLLECTED</option>
              <option value="FEE_PENDING">FEE_PENDING</option>
              <option value="EXPIRED">EXPIRED</option>
              <option value="MERCHANT_CANCELLED">MERCHANT_CANCELLED</option>
              <option value="FOOD_SAFETY_BLOCKED">FOOD_SAFETY_BLOCKED</option>
              <option value="REFUNDED">REFUNDED</option>
            </select>
            <button
              type="button"
              onClick={() => void loadOrders()}
              className="inline-flex items-center gap-1 rounded-xl border border-stone-300 px-3 py-1.5 text-xs font-semibold"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Refresh
            </button>
          </div>
        </div>

        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-stone-200 text-stone-500">
              <tr>
                <th className="py-2 pr-3">Order</th>
                <th className="py-2 pr-3">Customer</th>
                <th className="py-2 pr-3">Items</th>
                <th className="py-2 pr-3">Food Due (Store)</th>
                <th className="py-2 pr-3">Fee (Dezzlr)</th>
                <th className="py-2 pr-3">Status / Payment</th>
                <th className="py-2">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {orders.map((o) => (
                <tr key={o.id}>
                  <td className="py-2.5 pr-3 font-mono font-semibold">
                    {o.orderNumber}
                  </td>
                  <td className="py-2.5 pr-3">{o.customerName}</td>
                  <td className="py-2.5 pr-3">
                    {o.items.map((i) => `${i.quantity}× ${i.title}`).join(', ')}
                  </td>
                  <td className="py-2.5 pr-3 font-bold text-amber-900">
                    {formatInr(o.foodSubtotalPaise)}
                  </td>
                  <td className="py-2.5 pr-3 text-stone-600">
                    {formatInr(o.amountCollectedByDezzlrPaise)}
                  </td>
                  <td className="py-2.5 pr-3">
                    <span className="rounded-full bg-stone-100 px-2 py-0.5 font-bold">
                      {o.status}
                    </span>
                    {o.merchantConfirmedPaymentMethod && (
                      <div className="mt-0.5 text-[10px] text-emerald-800">
                        Paid {o.merchantConfirmedPaymentMethod}
                      </div>
                    )}
                  </td>
                  <td className="py-2.5">
                    {o.status === 'CONFIRMED' && (
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleMerchantCancel(o, false)}
                          className="rounded-lg border border-stone-300 px-2 py-1 text-[11px] font-semibold text-stone-700"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleMerchantCancel(o, true)}
                          className="inline-flex items-center gap-1 rounded-lg border border-red-300 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700"
                        >
                          <ShieldAlert className="h-3 w-3" /> Unsafe Stop
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
