import { useEffect, useState } from 'react';
import { AlertTriangle, MessageSquare } from 'lucide-react';
import { apiFetch } from './lib/api';

interface Usage {
  requests: number;
  limit: number;
  severity: 'normal' | 'warning' | 'critical';
  resetsAt: string;
}

const resetDate = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric',
});

export function SmsUsage() {
  const [usage, setUsage] = useState<Usage>();
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    let active = true;
    let pending = false;
    async function refresh() {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const result = await apiFetch<Usage>('/admin/sms-usage');
        if (active) {
          setUsage(result);
          setUnavailable(false);
        }
      } catch {
        if (active) setUnavailable(true);
      } finally {
        pending = false;
      }
    }
    void refresh();
    const interval = window.setInterval(refresh, 60_000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);

  if (!usage && !unavailable) return null;
  const critical = usage?.severity === 'critical';
  const warning = usage?.severity === 'warning';
  const Icon = critical || warning || unavailable ? AlertTriangle : MessageSquare;
  const color = critical ? 'border-red-400 bg-red-50 text-red-950'
    : warning || unavailable ? 'border-amber-400 bg-amber-50 text-amber-950'
    : 'border-stone-200 bg-white text-stone-700';

  return (
    <section role={critical || warning ? 'alert' : 'status'}
      className={`flex items-start gap-3 rounded-2xl border px-4 py-3 text-sm ${color}`}>
      <Icon aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="space-y-1">
        {unavailable && <p className="font-bold">SMS usage unavailable. Retrying automatically.</p>}
        {usage && <>
          <p>
            <strong>{critical ? 'Critical · ' : warning ? 'Warning · ' : ''}
              {unavailable ? 'Last known paid SMS usage' : 'Paid SMS requests today'} · {usage.requests} of {usage.limit}
            </strong>
            {' · '}Resets at 00:00 IST on {resetDate.format(new Date(usage.resetsAt))}
          </p>
          {critical && <p>SMS verification and password codes are paused until the daily limit resets.</p>}
          {warning && <p>{usage.limit - usage.requests} requests left before SMS verification and password codes pause.</p>}
        </>}
      </div>
    </section>
  );
}
