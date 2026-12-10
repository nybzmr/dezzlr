export interface CreateGatewayOrderInput {
  amountPaise: number;
  currency: string;
  receipt: string;
  notes?: Record<string, string>;
}

export interface GatewayOrderResult {
  provider: 'RAZORPAY' | 'SIMULATED_RAZORPAY';
  gatewayOrderId: string;
}

export interface GatewayPaymentDetails {
  id: string;
  orderId: string;
  status: string;
  amountPaise: number;
  currency: string;
  captured: boolean;
}

export interface RefundResult {
  gatewayRefundId: string;
  status: 'PROCESSED' | 'PENDING';
}

export interface PaymentGateway {
  readonly providerName: 'RAZORPAY' | 'SIMULATED_RAZORPAY';
  createOrder(input: CreateGatewayOrderInput): Promise<GatewayOrderResult>;
  fetchPayment(paymentId: string): Promise<GatewayPaymentDetails | null>;
  fetchOrderPayments(gatewayOrderId: string): Promise<GatewayPaymentDetails[]>;
  verifyCheckoutSignature(input: {
    gatewayOrderId: string;
    gatewayPaymentId: string;
    signature: string;
  }): boolean;
  verifyWebhookSignature(rawBody: Buffer, signatureHeader: string): boolean;
  refundPayment(input: {
    gatewayPaymentId: string;
    amountPaise: number;
    reason: string;
  }): Promise<RefundResult>;
}

export const PAYMENT_GATEWAY = Symbol('PAYMENT_GATEWAY');
