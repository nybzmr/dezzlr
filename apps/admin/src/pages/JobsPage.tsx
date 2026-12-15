import { useState } from 'react';
import { AlertOctagon, CheckCircle2, RefreshCw, RotateCcw } from 'lucide-react';
import {
  formatIstDateTime,
  formatJobStatusLabel,
  formatJobTypeLabel,
} from '@dezzlr/shared';
import { AsyncButton } from '@dezzlr/shared-ui';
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
  if (status === 'COMPLETED') return 'bg-emerald-100 text-[#0B5D3B]';
  return 'bg-stone-100 text-stone-800';
}

export function JobsPage({
  jobs,
  loading = false,
  onReload,
  onMessage,
  onError,
}: {
  jobs: AdminJobItem[];
  loading?: boolean;
  onReload: () => Promise<void>;
  onMessage: (msg: string) => void;
  onError: (err: string) => void;
}) {
  const [filter, setFilter] = useState<JobFilter>('ALL');
  const [retryingIds, setRetryingIds] = useState<Set<string>>(() => new Set());
  const [expandedErrIds, setExpandedErrIds] = useState<Set<string>>(() => new Set());

  const deadLetterCount = jobs.filter((j) => j.status === 'DEAD_LETTER').length;
  const filteredJobs =
    filter === 'ALL' ? jobs : jobs.filter((j) => j.status === filter);

  const handleRetry = async (jobId: string) => {
    if (retryingIds.has(jobId)) return;
    setRetryingIds((prev) => new Set(prev).add(jobId));
    onError('');
    onMessage('');
    try {
      await apiFetch(`/admin/jobs/${jobId}/retry`, { method: 'POST' });
      onMessage(`Job ${jobId.slice(0, 8)} requeued for retry.`);
      await onReload();
    } catch (e) {
      onError(e instanceof ApiError ? e.message : 'Failed to retry job');
    } finally {
      setRetryingIds((prev) => {
        const next = new Set(prev);
        next.delete(jobId);
        return next;
      });
    }
  };

  const toggleExpandErr = (id: string) => {
    setExpandedErrIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="space-y-5 text-xs">
      {/* Compact Dead-Letter Banner (no duplicated table) */}
      {deadLetterCount > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-300 bg-red-50 px-4 py-3 text-red-950">
          <div className="flex items-center gap-2.5">
            <AlertOctagon className="h-5 w-5 shrink-0 text-red-700" />
            <div>
              <div className="text-sm font-extrabold">
                {deadLetterCount} dead-letter job{deadLetterCount === 1 ? ' requires' : 's require'} manual retry
              </div>
              <p className="text-[11px] text-red-800">
                Filter below to inspect failure errors and requeue individual jobs.
              </p>
            </div>
          </div>
          {filter !== 'DEAD_LETTER' && (
            <button
              type="button"
              onClick={() => setFilter('DEAD_LETTER')}
              className="rounded-xl bg-red-700 px-3.5 py-2 font-bold text-white hover:bg-red-800"
            >
              Show Dead-Letter Only ({deadLetterCount})
            </button>
          )}
        </div>
      ) : (
        <div className="flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-emerald-950">
          <CheckCircle2 className="h-4 w-4 text-[#0B5D3B]" />
          <span className="font-bold">0 jobs needing manual retry. Queue is healthy.</span>
        </div>
      )}

      {/* Unified Queue Table & Mobile Cards */}
      <div className="rounded-2xl border border-[#E4DDD0] bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-base font-extrabold text-[#18221D]">
              Background Job Queue ({filteredJobs.length})
            </h1>
            <button
              type="button"
              disabled={loading}
              onClick={() => void onReload()}
              className="inline-flex items-center gap-1 rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-1.5 font-bold text-[#18221D] hover:bg-stone-100 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              {loading ? 'Refreshing...' : 'Refresh'}
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(
              ['ALL', 'DEAD_LETTER', 'FAILED', 'PENDING', 'COMPLETED'] as JobFilter[]
            ).map((statusKey) => (
              <button
                key={statusKey}
                type="button"
                onClick={() => setFilter(statusKey)}
                className={`rounded-xl px-3 py-1 font-bold transition ${
                  filter === statusKey
                    ? 'bg-[#0B5D3B] text-white'
                    : 'border border-[#D8D0C2] text-stone-600 hover:bg-stone-50'
                }`}
              >
                {statusKey === 'ALL' ? 'All' : formatJobStatusLabel(statusKey)}
              </button>
            ))}
          </div>
        </div>

        {loading && jobs.length === 0 ? (
          <div className="mt-4 h-40 animate-pulse rounded-xl bg-[#FAF7F2]" />
        ) : filteredJobs.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-[#D8D0C2] bg-[#FAF7F2] p-8 text-center text-stone-600">
            No background jobs match the selected filter.
          </div>
        ) : (
          <>
            {/* Mobile Cards */}
            <div className="mt-4 space-y-2.5 md:hidden">
              {filteredJobs.map((j) => {
                const retrying = retryingIds.has(j.id);
                const expanded = expandedErrIds.has(j.id);
                return (
                  <div
                    key={j.id}
                    className={`space-y-2 rounded-xl border p-3 ${
                      j.status === 'DEAD_LETTER'
                        ? 'border-red-300 bg-red-50/40'
                        : 'border-[#E4DDD0] bg-[#FAF7F2]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-bold text-[#18221D]">
                          {formatJobTypeLabel(j.jobType)}
                        </div>
                        <div className="font-mono text-[10px] text-stone-500">
                          {j.dedupeKey ?? j.id.slice(0, 8)}
                        </div>
                      </div>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${jobStatusClass(
                          j.status,
                        )}`}
                      >
                        {formatJobStatusLabel(j.status)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-stone-600">
                      <span>Attempts: {j.attempts}/{j.maxAttempts}</span>
                      <span>{formatIstDateTime(j.runAt)}</span>
                    </div>

                    {j.lastError && (
                      <div>
                        <div
                          className={`rounded bg-white px-2 py-1 font-mono text-[11px] text-red-800 ${
                            expanded ? 'break-all' : 'truncate'
                          }`}
                        >
                          {j.lastError}
                        </div>
                        {j.lastError.length > 70 && (
                          <button
                            type="button"
                            onClick={() => toggleExpandErr(j.id)}
                            className="mt-1 text-[10px] font-bold text-[#0B5D3B]"
                          >
                            {expanded ? 'Collapse error' : 'Show full error'}
                          </button>
                        )}
                      </div>
                    )}

                    {(j.status === 'DEAD_LETTER' || j.status === 'FAILED') && (
                      <AsyncButton
                        type="button"
                        busy={retrying}
                        busyLabel="Retrying..."
                        icon={<RotateCcw className="h-3 w-3" />}
                        onClick={() => void handleRetry(j.id)}
                        className="w-full rounded-lg bg-[#0B5D3B] px-3 py-1.5 font-bold text-white hover:bg-[#08452B]"
                      >
                        Retry Job
                      </AsyncButton>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Desktop Table */}
            <div className="mt-3 hidden overflow-x-auto md:block">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E4DDD0] text-stone-500">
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
                  {filteredJobs.map((j) => {
                    const retrying = retryingIds.has(j.id);
                    const expanded = expandedErrIds.has(j.id);
                    return (
                      <tr
                        key={j.id}
                        className={j.status === 'DEAD_LETTER' ? 'bg-red-50/40' : ''}
                      >
                        <td className="py-2 pr-3 font-semibold text-[#18221D]">
                          {formatJobTypeLabel(j.jobType)}
                        </td>
                        <td className="py-2 pr-3 font-mono text-[11px] text-stone-600">
                          {j.dedupeKey ?? '—'}
                        </td>
                        <td className="py-2 pr-3">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${jobStatusClass(
                              j.status,
                            )}`}
                          >
                            {formatJobStatusLabel(j.status)}
                          </span>
                        </td>
                        <td className="py-2 pr-3">
                          {j.attempts}/{j.maxAttempts}
                        </td>
                        <td className="whitespace-nowrap py-2 pr-3 text-stone-600">
                          {formatIstDateTime(j.runAt)}
                        </td>
                        <td className="max-w-xs py-2 pr-3 font-mono text-[11px] text-stone-600">
                          {j.lastError ? (
                            <div>
                              <div className={expanded ? 'break-all' : 'line-clamp-2'}>
                                {j.lastError}
                              </div>
                              {j.lastError.length > 90 && (
                                <button
                                  type="button"
                                  onClick={() => toggleExpandErr(j.id)}
                                  className="text-[10px] font-bold text-[#0B5D3B] hover:underline"
                                >
                                  {expanded ? 'Less' : 'More'}
                                </button>
                              )}
                            </div>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="py-2">
                          {(j.status === 'DEAD_LETTER' || j.status === 'FAILED') && (
                            <AsyncButton
                              type="button"
                              busy={retrying}
                              busyLabel="Retrying..."
                              icon={<RotateCcw className="h-3 w-3" />}
                              onClick={() => void handleRetry(j.id)}
                              className="rounded-lg border border-amber-300 bg-amber-100 px-2.5 py-1 font-bold text-amber-900 hover:bg-amber-200"
                            >
                              Retry
                            </AsyncButton>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
