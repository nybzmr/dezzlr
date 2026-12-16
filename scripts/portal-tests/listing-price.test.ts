import { expect, it } from 'vitest';
import { listingPaise, listingRupees } from '../../apps/merchant/src/lib/listing-price';

it('preserves paise when editing or relisting an existing price', () => {
  expect(listingRupees(14999)).toBe('149.99');
  expect(listingRupees(12345)).toBe('123.45');
});

it('accepts only whole paise and round trips prices without rounding', () => {
  for (const price of [1000, 1101, 12345, 14999, 1000000]) {
    expect(listingPaise(listingRupees(price))).toBe(price);
  }
  expect(listingPaise('10.9')).toBe(1090);
  for (const price of ['', '1e3', '12.345', '-11', '9007199254740993']) {
    expect(listingPaise(price)).toBeNaN();
  }
});
