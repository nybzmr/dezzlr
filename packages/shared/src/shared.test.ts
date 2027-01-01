import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGoogleMapsDirectionsUrl,
  orderSummary, canBook, canConfirm, bookingNote, closedPaymentNote,
  savedLocationLabel,
  confirmEmailChangeSchema,
  confirmPhoneChangeSchema,
  requestEmailChangeOtpSchema,
  requestPhoneChangeOtpSchema,
} from './index';
import {
  calculateDiscountPercent,
  calculateOrderTotals,
  calculateReservationFee,
  calculateSettlement,
  canOrderTransition,
  confirmQrCollectionSchema,
  createListingSchema,
  createOrderDisputeSchema,
  createProductSchema,
  createWebSessionCoordinator,
  DEFAULT_RESERVATION_FEE_CONFIG,
  evaluateDisputeEligibility,
  FIXED_PICKUP_SLOT_MS,
  googleSignInSchema,
  isTerminalOrderStatus,
  LISTING_TYPES,
  normalizeIndianPhone,
  registerCustomerSchema,
  requestPasswordOtpSchema,
  requestPhoneOtpSchema,
  resetPasswordSchema,
  resolveListingDietary,
  resolveOrderDisputeSchema,
  SETTLEMENT_CALCULATION_OUTCOMES,
  SettlementCalculationOutcome,
  updateListingSchema,
  updatePlatformSettingsSchema,
  updateProductSchema,
  updateProfileSchema,
  validateFoodSafetyConsistency,
  validatePickupSlot,
  verifyPasswordOtpSchema,
  verifyPhoneOtpSchema,
  changePasswordSchema,
  googlePasswordRecoverySchema,
  requestEmailOtpSchema,
  verifyEmailOtpSchema,
  requestChangePasswordOtpSchema,
  formatSignedInr,
  formatIstDate,
  formatIstTime,
  formatIstDateTime,
  formatIstWindow,
  formatIstTimeRange,
  formatSentenceCase,
  formatOrderStatusLabel,
  formatPayableStatusLabel,
  formatAllergenLabel,
  formatListingStatusLabel,
  formatJobStatusLabel,
  formatListingCategoryLabel,
  formatMaskedPayoutDestination,
  formatProfileRequestStatusLabel,
  buildIstEndTimeOptions,
  buildIstPickupSlotsForDate,
  buildIstQuarterHourOptions,
  extractIstSlotSelectionFromIso,
  getIstDateKey,
  imageUrlSchema,
  merchantProfileRequestSchema,
  maskUpiVpa,
  ORDER_FILTER_OPTIONS,
  PAYABLE_FILTER_OPTIONS,
  resolveOrderDisplayMeta,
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
  assert.equal(canOrderTransition('COLLECTED', 'REFUNDED'), true);
  assert.equal(canOrderTransition('FEE_PENDING', 'COLLECTED'), false);
  assert.equal(isTerminalOrderStatus('COLLECTED'), false);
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
        CUSTOMER_DISPUTE: {
          refund: totals.totalPayablePaise,
          merchant: 0,
          platform: 0,
        },
        MERCHANT_CANCEL: {
          refund: totals.totalPayablePaise,
          merchant: 0,
          platform: 0,
        },
        ADMIN_FOOD_ONLY: {
          refund: foodSubtotalPaise,
          merchant: 0,
          platform: feeAndTax,
        },
        MISSED_PICKUP: {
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
      'ADMIN_FOOD_ONLY',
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

test('missed pickups settle directly and customer dispute refunds remain possible', () => {
  assert.equal(canOrderTransition('CONFIRMED', 'CANCELLED'), false);
  assert.equal(canOrderTransition('CONFIRMED', 'NO_SHOW_FORFEITED'), true);
  assert.equal(canOrderTransition('NO_SHOW_FORFEITED', 'COLLECTED'), false);
  assert.equal(canOrderTransition('CANCELLED', 'NO_SHOW_FORFEITED'), false);
  assert.equal(isTerminalOrderStatus('NO_SHOW_FORFEITED'), false);
  assert.equal(canOrderTransition('NO_SHOW_FORFEITED', 'REFUNDED'), true);
});

test('rejects retired settings and limits dispute awards to full refunds', () => {
  for (const retired of [{ sellerDecisionHours: 12 }, { refundFeeOnEarlyCancel: true },
    { noShowDefaultOutcome: 'REFUND_CUSTOMER' }, { cancellationRefundCutoffMinutes: 30 }]) {
    assert.equal(updatePlatformSettingsSchema.safeParse(retired).success, false);
  }
  assert.equal(resolveOrderDisputeSchema.safeParse({ resolution: 'REFUND_FOOD_ONLY', note: 'old' }).success, false);
  const settingsOk = updatePlatformSettingsSchema.safeParse({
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
        noticeVersion:'pilot-1', email: 'cust@example.invalid',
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
        noticeVersion:'pilot-1', email: 'cust@example.invalid',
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
      noticeVersion:'pilot-1', email: 'cust@example.invalid',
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
      noShowAt: within12h,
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
  assert.deepEqual(collectedOk.allowedKinds, ['WRONG_FOOD', 'UNSAFE_FOOD']);

  const earlyCancelBlocked = evaluateDisputeEligibility(
    {
      status: 'CANCELLED',
      hasExistingDispute: false,
    },
    now,
  );
  assert.equal(earlyCancelBlocked.canDispute, false);

  const releasedHold = evaluateDisputeEligibility(
    {
      status: 'CANCELLED',
      noShowAt: within12h,
      hasExistingDispute: false,
    },
    now,
  );
  assert.equal(releasedHold.canDispute, false);

  const expired = evaluateDisputeEligibility(
    {
      status: 'NO_SHOW_FORFEITED',
      noShowAt: past25h,
      hasExistingDispute: false,
    },
    now,
  );
  assert.equal(expired.canDispute, false);
  assert.equal(expired.reasonIfIneligible, 'WINDOW_EXPIRED');

  const alreadyDisputed = evaluateDisputeEligibility(
    {
      status: 'NO_SHOW_FORFEITED',
      noShowAt: within12h,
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

test('dietaryType enforces non-negotiable VEG / EGG / NON_VEG rules and eliminates SURPRISE_BAG', () => {
  assert.equal((LISTING_TYPES as readonly string[]).includes('SURPRISE_BAG'), false);
  assert.equal((LISTING_TYPES as readonly string[]).includes('PASTRY'), true);
  assert.equal((LISTING_TYPES as readonly string[]).includes('CAKE'), true);

  const now = Date.now();
  const baseListing = {
    locationId: '11111111-1111-4111-8111-111111111111',
    title: 'Belgian Chocolate Pastry (2 pcs)',
    description: 'Rich dark chocolate truffle pastry slices from evening batch',
    category: 'BAKERY' as const,
    listingType: 'PASTRY' as const,
    portionLabel: '2 slices · 240g',
    imageUrl: '/assets/food-bakery.svg',
    originalPricePaise: 32000,
    discountedPricePaise: 16000,
    totalQty: 5,
    pickupStart: new Date(now + 1800_000).toISOString(),
    pickupEnd: new Date(now + 5400_000).toISOString(),
    preparedAt: new Date(now - 3600_000).toISOString(),
    bestBefore: new Date(now + 10800_000).toISOString(),
    storageInstructions: 'Keep refrigerated at 4°C',
    collectionInstructions: 'Ask at pastry counter',
  };

  // VEG cannot include EGGS allergen
  assert.equal(
    createListingSchema.safeParse({
      ...baseListing,
      dietaryType: 'VEG',
      allergens: ['GLUTEN', 'EGGS'],
      dietaryTags: ['VEG'],
    }).success,
    false,
  );

  // EGG cannot carry VEGAN or JAIN tags
  assert.equal(
    createListingSchema.safeParse({
      ...baseListing,
      dietaryType: 'EGG',
      allergens: ['GLUTEN', 'EGGS'],
      dietaryTags: ['EGG', 'VEGAN'],
    }).success,
    false,
  );

  // Valid EGG pastry normalizes EGGS allergen and EGG dietary tag
  const validEgg = createListingSchema.parse({
    ...baseListing,
    dietaryType: 'EGG',
    allergens: ['GLUTEN', 'DAIRY'],
    dietaryTags: ['EGG'],
  });
  const resolved = resolveListingDietary(validEgg);
  assert.equal(resolved.dietaryType, 'EGG');
  assert.equal(resolved.allergens.includes('EGGS'), true);
  assert.equal(resolved.dietaryTags.includes('EGG'), true);

  // Legacy caller omitting dietaryType with EGGS allergen derives EGG cleanly
  const inferred = resolveListingDietary({
    allergens: ['GLUTEN', 'EGGS'],
    dietaryTags: ['VEG'],
  });
  assert.equal(inferred.dietaryType, 'EGG');
  assert.equal(inferred.dietaryTags.includes('VEG'), false);
  assert.equal(inferred.dietaryTags.includes('EGG'), true);

  assert.equal(
    updateProfileSchema.safeParse({
      fullName: 'Sample Buyer',
      email: 'sample@example.com',
      dietPreference: 'EGG',
      notificationsEnabled: true,
    }).success,
    true,
  );
});

test('googleSignInSchema and createWebSessionCoordinator prevent concurrent refresh logouts', async () => {
  assert.equal(googleSignInSchema.safeParse({ idToken: 'abc' }).success, false);
  assert.equal(
    googleSignInSchema.safeParse({ idToken: 'dev-google:eyJlbWFpbCI6ImFAZy5jb20ifQ' }).success,
    true,
  );

  const origFetch = globalThis.fetch;
  let fetchCalls = 0;
  let mockStatus = 200;
  let mockBody: unknown = {
    accessToken: 'token-new',
    user: { role: 'CUSTOMER' },
  };
  let seenSurfaceHeader = '';

  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    fetchCalls += 1;
    seenSurfaceHeader =
      (init?.headers as Record<string, string> | undefined)?.['X-Client-Surface'] ??
      '';
    await new Promise((r) => setTimeout(r, 15));
    return {
      ok: mockStatus >= 200 && mockStatus < 300,
      status: mockStatus,
      json: async () => mockBody,
    } as Response;
  }) as typeof fetch;

  const coord = createWebSessionCoordinator<{
    accessToken: string;
    user: { role: string };
  }>({
    surface: 'customer',
    allowedRoles: ['CUSTOMER'],
  });

  try {
    // StrictMode / parallel mount race collapses into 1 refresh request
    const [r1, r2, r3] = await Promise.all([
      coord.refresh(),
      coord.refresh(),
      coord.refresh(),
    ]);
    assert.equal(fetchCalls, 1);
    assert.equal(seenSurfaceHeader, 'customer');
    assert.equal(r1?.accessToken, 'token-new');
    assert.equal(r2?.accessToken, 'token-new');
    assert.equal(r3?.accessToken, 'token-new');

    // Transient 503 preserves active session instead of logging out prematurely
    mockStatus = 503;
    const after503 = await coord.refresh('token-new');
    assert.equal(after503?.accessToken, 'token-new');
    assert.equal(coord.getSession()?.accessToken, 'token-new');

    // Real 401 clears session cleanly
    mockStatus = 401;
    const after401 = await coord.refresh('token-new');
    assert.equal(after401, null);
    assert.equal(coord.getSession(), null);

    // Wrong role (MERCHANT cookie on customer surface) rejected
    mockStatus = 200;
    mockBody = { accessToken: 'merch-tok', user: { role: 'MERCHANT_OWNER' } };
    const wrongRole = await coord.refresh();
    assert.equal(wrongRole, null);
  } finally {
    coord.dispose();
    globalThis.fetch = origFetch;
  }
});

test('password recovery schemas validate email/SMS targets, OTP format, Google token, and passwords', () => {
  assert.equal(
    requestPasswordOtpSchema.safeParse({ channel: 'EMAIL', identifier: 'user@example.com' }).success,
    true,
  );
  assert.equal(
    requestPasswordOtpSchema.safeParse({ channel: 'EMAIL', identifier: 'not-an-email' }).success,
    false,
  );
  assert.equal(
    requestPasswordOtpSchema.safeParse({ channel: 'SMS', identifier: '09876543210' }).success,
    true,
  );
  assert.equal(
    requestPasswordOtpSchema.safeParse({ channel: 'SMS', identifier: '12345' }).success,
    false,
  );
  assert.equal(
    verifyPasswordOtpSchema.safeParse({
      channel: 'EMAIL',
      identifier: 'user@example.com',
      otp: '123456',
    }).success,
    true,
  );
  assert.equal(
    verifyPasswordOtpSchema.safeParse({
      channel: 'EMAIL',
      identifier: 'user@example.com',
      otp: '12ab56',
    }).success,
    false,
  );
  assert.equal(
    googlePasswordRecoverySchema.safeParse({ idToken: 'dev-google:eyJlbWFpbCI6ImFAZy5jb20ifQ' }).success,
    true,
  );
  assert.equal(
    resetPasswordSchema.safeParse({ resetToken: 'short', newPassword: 'Password123!' }).success,
    false,
  );
  assert.equal(
    resetPasswordSchema.safeParse({ resetToken: 'a'.repeat(32), newPassword: 'Password123!' }).success,
    true,
  );
  assert.equal(
    changePasswordSchema.safeParse({ newPassword: 'NewPassword123!' }).success,
    true,
  );
  assert.equal(
    changePasswordSchema.safeParse({ newPassword: 'short' }).success,
    false,
  );
});

test('email verification & logged-in OTP password change schemas validate variants cleanly', () => {
  assert.equal(requestEmailOtpSchema.safeParse({}).success, true);
  assert.equal(
    requestEmailOtpSchema.safeParse({ email: 'NewEmail@Example.com' }).data?.email,
    'newemail@example.com',
  );
  assert.equal(
    requestEmailOtpSchema.safeParse({ email: 'not-an-email' }).success,
    false,
  );

  assert.equal(
    verifyEmailOtpSchema.safeParse({ otp: '123456' }).success,
    true,
  );
  assert.equal(
    verifyEmailOtpSchema.safeParse({ email: 'User@Example.INVALID', otp: '123456' }).data?.email,
    'user@example.invalid',
  );
  assert.equal(
    verifyEmailOtpSchema.safeParse({ otp: '12ab56' }).success,
    false,
  );

  assert.equal(
    requestChangePasswordOtpSchema.safeParse({ channel: 'EMAIL' }).success,
    true,
  );
  assert.equal(
    requestChangePasswordOtpSchema.safeParse({ channel: 'SMS' }).success,
    true,
  );
  assert.equal(
    requestChangePasswordOtpSchema.safeParse({ channel: 'VOICE' }).success,
    false,
  );

  // OTP channel & code must be provided together on changePasswordSchema
  assert.equal(
    changePasswordSchema.safeParse({
      otpChannel: 'EMAIL',
      otp: '123456',
      newPassword: 'NewStrongPassword123!',
    }).success,
    true,
  );
  assert.equal(
    changePasswordSchema.safeParse({
      otpChannel: 'SMS',
      newPassword: 'NewStrongPassword123!',
    }).success,
    false,
  );
  assert.equal(
    changePasswordSchema.safeParse({
      otp: '123456',
      newPassword: 'NewStrongPassword123!',
    }).success,
    false,
  );
});

test('shared IST date, price, and sentence-case label formatters work consistently', () => {
  // 2026-12-14T15:56:00Z = 14 Dec, 9:26 pm IST (UTC+5:30)
  const sampleIso = '2026-12-14T15:56:00.000Z';
  const windowEndIso = '2026-12-14T16:45:00.000Z';
  assert.equal(formatIstDate(sampleIso), '14 Dec');
  assert.equal(formatIstDate(sampleIso, { includeYear: true }), '14 Dec 2026');
  assert.equal(formatIstTime(sampleIso), '9:26 pm IST');
  assert.equal(formatIstDateTime(sampleIso), '14 Dec, 9:26 pm IST');
  assert.equal(formatIstWindow(sampleIso, windowEndIso), '14 Dec, 9:26 pm – 10:15 pm IST');
  assert.equal(formatIstTimeRange(sampleIso, windowEndIso), '9:26 pm – 10:15 pm IST');
  assert.equal(formatIstDate(null), '—');

  assert.equal(formatSignedInr(15000), '+₹150');
  assert.equal(formatSignedInr(-15000), '-₹150');
  assert.equal(formatSignedInr(0), '₹0');

  assert.equal(formatOrderStatusLabel('FEE_PENDING'), 'Payment pending');
  assert.equal(formatOrderStatusLabel('MERCHANT_CANCELLED'), 'Cancelled by partner');
  assert.equal(formatOrderStatusLabel('CANCELLED'), 'Cancelled by customer');
  assert.equal(formatOrderStatusLabel('NO_SHOW_FORFEITED'), 'Missed pickup · Forfeited');
  assert.equal(formatPayableStatusLabel('PENDING_HOLD'), 'On hold');
  assert.equal(formatAllergenLabel('TREE_NUTS'), 'Tree nuts');
  assert.equal(formatListingStatusLabel('ACTIVE'), 'Live');
  assert.equal(formatJobStatusLabel('DEAD_LETTER'), 'Needs manual retry');
  assert.equal(formatSentenceCase('FSSAI_LICENSE_VERIFIED'), 'FSSAI license verified');
});

test('15-minute interval pickup windows, reusable product schemas, and food-safety rules hold', () => {
  const now = Date.now();
  const baseStart = new Date(now + 15 * 60_000);
  // Simulate an 8:45-9:45 PM style 1-hour future window (60 min exact)
  const slotStart = new Date(baseStart.getTime());
  slotStart.setMinutes(45, 0, 0);
  if (slotStart.getTime() <= now) {
    slotStart.setHours(slotStart.getHours() + 1);
  }
  const slotEnd = new Date(slotStart.getTime() + FIXED_PICKUP_SLOT_MS);

  assert.equal(
    validatePickupSlot(slotStart, slotEnd, { nowMs: now, requireFuture: true }).length,
    0,
  );
  // 30-min, 45-min, and 90-min windows in 15-minute intervals are valid!
  assert.equal(
    validatePickupSlot(slotStart, new Date(slotStart.getTime() + 1800_000), { nowMs: now }).length,
    0,
  );
  assert.equal(
    validatePickupSlot(slotStart, new Date(slotStart.getTime() + 2700_000), { nowMs: now }).length,
    0,
  );
  assert.equal(
    validatePickupSlot(slotStart, new Date(slotStart.getTime() + 5400_000), { nowMs: now }).length,
    0,
  );
  // Non-15-minute intervals (e.g. 20 min, 43 min) and > 12h are rejected
  assert.equal(
    validatePickupSlot(slotStart, new Date(slotStart.getTime() + 1200_000), { nowMs: now }).length > 0,
    true,
  );
  assert.equal(
    validatePickupSlot(slotStart, new Date(slotStart.getTime() + 43 * 60_000), { nowMs: now }).length > 0,
    true,
  );
  assert.equal(
    validatePickupSlot(slotStart, new Date(slotStart.getTime() + 13 * 3600_000), { nowMs: now }).length > 0,
    true,
  );
  // Past start fails
  const pastStart = new Date(now - 60_000);
  assert.equal(
    validatePickupSlot(pastStart, new Date(pastStart.getTime() + FIXED_PICKUP_SLOT_MS), { nowMs: now }).length > 0,
    true,
  );

  // Reusable Product creation
  assert.equal(
    createProductSchema.safeParse({
      title: 'Sourdough Loaf (400g)',
      description: 'Slow-fermented country sourdough baked fresh every morning',
      category: 'BAKERY',
      listingType: 'ITEM',
      dietaryType: 'VEG',
      portionLabel: '1 loaf · 400g',
      imageUrl: '/assets/food-bakery.svg',
      allergens: ['GLUTEN'],
      dietaryTags: ['VEGAN', 'DAIRY_FREE'],
      storageInstructions: 'Keep in paper bag at room temperature',
      collectionInstructions: 'Ask at bakery desk',
    }).success,
    true,
  );

  // Creating a day's Listing referencing productId requires only slot, qty, pricing, timestamps
  assert.equal(
    createListingSchema.safeParse({
      productId: '11111111-1111-4111-8111-111111111111',
      locationId: '22222222-2222-4222-8222-222222222222',
      originalPricePaise: 24000,
      discountedPricePaise: 12000,
      totalQty: 6,
      pickupStart: slotStart.toISOString(),
      pickupEnd: slotEnd.toISOString(),
      preparedAt: new Date(now - 3600_000).toISOString(),
      bestBefore: new Date(slotEnd.getTime() + 3600_000).toISOString(),
    }).success,
    true,
  );

  // Omitting productId without inline details fails
  assert.equal(
    createListingSchema.safeParse({
      locationId: '22222222-2222-4222-8222-222222222222',
      originalPricePaise: 24000,
      discountedPricePaise: 12000,
      totalQty: 6,
      pickupStart: slotStart.toISOString(),
      pickupEnd: slotEnd.toISOString(),
      preparedAt: new Date(now - 3600_000).toISOString(),
      bestBefore: new Date(slotEnd.getTime() + 3600_000).toISOString(),
    }).success,
    false,
  );

  // Allergen NONE excludes others & contradicts EGG
  assert.equal(
    validateFoodSafetyConsistency({ dietaryType: 'VEG', allergens: ['NONE', 'DAIRY'], dietaryTags: ['VEG'] }).length > 0,
    true,
  );
  assert.equal(
    validateFoodSafetyConsistency({ dietaryType: 'EGG', allergens: ['NONE'], dietaryTags: ['EGG'] }).length > 0,
    true,
  );

  // Food type & dietary tag contradictions
  assert.equal(
    validateFoodSafetyConsistency({ dietaryType: 'EGG', allergens: ['EGGS'], dietaryTags: ['VEG'] }).length > 0,
    true,
  );
  assert.equal(
    validateFoodSafetyConsistency({ dietaryType: 'VEG', allergens: ['FISH'], dietaryTags: ['VEG'] }).length > 0,
    true,
  );
  assert.equal(
    validateFoodSafetyConsistency({ dietaryType: 'VEG', allergens: ['DAIRY'], dietaryTags: ['VEGAN'] }).length > 0,
    true,
  );
  assert.equal(
    validateFoodSafetyConsistency({ dietaryType: 'VEG', allergens: ['DAIRY'], dietaryTags: ['DAIRY_FREE'] }).length > 0,
    true,
  );
  assert.equal(
    validateFoodSafetyConsistency({ dietaryType: 'VEG', allergens: ['GLUTEN'], dietaryTags: ['GLUTEN_FREE'] }).length > 0,
    true,
  );
  assert.equal(
    validateFoodSafetyConsistency({ dietaryType: 'NON_VEG', allergens: ['FISH'], dietaryTags: ['VEGAN'] }).length > 0,
    true,
  );
  assert.equal(
    updateProductSchema.safeParse({ allergens: ['NONE', 'SOY'] }).success,
    false,
  );
  assert.equal(
    updateListingSchema.safeParse({
      pickupStart: slotStart.toISOString(),
      pickupEnd: new Date(slotStart.getTime() + 5400_000).toISOString(),
    }).success,
    true,
  );
  assert.equal(
    updateListingSchema.safeParse({
      pickupStart: slotStart.toISOString(),
      pickupEnd: new Date(slotStart.getTime() + 1200_000).toISOString(),
    }).success,
    false,
  );
});

test('IST pickup slot builder, media URL schema, profile requests, and masked destinations work cleanly', () => {
  // 8:45 pm - 9:45 pm IST on 14 Dec 2026
  const refNowMs = Date.parse('2026-12-14T14:30:00.000Z'); // 8:00 pm IST
  assert.equal(getIstDateKey(0, refNowMs), '2026-12-14');
  assert.equal(getIstDateKey(1, refNowMs), '2026-12-15');

  const slots = buildIstPickupSlotsForDate('2026-12-14', ['19:00', '20:45'], refNowMs);
  assert.equal(slots.length, 2);
  assert.equal(slots[0]!.label, '7:00 pm – 8:00 pm IST');
  assert.equal(slots[0]!.isFuture, false);
  assert.equal(slots[1]!.label, '8:45 pm – 9:45 pm IST');
  assert.equal(slots[1]!.isFuture, true);
  assert.equal(
    validatePickupSlot(slots[1]!.pickupStart, slots[1]!.pickupEnd, { nowMs: refNowMs }).length,
    0,
  );

  const startOpts = buildIstQuarterHourOptions('2026-12-14', refNowMs);
  assert.equal(startOpts.length, 96);
  const opt2045 = startOpts.find((o) => o.value === '20:45');
  assert.equal(opt2045?.label, '8:45 pm IST');
  assert.equal(opt2045?.isFuture, true);

  const endOpts = buildIstEndTimeOptions('2026-12-14', '20:45');
  assert.equal(endOpts[0]!.durationMinutes, 15);
  assert.equal(endOpts[0]!.endTimeLabel, '9:00 pm IST');
  assert.equal(endOpts[3]!.durationMinutes, 60);
  assert.equal(endOpts[3]!.rangeLabel, '8:45 pm – 9:45 pm IST');

  const extracted = extractIstSlotSelectionFromIso(endOpts[5]!.pickupStart, endOpts[5]!.pickupEnd);
  assert.deepEqual(extracted, { dateKey: '2026-12-14', startTime: '20:45', durationMinutes: 90 });

  assert.equal(imageUrlSchema.safeParse('/api/v1/media/abc-123').success, true);
  assert.equal(formatListingCategoryLabel('CAFE'), 'Cafe');
  assert.equal(formatListingCategoryLabel('GROCERIES'), 'Groceries');
  assert.equal(formatListingCategoryLabel('DESSERTS'), 'Desserts');
  assert.equal(formatProfileRequestStatusLabel('PENDING'), 'Pending review');
  assert.equal(maskUpiVpa('6387662960@ptsbi'), '63****60@ptsbi');
  assert.equal(
    formatMaskedPayoutDestination({ method: 'BANK', bankIfsc: 'SBIN0001234', bankAccountLast4: '7890' }),
    'SBIN0001234 / ****7890',
  );

  assert.equal(merchantProfileRequestSchema.safeParse({}).success, false);
  assert.equal(
    merchantProfileRequestSchema.safeParse({
      businessName: 'Sadar Bakehouse',
      publicDescription: 'Fresh artisan bakery goods baked daily in Lakhimpur.',
    }).success,
    true,
  );
  assert.equal(
    updateProfileSchema.safeParse({
      preferredAddress: 'Shop 14, Sadar Bazar',
      preferredCity: 'Lakhimpur',
      preferredLat: 27.9462,
      preferredLng: 80.7787,
    }).success,
    true,
  );
});

test('narrowed order filter options have unique labels and preserve partner cancel origin metadata', () => {
  const labels = ORDER_FILTER_OPTIONS.map((o) => o.label);
  assert.equal(new Set(labels).size, labels.length);
  assert.equal(ORDER_FILTER_OPTIONS.length, 8);

  const payableLabels = PAYABLE_FILTER_OPTIONS.map((o) => o.label);
  assert.equal(new Set(payableLabels).size, payableLabels.length);
  assert.equal(PAYABLE_FILTER_OPTIONS.length, 6);

  const partnerRefunded = resolveOrderDisplayMeta({
    status: 'REFUNDED',
    originStatus: 'MERCHANT_CANCELLED',
    paymentStatus: 'REFUNDED',
    refundedPaise: 14900,
  });
  assert.equal(partnerRefunded.displayStatus, 'MERCHANT_CANCELLED');
  assert.equal(partnerRefunded.label, 'Cancelled by partner');
  assert.equal(partnerRefunded.refundBadge, 'Refunded');
  assert.equal(partnerRefunded.summaryNote, 'Auto-refunded');

  const safetyPending = resolveOrderDisplayMeta({
    status: 'REFUND_REQUIRED',
    originStatus: 'FOOD_SAFETY_BLOCKED',
    paymentStatus: 'REFUND_PENDING',
  });
  assert.equal(safetyPending.displayStatus, 'FOOD_SAFETY_BLOCKED');
  assert.equal(safetyPending.label, 'Food safety stop');
  assert.equal(safetyPending.refundBadge, 'Refunding');
});

test('buildGoogleMapsDirectionsUrl prefers exact coordinates and falls back to store address query', () => {
  assert.equal(
    buildGoogleMapsDirectionsUrl({
      lat: 27.9462,
      lng: 80.7787,
      addressQuery: 'Sadar Artisan Bakery, Lakhimpur',
    }),
    'https://www.google.com/maps/dir/?api=1&destination=27.9462%2C80.7787',
  );
  assert.equal(
    buildGoogleMapsDirectionsUrl({
      lat: 0,
      lng: 0,
      addressQuery: 'Sadar Artisan Bakery, Shop 14, Lakhimpur',
    }),
    'https://www.google.com/maps/dir/?api=1&destination=Sadar%20Artisan%20Bakery%2C%20Shop%2014%2C%20Lakhimpur',
  );
  assert.equal(buildGoogleMapsDirectionsUrl({ lat: 0, lng: 0, addressQuery: '   ' }), null);
});

test('contact change schemas normalize email and Indian phone numbers and require 6-digit OTPs', () => {
  const emailReq = requestEmailChangeOtpSchema.parse({
    email: '  NewOwner@Example.INVALID ',
    currentPassword: 'Password1!',
  });
  assert.equal(emailReq.email, 'newowner@example.invalid');
  assert.equal(emailReq.currentPassword, 'Password1!');
  assert.equal(
    confirmEmailChangeSchema.safeParse({ email: 'newowner@example.invalid', otp: '123456' }).success,
    true,
  );
  assert.equal(
    confirmEmailChangeSchema.safeParse({ email: 'newowner@example.invalid', otp: '12ab' }).success,
    false,
  );

  const phoneReq = requestPhoneChangeOtpSchema.parse({
    phone: '09876543210',
    currentPassword: 'Password1!',
  });
  assert.equal(phoneReq.phone, '+919876543210');
  assert.equal(
    confirmPhoneChangeSchema.parse({ phone: '9876543210', otp: '654321' }).phone,
    '+919876543210',
  );
  assert.equal(
    requestPhoneChangeOtpSchema.safeParse({ phone: '12345' }).success,
    false,
  );
});

test('a confirmed order no longer has an expirable hold', () => {
  assert.equal(canOrderTransition('CONFIRMED', 'EXPIRED'), false);
  assert.equal(canOrderTransition('PAYMENT_PENDING', 'EXPIRED'), true);
});

test('IST pickup dates reject calendar rollover and round trip across midnight', () => {
  const midnight = Date.parse('2028-02-29T18:30:00Z');
  assert.equal(getIstDateKey(0, midnight - 1), '2028-02-29');
  assert.equal(getIstDateKey(0, midnight), '2028-03-01');
  const [slot] = buildIstPickupSlotsForDate('2028-02-29', ['23:45'], midnight - 3600_000);
  assert.equal(slot!.pickupStart, '2028-02-29T18:15:00.000Z');
  assert.equal(slot!.pickupEnd, '2028-02-29T19:15:00.000Z');
  assert.deepEqual(extractIstSlotSelectionFromIso(slot!.pickupStart, slot!.pickupEnd), {
    dateKey: '2028-02-29', startTime: '23:45', durationMinutes: 60,
  });
  for (const day of ['2027-02-29', '2028-04-31', '2028-00-10']) {
    assert.equal(buildIstPickupSlotsForDate(day).length, 0);
    assert.equal(buildIstQuarterHourOptions(day).length, 0);
    assert.equal(buildIstEndTimeOptions(day, '17:00').length, 0);
  }
});

test('paise arithmetic rejects unsafe amounts and invalid fee configuration', () => {
  const unsafe = Number.MAX_SAFE_INTEGER + 1;
  assert.throws(() => calculateSettlement({ amountChargedPaise: unsafe, foodSubtotalPaise: 1 }, 'COLLECTED'));
  assert.throws(() => calculateOrderTotals(Number.MAX_SAFE_INTEGER));
  assert.throws(() => calculateReservationFee(unsafe));
  for (const invalid of [{ feeMinPaise: -1 }, { taxRateBps: 1.5 }, { taxRateBps: 2801 }]) {
    assert.throws(() => calculateOrderTotals(100, { ...DEFAULT_RESERVATION_FEE_CONFIG, ...invalid }));
  }
});

test('profile distinguishes current paid orders from collections and labels saved pins', () => {
  assert.equal(orderSummary({paidOrders: 1, collectedOrders: 0}, 'en'), '1 paid order · 0 collected');
  assert.equal(orderSummary({paidOrders: 2, collectedOrders: 1}, 'en'), '2 paid orders · 1 collected');
  assert.equal(savedLocationLabel('Station Road (GPS detected)').labelEn, 'Saved GPS pin');
  assert.equal(savedLocationLabel('Station Road').labelEn, 'Station Road');
});

test('pickup closes to new bookings and confirmations at separate, inclusive cutoffs', () => {
  const end = Date.parse('2027-01-01T14:30:00Z');
  assert.equal(canBook(end, end - 600001), true);
  assert.equal(canBook(end, end - 600000), false);
  assert.equal(canConfirm(end, end - 300001), true);
  assert.equal(canConfirm(end, end - 300000), false);
  assert.equal(canConfirm(NaN), false);
  assert.match(bookingNote(end, 'en', end - 600000), /Booking closed/);
  assert.match(bookingNote(end, 'en', end - 660000), /7:50.*7:55/);
  assert.match(closedPaymentNote({status: 'EXPIRED', authorizationNotCaptured: true}, 'en'), /did not capture/);
  assert.match(closedPaymentNote({status: 'REFUND_REQUIRED', authorizationNotCaptured: true}, 'en'), /full refund/);
  assert.equal(closedPaymentNote({status: 'CONFIRMED'}, 'en'), '');
});
