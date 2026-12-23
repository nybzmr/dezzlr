import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PasswordSecurityModal } from './PasswordRecoveryModal';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('PasswordSecurityModal', () => {
  it('shields password fields from autofill and clears + masks all values after update or tab switch', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          accessToken: 'new-token',
          user: {
            id: 'u1',
            email: 'user@example.com',
            emailVerified: true,
            phone: '+919876543210',
            phoneVerified: true,
            fullName: 'Test User',
            role: 'CUSTOMER',
            hasPasswordSet: true,
            hasGoogleLinked: false,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    const onChanged = vi.fn();

    render(
      <PasswordSecurityModal
        userEmail="user@example.com"
        emailOtpEnabled
        emailVerified={true}
        phoneVerified={true}
        userPhone="+919876543210"
        hasPasswordSet={true}
        hasGoogleLinked={false}
        onRequestVerifyEmail={() => undefined}
        onRequestVerifyPhone={() => undefined}
        onClose={() => undefined}
        onChanged={onChanged}
      />,
    );

    const currInput = screen.getByPlaceholderText('Enter current password') as HTMLInputElement;
    const newInput = screen.getByPlaceholderText('At least 8 characters') as HTMLInputElement;
    const confirmInput = screen.getByPlaceholderText('Repeat new password') as HTMLInputElement;

    // 1. Autofill shield active before human focus, and fields default to masked & empty
    expect(currInput.readOnly).toBe(true);
    expect(currInput.getAttribute('autocomplete')).toBe('one-time-code');
    expect(newInput.getAttribute('autocomplete')).toBe('new-password');
    expect(currInput.type).toBe('password');
    expect(currInput.value).toBe('');

    // 2. Focus unlocks and toggling visibility shows text
    fireEvent.focus(currInput);
    expect(currInput.readOnly).toBe(false);
    fireEvent.change(currInput, { target: { value: 'OldPass123!' } });

    const showButtons = screen.getAllByRole('button', { name: 'Show password' });
    fireEvent.click(showButtons[0]!);
    expect(currInput.type).toBe('text');

    // 3. Switching tabs clears typed current password and resets visibility to hidden
    fireEvent.click(screen.getByRole('button', { name: /Email OTP/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Password$/i }));

    const resetCurrInput = screen.getByPlaceholderText('Enter current password') as HTMLInputElement;
    expect(resetCurrInput.value).toBe('');
    expect(resetCurrInput.type).toBe('password');
    expect(resetCurrInput.readOnly).toBe(true);

    // 4. Reveal current password, submit valid change -> clears values & resets eye toggle to hidden
    fireEvent.focus(resetCurrInput);
    fireEvent.change(resetCurrInput, { target: { value: 'OldPass123!' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Show password' })[0]!);
    expect(resetCurrInput.type).toBe('text');

    fireEvent.focus(newInput);
    fireEvent.change(newInput, { target: { value: 'BrandNewPass99!' } });
    fireEvent.focus(confirmInput);
    fireEvent.change(confirmInput, { target: { value: 'BrandNewPass99!' } });

    fireEvent.click(screen.getByRole('button', { name: 'Update Password' }));

    await waitFor(() => {
      expect(onChanged).toHaveBeenCalledTimes(1);
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(resetCurrInput.value).toBe('');
    expect(newInput.value).toBe('');
    expect(confirmInput.value).toBe('');
    expect(resetCurrInput.type).toBe('password');
    expect(resetCurrInput.readOnly).toBe(true);
  });
});
