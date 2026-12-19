import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  RefreshCw,
  Store,
  XCircle,
} from 'lucide-react';
import {
  formatIstDateTime,
  formatProfileRequestStatusLabel,
} from '@dezzlr/shared';
import { ActionDialog, CollapsibleSection } from '@dezzlr/shared-ui';
import { ApiError, apiFetch } from '../lib/api';

export interface AdminProfileRequestItem {
  id: string;
  merchantId: string;
  businessType?: string;
  status: string;
  reviewNotes: string | null;
  reviewedAt: string | null;
  createdAt: string;
  requesterEmail: string;
  requesterName: string;
  current: {
    businessName: string;
    publicDescription: string | null;
    logoUrl: string | null;
    coverImageUrl: string | null;
    openingHoursText: string | null;
    publicContactPhone: string | null;
  };
  requested: {
    businessName: string | null;
    publicDescription: string | null;
    logoUrl: string | null;
    coverImageUrl: string | null;
    openingHoursText: string | null;
    publicContactPhone: string | null;
  };
}

export function ProfileRequestsPage({
  onMessage,
  onError,
  onPendingCountChange,
}: {
  onMessage: (msg: string) => void;
  onError: (err: string) => void;
  onPendingCountChange?: (count: number) => void;
}) {
  const [statusFilter, setStatusFilter] = useState<'PENDING' | 'APPROVED' | 'REJECTED' | 'ALL'>('PENDING');
  const [requests, setRequests] = useState<AdminProfileRequestItem[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [reviewTarget, setReviewTarget] = useState<{
    item: AdminProfileRequestItem;
    action: 'APPROVE' | 'REJECT';
  } | null>(null);
  const [reviewErr, setReviewErr] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadRequests = useCallback(async () => {
    setLoading(true);
    setLoadFailed(false);
    try {
      const qs = statusFilter !== 'ALL' ? `?status=${statusFilter}` : '';
      const rows = await apiFetch<AdminProfileRequestItem[]>(
        `/admin/profile-requests${qs}`,
      );
      setRequests(rows);
      if (statusFilter === 'PENDING' && onPendingCountChange) {
        onPendingCountChange(rows.length);
      } else if (onPendingCountChange) {
        const pendingOnly = await apiFetch<AdminProfileRequestItem[]>(
          '/admin/profile-requests?status=PENDING',
        ).catch(() => null);
        if (pendingOnly) onPendingCountChange(pendingOnly.length);
      }
    } catch (e) {
      setLoadFailed(true);
      onError(
        e instanceof ApiError
          ? e.message
          : 'Unable to load storefront profile change requests.',
      );
    } finally {
      setLoading(false);
    }
  }, [statusFilter, onError, onPendingCountChange]);

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  const submitReview = async (notes: string) => {
    if (!reviewTarget || submitting) return;
    setSubmitting(true);
    setReviewErr('');
    onError('');
    onMessage('');
    try {
      await apiFetch(`/admin/profile-requests/${reviewTarget.item.id}/review`, {
        method: 'POST',
        body: JSON.stringify({
          action: reviewTarget.action,
          notes: notes.trim() || undefined,
        }),
      });
      const storeName = reviewTarget.item.current?.businessName ?? 'storefront';
      const action = reviewTarget.action;
      setReviewTarget(null);
      onMessage(
        action === 'APPROVE'
          ? `Approved storefront profile changes for ${storeName}.`
          : `Rejected storefront profile changes for ${storeName}.`,
      );
      await loadRequests();
    } catch (e) {
      const text = e instanceof ApiError ? e.message : 'Unable to review request.';
      setReviewErr(text);
      onError(text);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-[#18221D]">
            Storefront Profile Requests
          </h1>
          <p className="text-xs text-stone-600">
            Review requested changes to public store names, photos, and hours. Live storefronts remain active until approved.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap gap-1 rounded-xl border border-[#D8D0C2] bg-white p-1 text-xs font-bold">
            {(['PENDING', 'APPROVED', 'REJECTED', 'ALL'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`rounded-lg px-3 py-1.5 transition ${
                  statusFilter === st
                    ? 'bg-[#0B5D3B] text-white'
                    : 'text-stone-600 hover:bg-[#FAF7F2]'
                }`}
              >
                {st === 'ALL' ? 'All' : formatProfileRequestStatusLabel(st)}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={() => void loadRequests()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#D8D0C2] bg-white px-3 py-2 text-xs font-bold text-[#18221D] hover:bg-stone-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            {loading ? 'Refreshing...' : 'Refresh'}
          </button>
        </div>
      </div>

      {loadFailed ? (
        <p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-900">Could not load profile requests. Check your connection and select Refresh.</p>
      ) : loading && requests.length === 0 ? (
        <div className="space-y-3">
          {[1, 2].map((i) => (
            <div key={i} className="h-36 animate-pulse rounded-2xl border border-[#E4DDD0] bg-white" />
          ))}
        </div>
      ) : requests.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#D8D0C2] bg-white p-10 text-center">
          <Store className="mx-auto h-8 w-8 text-stone-400" />
          <h2 className="mt-2 text-sm font-bold text-[#18221D]">
            No storefront profile requests
          </h2>
          <p className="mt-1 text-xs text-stone-500">
            Store profile updates submitted by verified partners will appear here for moderation.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {requests.map((pr) => {
            const current = pr.current ?? {
              businessName: 'Storefront',
              publicDescription: null,
              logoUrl: null,
              coverImageUrl: null,
              openingHoursText: null,
              publicContactPhone: null,
            };
            const requested = pr.requested ?? {
              businessName: null,
              publicDescription: null,
              logoUrl: null,
              coverImageUrl: null,
              openingHoursText: null,
              publicContactPhone: null,
            };

            const changedFields: Array<{ label: string; before: string; after: string }> = [];
            if (requested.businessName && requested.businessName !== current.businessName) {
              changedFields.push({
                label: 'Store Name',
                before: current.businessName,
                after: requested.businessName,
              });
            }
            if (
              requested.publicDescription !== null &&
              requested.publicDescription !== current.publicDescription
            ) {
              changedFields.push({
                label: 'Description',
                before: current.publicDescription || '—',
                after: requested.publicDescription || '—',
              });
            }
            if (
              requested.openingHoursText !== null &&
              requested.openingHoursText !== current.openingHoursText
            ) {
              changedFields.push({
                label: 'Opening Hours',
                before: current.openingHoursText || '—',
                after: requested.openingHoursText || '—',
              });
            }
            if (
              requested.publicContactPhone !== null &&
              requested.publicContactPhone !== current.publicContactPhone
            ) {
              changedFields.push({
                label: 'Public Phone',
                before: current.publicContactPhone || '—',
                after: requested.publicContactPhone || '—',
              });
            }

            const hasImageChanges = Boolean(requested.logoUrl || requested.coverImageUrl);

            return (
              <div
                key={pr.id}
                className="space-y-3 rounded-2xl border border-[#E4DDD0] bg-white p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-stone-100 pb-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-base font-extrabold text-[#18221D]">
                        {current.businessName}
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          pr.status === 'PENDING'
                            ? 'bg-amber-100 text-amber-900'
                            : pr.status === 'APPROVED'
                              ? 'bg-emerald-100 text-[#0B5D3B]'
                              : 'bg-red-100 text-red-800'
                        }`}
                      >
                        {formatProfileRequestStatusLabel(pr.status)}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-stone-500">
                      <span>
                        Submitted by {pr.requesterName} ({pr.requesterEmail})
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" /> {formatIstDateTime(pr.createdAt)}
                      </span>
                    </div>
                  </div>

                  {pr.status === 'PENDING' && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setReviewErr('');
                          setReviewTarget({ item: pr, action: 'APPROVE' });
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B5D3B] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#08452B]"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Approve & Publish
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setReviewErr('');
                          setReviewTarget({ item: pr, action: 'REJECT' });
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-white px-3.5 py-2 text-xs font-bold text-red-700 hover:bg-red-50"
                      >
                        <XCircle className="h-3.5 w-3.5" /> Reject
                      </button>
                    </div>
                  )}
                </div>

                {/* Focused Changed Fields */}
                {changedFields.length > 0 && (
                  <div className="grid grid-cols-1 gap-2.5 text-xs md:grid-cols-2">
                    {changedFields.map((ch) => (
                      <div
                        key={ch.label}
                        className="rounded-xl border border-[#E4DDD0] bg-[#FAF7F2] p-3"
                      >
                        <div className="text-[11px] font-extrabold uppercase tracking-wide text-[#0B5D3B]">
                          {ch.label}
                        </div>
                        <div className="mt-1 text-stone-500 line-through">{ch.before}</div>
                        <div className="mt-0.5 font-semibold text-[#18221D]">{ch.after}</div>
                      </div>
                    ))}
                  </div>
                )}

                {hasImageChanges && (
                  <div className="flex flex-wrap gap-4 rounded-xl border border-[#E4DDD0] bg-[#FAF7F2] p-3 text-xs">
                    {requested.logoUrl && (
                      <div>
                        <div className="text-[10px] font-bold uppercase text-stone-500">
                          Requested Logo
                        </div>
                        <img
                          src={requested.logoUrl}
                          alt="Requested logo"
                          className="mt-1 h-12 w-12 rounded-xl border border-emerald-300 bg-white object-cover"
                        />
                      </div>
                    )}
                    {requested.coverImageUrl && (
                      <div>
                        <div className="text-[10px] font-bold uppercase text-stone-500">
                          Requested Cover Photo
                        </div>
                        <img
                          src={requested.coverImageUrl}
                          alt="Requested cover"
                          className="mt-1 h-12 w-24 rounded-xl border border-emerald-300 bg-white object-cover"
                        />
                      </div>
                    )}
                  </div>
                )}

                <CollapsibleSection
                  title="Full Storefront Snapshot (Including Unchanged Fields)"
                  defaultOpen={false}
                >
                  <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                    <div className="space-y-1">
                      <div className="font-bold text-stone-600">Current Live Profile</div>
                      <div><strong>Name:</strong> {current.businessName}</div>
                      <div><strong>Hours:</strong> {current.openingHoursText || '—'}</div>
                      <div><strong>Phone:</strong> {current.publicContactPhone || '—'}</div>
                    </div>
                    <div className="space-y-1">
                      <div className="font-bold text-[#0B5D3B]">Submitted Payload</div>
                      <div><strong>Name:</strong> {requested.businessName ?? '(unchanged)'}</div>
                      <div><strong>Hours:</strong> {requested.openingHoursText ?? '(unchanged)'}</div>
                      <div><strong>Phone:</strong> {requested.publicContactPhone ?? '(unchanged)'}</div>
                    </div>
                  </div>
                </CollapsibleSection>

                {pr.reviewNotes && (
                  <div className="rounded-xl bg-[#FAF7F2] px-3 py-2 text-xs text-stone-700">
                    <strong>Review note:</strong> {pr.reviewNotes}
                    {pr.reviewedAt ? ` · ${formatIstDateTime(pr.reviewedAt)}` : ''}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <ActionDialog
        open={Boolean(reviewTarget)}
        title={
          reviewTarget?.action === 'APPROVE'
            ? 'Approve & publish storefront update?'
            : 'Reject storefront update?'
        }
        message={
          reviewTarget?.action === 'APPROVE'
            ? `Requested public profile changes for ${reviewTarget.item.current?.businessName ?? 'this partner'} will become live immediately.`
            : `Your rejection note will be visible to ${reviewTarget?.item.current?.businessName ?? 'the partner'}.`
        }
        inputLabel="Review Note"
        inputPlaceholder="Enter verification or feedback note..."
        initialValue={
          reviewTarget?.action === 'APPROVE'
            ? 'Approved and published to public storefront.'
            : ''
        }
        minLength={reviewTarget?.action === 'REJECT' ? 3 : 0}
        maxLength={400}
        required={reviewTarget?.action === 'REJECT'}
        confirmLabel={reviewTarget?.action === 'APPROVE' ? 'Approve & Publish' : 'Reject Request'}
        tone={reviewTarget?.action === 'REJECT' ? 'danger' : 'primary'}
        busy={submitting}
        error={reviewErr || undefined}
        onConfirm={(val) => void submitReview(val)}
        onCancel={() => {
          setReviewErr('');
          setReviewTarget(null);
        }}
      />
    </div>
  );
}
