import { TaxMode } from './constants';

export interface ReservationFeeConfig {
  feePercentBps: number;
  feeMinPaise: number;
  feeMaxPaise: number;
  feeRoundingMode: 'NEAREST_RUPEE';
  taxMode: TaxMode;
  taxRateBps: number;
}

export const DEFAULT_RESERVATION_FEE_CONFIG: ReservationFeeConfig = {
  feePercentBps: 500,
  feeMinPaise: 500,
  feeMaxPaise: 1500,
  feeRoundingMode: 'NEAREST_RUPEE',
  taxMode: 'UNCONFIGURED_PENDING_CA_REVIEW',
  taxRateBps: 0,
};

export interface ReservationFeeBreakdown {
  foodSubtotalPaise: number;
  reservationFeePaise: number;
  reservationFeeTaxPaise: number;
  payNowPaise: number;
  payAtPickupPaise: number;
  configSnapshot: ReservationFeeConfig;
}

/**
 * Calculates Dezzlr's reservation fee strictly in integer paise.
 * Formula: clamp(roundNearestRupee(foodSubtotal * feePercentBps / 10000), feeMinPaise, feeMaxPaise)
 * Dezzlr collects ONLY payNowPaise; foodSubtotalPaise is paid directly to the merchant at pickup.
 */
export function calculateReservationFee(
  foodSubtotalPaise: number,
  config: ReservationFeeConfig = DEFAULT_RESERVATION_FEE_CONFIG,
): ReservationFeeBreakdown {
  if (!Number.isSafeInteger(foodSubtotalPaise) || foodSubtotalPaise < 0) {
    throw new Error('foodSubtotalPaise must be a non-negative integer');
  }
  if (!Number.isSafeInteger(config.feePercentBps) || config.feePercentBps < 0 || config.feePercentBps > 5000) {
    throw new Error('feePercentBps must be between 0 and 5000');
  }
  if (!Number.isSafeInteger(config.feeMinPaise) || !Number.isSafeInteger(config.feeMaxPaise) ||
      config.feeMinPaise < 0 || config.feeMaxPaise < config.feeMinPaise) {
    throw new Error('Invalid reservation fee min/max bounds');
  }

  if (!Number.isSafeInteger(config.taxRateBps) || config.taxRateBps < 0 || config.taxRateBps > 2800) {
    throw new Error('taxRateBps must be between 0 and 2800');
  }

  // Integer rounding of percentage in paise: (subtotal * bps + 5000) / 10000
  const rawFeePaise = roundedPercentage(foodSubtotalPaise, config.feePercentBps);
  // Nearest whole rupee in integer paise: floor((raw + 50) / 100) * 100
  const roundedWholeRupeePaise = Math.floor((rawFeePaise + 50) / 100) * 100;
  const reservationFeePaise = Math.min(
    config.feeMaxPaise,
    Math.max(config.feeMinPaise, roundedWholeRupeePaise),
  );

  let reservationFeeTaxPaise = 0;
  if (config.taxMode === 'GST_EXCLUSIVE' && config.taxRateBps > 0) {
    reservationFeeTaxPaise = roundedPercentage(reservationFeePaise, config.taxRateBps);
  }

  const payNowPaise = reservationFeePaise + reservationFeeTaxPaise;
  assertNonNegativeInt(payNowPaise, 'payNowPaise');
  return {
    foodSubtotalPaise,
    reservationFeePaise,
    reservationFeeTaxPaise,
    payNowPaise,
    payAtPickupPaise: foodSubtotalPaise,
    configSnapshot: { ...config },
  };
}

export interface OrderTotalsBreakdown {
  foodSubtotalPaise: number;
  platformFeePaise: number;
  platformFeeTaxPaise: number;
  totalPayablePaise: number;
}

/**
 * Calculates full prepay order totals in integer paise by reusing calculateReservationFee.
 * Customer pays foodSubtotalPaise + platformFeePaise + platformFeeTaxPaise online.
 */
export function calculateOrderTotals(
  foodSubtotalPaise: number,
  config: ReservationFeeConfig = DEFAULT_RESERVATION_FEE_CONFIG,
): OrderTotalsBreakdown {
  const fee = calculateReservationFee(foodSubtotalPaise, config);
  const platformFeePaise = fee.reservationFeePaise;
  const platformFeeTaxPaise = fee.reservationFeeTaxPaise;
  const totalPayablePaise = foodSubtotalPaise + fee.payNowPaise;
  assertNonNegativeInt(totalPayablePaise, 'totalPayablePaise');

  return {
    foodSubtotalPaise,
    platformFeePaise,
    platformFeeTaxPaise,
    totalPayablePaise,
  };
}

