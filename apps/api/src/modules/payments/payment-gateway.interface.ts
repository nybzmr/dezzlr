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

export interface GatewayRefundDetails {
  id: string;
  paymentId: string;
  amountPaise: number;
  status: string;
  notes: Record<string, string>;
}

export interface RefundResult {
  gatewayRefundId: string;
  status: 'PROCESSED' | 'PENDING';
}

export interface CapturePaymentInput {
  simulatedOrderId?: string;
  gatewayPaymentId: string;
  amountPaise: number;
  currency: string;
}

export interface PaymentGateway {
  readonly providerName: 'RAZORPAY' | 'SIMULATED_RAZORPAY';
  createOrder(input: CreateGatewayOrderInput): Promise<GatewayOrderResult>;
  capturePayment(input: CapturePaymentInput): Promise<GatewayPaymentDetails>;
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
    ref: string;
  }): Promise<RefundResult>;
  fetchRefunds(paymentId: string): Promise<GatewayRefundDetails[]>;
}

export const PAYMENT_GATEWAY = Symbol('PAYMENT_GATEWAY');
