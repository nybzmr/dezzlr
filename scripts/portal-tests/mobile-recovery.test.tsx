import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { PasswordRecoveryModal, PasswordSecurityModal } from '../../apps/customer-mobile/src/components/PasswordRecoveryModal';

// Exercise the recovery component and translations without a native runtime.
vi.mock('react-native', () => ({
  ActivityIndicator: () => null,
  Modal: ({ children, presentationStyle }: React.PropsWithChildren<{ presentationStyle?: string }>) =>
    <div data-testid="screen" data-presentation={presentationStyle}>{children}</div>,
  ScrollView: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
  KeyboardAvoidingView: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
  Platform: { OS: 'ios' },
  View: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
  Text: ({ children }: React.PropsWithChildren) => <span>{children}</span>,
  StyleSheet: { create: (s: unknown) => s },
  Pressable: ({ children }: React.PropsWithChildren) => <button>{children}</button>,
  TextInput: ({ placeholder, value }: { placeholder: string; value: string }) =>
    <input readOnly placeholder={placeholder} value={value} />,
}));
vi.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
}));
vi.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
vi.mock('../../apps/customer-mobile/src/lib/api', () => ({}));
vi.mock('../../apps/customer-mobile/src/lib/googleAuth', () => ({}));
afterEach(cleanup);

it.each(['en', 'hi'] as const)('offers verified phone recovery without disabled email on mobile (%s)', locale => {
  render(<PasswordRecoveryModal visible initialEmail="fixture@example.invalid"
    emailOtpEnabled={false} locale={locale} onClose={vi.fn()} onRecovered={vi.fn()} />);
  expect(screen.queryAllByText(/Email OTP|ईमेल OTP/i)).toHaveLength(0);
  expect((screen.getByPlaceholderText('Verified phone (+91...)') as HTMLInputElement).value).toBe('');
});

it('omits email OTP for signed-in SMS-only users', () => {
  render(<PasswordSecurityModal visible emailOtpEnabled={false} userEmail="fixture@example.invalid"
    hasPasswordSet emailVerified phoneVerified userPhone={null} hasGoogleLinked={false}
    onRequestVerifyEmail={vi.fn()} onRequestVerifyPhone={vi.fn()} onClose={vi.fn()} onChanged={vi.fn()} />);
  expect(screen.queryByText(/^Email OTP$/i)).toBeNull();
  expect(screen.getByTestId('screen').dataset.presentation).toBe('fullScreen');
});

it('does not offer an undeliverable reset code on the gated mobile preview', () => {
  render(<PasswordRecoveryModal visible smsOtpEnabled={false} locale="en"
    initialEmail="" onClose={vi.fn()} onRecovered={vi.fn()} />);
  expect(screen.getByText(/Password reset is unavailable/)).toBeTruthy();
  expect(screen.queryByRole('textbox')).toBeNull();
});
