import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateDiscountPercent,
  calculateReservationFee,
  canOrderTransition,
  confirmQrCollectionSchema,
  createListingSchema,
  DEFAULT_RESERVATION_FEE_CONFIG,
  isTerminalOrderStatus,
} from './index';

test('calculateReservationFee enforces 5% rounded to nearest rupee clamped [₹5, ₹15]', () => {
  const cases: Array<[number, number]> = [
    [6000, 500],   // ₹60 -> ₹5
    [10000, 500],  // ₹100 -> ₹5
    [15000, 800],  // ₹150 -> 750 paise -> ₹8
    [20000, 1000], // ₹200 -> ₹10
    [30000, 1500], // ₹300 -> ₹15
    [50000, 1500], // ₹500 -> ₹15
  ];
  for (const [subtotal, expectedFee] of cases) {
    const res = calculateReservationFee(subtotal, DEFAULT_RESERVATION_FEE_CONFIG);
    assert.equal(res.foodSubtotalPaise, subtotal);
    assert.equal(res.reservationFeePaise, expectedFee);
    assert.equal(res.payNowPaise, expectedFee);
    assert.equal(res.payAtPickupPaise, subtotal);
  }
});

test('calculateReservationFee applies GST_EXCLUSIVE tax separately only when configured', () => {
  const res = calculateReservationFee(20000, {
    ...DEFAULT_RESERVATION_FEE_CONFIG,
    taxMode: 'GST_EXCLUSIVE',
    taxRateBps: 1800,
  });
  assert.equal(res.reservationFeePaise, 1000);
  assert.equal(res.reservationFeeTaxPaise, 180);
  assert.equal(res.payNowPaise, 1180);
  assert.equal(res.payAtPickupPaise, 20000);
});

test('calculateDiscountPercent returns rounded percentage', () => {
  assert.equal(calculateDiscountPercent(40000, 15000), 63);
  assert.equal(calculateDiscountPercent(10000, 10000), 0);
});

test('order state machine reflects fee-pending reservation lifecycle', () => {
  assert.equal(canOrderTransition('FEE_PENDING', 'CONFIRMED'), true);
  assert.equal(canOrderTransition('CONFIRMED', 'COLLECTED'), true);
  assert.equal(canOrderTransition('CONFIRMED', 'MERCHANT_CANCELLED'), true);
  assert.equal(canOrderTransition('COLLECTED', 'REFUNDED'), false);
  assert.equal(canOrderTransition('FEE_PENDING', 'COLLECTED'), false);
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
    imageUrl: '/assets/food-bakery.svg',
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

test('confirmQrCollectionSchema requires direct payment & handover confirmations', () => {
  const missingConfirm = confirmQrCollectionSchema.safeParse({
    pickupCode: 'ABC123',
    offlinePaymentMethod: 'UPI',
    confirmedAmountPaise: 15000,
    paymentReceivedConfirmed: false,
    foodHandedOverConfirmed: true,
  });
  assert.equal(missingConfirm.success, false);
});
