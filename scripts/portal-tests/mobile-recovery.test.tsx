import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { PasswordRecoveryModal } from '../../apps/customer-mobile/src/components/PasswordRecoveryModal';

// Exercise the recovery component and translations without a native runtime.
vi.mock('react-native', () => ({
  ActivityIndicator: () => null,
  Modal: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
  View: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
  Text: ({ children }: React.PropsWithChildren) => <span>{children}</span>,
  StyleSheet: { create: (s: unknown) => s },
  Pressable: ({ children }: React.PropsWithChildren) => <button>{children}</button>,
  TextInput: ({ placeholder, value }: { placeholder: string; value: string }) =>
    <input readOnly placeholder={placeholder} value={value} />,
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
