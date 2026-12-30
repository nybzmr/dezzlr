import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiFetch as customer } from '../../apps/customer-web/src/lib/api';
import { apiFetch as merchant, apiUploadFormData } from '../../apps/merchant/src/lib/api';
import { apiFetch as admin, fetchProtectedBlob } from '../../apps/admin/src/lib/api';

afterEach(() => vi.unstubAllGlobals());

describe.each([
  ['customer discovery', () => customer('/discovery/stores?limit=40', { auth: false })],
  ['merchant listings', () => merchant('/merchant/listings?includeArchived=true')],
  ['admin disputes', () => admin('/admin/disputes?status=OPEN')],
  ['merchant upload', () => apiUploadFormData('/documents', new FormData())],
  ['admin download', () => fetchProtectedBlob('/documents/example')],
] as const)('%s', (_, request) => {
  it('explains a gate challenge without attempting an app refresh', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response('<html>private</html>', {
      status: 401, headers: { 'X-Dezzlr-Gate': 'required', 'Content-Type': 'text/html' },
    }));
    vi.stubGlobal('fetch', fetch);
    await expect(request()).rejects.toMatchObject({ status: 401, code: 'ACCESS_REQUIRED', message: expect.stringContaining('Reload') });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('never displays the proxy response', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<!doctype html>internal', { status: 502 })));
    await expect(request()).rejects.toMatchObject({ status: 502, code: 'INVALID_RESPONSE', message: expect.stringContaining('try again') });
  });
  it('retains structured API errors', async () => {
    const error = { message: 'Please check your selection.', code: 'INVALID_SELECTION' };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(error), { status: 400 })));
    await expect(request()).rejects.toMatchObject(error);
  });
});

it('does not treat an HTML response with a success status as store data', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>unexpected page</html>')));
  await expect(customer('/discovery/stores')).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
});
