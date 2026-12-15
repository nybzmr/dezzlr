import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from 'react';

export type ToastTone = 'success' | 'error' | 'info' | 'warning';

export interface ToastOptions {
  tone?: ToastTone;
  title?: string;
  message: string;
  durationMs?: number;
}

interface ToastItem extends Required<Pick<ToastOptions, 'tone' | 'message'>> {
  id: number;
  title?: string;
}

interface ToastContextValue {
  showToast: (opts: ToastOptions) => void;
  success: (message: string, title?: string) => void;
  error: (message: string, title?: string) => void;
  info: (message: string, title?: string) => void;
  warning: (message: string, title?: string) => void;
}

const NOOP_TOAST: ToastContextValue = {
  showToast: () => {},
  success: () => {},
  error: () => {},
  info: () => {},
  warning: () => {},
};

const ToastContext = createContext<ToastContextValue>(NOOP_TOAST);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextIdRef = useRef(1);

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    ({ tone = 'info', title, message, durationMs }: ToastOptions) => {
      const cleanMsg = message.trim();
      if (!cleanMsg) return;
      const id = nextIdRef.current++;
      setToasts((prev) => {
        if (prev.some((t) => t.tone === tone && t.message === cleanMsg)) {
          return prev;
        }
        return [...prev.slice(-3), { id, tone, title, message: cleanMsg }];
      });
      const ttl = durationMs ?? (tone === 'error' ? 6500 : 4200);
      window.setTimeout(() => dismiss(id), ttl);
    },
    [dismiss],
  );

  const value = useMemo<ToastContextValue>(
    () => ({
      showToast,
      success: (message, title) => showToast({ tone: 'success', message, title }),
      error: (message, title) => showToast({ tone: 'error', message, title }),
      info: (message, title) => showToast({ tone: 'info', message, title }),
      warning: (message, title) => showToast({ tone: 'warning', message, title }),
    }),
    [showToast],
  );

  const toneClasses: Record<ToastTone, string> = {
    success: 'border-[#B8DEC5] bg-[#EFF7F1] text-[#0B5D3B]',
    error: 'border-red-300 bg-red-50 text-red-900',
    warning: 'border-amber-300 bg-amber-50 text-amber-950',
    info: 'border-[#E6DFD1] bg-[#FCF9F3] text-[#18221D]',
  };

  const badgeClasses: Record<ToastTone, string> = {
    success: 'bg-[#0B5D3B] text-white',
    error: 'bg-red-700 text-white',
    warning: 'bg-amber-600 text-white',
    info: 'bg-[#18221D] text-white',
  };

  const badgeSymbol: Record<ToastTone, string> = {
    success: '✓',
    error: '!',
    warning: '!',
    info: 'i',
  };

  return (
    <ToastContext.Provider value={value}>
      {children}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="pointer-events-none fixed top-3 right-3 left-3 z-[70] flex flex-col items-end gap-2 sm:top-4 sm:right-4 sm:left-auto"
        >
          {toasts.map((item) => (
            <div
              key={item.id}
              role={item.tone === 'error' ? 'alert' : 'status'}
              className={`pointer-events-auto flex w-full max-w-sm items-start gap-2.5 rounded-2xl border px-3.5 py-3 text-xs shadow-lg backdrop-blur-xs ${toneClasses[item.tone]}`}
            >
              <span
                className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-extrabold ${badgeClasses[item.tone]}`}
                aria-hidden="true"
              >
                {badgeSymbol[item.tone]}
              </span>
              <div className="min-w-0 flex-1">
                {item.title && (
                  <div className="font-extrabold leading-snug">{item.title}</div>
                )}
                <div className="font-semibold leading-snug break-words">
                  {item.message}
                </div>
              </div>
              <button
                type="button"
                onClick={() => dismiss(item.id)}
                aria-label="Dismiss notification"
                className="shrink-0 rounded-lg px-1.5 py-0.5 text-xs font-bold opacity-70 hover:bg-black/5 hover:opacity-100"
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      )}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  return useContext(ToastContext);
}
