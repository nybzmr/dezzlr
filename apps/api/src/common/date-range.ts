import { z } from 'zod';
import { parseIstDateBaseUtcMs } from '@dezzlr/shared';
import { Errors } from './errors';

const instant = z.iso.datetime({ offset: true });

function boundary(raw: string | undefined, end: boolean): Date | null {
  if (raw === undefined || raw === '') return null;
  if (typeof raw === 'string') {
    const text = raw.trim();
    const midnight = parseIstDateBaseUtcMs(text);
    if (midnight !== null) return new Date(midnight + (end ? 86_399_999 : 0));
    if (instant.safeParse(text).success && Number.isFinite(Date.parse(text))) return new Date(text);
  }
  throw Errors.badRequest('INVALID_DATE_RANGE', 'Use an IST calendar date or a timestamp with an explicit offset');
}

export function parseDateRange(from?: string, to?: string) {
  const start = boundary(from, false);
  const end = boundary(to, true);
  if (start && end && start > end) {
    throw Errors.badRequest('INVALID_DATE_RANGE', 'from cannot be after to');
  }
  return { start, end };
}
