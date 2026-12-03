import { OrderStatus } from './constants';

export const ALLOWED_ORDER_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  RESERVED: ['PAYMENT_PENDING', 'CONFIRMED', 'EXPIRED', 'CANCELLED'],
  PAYMENT_PENDING: ['CONFIRMED', 'EXPIRED', 'CANCELLED', 'RESERVED'],
  CONFIRMED: ['COLLECTED', 'REFUNDED'],
  COLLECTED: [],
  EXPIRED: ['REFUND_REQUIRED'],
  CANCELLED: [],
  REFUND_REQUIRED: ['REFUNDED'],
  REFUNDED: [],
};

export function canOrderTransition(from: OrderStatus, to: OrderStatus): boolean {
  return ALLOWED_ORDER_TRANSITIONS[from].includes(to);
}

export function isTerminalOrderStatus(status: OrderStatus): boolean {
  return ALLOWED_ORDER_TRANSITIONS[status].length === 0;
}
