import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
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
import { ActionDialog } from '@dezzlr/shared-ui';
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

  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PENDING' | 'VERIFIED' | 'FLAGGED' | 'OTHER'>('ALL');
  const [search, setSearch] = useState('');

  // Structured dialogs instead of window.prompt()
  const [verifyDialog, setVerifyDialog] = useState<{
    merchant: AdminMerchantItem;
    notes: string;
    fssaiValidUntil: string;
  } | null>(null);
  const [statusDialog, setStatusDialog] = useState<{
    merchant: AdminMerchantItem;
    status: 'REJECTED' | 'SUSPENDED';
  } | null>(null);
  const [payoutVerifyDialog, setPayoutVerifyDialog] =
    useState<AdminMerchantItem | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadMerchantStats = useCallback(async (merchantId: string) => {
    setLoadingStatsId(merchantId);
    requestedStatsRef.current.add(merchantId);
    try {
      const stats = await apiFetch<MerchantNoShowStats>(
        `/admin/merchants/${merchantId}/no-show-stats`,
      );
      setStatsByMerchant((prev) => ({ ...prev, [merchantId]: stats }));
    } catch {
      // Leave panel empty if transient stats load fails
    } finally {
      setLoadingStatsId((curr) => (curr === merchantId ? null : curr));
    }
  }, []);

  useEffect(() => {
    const missing = merchants.filter(
      (m) => !requestedStatsRef.current.has(m.id),
    );
    if (missing.length === 0) return;

    let active = true;
    for (const m of missing) {
      requestedStatsRef.current.add(m.id);
    }

    void (async () => {
      const results = await Promise.allSettled(
        missing.map((m) =>
          apiFetch<MerchantNoShowStats>(
            `/admin/merchants/${m.id}/no-show-stats`,
          ),
        ),
      );
      if (!active) return;
      const loaded: Record<string, MerchantNoShowStats> = {};
      for (const r of results) {
        if (r.status === 'fulfilled') {
          loaded[r.value.merchantId] = r.value;
        }
      }
      if (Object.keys(loaded).length > 0) {
        setStatsByMerchant((prev) => ({ ...prev, ...loaded }));
      }
    })();

    return () => {
      active = false;
    };
  }, [merchants]);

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
    if (!verifyDialog) return;
    setSubmitting(true);
    try {
      await apiFetch(`/admin/merchants/${verifyDialog.merchant.id}/verify`, {
        method: 'POST',
        body: JSON.stringify({
          status: 'VERIFIED',
          notes: verifyDialog.notes.trim() || 'KYC and FSSAI verified by admin review',
          fssaiValidUntil: verifyDialog.fssaiValidUntil.trim() || undefined,
        }),
      });
      onMessage(`Verified ${verifyDialog.merchant.businessName}.`);
      setVerifyDialog(null);
      await onReload();
    } catch (err) {
      onError(err instanceof ApiError ? err.message : 'Unable to verify merchant.');
    } finally {
      setSubmitting(false);
    }
  };

  const submitRejectOrSuspend = async (notes: string) => {
    if (!statusDialog) return;
    setSubmitting(true);
    try {
      await apiFetch(`/admin/merchants/${statusDialog.merchant.id}/verify`, {
        method: 'POST',
        body: JSON.stringify({
          status: statusDialog.status,
          notes,
        }),
      });
      onMessage(
        `${statusDialog.merchant.businessName} updated to ${formatVerificationStatusLabel(
          statusDialog.status,
        )}.`,
      );
      setStatusDialog(null);
      await onReload();
    } catch (err) {
      onError(err instanceof ApiError ? err.message : 'Action failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const submitPayoutAccountVerify = async (notes: string) => {
    if (!payoutVerifyDialog) return;
    const m = payoutVerifyDialog;
    setVerifyingPayoutId(m.id);
    onError('');
    onMessage('');
    try {
      await apiFetch(`/admin/merchants/${m.id}/payout-account/verify`, {
        method: 'POST',
        body: JSON.stringify({ notes: notes.trim() || undefined }),
      });
      onMessage(
        `Verified payout destination account for ${m.businessName}. Disbursements remain manual via Finance → Payouts.`,
      );
      setPayoutVerifyDialog(null);
      await onReload();
    } catch (err) {
      onError(
        err instanceof ApiError ? err.message : 'Failed to verify payout account.',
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
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-extrabold tracking-tight text-[#18221D]">
          Merchants, KYC & Payout Destinations
        </h1>
        <p className="text-xs text-stone-600">
          Review FSSAI licences, inspect private verification documents, and approve merchant payout destinations.
        </p>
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
              className={`rounded-xl px-3 py-1.5 ${
                statusFilter === key
                  ? 'bg-[#0B5D3B] text-white'
                  : 'bg-[#FAF7F2] text-stone-700 hover:bg-stone-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="relative min-w-[240px]">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search store, owner, email, FSSAI..."
            className="w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] py-2 pr-3 pl-8 text-xs"
          />
        </div>
      </div>

      {filteredMerchants.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#D8D0C2] bg-white p-10 text-center text-xs text-stone-500">
          No merchants match the selected filter.
        </div>
      ) : (
        <div className="space-y-3">
          {filteredMerchants.map((m) => {
            const stats = statsByMerchant[m.id];
            const flagged = m.reviewFlag || Boolean(stats?.reviewFlag);
            const flagReason = m.reviewFlagReason ?? stats?.reviewFlagReason ?? null;

            return (
              <div
                key={m.id}
                className={`space-y-3 rounded-2xl border bg-white p-5 ${
                  flagged ? 'border-red-300' : 'border-[#E4DDD0]'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-base font-extrabold text-[#18221D]">
                      <span>{m.businessName}</span>
                      <span className="text-xs font-semibold text-stone-500">
                        ({formatBusinessTypeLabel(m.businessType)})
                      </span>
                      {flagged && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2.5 py-0.5 text-[10px] font-bold text-red-900">
                          <AlertTriangle className="h-3 w-3" />
                          Review flag
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-xs text-stone-600">
                      Owner: {m.ownerName} ({m.ownerEmail}) · FSSAI:{' '}
                      <strong className="font-mono">{m.fssaiLicenseNo}</strong> (
                      {formatVerificationStatusLabel(m.fssaiStatus)}
                      {m.fssaiValidUntil
                        ? ` · valid until ${formatIstDate(m.fssaiValidUntil, { includeYear: true })}`
                        : ''}
                      )
                    </div>
                    {flagged && flagReason && (
                      <div className="mt-1.5 rounded-lg bg-red-50 px-3 py-1 text-xs font-semibold text-red-800">
                        Flagged: {flagReason}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-[#FAF7F2] px-3 py-1 text-xs font-bold text-[#18221D]">
                      {formatVerificationStatusLabel(m.verificationStatus)}
                    </span>
                    {m.verificationStatus !== 'VERIFIED' && (
                      <button
                        type="button"
                        onClick={() =>
                          setVerifyDialog({
                            merchant: m,
                            notes: 'KYC and FSSAI licence verified',
                            fssaiValidUntil: m.fssaiValidUntil
                              ? String(m.fssaiValidUntil).slice(0, 10)
                              : '2028-12-31',
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-xl bg-[#0B5D3B] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#08452B]"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Verify
                      </button>
                    )}
                    {m.verificationStatus === 'VERIFIED' && (
                      <button
                        type="button"
                        onClick={() =>
                          setStatusDialog({ merchant: m, status: 'SUSPENDED' })
                        }
                        className="inline-flex items-center gap-1 rounded-xl bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-700"
                      >
                        <Ban className="h-3.5 w-3.5" /> Suspend
                      </button>
                    )}
                    {m.verificationStatus !== 'REJECTED' && (
                      <button
                        type="button"
                        onClick={() =>
                          setStatusDialog({ merchant: m, status: 'REJECTED' })
                        }
                        className="rounded-xl border border-[#D8D0C2] px-3 py-1.5 text-xs font-semibold hover:bg-stone-50"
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
                        className="flex items-center gap-2 rounded-xl border border-[#E4DDD0] bg-[#FAF7F2] px-3 py-1.5"
                      >
                        <span>
                          {formatDocTypeLabel(d.docType)}: <strong>{d.documentNumber}</strong> (
                          {formatVerificationStatusLabel(d.status)})
                        </span>
                        {d.hasPrivateFile && (
                          <button
                            type="button"
                            onClick={() => void viewKycDocument(d.id)}
                            className="font-bold text-[#0B5D3B] underline"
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
                              {formatIstDateTime(m.payoutAccount.verifiedAt)} · Transfers handled in Finance → Payouts
                            </div>
                          )}
                        </div>

                        {!m.payoutAccount.verified && (
                          <button
                            type="button"
                            disabled={verifyingPayoutId === m.id}
                            onClick={() => setPayoutVerifyDialog(m)}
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

                  {/* No-Show & Fairness Stats Panel */}
                  <div className="rounded-xl border border-[#E4DDD0] bg-[#FAF7F2] p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-extrabold text-[#18221D]">
                        Missed-Pickup & Fairness Stats
                      </div>
                      <button
                        type="button"
                        disabled={loadingStatsId === m.id}
                        onClick={() => void loadMerchantStats(m.id)}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-stone-600 hover:text-[#18221D]"
                      >
                        <RefreshCw
                          className={`h-3 w-3 ${loadingStatsId === m.id ? 'animate-spin' : ''}`}
                        />
                        Refresh
                      </button>
                    </div>

                    {!stats ? (
                      <p className="mt-2 text-stone-500">Loading stats...</p>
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
            );
          })}
        </div>
      )}

      {/* Structured Verify Modal with FSSAI Date */}
      {verifyDialog && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={submitVerifyApprove}
            className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-xl"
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
                onClick={() => setVerifyDialog(null)}
                className="rounded-full p-1 text-stone-500 hover:bg-stone-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <label className="block text-xs font-bold text-[#18221D]">
              FSSAI Expiry Date
              <input
                type="date"
                value={verifyDialog.fssaiValidUntil}
                onChange={(e) =>
                  setVerifyDialog({
                    ...verifyDialog,
                    fssaiValidUntil: e.target.value,
                  })
                }
                className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 text-xs"
              />
            </label>

            <label className="block text-xs font-bold text-[#18221D]">
              Verification Notes
              <textarea
                rows={3}
                required
                minLength={3}
                value={verifyDialog.notes}
                onChange={(e) =>
                  setVerifyDialog({ ...verifyDialog, notes: e.target.value })
                }
                className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 text-xs"
              />
            </label>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setVerifyDialog(null)}
                className="rounded-xl border border-[#D8D0C2] px-4 py-2 text-xs font-bold text-stone-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-xl bg-[#0B5D3B] px-5 py-2 text-xs font-bold text-white hover:bg-[#08452B] disabled:opacity-50"
              >
                {submitting ? 'Verifying...' : 'Approve Partner'}
              </button>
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
        onConfirm={(notes) => void submitRejectOrSuspend(notes)}
        onCancel={() => setStatusDialog(null)}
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
        onConfirm={(notes) => void submitPayoutAccountVerify(notes)}
        onCancel={() => setPayoutVerifyDialog(null)}
      />
    </div>
  );
}
