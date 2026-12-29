import { useEffect, useRef } from 'react';

export function useDialogFocus<T extends HTMLElement>(open: boolean) {
  const ref = useRef<T>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!open || !dialog) return;
    const trigger = document.activeElement;
    const controls = () => Array.from(dialog.querySelectorAll<HTMLElement>(
      'input:enabled, textarea:enabled, button:enabled, select:enabled, a[href]',
    ));
    (controls()[0] ?? dialog).focus();
    const trap = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      const items = controls();
      const first = items[0] ?? dialog;
      const last = items[items.length - 1] ?? dialog;
      if (!dialog.contains(document.activeElement) || document.activeElement === dialog ||
          document.activeElement === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    };
    document.addEventListener('keydown', trap);
    return () => {
      document.removeEventListener('keydown', trap);
      if (trigger instanceof HTMLElement) trigger.focus();
    };
  }, [open]);
  return ref;
}
