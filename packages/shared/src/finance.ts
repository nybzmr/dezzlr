export interface FinanceSummaryResponse {
  from: string | null;
  to: string | null;
  orderCount: number;
  grossChargedPaise: number;
  refundedPaise: number;
  platformFeeRetainedPaise: number;
  merchantSharePaise: number;
  merchantPayableByStatus: Record<string, number>;
  paidOutPaise: number;
  checkPaise: number;
  duplicateCharges: { refundedPaise: number; outstandingPaise: number };
  unsettledCaptured: {
    orderCount: number;
    amountPaise: number;
  };
}
