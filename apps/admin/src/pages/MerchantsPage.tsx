import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Landmark,
  RefreshCw,
} from 'lucide-react';
import {
  formatBusinessTypeLabel,
  formatDocTypeLabel,
  formatIstDate,
  formatIstDateTime,
  formatVerificationStatusLabel,
} from '@dezzlr/shared';
import { ApiError, apiFetch, fetchProtectedBlob } from '../lib/api';

interface MerchantDocumentItem {
  id: string;
  docType: string;
  documentNumber: string;
  fileName: string;
  status: string;
  hasPrivateFile: boolean;
}

interface MaskedPayoutAccount {
  id: string;
  accountHolderName: string;
  method: 'UPI' | 'BANK';
  upiVpa: string | null;
  bankIfsc: string | null;
  bankAccountLast4: string | null;
  verified: boolean;
  verifiedAt: string | null;
  updatedAt: string;
}

export interface AdminMerchantItem {
  id: string;
  businessName: string;
  businessType: string;
  fssaiLicenseNo: string;
  fssaiStatus: string;
  fssaiValidUntil: string | null;
  verificationStatus: string;
  ownerName: string;
  ownerEmail: string;
  reviewFlag: boolean;
  reviewFlagReason: string | null;
  isDemoFixture: boolean;
  payoutAccount: MaskedPayoutAccount | null;
  documents: MerchantDocumentItem[];
}

interface WindowNoShowStats {
  decisionsCount: number;
  unsoldCount: number;
  resoldCount: number;
  defaultRefundCount: number;
  unsoldRate: number;
  unsoldRatePercent: number;
  disputesOpened: number;
  disputesLost: number;
}

interface MerchantNoShowStats {
  merchantId: string;
  businessName: string;
  reviewFlag: boolean;
  reviewFlagReason: string | null;
  last30Days: WindowNoShowStats;
  last90Days: WindowNoShowStats;
}

