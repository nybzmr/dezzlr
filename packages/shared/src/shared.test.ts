import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateDiscountPercent,
  calculateOrderTotals,
  calculateReservationFee,
  calculateSettlement,
  canOrderTransition,
  confirmQrCollectionSchema,
  createListingSchema,
  createOrderDisputeSchema,
  DEFAULT_RESERVATION_FEE_CONFIG,
  evaluateDisputeEligibility,
  isTerminalOrderStatus,
  normalizeIndianPhone,
  registerCustomerSchema,
  requestPhoneOtpSchema,
  resolveOrderDisputeSchema,
  sellerNoShowDecisionSchema,
  SETTLEMENT_CALCULATION_OUTCOMES,
  SettlementCalculationOutcome,
  updatePlatformSettingsSchema,
  verifyPhoneOtpSchema,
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

test('confirmQrCollectionSchema requires food handover confirmation', () => {
  const missingConfirm = confirmQrCollectionSchema.safeParse({
    pickupCode: 'ABC123',
    foodHandedOverConfirmed: false,
  });
  assert.equal(missingConfirm.success, false);

  const valid = confirmQrCollectionSchema.safeParse({
    pickupCode: 'ABC123',
    foodHandedOverConfirmed: true,
  });
  assert.equal(valid.success, true);
});

test('calculateOrderTotals computes prepay totals with rounding boundaries and min/max clamps', () => {
  const cases: Array<{
    foodSubtotalPaise: number;
    expectedFeePaise: number;
    label: string;
  }> = [
    { foodSubtotalPaise: 1, expectedFeePaise: 500, label: 'min clamp at 1 paisa' },
    { foodSubtotalPaise: 50, expectedFeePaise: 500, label: 'min clamp at 50 paise' },
    { foodSubtotalPaise: 100, expectedFeePaise: 500, label: 'min clamp at ₹1' },
    { foodSubtotalPaise: 9999, expectedFeePaise: 500, label: 'min clamp below ₹100' },
    { foodSubtotalPaise: 10000, expectedFeePaise: 500, label: 'exact ₹5 at ₹100' },
    { foodSubtotalPaise: 10979, expectedFeePaise: 500, label: 'raw 549p rounds down to ₹5' },
    { foodSubtotalPaise: 11000, expectedFeePaise: 600, label: 'raw 550p half-rupee rounds up to ₹6' },
    { foodSubtotalPaise: 12979, expectedFeePaise: 600, label: 'raw 649p rounds down to ₹6' },
    { foodSubtotalPaise: 13000, expectedFeePaise: 700, label: 'raw 650p half-rupee rounds up to ₹7' },
    { foodSubtotalPaise: 14900, expectedFeePaise: 700, label: 'raw 745p rounds down to ₹7' },
    { foodSubtotalPaise: 15000, expectedFeePaise: 800, label: 'raw 750p half-rupee rounds up to ₹8' },
    { foodSubtotalPaise: 20000, expectedFeePaise: 1000, label: 'exact ₹10 at ₹200' },
    { foodSubtotalPaise: 28979, expectedFeePaise: 1400, label: 'raw 1449p rounds down to ₹14' },
    { foodSubtotalPaise: 29000, expectedFeePaise: 1500, label: 'raw 1450p rounds up to ₹15' },
    { foodSubtotalPaise: 30000, expectedFeePaise: 1500, label: 'exact ₹15 at ₹300' },
    { foodSubtotalPaise: 50000, expectedFeePaise: 1500, label: 'max clamp at ₹500' },
    { foodSubtotalPaise: 100000, expectedFeePaise: 1500, label: 'max clamp at ₹1000' },
  ];

  for (const tc of cases) {
    const totals = calculateOrderTotals(tc.foodSubtotalPaise, DEFAULT_RESERVATION_FEE_CONFIG);
    assert.equal(totals.foodSubtotalPaise, tc.foodSubtotalPaise, tc.label);
    assert.equal(totals.platformFeePaise, tc.expectedFeePaise, tc.label);
    assert.equal(totals.platformFeeTaxPaise, 0, tc.label);
    assert.equal(
      totals.totalPayablePaise,
      tc.foodSubtotalPaise + tc.expectedFeePaise,
      tc.label,
    );
    assert.equal(Number.isInteger(totals.totalPayablePaise), true, tc.label);
  }

  const gstTotals = calculateOrderTotals(15000, {
    ...DEFAULT_RESERVATION_FEE_CONFIG,
    taxMode: 'GST_EXCLUSIVE',
    taxRateBps: 1800,
  });
  assert.deepEqual(gstTotals, {
    foodSubtotalPaise: 15000,
    platformFeePaise: 800,
    platformFeeTaxPaise: 144,
    totalPayablePaise: 15944,
  });
});

