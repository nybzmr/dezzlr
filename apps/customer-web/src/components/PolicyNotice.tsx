import { useState } from 'react';
import { Info, X } from 'lucide-react';
import { SupportedLocale } from '@dezzlr/shared';
import { PublicConfigResponse } from '../lib/api';
import { t } from '../lib/translations';

export function PolicyNotice({
  locale,
  publicConfig,
  fallbackPolicyText,
}: {
  locale: SupportedLocale;
  publicConfig: PublicConfigResponse | null;
  fallbackPolicyText?: string | null;
}) {
  const [modalOpen, setModalOpen] = useState(false);

  const cancellationText =
    publicConfig?.policies?.cancellationPolicyText ??
    fallbackPolicyText ??
    'Cancel before the pickup cutoff for a full refund. Late cancellations follow the store decision flow.';
  const noShowText =
    publicConfig?.policies?.noShowPolicyText ??
    'If you miss pickup, the store decides whether to refund the food price. The platform fee is never refunded for missed pickups.';

  return (
    <>
      <div className="rounded-xl border border-stone-200 bg-stone-50 p-2.5 text-[11px] text-stone-700">
        <p>{t(locale, 'policyLine1')}</p>
        <p className="mt-0.5">{t(locale, 'policyLine2')}</p>
        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className="mt-1 inline-flex items-center gap-1 font-semibold text-emerald-800 underline"
        >
          <Info className="h-3 w-3" />
          {t(locale, 'viewFullPolicy')}
        </button>
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[85vh] w-full max-w-sm overflow-y-auto rounded-2xl bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between border-b border-stone-200 pb-2.5">
              <h3 className="text-base font-extrabold text-stone-900">
                {t(locale, 'fullPolicyTitle')}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-full bg-stone-100 p-1.5 text-stone-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-3 space-y-3 text-xs text-stone-700">
              <div>
                <div className="font-bold text-stone-900">
                  {t(locale, 'cancellationPolicyHeading')}
                </div>
                <p className="mt-1 leading-relaxed">{cancellationText}</p>
              </div>
              <div>
                <div className="font-bold text-stone-900">
                  {t(locale, 'noShowPolicyHeading')}
                </div>
                <p className="mt-1 leading-relaxed">{noShowText}</p>
              </div>
              {publicConfig?.grievanceOfficer && (
                <div className="rounded-xl bg-stone-50 p-2.5">
                  <div className="font-bold text-stone-900">
                    {t(locale, 'grievanceHeading')}
                  </div>
                  <p className="mt-0.5">
                    {publicConfig.grievanceOfficer.name} ·{' '}
                    {publicConfig.grievanceOfficer.email} ·{' '}
                    {publicConfig.grievanceOfficer.phone}
                  </p>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="mt-4 w-full rounded-xl bg-emerald-800 py-2 text-xs font-bold text-white"
            >
              {t(locale, 'close')}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
