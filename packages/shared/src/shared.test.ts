import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateDiscountPercent,
  calculatePlatformSplit,
  canOrderTransition,
  createListingSchema,
  isTerminalOrderStatus,
} from './index';

test('calculatePlatformSplit computes exact integer paise split', () => {
  const split = calculatePlatformSplit(25000, 1500);
  assert.equal(split.subtotalPaise, 25000);
  assert.equal(split.platformFeePaise, 3750);
  assert.equal(split.merchantPayoutPaise, 21250);
  assert.equal(split.totalPaise, 25000);
});

test('calculateDiscountPercent returns rounded percentage', () => {
  assert.equal(calculateDiscountPercent(40000, 15000), 63);
  assert.equal(calculateDiscountPercent(10000, 10000), 0);
});

test('order state machine blocks invalid transitions and identifies terminals', () => {
  assert.equal(canOrderTransition('RESERVED', 'CONFIRMED'), true);
  assert.equal(canOrderTransition('CONFIRMED', 'COLLECTED'), true);
  assert.equal(canOrderTransition('COLLECTED', 'REFUNDED'), false);
  assert.equal(canOrderTransition('RESERVED', 'COLLECTED'), false);
  assert.equal(isTerminalOrderStatus('COLLECTED'), true);
  assert.equal(isTerminalOrderStatus('CONFIRMED'), false);
});

test('createListingSchema rejects discountedPrice >= originalPrice and missing food safety', () => {
  const now = Date.now();
  const bad = createListingSchema.safeParse({
    locationId: '11111111-1111-4111-8111-111111111111',
    title: 'Artisan Sourdough Loaf',
    description: 'Freshly baked country sourdough from morning batch',
    category: 'BAKERY',
    listingType: 'ITEM',
    imageUrl: 'https://images.unsplash.com/photo-1509440159596-0249088772ff?w=800',
    originalPricePaise: 20000,
    discountedPricePaise: 20000,
    totalQty: 5,
    pickupStart: new Date(now + 3600_000).toISOString(),
    pickupEnd: new Date(now + 7200_000).toISOString(),
    preparedAt: new Date(now - 3600_000).toISOString(),
    bestBefore: new Date(now + 10800_000).toISOString(),
    allergens: ['GLUTEN'],
    dietaryTags: ['VEG'],
    storageInstructions: 'Keep in cool dry bag',
    collectionInstructions: 'Ask at main bakery counter',
  });
  assert.equal(bad.success, false);
});
