export interface PriceSplit {
  subtotalPaise: number;
  platformFeePaise: number;
  merchantPayoutPaise: number;
  totalPaise: number;
}

/**
 * Computes platform commission and merchant payout strictly in integer paise.
 * Customer pays subtotalPaise (listing discounted prices already include GST/margin).
 */
export function calculatePlatformSplit(
  subtotalPaise: number,
  commissionBps: number,
): PriceSplit {
  if (!Number.isInteger(subtotalPaise) || subtotalPaise < 0) {
    throw new Error('subtotalPaise must be a non-negative integer');
  }
  if (!Number.isInteger(commissionBps) || commissionBps < 0 || commissionBps > 5000) {
    throw new Error('commissionBps must be between 0 and 5000');
  }
  const platformFeePaise = Math.round((subtotalPaise * commissionBps) / 10000);
  const merchantPayoutPaise = subtotalPaise - platformFeePaise;
  return {
    subtotalPaise,
    platformFeePaise,
    merchantPayoutPaise,
    totalPaise: subtotalPaise,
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
  const rupees = paise / 100;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: paise % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(rupees);
}
