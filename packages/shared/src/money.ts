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
  if (!Number.isInteger(foodSubtotalPaise) || foodSubtotalPaise < 0) {
    throw new Error('foodSubtotalPaise must be a non-negative integer');
  }
  if (!Number.isInteger(config.feePercentBps) || config.feePercentBps < 0 || config.feePercentBps > 5000) {
    throw new Error('feePercentBps must be between 0 and 5000');
  }
  if (!Number.isInteger(config.feeMinPaise) || !Number.isInteger(config.feeMaxPaise) || config.feeMaxPaise < config.feeMinPaise) {
    throw new Error('Invalid reservation fee min/max bounds');
  }

  // Integer rounding of percentage in paise: (subtotal * bps + 5000) / 10000
  const rawFeePaise = Math.floor((foodSubtotalPaise * config.feePercentBps + 5000) / 10000);
  // Nearest whole rupee in integer paise: floor((raw + 50) / 100) * 100
  const roundedWholeRupeePaise = Math.floor((rawFeePaise + 50) / 100) * 100;
  const reservationFeePaise = Math.min(
    config.feeMaxPaise,
    Math.max(config.feeMinPaise, roundedWholeRupeePaise),
  );

  let reservationFeeTaxPaise = 0;
  if (config.taxMode === 'GST_EXCLUSIVE' && config.taxRateBps > 0) {
    reservationFeeTaxPaise = Math.floor(
      (reservationFeePaise * config.taxRateBps + 5000) / 10000,
    );
  }

  return {
    foodSubtotalPaise,
    reservationFeePaise,
    reservationFeeTaxPaise,
    payNowPaise: reservationFeePaise + reservationFeeTaxPaise,
    payAtPickupPaise: foodSubtotalPaise,
    configSnapshot: { ...config },
  };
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
