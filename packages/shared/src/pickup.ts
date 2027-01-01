import { formatIstTime } from './formatters';

// Reserve the last five minutes for handover, and allow five minutes for checkout.
export const BOOKING_BUFFER_MS = 10 * 60_000;
export const PAYMENT_BUFFER_MS = 5 * 60_000;

export function canBook(end: number, now = Date.now()) {
  return Number.isFinite(end) && now < end - BOOKING_BUFFER_MS;
}

export function canConfirm(end: number, now = Date.now()) {
  return Number.isFinite(end) && now < end - PAYMENT_BUFFER_MS;
}

export function bookingLabel(end: number, locale: string, open: boolean) {
  const time = formatIstTime(end - BOOKING_BUFFER_MS);
  return locale === 'hi'
    ? open ? `${time} से पहले बुक करें` : 'बुकिंग बंद है'
    : open ? `Book before ${time}` : 'Booking closed';
}

export function bookingNote(end: number, locale: string, now = Date.now()) {
  const hi = locale === 'hi';
  if (!canBook(end, now)) return hi
    ? 'बुकिंग बंद है। पिकअप समाप्त होने से 10 मिनट पहले बुकिंग बंद होती है। बाद का समय चुनें।'
    : 'Booking closed. Book at least 10 minutes before pickup ends. Choose a later window.';
  const book = formatIstTime(end - BOOKING_BUFFER_MS);
  const pay = formatIstTime(end - PAYMENT_BUFFER_MS);
  return hi
    ? `बुकिंग ${book} से पहले करें। होल्ड समाप्त होने या ${pay}, जो पहले हो, उससे पहले भुगतान करें।`
    : `Book before ${book}. Pay before your hold expires or ${pay}, whichever comes first.`;
}

export function checkoutNote(expiresAt: string, locale: string) {
  const time = formatIstTime(expiresAt);
  return locale === 'hi'
    ? `${time} से पहले भुगतान करें। पिकअप समाप्त होने में 5 मिनट या कम बचे तो टिकट नहीं मिलेगा और कटे हुए पूरे पैसे स्वतः वापस किए जाएंगे।`
    : `Pay before ${time}. If confirmed with 5 minutes or less left for pickup, no ticket will be issued and any captured payment will be refunded in full.`;
}

export function closedPaymentNote(order: { status: string; authorizationNotCaptured?: boolean }, locale: string) {
  const hi = locale === 'hi';
  if (order.status === 'REFUND_REQUIRED') return hi
    ? 'पिकअप उपलब्ध नहीं है। पूरा रिफंड अनुरोधित है। स्थिति के लिए ऑर्डर देखें या मदद लें।'
    : 'No pickup. A full refund has been requested. Check Orders for updates or contact Help.';
  if (order.status !== 'EXPIRED' && order.status !== 'CANCELLED') return '';
  if (order.authorizationNotCaptured) return hi
    ? 'ऑर्डर बंद है। भुगतान अधिकृत हुआ था लेकिन राशि नहीं ली गई। बैंक का अस्थायी होल्ड बना रहे तो बैंक से संपर्क करें।'
    : 'Order closed. Your bank authorized payment, but Dezzlr did not capture it. Contact your bank if a temporary hold remains.';
  return hi
    ? 'ऑर्डर बंद है। भुगतान की पुष्टि नहीं हुई है। पैसे कटे हैं तो दोबारा भुगतान न करें। ऑर्डर देखें या मदद लें।'
    : 'Order closed without a confirmed payment. If debited, do not pay again. Check Orders for updates or contact Help.';
}
