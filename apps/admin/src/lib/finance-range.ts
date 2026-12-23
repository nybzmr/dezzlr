import { getIstDateKey } from '@dezzlr/shared';

export function financeRange(days: number, now = Date.now()) {
  return { from: getIstDateKey(1 - days, now), to: getIstDateKey(0, now) };
}
