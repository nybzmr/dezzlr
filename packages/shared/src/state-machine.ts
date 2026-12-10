import { OrderStatus } from './constants';

export const ALLOWED_ORDER_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  RESERVED: ['FEE_PENDING', 'PAYMENT_PENDING', 'CONFIRMED', 'EXPIRED', 'CANCELLED'],
  FEE_PENDING: ['PAYMENT_PENDING', 'CONFIRMED', 'EXPIRED', 'CANCELLED'],
  PAYMENT_PENDING: ['CONFIRMED', 'EXPIRED', 'CANCELLED', 'FEE_PENDING'],
  CONFIRMED: [
    'COLLECTED',
    'CANCELLED',
    'MERCHANT_CANCELLED',
    'FOOD_SAFETY_BLOCKED',
    'NO_SHOW',
    'EXPIRED',
    'REFUNDED',
  ],
  COLLECTED: [],
  EXPIRED: ['REFUND_REQUIRED', 'REFUNDED'],
  CANCELLED: ['REFUND_REQUIRED', 'REFUNDED'],
  MERCHANT_CANCELLED: ['REFUND_REQUIRED', 'REFUNDED'],
  FOOD_SAFETY_BLOCKED: ['REFUND_REQUIRED', 'REFUNDED'],
  NO_SHOW: ['REFUND_REQUIRED', 'NO_SHOW_FORFEITED'],
  NO_SHOW_FORFEITED: [],
  REFUND_REQUIRED: ['REFUNDED'],
  REFUNDED: [],
};

export function canOrderTransition(from: OrderStatus, to: OrderStatus): boolean {
  return ALLOWED_ORDER_TRANSITIONS[from].includes(to);
}

export function isTerminalOrderStatus(status: OrderStatus): boolean {
  return ALLOWED_ORDER_TRANSITIONS[status].length === 0;
}
