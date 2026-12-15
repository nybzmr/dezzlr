import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { DisputeKind, formatIstDateTime, SupportedLocale } from '@dezzlr/shared';
import { AsyncButton } from '@dezzlr/shared-ui';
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

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [submitting, onClose]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || description.trim().length < 3) return;
    setSubmitting(true);
    setError('');
    try {
      await apiFetch(`/orders/${order.id}/dispute`, {
        method: 'POST',
        body: JSON.stringify({ kind, description: description.trim() }),
      });
      await onSubmitted();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t(locale, 'disputeSubmitFailed'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
    >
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
            disabled={submitting}
            onClick={onClose}
            aria-label={t(locale, 'cancel')}
            className="rounded-full bg-stone-100 p-1.5 text-stone-600 hover:bg-stone-200 disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {order.disputeDeadlineAt && (
          <p className="mt-2.5 text-[11px] text-stone-600">
            {t(locale, 'disputeDeadlineNotice')}{' '}
            <strong>
              {formatIstDateTime(order.disputeDeadlineAt)}
            </strong>
          </p>
        )}

        {error && (
          <div
            role="alert"
            className="mt-2.5 rounded-lg border border-red-200 bg-red-50 p-2 text-xs font-semibold text-red-700"
          >
            {error}
          </div>
        )}

        <form noValidate onSubmit={handleSubmit} className="mt-3 space-y-3 text-xs">
          <div>
            <label className="block font-semibold text-stone-700">
              {t(locale, 'disputeIssueType')}
            </label>
            <select
              value={kind}
              disabled={submitting}
              onChange={(e) => setKind(e.target.value as DisputeKind)}
              className="mt-1 w-full rounded-xl border border-stone-300 bg-white p-2 text-base text-[#18221D] sm:text-xs"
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
              disabled={submitting}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t(locale, 'disputeDescriptionPlaceholder')}
              className="mt-1 w-full rounded-xl border border-stone-300 p-2 text-base text-[#18221D] sm:text-xs"
            />
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="flex-1 rounded-xl border border-stone-300 py-2 font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-50"
            >
              {t(locale, 'cancel')}
            </button>
            <AsyncButton
              type="submit"
              busy={submitting}
              busyLabel={t(locale, 'submitting')}
              disabled={description.trim().length < 3}
              className="flex-1 justify-center rounded-xl bg-[#0B5D3B] py-2 font-bold text-white hover:bg-[#094C30] disabled:opacity-50"
            >
              {t(locale, 'submitDispute')}
            </AsyncButton>
          </div>
        </form>
      </div>
    </div>
  );
}
