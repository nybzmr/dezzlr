import { useDialogFocus } from './useDialogFocus';
import { useEffect, useId } from 'react';

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  error?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'primary' | 'danger';
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * Shared accessible confirmation dialog styled in Dezzlr's green and cream palette.
 */
export function ConfirmDialog({
  open,
  title,
  message,
  error,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'primary',
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const titleId = useId();
  const dialog = useDialogFocus<HTMLDivElement>(open);
  const messageId = useId();

  useEffect(() => {
    if (!open) return undefined;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, busy, onCancel]);

  if (!open) return null;

  const confirmClasses =
    tone === 'danger'
      ? 'bg-red-700 hover:bg-red-800 text-white focus-visible:ring-red-700'
      : 'bg-[#0B5D3B] hover:bg-[#084A2E] text-white focus-visible:ring-[#0B5D3B]';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#18231D]/50 p-4 backdrop-blur-[1px]"
      role="presentation"
      onClick={() => {
        if (!busy) onCancel();
      }}
    >
      <div
        ref={dialog}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={messageId}
        className="max-h-[90dvh] w-full overflow-y-auto max-w-sm rounded-2xl border border-[#E6DFD1] bg-[#FCF9F3] p-5 shadow-xl"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id={titleId} className="text-base font-bold text-[#18231D]">
          {title}
        </h2>
        <p id={messageId} className="mt-2 text-sm leading-relaxed text-[#4F5D55]">
          {message}
        </p>
        {error && (
          <div
            role="alert"
            className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800"
          >
            {error}
          </div>
        )}
        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="rounded-xl border border-[#E6DFD1] bg-[#F6F1E7] px-4 py-2 text-sm font-semibold text-[#18231D] transition hover:bg-[#EDE6D8] disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={busy}
            aria-busy={busy || undefined}
            onClick={onConfirm}
            className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold shadow-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:opacity-50 ${confirmClasses}`}
          >
            {busy && (
              <span
                className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent"
                aria-hidden="true"
              />
            )}
            <span>{busy ? 'Please wait...' : confirmLabel}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
