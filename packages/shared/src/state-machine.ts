import { OrderStatus } from './constants';

export const ALLOWED_ORDER_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  RESERVED: ['FEE_PENDING', 'PAYMENT_PENDING', 'CONFIRMED', 'EXPIRED', 'CANCELLED', 'MERCHANT_CANCELLED', 'FOOD_SAFETY_BLOCKED'],
  FEE_PENDING: ['PAYMENT_PENDING', 'CONFIRMED', 'EXPIRED', 'CANCELLED', 'MERCHANT_CANCELLED', 'FOOD_SAFETY_BLOCKED'],
  PAYMENT_PENDING: ['CONFIRMED', 'EXPIRED', 'CANCELLED', 'MERCHANT_CANCELLED', 'FOOD_SAFETY_BLOCKED', 'FEE_PENDING'],
  CONFIRMED: [
    'COLLECTED',
    'MERCHANT_CANCELLED',
    'FOOD_SAFETY_BLOCKED',
    'NO_SHOW_FORFEITED',
    'REFUND_REQUIRED',
    'REFUNDED',
  ],
  COLLECTED: ['REFUND_REQUIRED', 'REFUNDED'],
  // Requires the locked stock and freshness checks in payment reconciliation.
  EXPIRED: ['PAYMENT_PENDING', 'REFUND_REQUIRED', 'REFUNDED'],
  CANCELLED: ['REFUND_REQUIRED', 'REFUNDED'],
  MERCHANT_CANCELLED: ['REFUND_REQUIRED', 'REFUNDED'],
  FOOD_SAFETY_BLOCKED: ['REFUND_REQUIRED', 'REFUNDED'],
  NO_SHOW_FORFEITED: ['REFUND_REQUIRED', 'REFUNDED'],
  REFUND_REQUIRED: ['REFUNDED'],
  REFUNDED: [],
};

export function canOrderTransition(from: OrderStatus, to: OrderStatus): boolean {
  return ALLOWED_ORDER_TRANSITIONS[from].includes(to);
}

export function isTerminalOrderStatus(status: OrderStatus): boolean {
  return ALLOWED_ORDER_TRANSITIONS[status].length === 0;
}
