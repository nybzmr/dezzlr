import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AccountSecurityPage } from '../../apps/customer-web/src/pages/AccountSecurityPage';
import { StaffManagementPage } from '../../apps/merchant/src/pages/StaffManagementPage';
import { MerchantAccountSecurityCard } from '../../apps/merchant/src/components/MerchantAccountSecurityCard';
import { PhoneVerificationGate } from '../../apps/customer-web/src/components/PhoneVerificationGate';
import { DisputeModal } from '../../apps/customer-web/src/components/DisputeModal';
import type { CustomerOrder } from '../../apps/customer-web/src/lib/api';

vi.mock('../../apps/customer-web/src/context/AuthCartContext', () => ({
  useAuthCart: () => ({ session: { user: { email: 'fixture@example.invalid' } },
    locale: 'en', publicConfig: { emailOtpEnabled: false } }),
}));
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('hides unavailable verification and password channels in the customer account', () => {
  render(<MemoryRouter><AccountSecurityPage /></MemoryRouter>);
  expect(screen.queryByText('Verify Email via OTP')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /Change Password/i }));
  expect(screen.queryByText('Email OTP')).toBeNull();
  expect(screen.getByText('Phone OTP')).toBeTruthy();
});

it('shows available methods in the partner account when email is disabled', () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ emailOtpEnabled: false }));
  render(<MerchantAccountSecurityCard />);
  expect(screen.getByText('Login Email')).toBeTruthy();
  expect(screen.queryByText('Change Email')).toBeNull();
  expect(screen.queryByText('Verify Email')).toBeNull();
  fireEvent.click(screen.getByText('Password Management'));
  expect(screen.queryByText('Email OTP')).toBeNull();
});

it('gives staff creation a dedicated page with an accessible way back', () => {
  render(<StaffManagementPage profile={{ staff: [], locations: [] }} onReload={vi.fn()} />);
  fireEvent.click(screen.getAllByText('Add Staff')[0]!);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByRole('heading', { name: 'Add Team Member', level: 1 })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.getByRole('heading', { name: 'Staff Management' })).toBeTruthy();
});

it('labels the dispute form and presents it as a page', () => {
  render(<DisputeModal order={{ orderNumber: 'DZ-CASE', disputeAllowedKinds: ['STORE_CLOSED'] } as CustomerOrder}
    locale="en" onClose={vi.fn()} onSubmitted={vi.fn()} />);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByRole('combobox', { name: /.+/ })).toBeTruthy();
  expect(screen.getByRole('textbox', { name: /.+/ })).toBeTruthy();
});

it('lets a customer leave verification while waiting for the SMS', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ sent: true, phone: '9999900000' }));
  const cancel = vi.fn();
  render(<PhoneVerificationGate initialPhone="9999900000" locale="hi" onCancel={cancel} onVerified={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'OTP भेजें' }));
  await screen.findByPlaceholderText('6-अंकीय OTP दर्ज करें');
  fireEvent.click(screen.getByRole('button', { name: 'रद्द करें' }));
  expect(cancel).toHaveBeenCalledOnce();
  expect(screen.getByRole('textbox', { name: /OTP/ })).toBeTruthy();
});