export function MerchantsPage({
  merchants,
  onReload,
  onMessage,
  onError,
}: {
  merchants: AdminMerchantItem[];
  onReload: () => Promise<void>;
  onMessage: (msg: string) => void;
  onError: (err: string) => void;
}) {
  const [statsByMerchant, setStatsByMerchant] = useState<
    Record<string, MerchantNoShowStats>
  >({});
  const requestedStatsRef = useRef<Set<string>>(new Set());
  const [loadingStatsId, setLoadingStatsId] = useState<string | null>(null);
  const [verifyingPayoutId, setVerifyingPayoutId] = useState<string | null>(null);

  const loadMerchantStats = useCallback(async (merchantId: string) => {
    setLoadingStatsId(merchantId);
    requestedStatsRef.current.add(merchantId);
    try {
      const stats = await apiFetch<MerchantNoShowStats>(
        `/admin/merchants/${merchantId}/no-show-stats`,
      );
      setStatsByMerchant((prev) => ({ ...prev, [merchantId]: stats }));
    } catch (e) {
      onError(
        e instanceof ApiError ? e.message : 'Failed to load merchant no-show stats',
      );
    } finally {
      setLoadingStatsId((cur) => (cur === merchantId ? null : cur));
    }
  }, [onError]);

  useEffect(() => {
    let active = true;
    const missing = merchants.filter((m) => !requestedStatsRef.current.has(m.id));
    if (missing.length === 0) return;

    for (const m of missing) {
      requestedStatsRef.current.add(m.id);
    }

    void (async () => {
      const batchSize = 5;
      for (let i = 0; i < missing.length; i += batchSize) {
        if (!active) return;
        const slice = missing.slice(i, i + batchSize);
        const results = await Promise.allSettled(
          slice.map((m) =>
            apiFetch<MerchantNoShowStats>(
              `/admin/merchants/${m.id}/no-show-stats`,
            ),
          ),
        );
        if (!active) return;
        setStatsByMerchant((prev) => {
          const next = { ...prev };
          results.forEach((res) => {
            if (res.status === 'fulfilled') {
              next[res.value.merchantId] = res.value;
            }
          });
          return next;
        });
      }
    })();

    return () => {
      active = false;
    };
  }, [merchants]);

  const verifyMerchant = async (
    id: string,
    status: 'VERIFIED' | 'REJECTED' | 'SUSPENDED',
  ) => {
    const notes = window.prompt(
      `Enter ${status} review notes:`,
      `${status} by admin review`,
    );
    if (!notes) return;
    let fssaiValidUntil: string | undefined;
    if (status === 'VERIFIED') {
      const dateInput = window.prompt(
        'Confirm FSSAI expiry date (YYYY-MM-DD, optional):',
        '2028-12-31',
      );
      if (dateInput && /^\d{4}-\d{2}-\d{2}$/.test(dateInput.trim())) {
        fssaiValidUntil = dateInput.trim();
      }
    }
    try {
      await apiFetch(`/admin/merchants/${id}/verify`, {
        method: 'POST',
        body: JSON.stringify({ status, notes, fssaiValidUntil }),
      });
      onMessage(`Merchant updated to ${status}`);
      await onReload();
    } catch (e) {
      onError(e instanceof ApiError ? e.message : 'Action failed');
    }
  };

  const verifyPayoutAccount = async (m: AdminMerchantItem) => {
    const notes = window.prompt(
      `Optional verification note for ${m.businessName}'s payout account:`,
      'Verified masked account details for payouts',
    );
    if (notes === null) return;
    setVerifyingPayoutId(m.id);
    onError('');
    onMessage('');
    try {
      await apiFetch(`/admin/merchants/${m.id}/payout-account/verify`, {
        method: 'POST',
        body: JSON.stringify({ notes: notes.trim() || undefined }),
      });
      onMessage(`Verified payout account for ${m.businessName}.`);
      await onReload();
    } catch (e) {
      onError(
        e instanceof ApiError ? e.message : 'Failed to verify payout account',
      );
    } finally {
      setVerifyingPayoutId(null);
    }
  };

  const viewKycDocument = async (docId: string) => {
    onError('');
    try {
      const blob = await fetchProtectedBlob(`/admin/documents/${docId}/file`);
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (e) {
      onError(
        e instanceof ApiError ? e.message : 'Unable to view KYC document',
      );
    }
  };

  return (
    <div className="space-y-3">
      {merchants.map((m) => {
        const stats = statsByMerchant[m.id];
        const flagged = m.reviewFlag || Boolean(stats?.reviewFlag);
        const flagReason = m.reviewFlagReason ?? stats?.reviewFlagReason ?? null;

        return (
          <div
            key={m.id}
            className={`space-y-3 rounded-2xl border bg-white p-4 ${
              flagged ? 'border-red-300' : 'border-stone-200'
            }`}
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="flex flex-wrap items-center gap-2 text-base font-extrabold text-stone-900">
                  <span>{m.businessName}</span>
                  <span className="text-xs font-semibold text-stone-500">
                    ({formatBusinessTypeLabel(m.businessType)})
                  </span>
                  {flagged && (
                    <span className="inline-flex items-center gap-1 rounded bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-900">
                      <AlertTriangle className="h-3 w-3" />
                      Review flag
                    </span>
                  )}
                </div>
                <div className="text-xs text-stone-600">
                  Owner: {m.ownerName} ({m.ownerEmail}) · FSSAI:{' '}
                  <strong>{m.fssaiLicenseNo}</strong> (
                  {formatVerificationStatusLabel(m.fssaiStatus)}
                  {m.fssaiValidUntil
                    ? ` · valid until ${formatIstDate(m.fssaiValidUntil, { includeYear: true })}`
                    : ''}
                  )
                </div>
                {flagged && flagReason && (
                  <div className="mt-1 rounded-lg bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-800">
                    Flagged: {flagReason}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-stone-100 px-3 py-1 text-xs font-bold">
                  {formatVerificationStatusLabel(m.verificationStatus)}
                </span>
                {m.verificationStatus !== 'VERIFIED' && (
                  <button
                    type="button"
                    onClick={() => void verifyMerchant(m.id, 'VERIFIED')}
                    className="inline-flex items-center gap-1 rounded-xl bg-emerald-800 px-3 py-1.5 text-xs font-bold text-white"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" /> Verify
                  </button>
                )}
                {m.verificationStatus === 'VERIFIED' && (
                  <button
                    type="button"
                    onClick={() => void verifyMerchant(m.id, 'SUSPENDED')}
                    className="inline-flex items-center gap-1 rounded-xl bg-red-600 px-3 py-1.5 text-xs font-bold text-white"
                  >
                    <Ban className="h-3.5 w-3.5" /> Suspend
                  </button>
                )}
                {m.verificationStatus !== 'REJECTED' && (
                  <button
                    type="button"
                    onClick={() => void verifyMerchant(m.id, 'REJECTED')}
                    className="rounded-xl border border-stone-300 px-3 py-1.5 text-xs font-semibold"
                  >
                    Reject
                  </button>
                )}
              </div>
            </div>

            {m.documents.length > 0 && (
              <div className="flex flex-wrap gap-2 text-xs">
                {m.documents.map((d) => (
                  <div
                    key={d.id}
                    className="flex items-center gap-2 rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-1"
                  >
                    <span>
                      {formatDocTypeLabel(d.docType)}: <strong>{d.documentNumber}</strong> (
                      {formatVerificationStatusLabel(d.status)})
                    </span>
                    {d.hasPrivateFile && (
                      <button
                        type="button"
                        onClick={() => void viewKycDocument(d.id)}
                        className="font-bold text-emerald-800 underline"
                      >
                        View File
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 text-xs lg:grid-cols-2">
              {/* Masked Payout Account Panel */}
              <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-extrabold text-stone-800">
                    <Landmark className="h-3.5 w-3.5" />
                    Payout Account (Masked)
                  </div>
                  {m.payoutAccount && (
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        m.payoutAccount.verified
                          ? 'bg-emerald-100 text-emerald-900'
                          : 'bg-amber-100 text-amber-900'
                      }`}
                    >
                      {m.payoutAccount.verified ? 'Verified' : 'Pending verification'}
                    </span>
                  )}
                </div>

                {!m.payoutAccount ? (
                  <p className="mt-2 text-stone-500">
                    Merchant has not configured a payout account yet.
                  </p>
                ) : (
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-0.5 text-stone-700">
                      <div>
                        Holder: <strong>{m.payoutAccount.accountHolderName}</strong>
                      </div>
                      <div className="font-mono text-[11px]">
                        {m.payoutAccount.method === 'UPI'
                          ? `UPI: ${m.payoutAccount.upiVpa}`
                          : `Bank: ${m.payoutAccount.bankIfsc} · Account ending ****${m.payoutAccount.bankAccountLast4}`}
                      </div>
                      {m.payoutAccount.verifiedAt && (
                        <div className="text-[11px] text-stone-500">
                          Verified:{' '}
                          {formatIstDateTime(m.payoutAccount.verifiedAt)}
                        </div>
                      )}
                    </div>

                    {!m.payoutAccount.verified && (
                      <button
                        type="button"
                        disabled={verifyingPayoutId === m.id}
                        onClick={() => void verifyPayoutAccount(m)}
                        className="inline-flex items-center gap-1 rounded-xl bg-emerald-800 px-3 py-1.5 font-bold text-white hover:bg-emerald-900 disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {verifyingPayoutId === m.id
                          ? 'Verifying...'
                          : 'Verify payout account'}
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* No-Show & Fairness Stats Panel */}
              <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-extrabold text-stone-800">
                    No-Show & Fairness Stats
                  </div>
                  <button
                    type="button"
                    disabled={loadingStatsId === m.id}
                    onClick={() => void loadMerchantStats(m.id)}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-stone-600 hover:text-stone-900"
                  >
                    <RefreshCw
                      className={`h-3 w-3 ${loadingStatsId === m.id ? 'animate-spin' : ''}`}
                    />
                    Refresh
                  </button>
                </div>

                {!stats ? (
                  <p className="mt-2 text-stone-500">Loading no-show stats...</p>
                ) : (
                  <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div className="rounded-lg border border-stone-200 bg-white p-2">
                      <div className="font-bold text-stone-700">Last 30 Days</div>
                      <div className="mt-1 space-y-0.5 text-[11px] text-stone-600">
                        <div>
                          Decisions: <strong>{stats.last30Days.decisionsCount}</strong>{' '}
                          (Unsold {stats.last30Days.unsoldCount} / Resold{' '}
                          {stats.last30Days.resoldCount} / Timeout{' '}
                          {stats.last30Days.defaultRefundCount})
                        </div>
                        <div>
                          Unsold Rate:{' '}
                          <strong
                            className={
                              stats.last30Days.unsoldRatePercent > 70
                                ? 'text-red-700'
                                : 'text-stone-900'
                            }
                          >
                            {stats.last30Days.unsoldRatePercent}%
                          </strong>
                        </div>
                        <div>
                          Disputes: {stats.last30Days.disputesOpened} opened ·{' '}
                          <strong
                            className={
                              stats.last30Days.disputesLost >= 2
                                ? 'text-red-700'
                                : 'text-stone-900'
                            }
                          >
                            {stats.last30Days.disputesLost} lost
                          </strong>
                        </div>
                      </div>
                    </div>

                    <div className="rounded-lg border border-stone-200 bg-white p-2">
                      <div className="font-bold text-stone-700">Last 90 Days</div>
                      <div className="mt-1 space-y-0.5 text-[11px] text-stone-600">
                        <div>
                          Decisions: <strong>{stats.last90Days.decisionsCount}</strong>{' '}
                          (Unsold {stats.last90Days.unsoldCount} / Resold{' '}
                          {stats.last90Days.resoldCount} / Timeout{' '}
                          {stats.last90Days.defaultRefundCount})
                        </div>
                        <div>
                          Unsold Rate:{' '}
                          <strong>{stats.last90Days.unsoldRatePercent}%</strong>
                        </div>
                        <div>
                          Disputes: {stats.last90Days.disputesOpened} opened ·{' '}
                          <strong>{stats.last90Days.disputesLost} lost</strong>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
