import { apiFetch } from './api';

export const RAZORPAY_CHECKOUT_SCRIPT_URL =
  'https://checkout.razorpay.com/v1/checkout.js';

interface RazorpaySuccessPayload {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

interface RazorpayModalOptions {
  key: string;
  order_id: string;
  amount: number;
  currency: string;
  name: string;
  description?: string;
  timeout?: number;
  prefill: {
    contact: string;
  };
  handler: (response: RazorpaySuccessPayload) => void;
  modal?: {
    ondismiss?: () => void;
  };
}

interface RazorpayInstance {
  open: () => void;
  on?: (event: string, cb: (resp: unknown) => void) => void;
}

interface RazorpayConstructor {
  new (options: RazorpayModalOptions): RazorpayInstance;
}

declare global {
  interface Window {
    Razorpay?: RazorpayConstructor;
  }
}

let loadScriptPromise: Promise<void> | null = null;

export function loadRazorpayCheckoutScript(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Razorpay Checkout requires a browser environment'));
  }
  if (window.Razorpay) {
    return Promise.resolve();
  }
  if (loadScriptPromise) {
    return loadScriptPromise;
  }

  loadScriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${RAZORPAY_CHECKOUT_SCRIPT_URL}"]`,
    );
    const script = existing ?? document.createElement('script');
    const cleanup = () => {
      window.clearTimeout(timer);
      script.removeEventListener('load', loaded);
      script.removeEventListener('error', failed);
      loadScriptPromise = null;
    };
    const failed = () => {
      cleanup();
      script.remove();
      reject(new Error('Could not open payment. Check your connection and retry from Orders.'));
    };
    const loaded = () => {
      if (!window.Razorpay) return failed();
      cleanup();
      resolve();
    };
    const timer = window.setTimeout(failed, 15_000);
    script.addEventListener('load', loaded);
    script.addEventListener('error', failed);
    if (!existing) {
      script.src = RAZORPAY_CHECKOUT_SCRIPT_URL;
      script.async = true;
      document.head.appendChild(script);
    }
  });

  return loadScriptPromise;
}

interface OpenRazorpayCheckoutParams {
  orderId: string;
  keyId: string;
  gatewayOrderId: string;
  amount: number;
  currency: string;
  contact?: string | null;
  orderNumber?: string;
  reservationExpiresAt?: string;
  onOrderRefreshed: (status: string) => Promise<void> | void;
  onDismiss?: () => void;
  onError?: (err: unknown) => void;
}

export async function openRazorpayCheckout({
  orderId,
  keyId,
  gatewayOrderId,
  amount,
  currency,
  contact,
  orderNumber,
  reservationExpiresAt,
  onOrderRefreshed,
  onDismiss,
  onError,
}: OpenRazorpayCheckoutParams): Promise<void> {
  await loadRazorpayCheckoutScript();
  let checkoutTimeoutSeconds: number | undefined;
  if (reservationExpiresAt) {
    const remainingSec = Math.floor(
      (new Date(reservationExpiresAt).getTime() - Date.now()) / 1000,
    );
    if (remainingSec < 15) {
      throw new Error(
        'Less than 15 seconds remain on this hold. Wait for it to release and place a fresh reservation.',
      );
    }
    checkoutTimeoutSeconds = Math.max(15, remainingSec - 10);
  }

  const RazorpayCtor = window.Razorpay;
  if (!RazorpayCtor) {
    throw new Error('Razorpay Checkout SDK unavailable after loading');
  }

  let handled = false;

  const normalizeRazorpayError = (err: unknown): Error => {
    if (err instanceof Error) return err;
    if (err && typeof err === 'object') {
      const maybeObj = err as {
        message?: unknown;
        description?: unknown;
        error?: { description?: unknown; reason?: unknown; code?: unknown };
      };
      const detail =
        (typeof maybeObj.error?.description === 'string' &&
          maybeObj.error.description.trim()) ||
        (typeof maybeObj.description === 'string' && maybeObj.description.trim()) ||
        (typeof maybeObj.message === 'string' && maybeObj.message.trim()) ||
        (typeof maybeObj.error?.reason === 'string' && maybeObj.error.reason.trim());
      if (detail) {
        return new Error(detail);
      }
    }
    return new Error('Payment was not completed. Please try again.');
  };

  const handler = async (response: RazorpaySuccessPayload) => {
    handled = true;
    try {
      const verified = await apiFetch<{ status: string }>(`/orders/${orderId}/payment/verify`, {
        method: 'POST',
        body: JSON.stringify({
          gatewayOrderId: response.razorpay_order_id,
          gatewayPaymentId: response.razorpay_payment_id,
          signature: response.razorpay_signature,
        }),
      });
      await onOrderRefreshed(verified.status);
    } catch (err) {
      onError?.(normalizeRazorpayError(err));
    }
  };

  const rzp = new RazorpayCtor({
    key: keyId,
    order_id: gatewayOrderId,
    amount,
    currency,
    name: 'Dezzlr',
    ...(orderNumber ? { description: `Order ${orderNumber}` } : {}),
    ...(checkoutTimeoutSeconds !== undefined
      ? { timeout: checkoutTimeoutSeconds }
      : {}),
    prefill: {
      contact: contact ?? '',
    },
    handler: (res) => {
      void handler(res);
    },
    modal: {
      ondismiss: () => {
        if (!handled) {
          onDismiss?.();
        }
      },
    },
  });

  if (typeof rzp.on === 'function') {
    rzp.on('payment.failed', (err) => {
      if (handled) return;
      onError?.(normalizeRazorpayError(err));
    });
  }

  rzp.open();
}
