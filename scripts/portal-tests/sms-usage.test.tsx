import { act, cleanup, render, screen, waitFor, fireEvent } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { SmsUsage } from '../../apps/admin/src/SmsUsage';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('refreshes the paid SMS count with warning and critical alerts and clears at rollover', async () => {
  const fetch = vi.spyOn(globalThis, 'fetch');
  for (const [requests, severity] of [[149, 'normal'], [150, 'warning'], [199, 'warning'],
    [200, 'critical'], [0, 'normal']] as const) {
    fetch.mockResolvedValueOnce(Response.json({
      requests, severity, limit: 200, istDay: requests ? '2030-01-01' : '2030-01-02',
      resetsAt: requests ? '2030-01-02T00:00:00+05:30' : '2030-01-03T00:00:00+05:30',
    }));
  }
  render(<SmsUsage />);
  expect(await screen.findByText(/149 of 200/)).toBeTruthy();
  expect(fetch).toHaveBeenCalledWith('/api/v1/admin/sms-usage', expect.anything());
  expect(screen.queryByRole('alert')).toBeNull();
  for (const count of [150, 199, 200]) {
    fireEvent.focus(window);
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain(count + ' of 200'));
    const text = screen.getByRole('alert').textContent;
    expect(text).toMatch(count === 200 ? /Critical.*paused/ : /Warning/);
    expect(text).toContain('00:00 IST');
    expect(text).toContain('2 Jan 2030');
  }
  fireEvent.focus(window);
  expect(await screen.findByText(/\b0 of 200/)).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();
});

it('reports unavailable data without showing a zero count', async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));
  render(<SmsUsage />);
  expect(await screen.findByText(/SMS usage unavailable/i)).toBeTruthy();
  expect(screen.queryByText(/0 of 200/)).toBeNull();
});

it('polls each minute, keeps the last warning during an outage and stops on unmount', async () => {
  vi.useFakeTimers();
  const fetch = vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({
      requests: 150, severity: 'warning', limit: 200, resetsAt: '2030-01-02T00:00:00+05:30',
    }))
    .mockRejectedValueOnce(new Error('offline'));
  const view = render(<SmsUsage />);
  await act(() => vi.advanceTimersByTimeAsync(1).then(() => undefined));
  expect(screen.getByRole('alert').textContent).toContain('150 of 200');
  await act(() => vi.advanceTimersByTimeAsync(60_000).then(() => undefined));
  expect(screen.getByRole('alert').textContent).toMatch(/unavailable.*Last known.*150 of 200/);
  view.unmount();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(fetch).toHaveBeenCalledTimes(2);
});
