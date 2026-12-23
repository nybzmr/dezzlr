import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ActionDialog, ConfirmDialog } from '@dezzlr/shared-ui';

import { MemoryRouter } from 'react-router-dom';
import { AccountDeletePage } from '../../apps/customer-web/src/pages/AccountDeletePage';

const deleteAccount = vi.fn();
vi.mock('../../apps/customer-web/src/context/AuthCartContext', () => ({
  useAuthCart: () => ({ session: { user: {} }, locale: 'hi', deleteAccount }),
}));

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

it('requires acknowledgement, DELETE and a separate Hindi confirmation before deleting', () => {
  render(<MemoryRouter><AccountDeletePage /></MemoryRouter>);
  const remove = screen.getByRole('button', { name: 'मेरा खाता हटाएं' }) as HTMLButtonElement;
  expect(remove.disabled).toBe(true);
  fireEvent.click(screen.getByRole('checkbox'));
  expect(remove.disabled).toBe(true);
  fireEvent.change(screen.getByRole('textbox', { name: /DELETE/ }), { target: { value: 'DELETE' } });
  fireEvent.click(remove);
  expect(screen.getByRole('dialog', { name: /हमेशा के लिए हटाएँ/ })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'रद्द करें' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(deleteAccount).not.toHaveBeenCalled();
});
