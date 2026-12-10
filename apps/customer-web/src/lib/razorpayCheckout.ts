import { apiFetch } from './api';

export const RAZORPAY_CHECKOUT_SCRIPT_URL =
  'https://checkout.razorpay.com/v1/checkout.js';

export interface RazorpaySuccessPayload {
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
    if (existing) {
      if (window.Razorpay) {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener(
        'error',
        () => {
          loadScriptPromise = null;
          reject(new Error('Failed to load Razorpay Checkout script'));
        },
        { once: true },
      );
      return;
    }

    const script = document.createElement('script');
    script.src = RAZORPAY_CHECKOUT_SCRIPT_URL;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      loadScriptPromise = null;
      reject(new Error('Failed to load Razorpay Checkout script'));
    };
    document.head.appendChild(script);
  });

  return loadScriptPromise;
}

export interface OpenRazorpayCheckoutParams {
  orderId: string;
  keyId: string;
  gatewayOrderId: string;
  amount: number;
  currency: string;
  contact?: string | null;
  onOrderRefreshed: () => Promise<void> | void;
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
  onOrderRefreshed,
  onDismiss,
  onError,
}: OpenRazorpayCheckoutParams): Promise<void> {
  await loadRazorpayCheckoutScript();
  const RazorpayCtor = window.Razorpay;
  if (!RazorpayCtor) {
    throw new Error('Razorpay Checkout SDK unavailable after loading');
  }

  let handled = false;

  const handler = async (response: RazorpaySuccessPayload) => {
    handled = true;
    try {
      await apiFetch(`/orders/${orderId}/payment/verify`, {
        method: 'POST',
        body: JSON.stringify({
          gatewayOrderId: response.razorpay_order_id,
          gatewayPaymentId: response.razorpay_payment_id,
          signature: response.razorpay_signature,
        }),
      });
      await onOrderRefreshed();
    } catch (err) {
      onError?.(err);
    }
  };

  const rzp = new RazorpayCtor({
    key: keyId,
    order_id: gatewayOrderId,
    amount,
    currency,
    name: 'Dezzlr',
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
      onError?.(err);
    });
  }

  rzp.open();
}
