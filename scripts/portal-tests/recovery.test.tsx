import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ToastProvider } from '@dezzlr/shared-ui';
import { AuthMerchantPage } from '../../apps/merchant/src/pages/AuthMerchantPage';
import { PasswordRecoveryModal } from '../../apps/customer-web/src/components/PasswordRecoveryModal';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('starts with an empty phone field and hides unavailable customer recovery methods', () => {
  render(<PasswordRecoveryModal initialEmail="fixture@example.invalid" locale="en"
    onClose={vi.fn()} onRecovered={vi.fn()} />);
  expect(screen.queryByText(/Email OTP/i)).toBeNull();
  expect((screen.getByRole('textbox') as HTMLInputElement).type).toBe('tel');
  expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe('');
});

it('keeps email recovery available when explicitly enabled', () => {
  render(<PasswordRecoveryModal emailOtpEnabled initialEmail="fixture@example.invalid" locale="en"
    onClose={vi.fn()} onRecovered={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Email OTP' }));
  expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe('fixture@example.invalid');
});

function merchant() {
  const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async url => {
    if (url === '/api/v1/config/public') return Response.json({ emailOtpEnabled: false });
    if (url === '/api/v1/auth/password/forgot/request-otp') return Response.json({ accepted: true });
    if (url === '/api/v1/auth/password/forgot/verify-otp') {
      return Response.json({ resetToken: 'fixture-reset-value', maskedEmail: 'f***@example.invalid' });
    }
    if (url === '/api/v1/auth/password/reset') return Response.json({ reset: true });
    throw new Error('Unexpected request');
  });
  render(<ToastProvider><AuthMerchantPage onAuth={vi.fn()} /></ToastProvider>);
  fireEvent.click(screen.getByText('Forgot password?'));
  return fetchMock;
}

it('offers merchants phone recovery when email is disabled', async () => {
  merchant();
  expect(screen.queryByRole('button', { name: 'Email OTP' })).toBeNull();
  expect(await screen.findByPlaceholderText('Verified mobile (+91...)')).toBeTruthy();
});

it('submits the merchant recovery form to the API reset route', async () => {
  const fetchMock = merchant();
  const phoneButton = screen.queryByRole('button', { name: 'Phone OTP' });
  if (phoneButton) fireEvent.click(phoneButton);
  const enter = async (placeholder: string, value: string) =>
    fireEvent.change(await screen.findByPlaceholderText(placeholder), { target: { value } });
  await enter('Verified mobile (+91...)', '+919000000000');
  fireEvent.click(screen.getByText('Send 6-Digit OTP'));
  await enter('Enter 6-digit OTP', '000000');
  fireEvent.click(screen.getByText('Verify OTP'));
  await enter('New password (min 8 chars)', 'FixtureOnly123');
  await enter('Confirm new password', 'FixtureOnly123');
  fireEvent.click(screen.getByText('Save New Password'));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/v1/auth/password/reset',
    expect.objectContaining({ method: 'POST' })));
  expect(await screen.findByText(/Password reset successful/)).toBeTruthy();
});

it('explains unavailable recovery on the gated web preview', () => {
  render(<PasswordRecoveryModal smsOtpEnabled={false} locale="en"
    initialEmail="" onClose={vi.fn()} onRecovered={vi.fn()} />);
  expect(screen.getByText(/Password reset is unavailable/)).toBeTruthy();
  expect(screen.queryByRole('textbox')).toBeNull();
});