export const SETTLEMENT_CALCULATION_OUTCOMES = [
  'EARLY_CANCEL_FULL',
  'EARLY_CANCEL_FOOD_ONLY',
  'MERCHANT_CANCEL',
  'NOSHOW_RESOLD',
  'NOSHOW_UNSOLD',
  'COLLECTED',
] as const;
export type SettlementCalculationOutcome =
  (typeof SETTLEMENT_CALCULATION_OUTCOMES)[number];

export interface SettlementOrderInput {
  amountChargedPaise: number;
  foodSubtotalPaise: number;
  platformFeePaise?: number;
  platformFeeTaxPaise?: number;
}

export interface SettlementBreakdown {
  refundToCustomerPaise: number;
  merchantShareLiabilityPaise: number;
  platformRetainedPaise: number;
}

function roundedPercentage(paise: number, bps: number): number {
  const numerator = paise * bps + 5000;
  assertNonNegativeInt(numerator, 'percentage numerator');
  return Math.floor(numerator / 10000);
}

function assertNonNegativeInt(value: number, name: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${name} must be a non-negative integer`);
  }
}

/**
 * Computes exact integer paise split across refund, merchant share, and platform retained.
 * Enforces conservation invariant: refundToCustomerPaise + merchantShareLiabilityPaise + platformRetainedPaise === amountChargedPaise.
 */
export function calculateSettlement(
  order: SettlementOrderInput,
  outcome: SettlementCalculationOutcome,
): SettlementBreakdown {
  assertNonNegativeInt(order.amountChargedPaise, 'amountChargedPaise');
  assertNonNegativeInt(order.foodSubtotalPaise, 'foodSubtotalPaise');

  if (order.platformFeePaise !== undefined) {
    assertNonNegativeInt(order.platformFeePaise, 'platformFeePaise');
  }
  if (order.platformFeeTaxPaise !== undefined) {
    assertNonNegativeInt(order.platformFeeTaxPaise, 'platformFeeTaxPaise');
  }

  if (order.foodSubtotalPaise > order.amountChargedPaise) {
    throw new Error('foodSubtotalPaise cannot exceed amountChargedPaise');
  }

  if (order.platformFeePaise !== undefined || order.platformFeeTaxPaise !== undefined) {
    const expectedTotal =
      order.foodSubtotalPaise +
      (order.platformFeePaise ?? 0) +
      (order.platformFeeTaxPaise ?? 0);
    if (expectedTotal !== order.amountChargedPaise) {
      throw new Error(
        'foodSubtotalPaise + platformFeePaise + platformFeeTaxPaise must equal amountChargedPaise',
      );
    }
  }

  const feeAndTaxPaise = order.amountChargedPaise - order.foodSubtotalPaise;

  let result: SettlementBreakdown;
  switch (outcome) {
    case 'EARLY_CANCEL_FULL':
    case 'MERCHANT_CANCEL':
      result = {
        refundToCustomerPaise: order.amountChargedPaise,
        merchantShareLiabilityPaise: 0,
        platformRetainedPaise: 0,
      };
      break;
    case 'EARLY_CANCEL_FOOD_ONLY':
    case 'NOSHOW_RESOLD':
      result = {
        refundToCustomerPaise: order.foodSubtotalPaise,
        merchantShareLiabilityPaise: 0,
        platformRetainedPaise: feeAndTaxPaise,
      };
      break;
    case 'NOSHOW_UNSOLD':
    case 'COLLECTED':
      result = {
        refundToCustomerPaise: 0,
        merchantShareLiabilityPaise: order.foodSubtotalPaise,
        platformRetainedPaise: feeAndTaxPaise,
      };
      break;
  }

  const conservedSum =
    result.refundToCustomerPaise +
    result.merchantShareLiabilityPaise +
    result.platformRetainedPaise;
  if (conservedSum !== order.amountChargedPaise) {
    throw new Error('Settlement conservation invariant violated');
  }

  return result;
}

export function calculateDiscountPercent(
  originalPaise: number,
  discountedPaise: number,
): number {
  if (originalPaise <= 0 || discountedPaise >= originalPaise) {
    return 0;
  }
  return Math.round(((originalPaise - discountedPaise) / originalPaise) * 100);
}

export function formatInr(paise: number): string {
  const isWhole = paise % 100 === 0;
  try {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      minimumFractionDigits: isWhole ? 0 : 2,
      maximumFractionDigits: 2,
    }).format(paise / 100);
  } catch {
    const val = (paise / 100).toFixed(isWhole ? 0 : 2);
    return `₹${val}`;
  }
}
