import React from 'react';

export function ButtonSpinner({ className = '' }: { className?: string }) {
  return (
    <span
      className={`inline-block h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent ${className}`}
      aria-hidden="true"
    />
  );
}

export interface AsyncButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  busy?: boolean;
  busyLabel?: React.ReactNode;
  icon?: React.ReactNode;
}

/**
 * Button primitive that visually communicates active async processing with a spinner,
 * updates its label when provided, and guards against duplicate submissions.
 */
export function AsyncButton({
  busy = false,
  busyLabel,
  icon,
  disabled,
  children,
  className = '',
  type = 'button',
  ...rest
}: AsyncButtonProps) {
  return (
    <button
      type={type}
      disabled={busy || disabled}
      aria-busy={busy || undefined}
      className={`inline-flex items-center justify-center gap-1.5 transition disabled:cursor-not-allowed disabled:opacity-55 ${className}`}
      {...rest}
    >
      {busy ? <ButtonSpinner /> : icon}
      <span>{busy && busyLabel !== undefined ? busyLabel : children}</span>
    </button>
  );
}
