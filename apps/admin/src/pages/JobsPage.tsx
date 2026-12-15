import { useState } from 'react';
import { AlertOctagon, CheckCircle2, RefreshCw, RotateCcw } from 'lucide-react';
import {
  formatIstDateTime,
  formatJobStatusLabel,
  formatJobTypeLabel,
} from '@dezzlr/shared';
import { ApiError, apiFetch } from '../lib/api';

export interface AdminJobItem {
  id: string;
  jobType: string;
  dedupeKey: string | null;
  status: string;
  attempts: number;
  maxAttempts: number;
  runAt: string;
  lastError: string | null;
  completedAt: string | null;
  createdAt: string;
}

type JobFilter = 'ALL' | 'DEAD_LETTER' | 'FAILED' | 'PENDING' | 'COMPLETED';

function jobStatusClass(status: string): string {
  if (status === 'DEAD_LETTER') return 'bg-red-100 text-red-900';
  if (status === 'FAILED') return 'bg-amber-100 text-amber-900';
  if (status === 'COMPLETED') return 'bg-emerald-100 text-emerald-900';
  return 'bg-stone-100 text-stone-800';
}

export function JobsPage({
  jobs,
  onReload,
  onMessage,
  onError,
}: {
  jobs: AdminJobItem[];
  onReload: () => Promise<void>;
  onMessage: (msg: string) => void;
  onError: (err: string) => void;
}) {
  const [filter, setFilter] = useState<JobFilter>('ALL');
  const [retryingId, setRetryingId] = useState<string | null>(null);

  const deadLetterJobs = jobs.filter((j) => j.status === 'DEAD_LETTER');
  const filteredJobs =
    filter === 'ALL' ? jobs : jobs.filter((j) => j.status === filter);

  const handleRetry = async (jobId: string) => {
    setRetryingId(jobId);
    onError('');
    onMessage('');
    try {
      await apiFetch(`/admin/jobs/${jobId}/retry`, { method: 'POST' });
      onMessage(`Job ${jobId.slice(0, 8)} requeued for retry.`);
      await onReload();
    } catch (e) {
      onError(e instanceof ApiError ? e.message : 'Failed to retry job');
    } finally {
      setRetryingId(null);
    }
  };

  return (
    <div className="space-y-5 text-xs">
      {/* Prominent Dead-Letter Section */}
      {deadLetterJobs.length > 0 ? (
        <div className="rounded-2xl border-2 border-red-400 bg-red-50/80 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <AlertOctagon className="h-5 w-5 text-red-700" />
              <div>
                <h2 className="text-base font-extrabold text-red-950">
                  Jobs needing manual retry ({deadLetterJobs.length})
                </h2>
                <p className="text-[11px] text-red-800">
                  These background jobs exhausted retries and require manual inspection and retry.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void onReload()}
              className="inline-flex items-center gap-1 rounded-xl border border-red-300 bg-white px-3 py-1.5 font-semibold text-red-900"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Refresh
            </button>
          </div>

          <div className="mt-4 space-y-2.5">
            {deadLetterJobs.map((j) => (
              <div
                key={j.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-white p-3.5"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-red-100 px-2 py-0.5 text-[10px] font-extrabold text-red-900">
                      {formatJobStatusLabel('DEAD_LETTER')}
                    </span>
                    <span className="font-bold text-stone-900">
                      {formatJobTypeLabel(j.jobType)}
                    </span>
                    <span className="font-mono text-[11px] text-stone-500">
                      {j.dedupeKey ?? j.id.slice(0, 8)}
                    </span>
                    <span className="text-[11px] text-stone-500">
                      Attempts: {j.attempts}/{j.maxAttempts}
                    </span>
                  </div>
                  <div className="break-all rounded bg-red-50 px-2 py-1 font-mono text-[11px] text-red-800">
                    {j.lastError ?? 'No error message recorded'}
                  </div>
                  <div className="text-[11px] text-stone-500">
                    Scheduled run: {formatIstDateTime(j.runAt)}
                  </div>
                </div>

                <button
                  type="button"
                  disabled={retryingId === j.id}
                  onClick={() => void handleRetry(j.id)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-red-700 px-4 py-2 font-bold text-white hover:bg-red-800 disabled:opacity-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  {retryingId === j.id ? 'Retrying...' : 'Retry Job'}
                </button>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-950">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-700" />
            <span className="font-bold">0 jobs needing manual retry.</span>
          </div>
          <button
            type="button"
            onClick={() => void onReload()}
            className="inline-flex items-center gap-1 rounded-xl border border-emerald-300 bg-white px-3 py-1 font-semibold text-emerald-900"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
        </div>
      )}

      {/* Full Queue Table */}
      <div className="rounded-2xl border border-stone-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-extrabold text-stone-900">
            Background Job Queue ({filteredJobs.length})
          </h3>
          <div className="flex flex-wrap gap-1.5">
            {(
              ['ALL', 'DEAD_LETTER', 'FAILED', 'PENDING', 'COMPLETED'] as JobFilter[]
            ).map((statusKey) => (
              <button
                key={statusKey}
                type="button"
                onClick={() => setFilter(statusKey)}
                className={`rounded-xl px-3 py-1 font-bold ${
                  filter === statusKey
                    ? 'bg-stone-900 text-white'
                    : 'border border-stone-200 text-stone-600 hover:bg-stone-50'
                }`}
              >
                {statusKey === 'ALL' ? 'All' : formatJobStatusLabel(statusKey)}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-stone-200 text-stone-500">
              <tr>
                <th className="py-2 pr-3">Type</th>
                <th className="py-2 pr-3">Dedupe Key</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 pr-3">Attempts</th>
                <th className="py-2 pr-3">Run At</th>
                <th className="py-2 pr-3">Last Error</th>
                <th className="py-2">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {filteredJobs.map((j) => (
                <tr
                  key={j.id}
                  className={j.status === 'DEAD_LETTER' ? 'bg-red-50/50' : ''}
                >
                  <td className="py-2 pr-3 font-semibold">
                    {formatJobTypeLabel(j.jobType)}
                  </td>
                  <td className="py-2 pr-3 font-mono text-[11px]">
                    {j.dedupeKey ?? '—'}
                  </td>
                  <td className="py-2 pr-3">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${jobStatusClass(j.status)}`}
                    >
                      {formatJobStatusLabel(j.status)}
                    </span>
                  </td>
                  <td className="py-2 pr-3">
                    {j.attempts}/{j.maxAttempts}
                  </td>
                  <td className="whitespace-nowrap py-2 pr-3">
                    {formatIstDateTime(j.runAt)}
                  </td>
                  <td className="max-w-xs break-all py-2 pr-3 font-mono text-[11px] text-stone-600">
                    {j.lastError ?? '—'}
                  </td>
                  <td className="py-2">
                    {(j.status === 'DEAD_LETTER' || j.status === 'FAILED') && (
                      <button
                        type="button"
                        disabled={retryingId === j.id}
                        onClick={() => void handleRetry(j.id)}
                        className="rounded-lg bg-amber-100 px-2.5 py-1 font-bold text-amber-900 hover:bg-amber-200 disabled:opacity-50"
                      >
                        {retryingId === j.id ? 'Retrying...' : 'Retry'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
