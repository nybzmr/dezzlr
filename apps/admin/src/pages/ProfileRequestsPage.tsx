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
import { ActionDialog } from '@dezzlr/shared-ui';
import { ApiError, apiFetch } from '../lib/api';

export interface AdminProfileRequestItem {
  id: string;
  merchantId: string;
  businessName: string | null;
  publicDescription: string | null;
  logoUrl: string | null;
  coverImageUrl: string | null;
  openingHoursText: string | null;
  publicContactPhone: string | null;
  status: string;
  reviewNotes: string | null;
  reviewedAt: string | null;
  createdAt: string;
  requestedByEmail: string;
  requestedByName: string;
  currentProfile: {
    businessName: string;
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
  const [loading, setLoading] = useState(true);
  const [reviewTarget, setReviewTarget] = useState<{
    item: AdminProfileRequestItem;
    action: 'APPROVE' | 'REJECT';
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadRequests = useCallback(async () => {
    setLoading(true);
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
    if (!reviewTarget) return;
    setSubmitting(true);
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
      onMessage(
        reviewTarget.action === 'APPROVE'
          ? `Approved storefront profile changes for ${reviewTarget.item.currentProfile.businessName}.`
          : `Rejected storefront profile changes for ${reviewTarget.item.currentProfile.businessName}.`,
      );
      setReviewTarget(null);
      await loadRequests();
    } catch (e) {
      onError(e instanceof ApiError ? e.message : 'Unable to review request.');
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
            Review requested changes to public store names, logos, cover photos, and hours. Approved public storefronts remain live until a change is accepted.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-1 rounded-xl border border-[#D8D0C2] bg-white p-1 text-xs font-bold">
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
            onClick={() => void loadRequests()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#D8D0C2] bg-white px-3 py-2 text-xs font-bold text-[#18221D] hover:bg-stone-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {loading ? (
        <div className="space-y-3">
          {[1, 2].map((i) => (
            <div key={i} className="h-44 animate-pulse rounded-2xl border border-[#E4DDD0] bg-white" />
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
          {requests.map((pr) => (
            <div
              key={pr.id}
              className="space-y-4 rounded-2xl border border-[#E4DDD0] bg-white p-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-stone-100 pb-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-base font-extrabold text-[#18221D]">
                      {pr.currentProfile.businessName}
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
                  <div className="mt-0.5 flex items-center gap-2 text-xs text-stone-500">
                    <span>
                      Submitted by {pr.requestedByName} ({pr.requestedByEmail})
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
                      onClick={() => setReviewTarget({ item: pr, action: 'APPROVE' })}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B5D3B] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#08452B]"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Approve & Publish
                    </button>
                    <button
                      type="button"
                      onClick={() => setReviewTarget({ item: pr, action: 'REJECT' })}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-white px-3.5 py-2 text-xs font-bold text-red-700 hover:bg-red-50"
                    >
                      <XCircle className="h-3.5 w-3.5" /> Reject
                    </button>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 gap-4 text-xs md:grid-cols-2">
                <div className="space-y-2 rounded-xl border border-[#E4DDD0] bg-[#FAF7F2] p-3.5">
                  <div className="text-[11px] font-extrabold uppercase tracking-wide text-stone-500">
                    Current Live Profile
                  </div>
                  <div>
                    <strong>Name:</strong> {pr.currentProfile.businessName}
                  </div>
                  <div>
                    <strong>Description:</strong>{' '}
                    {pr.currentProfile.publicDescription || '—'}
                  </div>
                  <div>
                    <strong>Opening Hours:</strong>{' '}
                    {pr.currentProfile.openingHoursText || '—'}
                  </div>
                  <div>
                    <strong>Public Phone:</strong>{' '}
                    {pr.currentProfile.publicContactPhone || '—'}
                  </div>
                  <div className="flex gap-3 pt-1">
                    {pr.currentProfile.logoUrl && (
                      <img
                        src={pr.currentProfile.logoUrl}
                        alt="Current logo"
                        className="h-12 w-12 rounded-xl border border-stone-200 bg-white object-cover"
                      />
                    )}
                    {pr.currentProfile.coverImageUrl && (
                      <img
                        src={pr.currentProfile.coverImageUrl}
                        alt="Current cover"
                        className="h-12 w-24 rounded-xl border border-stone-200 bg-white object-cover"
                      />
                    )}
                  </div>
                </div>

                <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/40 p-3.5">
                  <div className="text-[11px] font-extrabold uppercase tracking-wide text-[#0B5D3B]">
                    Requested Updates
                  </div>
                  <div>
                    <strong>Name:</strong> {pr.businessName ?? '(unchanged)'}
                  </div>
                  <div>
                    <strong>Description:</strong>{' '}
                    {pr.publicDescription ?? '(unchanged)'}
                  </div>
                  <div>
                    <strong>Opening Hours:</strong>{' '}
                    {pr.openingHoursText ?? '(unchanged)'}
                  </div>
                  <div>
                    <strong>Public Phone:</strong>{' '}
                    {pr.publicContactPhone ?? '(unchanged)'}
                  </div>
                  <div className="flex gap-3 pt-1">
                    {pr.logoUrl && (
                      <img
                        src={pr.logoUrl}
                        alt="Requested logo"
                        className="h-12 w-12 rounded-xl border border-emerald-300 bg-white object-cover"
                      />
                    )}
                    {pr.coverImageUrl && (
                      <img
                        src={pr.coverImageUrl}
                        alt="Requested cover"
                        className="h-12 w-24 rounded-xl border border-emerald-300 bg-white object-cover"
                      />
                    )}
                  </div>
                </div>
              </div>

              {pr.reviewNotes && (
                <div className="rounded-xl bg-[#FAF7F2] px-3 py-2 text-xs text-stone-700">
                  <strong>Review note:</strong> {pr.reviewNotes}
                  {pr.reviewedAt ? ` · ${formatIstDateTime(pr.reviewedAt)}` : ''}
                </div>
              )}
            </div>
          ))}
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
            ? `Requested public profile changes for ${reviewTarget.item.currentProfile.businessName} will become live immediately.`
            : `Your rejection note will be visible to ${reviewTarget?.item.currentProfile.businessName ?? 'the partner'}.`
        }
        inputLabel="Review Note"
        inputPlaceholder="Enter verification or feedback note..."
        initialValue={
          reviewTarget?.action === 'APPROVE'
            ? 'Approved and published to public storefront.'
            : ''
        }
        minLength={3}
        maxLength={400}
        required={reviewTarget?.action === 'REJECT'}
        confirmLabel={reviewTarget?.action === 'APPROVE' ? 'Approve & Publish' : 'Reject Request'}
        tone={reviewTarget?.action === 'REJECT' ? 'danger' : 'primary'}
        busy={submitting}
        onConfirm={(val) => void submitReview(val)}
        onCancel={() => setReviewTarget(null)}
      />
    </div>
  );
}
