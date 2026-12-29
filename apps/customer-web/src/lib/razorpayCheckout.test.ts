import { expect, it, vi } from 'vitest';
import { loadRazorpayCheckoutScript, RAZORPAY_CHECKOUT_SCRIPT_URL } from './razorpayCheckout';

it('replaces a failed checkout script and bounds the wait for a stalled download', async () => {
  vi.useFakeTimers();
  const script = () => document.querySelector<HTMLScriptElement>(`script[src="${RAZORPAY_CHECKOUT_SCRIPT_URL}"]`);
  try {
    const first = loadRazorpayCheckoutScript();
    const failed = script()!;
    failed.dispatchEvent(new Event('error'));
    await expect(first).rejects.toThrow();
    const retry = loadRazorpayCheckoutScript();
    expect(script()).not.toBe(failed);
    const result = expect(retry).rejects.toThrow(/connection|timed out/i);
    await vi.advanceTimersByTimeAsync(20000);
    await result;
    expect(script()).toBeNull();
  } finally {
    script()?.remove();
    vi.useRealTimers();
  }
});
