import { useState } from 'react';
import { BellRing, CheckCircle2, KeyRound, XCircle } from 'lucide-react';
import { AsyncButton, useToast } from '@dezzlr/shared-ui';
import { MerchantAccountSecurityCard } from '../components/MerchantAccountSecurityCard';
import { triggerOrderAlert } from '../lib/alerts';
import { useMerchantI18n } from '../lib/i18n';

export function AccountSecurityPage({
  onVerified,
}: {
  onVerified: () => Promise<void>;
}) {
  const { t } = useMerchantI18n();
  const toast = useToast();
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [testingAlert, setTestingAlert] = useState(false);
  const [notifPerm, setNotifPerm] = useState<string>(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported',
  );

  const handleTestAlert = async () => {
    if (testingAlert) return;
    setTestingAlert(true);
    setErr('');
    try {
      if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
        const perm = await Notification.requestPermission().catch(() => 'denied');
        setNotifPerm(perm);
      }
      await triggerOrderAlert({
        title: 'Dezzlr Order Alert Test',
        body: 'Live order audio chime and browser alert check passed.',
      });
      setMsg(t('testAlertFiredMsg'));
      toast.success(t('testAlertFiredMsg'));
    } catch {
      setErr('Unable to play test alert in this browser.');
      toast.error('Unable to play test alert in this browser.');
    } finally {
      setTestingAlert(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2.5">
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0B5D3B] text-white">
          <KeyRound className="h-4 w-4" />
        </div>
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-[#18221D]">
            Account Security & Alerts
          </h1>
          <p className="text-xs text-stone-600">
            Manage your login email, mobile number, password verification, and incoming order alerts.
          </p>
        </div>
      </div>

      {msg && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-950">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-[#0B5D3B]" />
          <span>{msg}</span>
        </div>
      )}
      {err && (
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-800">
          <XCircle className="h-4 w-4 shrink-0" />
          <span>{err}</span>
        </div>
      )}

      {/* Live Order Sound & Browser Alerts */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E4DDD0] bg-white p-5">
        <div className="flex items-start gap-3 text-xs">
          <BellRing className="mt-0.5 h-5 w-5 shrink-0 text-[#0B5D3B]" />
          <div>
            <div className="text-sm font-extrabold text-[#18221D]">
              {t('alertsSectionTitle')}
            </div>
            <p className="mt-0.5 text-stone-600">{t('alertsSectionBody')}</p>
            <div className="mt-1 text-[11px] font-semibold text-stone-500">
              Browser notification permission:{' '}
              <strong>
                {notifPerm === 'granted'
                  ? 'Allowed'
                  : notifPerm === 'denied'
                    ? 'Blocked in browser'
                    : notifPerm === 'default'
                      ? 'Not yet enabled'
                      : 'Unavailable'}
              </strong>
            </div>
          </div>
        </div>
        <AsyncButton
          type="button"
          busy={testingAlert}
          busyLabel="Playing Alert..."
          icon={<BellRing className="h-3.5 w-3.5" />}
          onClick={() => void handleTestAlert()}
          className="rounded-xl bg-[#0B5D3B] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#08452B]"
        >
          {t('testAlertBtn')}
        </AsyncButton>
      </div>

      <MerchantAccountSecurityCard
        onNotice={(m) => {
          setErr('');
          setMsg(m);
        }}
        onError={(e2) => {
          setMsg('');
          setErr(e2);
        }}
        onVerified={() => {
          void onVerified();
        }}
      />
    </div>
  );
}
