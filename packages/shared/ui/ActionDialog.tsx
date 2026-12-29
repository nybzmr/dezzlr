import { useDialogFocus } from './useDialogFocus';
import { useEffect, useId, useState } from 'react';

export interface ActionDialogProps {
  open: boolean;
  title: string;
  message?: React.ReactNode;
  error?: string;
  inputLabel: string;
  inputPlaceholder?: string;
  initialValue?: string;
  minLength?: number;
  maxLength?: number;
  required?: boolean;
  multiline?: boolean;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'primary' | 'danger';
  busy?: boolean;
  onConfirm: (value: string) => void;
  onCancel: () => void;
}

/**
 * Accessible reason/note entry modal styled in Dezzlr's green and cream palette.
 * Replaces native browser prompt() dialogs across merchant and admin portals.
 */
export function ActionDialog({
  open,
  title,
  message,
  error,
  inputLabel,
  inputPlaceholder,
  initialValue = '',
  minLength = 3,
  maxLength = 600,
  required = true,
  multiline = true,
  confirmLabel = 'Submit',
  cancelLabel = 'Cancel',
  tone = 'primary',
  busy = false,
  onConfirm,
  onCancel,
}: ActionDialogProps) {
  const titleId = useId();
  const dialog = useDialogFocus<HTMLFormElement>(open);
  const inputId = useId();
  const [value, setValue] = useState(initialValue);
  const [validationError, setValidationError] = useState('');

  useEffect(() => {
    if (open) {
      setValue(initialValue);
      setValidationError('');
    }
  }, [open, initialValue]);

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

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = value.trim();
    if (required && trimmed.length < minLength) {
      setValidationError(`Please enter at least ${minLength} characters.`);
      return;
    }
    setValidationError('');
    onConfirm(trimmed);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#18231D]/50 p-4 backdrop-blur-[1px]"
      role="presentation"
      onClick={() => {
        if (!busy) onCancel();
      }}
    >
      <form
        ref={dialog}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onSubmit={handleSubmit}
        className="max-h-[90dvh] w-full overflow-y-auto max-w-md rounded-2xl border border-[#E6DFD1] bg-[#FCF9F3] p-5 shadow-xl"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id={titleId} className="text-base font-extrabold text-[#18231D]">
          {title}
        </h2>
        {message && (
          <p className="mt-1.5 text-xs leading-relaxed text-[#4F5D55]">
            {message}
          </p>
        )}

        <div className="mt-4">
          <label
            htmlFor={inputId}
            className="block text-xs font-bold text-[#18231D]"
          >
            {inputLabel}
          </label>
          {multiline ? (
            <textarea
              id={inputId}
              rows={3}
              disabled={busy}
              maxLength={maxLength}
              value={value}
              onChange={(e) => {
                setValue(e.target.value);
                if (validationError) setValidationError('');
              }}
              placeholder={inputPlaceholder}
              className="mt-1.5 w-full rounded-xl border border-[#DDD4C4] bg-white px-3 py-2 text-xs text-[#18221D] focus:border-[#0B5D3B] focus:outline-none disabled:opacity-60"
            />
          ) : (
            <input
              id={inputId}
              type="text"
              disabled={busy}
              maxLength={maxLength}
              value={value}
              onChange={(e) => {
                setValue(e.target.value);
                if (validationError) setValidationError('');
              }}
              placeholder={inputPlaceholder}
              className="mt-1.5 w-full rounded-xl border border-[#DDD4C4] bg-white px-3 py-2 text-xs text-[#18221D] focus:border-[#0B5D3B] focus:outline-none disabled:opacity-60"
            />
          )}
          {(validationError || error) && (
            <p role="alert" className="mt-1.5 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] font-semibold text-red-800">
              {validationError || error}
            </p>
          )}
        </div>

        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="rounded-xl border border-[#E6DFD1] bg-[#F6F1E7] px-4 py-2 text-xs font-bold text-[#18221D] transition hover:bg-[#EDE6D8] disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            type="submit"
            disabled={busy}
            aria-busy={busy || undefined}
            className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold shadow-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:opacity-50 ${confirmClasses}`}
          >
            {busy && (
              <span
                className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent"
                aria-hidden="true"
              />
            )}
            <span>{busy ? 'Please wait...' : confirmLabel}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
