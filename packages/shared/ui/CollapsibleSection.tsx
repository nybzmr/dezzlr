import { useState } from 'react';

export interface CollapsibleSectionProps {
  title: string;
  subtitle?: string;
  badge?: React.ReactNode;
  action?: React.ReactNode;
  defaultOpen?: boolean;
  open?: boolean;
  onToggle?: (nextOpen: boolean) => void;
  onOpenChange?: (nextOpen: boolean) => void;
  className?: string;
  children: React.ReactNode;
}

/**
 * Contextual expandable card section in Dezzlr's cream/green design language.
 */
export function CollapsibleSection({
  title,
  subtitle,
  badge,
  action,
  defaultOpen = false,
  open: controlledOpen,
  onToggle,
  onOpenChange,
  className = '',
  children,
}: CollapsibleSectionProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen);
  const isControlled = controlledOpen !== undefined;
  const isOpen = isControlled ? controlledOpen : uncontrolledOpen;

  const handleToggle = () => {
    const next = !isOpen;
    if (!isControlled) setUncontrolledOpen(next);
    onToggle?.(next);
    onOpenChange?.(next);
  };

  return (
    <div
      className={`rounded-2xl border border-[#E4DDD0] bg-white ${className}`}
    >
      <div className="flex items-center justify-between gap-2 px-4 py-3.5 transition hover:bg-[#FAF7F2]/70">
        <button
          type="button"
          aria-expanded={isOpen}
          onClick={handleToggle}
          className="flex min-w-0 flex-1 items-center justify-between gap-3 text-left"
        >
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-extrabold text-[#18221D]">{title}</span>
              {badge !== undefined && badge !== null && (
                <span className="rounded-full bg-[#FAF7F2] px-2 py-0.5 text-[11px] font-bold text-[#0B5D3B]">
                  {badge}
                </span>
              )}
            </div>
            {subtitle && (
              <p className="mt-0.5 text-xs text-stone-500">{subtitle}</p>
            )}
          </div>
          <span
            aria-hidden="true"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#FAF7F2] text-xs font-extrabold text-[#0B5D3B]"
          >
            {isOpen ? '−' : '+'}
          </span>
        </button>
        {action && <div className="shrink-0 pl-1">{action}</div>}
      </div>
      {isOpen && (
        <div className="border-t border-[#EFEAE0] px-4 py-4">{children}</div>
      )}
    </div>
  );
}
