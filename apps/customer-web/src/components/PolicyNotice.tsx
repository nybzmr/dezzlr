import { FileText } from 'lucide-react';
import { Link } from 'react-router-dom';
import { SupportedLocale } from '@dezzlr/shared';
import { PublicConfigResponse } from '../lib/api';
import { t } from '../lib/translations';

export function PolicyNotice({
  locale,
}: {
  locale: SupportedLocale;
  publicConfig?: PublicConfigResponse | null;
  fallbackPolicyText?: string | null;
}) {
  return (
    <div className="rounded-xl border border-[#E4DDD0] bg-[#FAF7F2] p-3 text-xs text-stone-700">
      <p>{t(locale, 'policyLine1')}</p>
      <p className="mt-1">{t(locale, 'policyLine2')}</p>
      <div className="mt-2 flex flex-wrap gap-3">
        <Link
          to="/legal/refunds"
          className="inline-flex items-center gap-1 font-bold text-[#0B5D3B] hover:underline"
        >
          <FileText className="h-3.5 w-3.5" />
          {t(locale, 'viewFullPolicy')}
        </Link>
        <Link
          to="/legal/terms"
          className="font-semibold text-stone-600 hover:text-[#0B5D3B] hover:underline"
        >
          {locale === 'hi' ? 'नियम व शर्तें' : 'Terms & Conditions'}
        </Link>
      </div>
    </div>
  );
}
