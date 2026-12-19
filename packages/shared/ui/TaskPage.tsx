import { useEffect, useRef, type ReactNode } from 'react';

/** Replace the current workspace while retaining the parent's filters and draft. */
export function TaskPage({ children }: { children: ReactNode }) {
  const page = useRef<HTMLDivElement>(null);
  useEffect(() => {
    page.current?.focus({ preventScroll: true });
    page.current?.scrollIntoView?.({ block: 'start' });
  }, []);
  return (
    <div ref={page} tabIndex={-1} className="mx-auto w-full max-w-2xl scroll-mt-24 px-4 py-6 text-sm outline-none">
      <div className="space-y-4 rounded-3xl border border-[#E4DDD0] bg-white p-4 sm:p-6">
        {children}
      </div>
    </div>
  );
}
