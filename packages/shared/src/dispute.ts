import { DisputeKind, OrderStatus } from './constants';

export const DISPUTE_WINDOW_HOURS = 24;
export const DISPUTE_WINDOW_MS = DISPUTE_WINDOW_HOURS * 3600_000;

export const ALL_DISPUTE_KINDS: DisputeKind[] = [
  'I_WAS_THERE',
  'STORE_CLOSED',
  'WRONG_FOOD',
  'OTHER',
];

export interface DisputeEligibilityInput {
  status: OrderStatus | string;
  sellerDecision?: string | null;
  sellerDecisionAt?: Date | string | null;
  noShowAt?: Date | string | null;
  collectedAt?: Date | string | null;
  hasExistingDispute: boolean;
}

export interface DisputeEligibilityResult {
  canDispute: boolean;
  disputeDeadlineAt: string | null;
  allowedKinds: DisputeKind[];
  reasonIfIneligible:
    | 'ALREADY_DISPUTED'
    | 'INVALID_STATUS'
    | 'MISSING_TIMESTAMP'
    | 'WINDOW_EXPIRED'
    | null;
}

function toTimestampMs(val?: Date | string | null): number | null {
  if (!val) return null;
  const ms = val instanceof Date ? val.getTime() : Date.parse(String(val));
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Evaluates whether a customer can open a dispute on an order and computes the 24h deadline.
 */
export function evaluateDisputeEligibility(
  input: DisputeEligibilityInput,
  nowMs = Date.now(),
): DisputeEligibilityResult {
  const status = String(input.status);
  let anchorMs: number | null = null;
  let allowedKinds: DisputeKind[] = [];

  if (status === 'COLLECTED') {
    anchorMs = toTimestampMs(input.collectedAt);
    allowedKinds = ['WRONG_FOOD'];
  } else if (status === 'NO_SHOW' || status === 'NO_SHOW_FORFEITED') {
    anchorMs = toTimestampMs(input.sellerDecisionAt) ?? toTimestampMs(input.noShowAt);
    allowedKinds = [...ALL_DISPUTE_KINDS];
  } else if (
    status === 'CANCELLED' &&
    (input.sellerDecision === 'RESOLD' ||
      input.sellerDecision === 'UNSOLD' ||
      input.sellerDecision === 'DEFAULT_REFUND')
  ) {
    anchorMs = toTimestampMs(input.sellerDecisionAt);
    allowedKinds = [...ALL_DISPUTE_KINDS];
  } else {
    return {
      canDispute: false,
      disputeDeadlineAt: null,
      allowedKinds: [],
      reasonIfIneligible: input.hasExistingDispute ? 'ALREADY_DISPUTED' : 'INVALID_STATUS',
    };
  }

  if (anchorMs === null) {
    return {
      canDispute: false,
      disputeDeadlineAt: null,
      allowedKinds: [],
      reasonIfIneligible: input.hasExistingDispute ? 'ALREADY_DISPUTED' : 'MISSING_TIMESTAMP',
    };
  }

  const deadlineMs = anchorMs + DISPUTE_WINDOW_MS;
  const disputeDeadlineAt = new Date(deadlineMs).toISOString();

  if (input.hasExistingDispute) {
    return {
      canDispute: false,
      disputeDeadlineAt,
      allowedKinds: [],
      reasonIfIneligible: 'ALREADY_DISPUTED',
    };
  }

  if (nowMs > deadlineMs) {
    return {
      canDispute: false,
      disputeDeadlineAt,
      allowedKinds: [],
      reasonIfIneligible: 'WINDOW_EXPIRED',
    };
  }

  return {
    canDispute: true,
    disputeDeadlineAt,
    allowedKinds,
    reasonIfIneligible: null,
  };
}
