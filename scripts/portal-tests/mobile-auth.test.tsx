import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import Account, { DeleteAccountReview } from '../../apps/customer-mobile/app/(tabs)/account';

vi.mock('react-native', () => ({
  StyleSheet: { create: (s: unknown) => s },
  useWindowDimensions: () => ({ width: 360 }),
  Text: ({children}: any) => <span>{children}</span>,
  View: ({children}: any) => <div>{children}</div>,
  ScrollView: ({children}: any) => <div>{children}</div>,
  Pressable: ({children, onPress, disabled}: any) => <button disabled={disabled} onClick={onPress}>{children}</button>,
  Switch: ({value, onValueChange}: any) => <input type="checkbox" checked={value} onChange={e=>onValueChange(e.target.checked)} />,
  TextInput: ({accessibilityLabel, placeholderTextColor, style, onChangeText, value}: any) =>
    <input aria-label={accessibilityLabel} data-placeholder={placeholderTextColor}
      style={{color: style.color}} value={value} onChange={e=>onChangeText(e.target.value)} />,
}));
vi.mock('expo-router', () => ({ useFocusEffect: vi.fn(), useLocalSearchParams: () => ({}) }));
vi.mock('react-native-safe-area-context', () => ({ SafeAreaView: ({children}: any) => children }));
vi.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
vi.mock('../../apps/customer-mobile/src/context/MobileContext', () => ({useMobile: () => ({locale:'en'})}));
vi.mock('../../apps/customer-mobile/src/lib/api', () => ({}));
vi.mock('../../apps/customer-mobile/src/lib/googleAuth', () => ({}));
afterEach(cleanup);

it('keeps visible labels and explicit text and placeholder contrast on both account forms', () => {
  render(<Account />);
  for (const mode of ['Sign In', 'Create Account']) {
    if (mode === 'Create Account') fireEvent.click(screen.getByText(mode));
    for (const label of ['Email address', 'Password', ...(mode === 'Sign In' ? [] : ['Full name', 'Mobile number'])]) {
      const input = screen.getByLabelText(label);
      expect(input.dataset.placeholder).toBe('#52635C');
      expect(input.style.color).toBe('rgb(24, 34, 29)');
      fireEvent.change(input, {target:{value:'sample'}});
      expect(screen.getByText(new RegExp('^' + label))).toBeTruthy();
    }
  }
  expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(false);
});

it('requires both confirmations before opening the final deletion alert and resets on close', () => {
  const confirm = vi.fn();
  const form = <DeleteAccountReview locale="en" deleting={false} onConfirm={confirm} />;
  const view = render(form);
  const remove = () => fireEvent.click(screen.getByText('Delete my account'));
  remove();
  fireEvent.change(screen.getByLabelText(/Type DELETE/), {target: {value: 'DELETE'}});
  remove();
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.change(screen.getByLabelText(/Type DELETE/), {target: {value: 'DELET'}});
  remove();
  expect(confirm).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText(/Type DELETE/), {target: {value: 'delete'}});
  remove();
  expect(confirm).toHaveBeenCalledTimes(1);
  view.unmount();
  render(form);
  remove();
  expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(false);
  expect((screen.getByLabelText(/Type DELETE/) as HTMLInputElement).value).toBe('');
});