test('calculateSettlement preserves amount_charged = refunded + merchant_share + platform_retained across 1..100000 paise', () => {
  const sampledSubtotals = [
    1, 2, 49, 50, 99, 100, 999, 2500, 5000, 9999, 10000, 10979, 11000,
    12979, 13000, 15000, 19999, 20000, 28979, 29000, 30000, 50000, 75000, 100000,
  ];
  for (let p = 1; p <= 100000; p += 1337) {
    if (!sampledSubtotals.includes(p)) sampledSubtotals.push(p);
  }

  const configs = [
    DEFAULT_RESERVATION_FEE_CONFIG,
    {
      ...DEFAULT_RESERVATION_FEE_CONFIG,
      taxMode: 'GST_EXCLUSIVE' as const,
      taxRateBps: 1800,
    },
  ];

  for (const cfg of configs) {
    for (const foodSubtotalPaise of sampledSubtotals) {
      const totals = calculateOrderTotals(foodSubtotalPaise, cfg);
      const feeAndTax = totals.platformFeePaise + totals.platformFeeTaxPaise;
      const orderInput = {
        amountChargedPaise: totals.totalPayablePaise,
        foodSubtotalPaise: totals.foodSubtotalPaise,
        platformFeePaise: totals.platformFeePaise,
        platformFeeTaxPaise: totals.platformFeeTaxPaise,
      };

      const expectedByOutcome: Record<
        SettlementCalculationOutcome,
        { refund: number; merchant: number; platform: number }
      > = {
        EARLY_CANCEL_FULL: {
          refund: totals.totalPayablePaise,
          merchant: 0,
          platform: 0,
        },
        MERCHANT_CANCEL: {
          refund: totals.totalPayablePaise,
          merchant: 0,
          platform: 0,
        },
        EARLY_CANCEL_FOOD_ONLY: {
          refund: foodSubtotalPaise,
          merchant: 0,
          platform: feeAndTax,
        },
        NOSHOW_RESOLD: {
          refund: foodSubtotalPaise,
          merchant: 0,
          platform: feeAndTax,
        },
        NOSHOW_UNSOLD: {
          refund: 0,
          merchant: foodSubtotalPaise,
          platform: feeAndTax,
        },
        COLLECTED: {
          refund: 0,
          merchant: foodSubtotalPaise,
          platform: feeAndTax,
        },
      };

      for (const outcome of SETTLEMENT_CALCULATION_OUTCOMES) {
        const split = calculateSettlement(orderInput, outcome);
        assert.equal(Number.isInteger(split.refundToCustomerPaise), true);
        assert.equal(Number.isInteger(split.merchantShareLiabilityPaise), true);
        assert.equal(Number.isInteger(split.platformRetainedPaise), true);
        assert.equal(split.refundToCustomerPaise >= 0, true);
        assert.equal(split.merchantShareLiabilityPaise >= 0, true);
        assert.equal(split.platformRetainedPaise >= 0, true);

        const expected = expectedByOutcome[outcome];
        assert.equal(split.refundToCustomerPaise, expected.refund);
        assert.equal(split.merchantShareLiabilityPaise, expected.merchant);
        assert.equal(split.platformRetainedPaise, expected.platform);
        assert.equal(
          split.refundToCustomerPaise +
            split.merchantShareLiabilityPaise +
            split.platformRetainedPaise,
          totals.totalPayablePaise,
        );
      }
    }
  }

  // Also accepts minimal { amountChargedPaise, foodSubtotalPaise }
  assert.deepEqual(
    calculateSettlement(
      { amountChargedPaise: 15800, foodSubtotalPaise: 15000 },
      'NOSHOW_RESOLD',
    ),
    {
      refundToCustomerPaise: 15000,
      merchantShareLiabilityPaise: 0,
      platformRetainedPaise: 800,
    },
  );

  // Rejects mismatched or float values
  assert.throws(() =>
    calculateSettlement(
      {
        amountChargedPaise: 15800,
        foodSubtotalPaise: 15000,
        platformFeePaise: 500,
      },
      'COLLECTED',
    ),
  );
  assert.throws(() =>
    calculateSettlement(
      { amountChargedPaise: 100.5, foodSubtotalPaise: 100 },
      'COLLECTED',
    ),
  );
});

