import { expect, it } from 'vitest';
import { financeRange } from '../../apps/admin/src/lib/finance-range';

it('selects finance dates at India midnight regardless of browser timezone', () => {
  const midnight = Date.parse('2028-02-29T18:30:00Z');
  expect(financeRange(1, midnight)).toEqual({ from: '2028-03-01', to: '2028-03-01' });
  expect(financeRange(30, midnight).from).toBe('2028-02-01');
  expect(financeRange(7, midnight)).toEqual({
    from: '2028-02-24', to: '2028-03-01',
  });
});
