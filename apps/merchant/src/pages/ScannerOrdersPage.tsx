import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { Camera, CheckCircle2, QrCode, RefreshCw, Upload, XCircle } from 'lucide-react';
import { formatInr } from '@dezzlr/shared';
import { ApiError, apiFetch } from '../lib/api';

interface MerchantOrder {
  id: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string | null;
  locationName: string;
  status: string;
  totalPaise: number;
  confirmedAt: string | null;
  collectedAt: string | null;
  createdAt: string;
  items: Array<{ id: string; title: string; quantity: number }>;
}

interface ScanVerificationResult {
  orderId: string;
  orderNumber: string;
  status: string;
  collectedAt: string;
  customerName: string;
  totalPaise: number;
  items: Array<{ listingId: string; title: string; quantity: number }>;
}

export function ScannerOrdersPage() {
  const [orders, setOrders] = useState<MerchantOrder[]>([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [tokenOrCode, setTokenOrCode] = useState('');
  const [scanResult, setScanResult] = useState<ScanVerificationResult | null>(null);
  const [scanError, setScanError] = useState('');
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

  const submitVerify = async (rawValue: string) => {
    const trimmed = rawValue.trim();
    if (!trimmed) return;
    setScanError('');
    setScanResult(null);
    const body = trimmed.startsWith('DZ1.')
      ? { qrToken: trimmed }
      : { pickupCode: trimmed.toUpperCase() };
    try {
      const res = await apiFetch<ScanVerificationResult>('/merchant/qr/verify', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setScanResult(res);
      setTokenOrCode('');
      setCameraOn(false);
      await loadOrders();
    } catch (err) {
      setScanError(err instanceof ApiError ? `${err.code}: ${err.message}` : 'QR verification failed');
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
                void submitVerify(code.data);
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
        void submitVerify(decoded.data);
      } else {
        setScanError('No QR code detected inside uploaded image.');
      }
    };
    img.src = URL.createObjectURL(file);
  };

  return (
    <div className="space-y-6">
      {/* QR Verification Console */}
      <div className="rounded-2xl border border-emerald-200 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <QrCode className="h-5 w-5 text-emerald-800" />
            <div>
              <h2 className="text-base font-extrabold text-stone-900">
                Single-Use QR Pickup Verifier
              </h2>
              <p className="text-xs text-stone-500">
                Scan via webcam, upload QR ticket image, or paste QR token / 6-char pickup code.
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
            void submitVerify(tokenOrCode);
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
            Verify & Collect
          </button>
        </form>

        {scanResult && (
          <div className="mt-4 flex items-start gap-3 rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-xs text-emerald-950">
            <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-700" />
            <div>
              <div className="text-sm font-extrabold">
                Verified & Collected — {scanResult.orderNumber}
              </div>
              <div className="mt-1">
                Customer: <strong>{scanResult.customerName}</strong> · Paid:{' '}
                <strong>{formatInr(scanResult.totalPaise)}</strong>
              </div>
              <ul className="mt-1 list-disc pl-4">
                {scanResult.items.map((i) => (
                  <li key={i.listingId}>
                    {i.quantity} × {i.title}
                  </li>
                ))}
              </ul>
            </div>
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
              <option value="RESERVED">RESERVED (Hold)</option>
              <option value="EXPIRED">EXPIRED</option>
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
                <th className="py-2 pr-3">Location</th>
                <th className="py-2 pr-3">Items</th>
                <th className="py-2 pr-3">Amount</th>
                <th className="py-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {orders.map((o) => (
                <tr key={o.id}>
                  <td className="py-2.5 pr-3 font-mono font-semibold">
                    {o.orderNumber}
                  </td>
                  <td className="py-2.5 pr-3">{o.customerName}</td>
                  <td className="py-2.5 pr-3">{o.locationName}</td>
                  <td className="py-2.5 pr-3">
                    {o.items.map((i) => `${i.quantity}× ${i.title}`).join(', ')}
                  </td>
                  <td className="py-2.5 pr-3 font-semibold">
                    {formatInr(o.totalPaise)}
                  </td>
                  <td className="py-2.5">
                    <span className="rounded-full bg-stone-100 px-2 py-0.5 font-bold">
                      {o.status}
                    </span>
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