test('order state machine enforces NO_SHOW and NO_SHOW_FORFEITED transitions', () => {
  assert.equal(canOrderTransition('CONFIRMED', 'NO_SHOW'), true);
  assert.equal(canOrderTransition('NO_SHOW', 'REFUND_REQUIRED'), true);
  assert.equal(canOrderTransition('NO_SHOW', 'NO_SHOW_FORFEITED'), true);
  assert.equal(canOrderTransition('NO_SHOW', 'COLLECTED'), false);
  assert.equal(canOrderTransition('CANCELLED', 'NO_SHOW'), false);
  assert.equal(canOrderTransition('CANCELLED', 'NO_SHOW_FORFEITED'), false);
  assert.equal(isTerminalOrderStatus('NO_SHOW'), false);
  assert.equal(isTerminalOrderStatus('NO_SHOW_FORFEITED'), true);
  assert.equal(canOrderTransition('NO_SHOW_FORFEITED', 'REFUNDED'), false);
});

test('sellerNoShowDecisionSchema and updatePlatformSettingsSchema validate prepay/no-show fields', () => {
  assert.equal(
    sellerNoShowDecisionSchema.safeParse({ outcome: 'RESOLD', note: 'Sold at counter' }).success,
    true,
  );
  assert.equal(
    sellerNoShowDecisionSchema.safeParse({ outcome: 'UNSOLD' }).success,
    true,
  );
  assert.equal(
    sellerNoShowDecisionSchema.safeParse({ outcome: 'PENDING' }).success,
    false,
  );
  assert.equal(
    sellerNoShowDecisionSchema.safeParse({ outcome: 'RESOLD', note: 'x'.repeat(301) }).success,
    false,
  );

  const settingsOk = updatePlatformSettingsSchema.safeParse({
    refundFeeOnEarlyCancel: false,
    sellerDecisionHours: 12,
    noShowDefaultOutcome: 'KEEP_FOR_MERCHANT',
    payoutHoldHours: 24,
    maxOpenHoldsPerUser: 2,
  });
  assert.equal(settingsOk.success, true);

  assert.equal(
    updatePlatformSettingsSchema.safeParse({ sellerDecisionHours: 0 }).success,
    false,
  );
  assert.equal(
    updatePlatformSettingsSchema.safeParse({ maxOpenHoldsPerUser: 0 }).success,
    false,
  );
});

