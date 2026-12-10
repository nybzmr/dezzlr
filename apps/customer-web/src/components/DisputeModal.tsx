import { useState } from 'react';
import { X } from 'lucide-react';
import { DisputeKind, SupportedLocale } from '@dezzlr/shared';
import { ApiError, apiFetch, CustomerOrder } from '../lib/api';
import { t, translateDisputeKind } from '../lib/translations';

export function DisputeModal({
  order,
  locale,
  onClose,
  onSubmitted,
}: {
  order: CustomerOrder;
  locale: SupportedLocale;
  onClose: () => void;
  onSubmitted: () => Promise<void> | void;
}) {
  const allowedKinds: DisputeKind[] =
    order.disputeAllowedKinds && order.disputeAllowedKinds.length > 0
      ? order.disputeAllowedKinds
      : ['OTHER'];
  const [kind, setKind] = useState<DisputeKind>(allowedKinds[0]!);
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      await apiFetch(`/orders/${order.id}/dispute`, {
        method: 'POST',
        body: JSON.stringify({ kind, description }),
      });
      await onSubmitted();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t(locale, 'disputeSubmitFailed'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl">
        <div className="flex items-center justify-between border-b border-stone-200 pb-2.5">
          <div>
            <h3 className="text-base font-extrabold text-stone-900">
              {t(locale, 'disputeModalTitle')}
            </h3>
            <div className="text-xs text-stone-500">
              {order.orderNumber} · {order.businessName}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full bg-stone-100 p-1.5 text-stone-600"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {order.disputeDeadlineAt && (
          <p className="mt-2.5 text-[11px] text-stone-600">
            {t(locale, 'disputeDeadlineNotice')}{' '}
            <strong>
              {new Date(order.disputeDeadlineAt).toLocaleString([], {
                dateStyle: 'medium',
                timeStyle: 'short',
              })}
            </strong>
          </p>
        )}

        {error && (
          <div className="mt-2.5 rounded-lg border border-red-200 bg-red-50 p-2 text-xs text-red-700">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-3 space-y-3 text-xs">
          <div>
            <label className="block font-semibold text-stone-700">
              {t(locale, 'disputeIssueType')}
            </label>
            <select
              value={kind}
              onChange={(e) => setKind(e.target.value as DisputeKind)}
              className="mt-1 w-full rounded-xl border border-stone-300 bg-white p-2 text-xs"
            >
              {allowedKinds.map((k) => (
                <option key={k} value={k}>
                  {translateDisputeKind(locale, k)}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block font-semibold text-stone-700">
              {t(locale, 'disputeDescriptionLabel')}
            </label>
            <textarea
              required
              minLength={3}
              maxLength={600}
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t(locale, 'disputeDescriptionPlaceholder')}
              className="mt-1 w-full rounded-xl border border-stone-300 p-2 text-xs"
            />
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 rounded-xl border border-stone-300 py-2 font-semibold text-stone-700"
            >
              {t(locale, 'cancel')}
            </button>
            <button
              type="submit"
              disabled={submitting || description.trim().length < 3}
              className="flex-1 rounded-xl bg-emerald-800 py-2 font-bold text-white disabled:opacity-50"
            >
              {submitting ? t(locale, 'submitting') : t(locale, 'submitDispute')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
