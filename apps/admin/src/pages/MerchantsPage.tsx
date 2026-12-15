import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Landmark,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import {
  formatBusinessTypeLabel,
  formatDocTypeLabel,
  formatIstDate,
  formatIstDateTime,
  formatVerificationStatusLabel,
} from '@dezzlr/shared';
import { ActionDialog, AsyncButton } from '@dezzlr/shared-ui';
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
  loading = false,
  onReload,
  onMessage,
  onError,
}: {
  merchants: AdminMerchantItem[];
  loading?: boolean;
  onReload: () => Promise<void>;
  onMessage: (msg: string) => void;
  onError: (err: string) => void;
}) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [statsByMerchant, setStatsByMerchant] = useState<
    Record<string, MerchantNoShowStats>
  >({});
  const [loadingStatsId, setLoadingStatsId] = useState<string | null>(null);
  const [viewingDocIds, setViewingDocIds] = useState<Set<string>>(() => new Set());
  const [verifyingPayoutId, setVerifyingPayoutId] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<
    'ALL' | 'PENDING' | 'VERIFIED' | 'FLAGGED' | 'OTHER'
  >('ALL');
  const [search, setSearch] = useState('');

  const [verifyDialog, setVerifyDialog] = useState<{
    merchant: AdminMerchantItem;
    notes: string;
    fssaiValidUntil: string;
  } | null>(null);
  const [verifyErr, setVerifyErr] = useState('');
  const [statusDialog, setStatusDialog] = useState<{
    merchant: AdminMerchantItem;
    status: 'REJECTED' | 'SUSPENDED';
  } | null>(null);
  const [statusDialogErr, setStatusDialogErr] = useState('');
  const [payoutVerifyDialog, setPayoutVerifyDialog] =
    useState<AdminMerchantItem | null>(null);
  const [payoutDialogErr, setPayoutDialogErr] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadMerchantStats = useCallback(async (merchantId: string) => {
    setLoadingStatsId(merchantId);
    try {
      const stats = await apiFetch<MerchantNoShowStats>(
        `/admin/merchants/${merchantId}/no-show-stats`,
      );
      setStatsByMerchant((prev) => ({ ...prev, [merchantId]: stats }));
    } catch {
      // Leave stats panel retryable without blocking expansion
    } finally {
      setLoadingStatsId((curr) => (curr === merchantId ? null : curr));
    }
  }, []);

  const toggleExpand = (merchantId: string) => {
    const next = expandedId === merchantId ? null : merchantId;
    setExpandedId(next);
    if (next && !statsByMerchant[next]) {
      void loadMerchantStats(next);
    }
  };

  useEffect(() => {
    if (!verifyDialog) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) setVerifyDialog(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [verifyDialog, submitting]);

  const filteredMerchants = useMemo(() => {
    const q = search.trim().toLowerCase();
    return merchants.filter((m) => {
      if (
        statusFilter === 'PENDING' &&
        !['PENDING', 'UNDER_REVIEW'].includes(m.verificationStatus)
      ) {
        return false;
      }
      if (statusFilter === 'VERIFIED' && m.verificationStatus !== 'VERIFIED') {
        return false;
      }
      if (statusFilter === 'FLAGGED' && !m.reviewFlag) {
        return false;
      }
      if (
        statusFilter === 'OTHER' &&
        !['REJECTED', 'SUSPENDED'].includes(m.verificationStatus)
      ) {
        return false;
      }
      if (q) {
        const hay = `${m.businessName} ${m.ownerName} ${m.ownerEmail} ${m.fssaiLicenseNo}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [merchants, statusFilter, search]);

  const submitVerifyApprove = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifyDialog || submitting) return;
    if (verifyDialog.notes.trim().length < 3) {
      setVerifyErr('Enter at least 3 characters of verification notes.');
      return;
    }
    setSubmitting(true);
    setVerifyErr('');
    onError('');
    try {
      await apiFetch(`/admin/merchants/${verifyDialog.merchant.id}/verify`, {
        method: 'POST',
        body: JSON.stringify({
          status: 'VERIFIED',
          notes: verifyDialog.notes.trim(),
          fssaiValidUntil: verifyDialog.fssaiValidUntil.trim() || undefined,
        }),
      });
      const name = verifyDialog.merchant.businessName;
      setVerifyDialog(null);
      onMessage(`Verified ${name}.`);
      await onReload();
    } catch (err) {
      const text = err instanceof ApiError ? err.message : 'Unable to verify merchant.';
      setVerifyErr(text);
      onError(text);
    } finally {
      setSubmitting(false);
    }
  };

  const submitRejectOrSuspend = async (notes: string) => {
    if (!statusDialog || submitting) return;
    setSubmitting(true);
    setStatusDialogErr('');
    onError('');
    try {
      await apiFetch(`/admin/merchants/${statusDialog.merchant.id}/verify`, {
        method: 'POST',
        body: JSON.stringify({
          status: statusDialog.status,
          notes,
        }),
      });
      const name = statusDialog.merchant.businessName;
      const nextStatus = statusDialog.status;
      setStatusDialog(null);
      onMessage(
        `${name} updated to ${formatVerificationStatusLabel(nextStatus)}.`,
      );
      await onReload();
    } catch (err) {
      const text = err instanceof ApiError ? err.message : 'Action failed.';
      setStatusDialogErr(text);
      onError(text);
    } finally {
      setSubmitting(false);
    }
  };

  const submitPayoutAccountVerify = async (notes: string) => {
    if (!payoutVerifyDialog || verifyingPayoutId) return;
    const m = payoutVerifyDialog;
    setVerifyingPayoutId(m.id);
    setPayoutDialogErr('');
    onError('');
    onMessage('');
    try {
      await apiFetch(`/admin/merchants/${m.id}/payout-account/verify`, {
        method: 'POST',
        body: JSON.stringify({ notes: notes.trim() || undefined }),
      });
      setPayoutVerifyDialog(null);
      onMessage(
        `Verified payout destination account for ${m.businessName}. Disbursements remain manual via Finance → Payouts.`,
      );
      await onReload();
    } catch (err) {
      const text =
        err instanceof ApiError ? err.message : 'Failed to verify payout account.';
      setPayoutDialogErr(text);
      onError(text);
    } finally {
      setVerifyingPayoutId(null);
    }
  };

  const viewKycDocument = async (docId: string) => {
    if (viewingDocIds.has(docId)) return;
    setViewingDocIds((prev) => new Set(prev).add(docId));
    onError('');
    try {
      const blob = await fetchProtectedBlob(`/admin/documents/${docId}/file`);
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank', 'noopener,noreferrer');
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) {
      onError(e instanceof ApiError ? e.message : 'Unable to view KYC document');
    } finally {
      setViewingDocIds((prev) => {
        const next = new Set(prev);
        next.delete(docId);
        return next;
      });
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-[#18221D]">
            Merchants, KYC & Payout Destinations
          </h1>
          <p className="text-xs text-stone-600">
            Review FSSAI licences, inspect private verification documents, and approve payout accounts.
          </p>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => void onReload()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[#D8D0C2] bg-white px-3.5 py-2 text-xs font-bold text-[#18221D] hover:bg-stone-50 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          {loading ? 'Refreshing...' : 'Refresh'}
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E4DDD0] bg-white p-3.5">
        <div className="flex flex-wrap gap-1.5 text-xs font-bold">
          {(
            [
              ['ALL', `All (${merchants.length})`],
              [
                'PENDING',
                `Pending KYC (${
                  merchants.filter((m) =>
                    ['PENDING', 'UNDER_REVIEW'].includes(m.verificationStatus),
                  ).length
                })`,
              ],
              [
                'VERIFIED',
                `Verified (${
                  merchants.filter((m) => m.verificationStatus === 'VERIFIED').length
                })`,
              ],
              [
                'FLAGGED',
                `Flagged (${merchants.filter((m) => m.reviewFlag).length})`,
              ],
              ['OTHER', 'Rejected / Suspended'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setStatusFilter(key)}
              className={`rounded-xl px-3 py-1.5 transition ${
                statusFilter === key
                  ? 'bg-[#0B5D3B] text-white'
                  : 'bg-[#FAF7F2] text-stone-700 hover:bg-stone-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="relative min-w-[240px] flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search store, owner, email, FSSAI..."
            className="w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] py-2 pr-3 pl-8 text-xs"
          />
        </div>
      </div>

      {loading && merchants.length === 0 ? (
        <div className="space-y-2.5">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-24 animate-pulse rounded-2xl border border-[#E4DDD0] bg-white" />
          ))}
        </div>
      ) : filteredMerchants.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#D8D0C2] bg-white p-10 text-center text-xs text-stone-500">
          No merchants match the selected filter.
        </div>
      ) : (
        <div className="space-y-3">
          {filteredMerchants.map((m) => {
            const isExpanded = expandedId === m.id;
            const stats = statsByMerchant[m.id];
            const flagged = m.reviewFlag || Boolean(stats?.reviewFlag);
            const flagReason = m.reviewFlagReason ?? stats?.reviewFlagReason ?? null;
            const needsPayoutReview = Boolean(m.payoutAccount && !m.payoutAccount.verified);

            return (
              <div
                key={m.id}
                className={`rounded-2xl border bg-white p-4 transition ${
                  flagged ? 'border-red-300' : 'border-[#E4DDD0]'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-sm font-extrabold text-[#18221D]">
                      <span>{m.businessName}</span>
                      <span className="text-xs font-semibold text-stone-500">
                        ({formatBusinessTypeLabel(m.businessType)})
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                          m.verificationStatus === 'VERIFIED'
                            ? 'bg-emerald-100 text-[#0B5D3B]'
                            : m.verificationStatus === 'SUSPENDED' || m.verificationStatus === 'REJECTED'
                              ? 'bg-red-100 text-red-800'
                              : 'bg-amber-100 text-amber-900'
                        }`}
                      >
                        {formatVerificationStatusLabel(m.verificationStatus)}
                      </span>
                      {flagged && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2.5 py-0.5 text-[10px] font-bold text-red-900">
                          <AlertTriangle className="h-3 w-3" />
                          Review flag
                        </span>
                      )}
                      {needsPayoutReview && (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                          Payout verify needed
                        </span>
                      )}
                    </div>

                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-stone-600">
                      <span>
                        Owner: <strong>{m.ownerName}</strong> ({m.ownerEmail})
                      </span>
                      <span>
                        FSSAI: <strong className="font-mono">{m.fssaiLicenseNo}</strong> (
                        {formatVerificationStatusLabel(m.fssaiStatus)}
                        {m.fssaiValidUntil
                          ? ` · valid until ${formatIstDate(m.fssaiValidUntil, { includeYear: true })}`
                          : ''}
                        )
                      </span>
                      <span>{m.documents.length} KYC doc(s)</span>
                    </div>

                    {flagged && flagReason && (
                      <div className="mt-1.5 rounded-lg bg-red-50 px-3 py-1 text-xs font-semibold text-red-800">
                        Flagged: {flagReason}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {m.verificationStatus !== 'VERIFIED' && (
                      <button
                        type="button"
                        onClick={() => {
                          setVerifyErr('');
                          setVerifyDialog({
                            merchant: m,
                            notes: 'KYC and FSSAI licence verified',
                            fssaiValidUntil: m.fssaiValidUntil
                              ? String(m.fssaiValidUntil).slice(0, 10)
                              : '2028-12-31',
                          });
                        }}
                        className="inline-flex items-center gap-1 rounded-xl bg-[#0B5D3B] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#08452B]"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Verify
                      </button>
                    )}
                    {m.verificationStatus === 'VERIFIED' && (
                      <button
                        type="button"
                        onClick={() => {
                          setStatusDialogErr('');
                          setStatusDialog({ merchant: m, status: 'SUSPENDED' });
                        }}
                        className="inline-flex items-center gap-1 rounded-xl bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-700"
                      >
                        <Ban className="h-3.5 w-3.5" /> Suspend
                      </button>
                    )}
                    {m.verificationStatus !== 'REJECTED' && (
                      <button
                        type="button"
                        onClick={() => {
                          setStatusDialogErr('');
                          setStatusDialog({ merchant: m, status: 'REJECTED' });
                        }}
                        className="rounded-xl border border-[#D8D0C2] px-3 py-1.5 text-xs font-semibold hover:bg-stone-50"
                      >
                        Reject
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => toggleExpand(m.id)}
                      aria-expanded={isExpanded}
                      className="inline-flex items-center gap-1 rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-1.5 text-xs font-bold text-[#18221D] hover:bg-stone-100"
                    >
                      {isExpanded ? (
                        <>
                          Hide Details <ChevronUp className="h-3.5 w-3.5" />
                        </>
                      ) : (
                        <>
                          Details & KYC <ChevronDown className="h-3.5 w-3.5" />
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="mt-4 space-y-3 border-t border-stone-100 pt-4">
                    {m.documents.length > 0 && (
                      <div className="flex flex-wrap gap-2 text-xs">
                        {m.documents.map((d) => {
                          const opening = viewingDocIds.has(d.id);
                          return (
                            <div
                              key={d.id}
                              className="flex items-center gap-2 rounded-xl border border-[#E4DDD0] bg-[#FAF7F2] px-3 py-1.5"
                            >
                              <span>
                                {formatDocTypeLabel(d.docType)}:{' '}
                                <strong className="font-mono">{d.documentNumber}</strong> (
                                {formatVerificationStatusLabel(d.status)})
                              </span>
                              {d.hasPrivateFile && (
                                <AsyncButton
                                  type="button"
                                  busy={opening}
                                  busyLabel="Opening..."
                                  icon={<ExternalLink className="h-3 w-3" />}
                                  onClick={() => void viewKycDocument(d.id)}
                                  className="rounded-lg bg-white px-2 py-0.5 text-[11px] font-bold text-[#0B5D3B] hover:underline"
                                >
                                  View File
                                </AsyncButton>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <div className="grid grid-cols-1 gap-3 text-xs lg:grid-cols-2">
                      {/* Masked Payout Account Panel */}
                      <div className="rounded-xl border border-[#E4DDD0] bg-[#FAF7F2] p-3.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 font-extrabold text-[#18221D]">
                            <Landmark className="h-3.5 w-3.5 text-[#0B5D3B]" />
                            Payout Destination (Masked)
                          </div>
                          {m.payoutAccount && (
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                m.payoutAccount.verified
                                  ? 'bg-emerald-100 text-[#0B5D3B]'
                                  : 'bg-amber-100 text-amber-900'
                              }`}
                            >
                              {m.payoutAccount.verified
                                ? 'Verified Destination'
                                : 'Pending verification'}
                            </span>
                          )}
                        </div>

                        {!m.payoutAccount ? (
                          <p className="mt-2 text-stone-500">
                            Partner has not added a UPI or bank destination yet.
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
                                  {formatIstDateTime(m.payoutAccount.verifiedAt)} · Transfers via Finance → Payouts
                                </div>
                              )}
                            </div>

                            {!m.payoutAccount.verified && (
                              <button
                                type="button"
                                disabled={verifyingPayoutId === m.id}
                                onClick={() => {
                                  setPayoutDialogErr('');
                                  setPayoutVerifyDialog(m);
                                }}
                                className="inline-flex items-center gap-1 rounded-xl bg-[#0B5D3B] px-3 py-1.5 font-bold text-white hover:bg-[#08452B] disabled:opacity-50"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                {verifyingPayoutId === m.id
                                  ? 'Verifying...'
                                  : 'Verify destination'}
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Lazy-loaded No-Show & Fairness Stats Panel */}
                      <div className="rounded-xl border border-[#E4DDD0] bg-[#FAF7F2] p-3.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="font-extrabold text-[#18221D]">
                            Missed-Pickup & Fairness Stats
                          </div>
                          <button
                            type="button"
                            disabled={loadingStatsId === m.id}
                            onClick={() => void loadMerchantStats(m.id)}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-stone-600 hover:text-[#18221D] disabled:opacity-50"
                          >
                            <RefreshCw
                              className={`h-3 w-3 ${loadingStatsId === m.id ? 'animate-spin' : ''}`}
                            />
                            Refresh
                          </button>
                        </div>

                        {loadingStatsId === m.id && !stats ? (
                          <div className="mt-2 h-16 animate-pulse rounded-lg bg-white" />
                        ) : !stats ? (
                          <p className="mt-2 text-stone-500">
                            Stats unavailable right now. Click Refresh above to retry.
                          </p>
                        ) : (
                          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                            <div className="rounded-lg border border-[#E4DDD0] bg-white p-2.5">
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
                                        : 'text-[#18221D]'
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
                                        : 'text-[#18221D]'
                                    }
                                  >
                                    {stats.last30Days.disputesLost} lost
                                  </strong>
                                </div>
                              </div>
                            </div>

                            <div className="rounded-lg border border-[#E4DDD0] bg-white p-2.5">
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
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Structured Verify Modal with inline error */}
      {verifyDialog && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => {
            if (!submitting) setVerifyDialog(null);
          }}
        >
          <form
            noValidate
            onSubmit={submitVerifyApprove}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90vh] w-full max-w-md space-y-4 overflow-y-auto rounded-2xl border border-[#E4DDD0] bg-white p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-extrabold text-[#18221D]">
                  Verify Partner & FSSAI Licence
                </h2>
                <p className="text-xs text-stone-600">
                  Approve <strong>{verifyDialog.merchant.businessName}</strong> to publish surplus offers.
                </p>
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={() => setVerifyDialog(null)}
                aria-label="Close modal"
                className="rounded-full p-1 text-stone-500 hover:bg-stone-100 disabled:opacity-40"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {verifyErr && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">
                {verifyErr}
              </div>
            )}

            <label className="block text-xs font-bold text-[#18221D]">
              FSSAI Expiry Date
              <input
                type="date"
                disabled={submitting}
                value={verifyDialog.fssaiValidUntil}
                onChange={(e) =>
                  setVerifyDialog({
                    ...verifyDialog,
                    fssaiValidUntil: e.target.value,
                  })
                }
                className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 text-xs disabled:opacity-60"
              />
            </label>

            <label className="block text-xs font-bold text-[#18221D]">
              Verification Notes
              <textarea
                rows={3}
                required
                minLength={3}
                disabled={submitting}
                value={verifyDialog.notes}
                onChange={(e) =>
                  setVerifyDialog({ ...verifyDialog, notes: e.target.value })
                }
                className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 text-xs disabled:opacity-60"
              />
            </label>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setVerifyDialog(null)}
                className="rounded-xl border border-[#D8D0C2] px-4 py-2 text-xs font-bold text-stone-700 disabled:opacity-50"
              >
                Cancel
              </button>
              <AsyncButton
                type="submit"
                busy={submitting}
                busyLabel="Verifying..."
                className="rounded-xl bg-[#0B5D3B] px-5 py-2 text-xs font-bold text-white hover:bg-[#08452B]"
              >
                Approve Partner
              </AsyncButton>
            </div>
          </form>
        </div>
      )}

      <ActionDialog
        open={Boolean(statusDialog)}
        title={
          statusDialog?.status === 'SUSPENDED'
            ? 'Suspend partner account?'
            : 'Reject partner verification?'
        }
        message={
          statusDialog
            ? `${statusDialog.merchant.businessName} will not be able to publish live listings.`
            : ''
        }
        inputLabel="Verification Review Note"
        initialValue={
          statusDialog?.status === 'SUSPENDED'
            ? 'Suspended during compliance review'
            : 'Missing or invalid verification documents'
        }
        minLength={4}
        required
        confirmLabel={statusDialog?.status === 'SUSPENDED' ? 'Suspend' : 'Reject'}
        tone="danger"
        busy={submitting}
        error={statusDialogErr || undefined}
        onConfirm={(notes) => void submitRejectOrSuspend(notes)}
        onCancel={() => {
          setStatusDialogErr('');
          setStatusDialog(null);
        }}
      />

      <ActionDialog
        open={Boolean(payoutVerifyDialog)}
        title="Verify payout destination?"
        message={
          payoutVerifyDialog
            ? `Marks ${payoutVerifyDialog.businessName}'s masked payout destination as verified for upcoming batches. Verifying an account does not transfer money by itself.`
            : ''
        }
        inputLabel="Verification Note (optional)"
        initialValue="Verified masked account details for payouts"
        required={false}
        confirmLabel="Verify Destination"
        tone="primary"
        busy={verifyingPayoutId !== null}
        error={payoutDialogErr || undefined}
        onConfirm={(notes) => void submitPayoutAccountVerify(notes)}
        onCancel={() => {
          setPayoutDialogErr('');
          setPayoutVerifyDialog(null);
        }}
      />
    </div>
  );
}