test('normalizeIndianPhone accepts valid Indian mobile forms and rejects everything else', () => {
  const validCases: Array<[string, string]> = [
    ['9876543210', '+919876543210'],
    ['09876543210', '+919876543210'],
    ['919876543210', '+919876543210'],
    ['+919876543210', '+919876543210'],
    ['  +91 98765 43210  ', '+919876543210'],
    ['+91-98765-43210', '+919876543210'],
    ['0-9876543210', '+919876543210'],
    ['91 6000000001', '+916000000001'],
    ['7123456789', '+917123456789'],
    ['8123456789', '+918123456789'],
    ['9198765432', '+919198765432'],
  ];

  for (const [input, expected] of validCases) {
    assert.equal(normalizeIndianPhone(input), expected, `Expected ${input} -> ${expected}`);
    assert.equal(requestPhoneOtpSchema.parse({ phone: input }).phone, expected);
    assert.equal(verifyPhoneOtpSchema.parse({ phone: input, otp: '123456' }).phone, expected);
    assert.equal(
      registerCustomerSchema.parse({
        email: 'cust@dezzlr.in',
        password: 'Password123!',
        fullName: 'Customer Name',
        phone: input,
      }).phone,
      expected,
    );
  }

  const invalidCases = [
    '',
    '   ',
    '987654321',
    '98765432101',
    '0987654321',
    '91987654321',
    '+9109876543210',
    '00919876543210',
    '+14155552671',
    '+447911123456',
    '5876543210',
    '1234567890',
    '0000000000',
    '+9198765abc10',
    '-9876543210',
    '98765--43210',
    '+91+919876543210',
  ];

  for (const bad of invalidCases) {
    assert.throws(() => normalizeIndianPhone(bad), `Expected rejection for "${bad}"`);
    assert.equal(requestPhoneOtpSchema.safeParse({ phone: bad }).success, false);
    assert.equal(verifyPhoneOtpSchema.safeParse({ phone: bad, otp: '123456' }).success, false);
    assert.equal(
      registerCustomerSchema.safeParse({
        email: 'cust@dezzlr.in',
        password: 'Password123!',
        fullName: 'Customer Name',
        phone: bad,
      }).success,
      false,
    );
  }

  // Omitting optional phone on customer registration still succeeds
  assert.equal(
    registerCustomerSchema.safeParse({
      email: 'cust@dezzlr.in',
      password: 'Password123!',
      fullName: 'Customer Name',
    }).success,
    true,
  );
});

test('evaluateDisputeEligibility and dispute schemas enforce 24h windows and allowed kinds', () => {
  const now = Date.parse('2026-12-10T12:00:00.000Z');
  const within12h = new Date(now - 12 * 3600_000);
  const past25h = new Date(now - 25 * 3600_000);

  const forfeitedOk = evaluateDisputeEligibility(
    {
      status: 'NO_SHOW_FORFEITED',
      sellerDecision: 'UNSOLD',
      sellerDecisionAt: within12h,
      hasExistingDispute: false,
    },
    now,
  );
  assert.equal(forfeitedOk.canDispute, true);
  assert.equal(forfeitedOk.disputeDeadlineAt, new Date(within12h.getTime() + 24 * 3600_000).toISOString());
  assert.equal(forfeitedOk.allowedKinds.includes('I_WAS_THERE'), true);

  const collectedOk = evaluateDisputeEligibility(
    {
      status: 'COLLECTED',
      collectedAt: within12h,
      hasExistingDispute: false,
    },
    now,
  );
  assert.equal(collectedOk.canDispute, true);
  assert.deepEqual(collectedOk.allowedKinds, ['WRONG_FOOD']);

  const earlyCancelBlocked = evaluateDisputeEligibility(
    {
      status: 'CANCELLED',
      sellerDecision: null,
      sellerDecisionAt: null,
      hasExistingDispute: false,
    },
    now,
  );
  assert.equal(earlyCancelBlocked.canDispute, false);

  const lateCancelDecidedOk = evaluateDisputeEligibility(
    {
      status: 'CANCELLED',
      sellerDecision: 'UNSOLD',
      sellerDecisionAt: within12h,
      hasExistingDispute: false,
    },
    now,
  );
  assert.equal(lateCancelDecidedOk.canDispute, true);

  const expired = evaluateDisputeEligibility(
    {
      status: 'NO_SHOW_FORFEITED',
      sellerDecision: 'UNSOLD',
      sellerDecisionAt: past25h,
      hasExistingDispute: false,
    },
    now,
  );
  assert.equal(expired.canDispute, false);
  assert.equal(expired.reasonIfIneligible, 'WINDOW_EXPIRED');

  const alreadyDisputed = evaluateDisputeEligibility(
    {
      status: 'NO_SHOW_FORFEITED',
      sellerDecision: 'UNSOLD',
      sellerDecisionAt: within12h,
      hasExistingDispute: true,
    },
    now,
  );
  assert.equal(alreadyDisputed.canDispute, false);
  assert.equal(alreadyDisputed.reasonIfIneligible, 'ALREADY_DISPUTED');

  assert.equal(
    createOrderDisputeSchema.safeParse({ kind: 'I_WAS_THERE', description: 'Arrived before close' }).success,
    true,
  );
  assert.equal(
    resolveOrderDisputeSchema.safeParse({ resolution: 'REFUND_FULL', note: 'Goodwill refund' }).success,
    true,
  );
});
