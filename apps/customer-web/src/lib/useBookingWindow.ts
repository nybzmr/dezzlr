import { useEffect, useState } from 'react';
import { BOOKING_BUFFER_MS, canBook } from '@dezzlr/shared';

export function useBookingWindow(end: number) {
  const [, refresh] = useState(0);
  useEffect(() => {
    const delay = end - BOOKING_BUFFER_MS - Date.now();
    if (delay <= 0 || !Number.isFinite(delay)) return;
    const timer = setTimeout(() => refresh(n => n + 1), delay + 1);
    return () => clearTimeout(timer);
  }, [end]);
  return canBook(end);
}
