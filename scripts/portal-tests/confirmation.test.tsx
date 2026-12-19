import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ActionDialog, ConfirmDialog } from '@dezzlr/shared-ui';

afterEach(cleanup);
it.each(['confirm', 'reason'])('contains keyboard focus in a %s dialog and restores it after cancel', kind => {
  const cancel = vi.fn();
  const props = { title: 'Confirm action', message: 'Continue?', confirmLabel: 'Yes',
    cancelLabel: 'Cancel', onCancel: cancel, onConfirm: vi.fn() };
  const view = (open: boolean) => <><button>Open</button>{kind === 'confirm'
    ? <ConfirmDialog {...props} open={open} />
    : <ActionDialog {...props} open={open} inputLabel="Reason" />}</>;
  const { rerender } = render(view(false));
  const opener = screen.getByText('Open');
  opener.focus();
  rerender(view(true));
  const dialog = screen.getByRole('dialog');
  expect(dialog.contains(document.activeElement)).toBe(true);
  const focusable = dialog.querySelectorAll<HTMLElement>('button:not(:disabled),input,textarea');
  focusable[0]!.focus();
  fireEvent.keyDown(document.activeElement!, { key: 'Tab', shiftKey: true });
  expect(document.activeElement).toBe(focusable[focusable.length - 1]);
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(cancel).toHaveBeenCalledTimes(1);
  rerender(view(false));
  expect(document.activeElement).toBe(opener);
});
