import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PrivateStorageService } from '../../src/common/storage.service';
import { AppConfig } from '../../src/config/env';
import { SqlExecutor } from '../../src/database/database.service';
import { insertReceipt } from '../../src/modules/payments/webhook-receipts';

const receipt = { provider: 'test', providerEventId: 'evt', eventType: 'payment.captured',
  gatewayOrderId: 'order', gatewayPaymentId: 'payment', payload: {} };
const duplicate = (key: string) => ({
  code: 'ER_DUP_ENTRY', sqlMessage: `Duplicate entry 'value' for key 'payment_webhook_events.${key}'`,
});

it('replaces only the row UUID when inserting a webhook', async () => {
  const execute = jest.fn().mockRejectedValueOnce(duplicate('PRIMARY')).mockResolvedValueOnce([]);
  expect(await insertReceipt({ execute } as unknown as SqlExecutor, receipt, 'claim')).toBe(true);
  const [first, second] = execute.mock.calls.map(call => call[1]);
  expect(first[0]).not.toBe(second[0]);
  expect(first.slice(1)).toEqual(second.slice(1));
});

it.each(['PRIMARY', 'unexpected', 'uq_webhook_provider_event'])('bounds retries and only deduplicates provider events (%s)', async key => {
  const error = duplicate(key);
  const execute = jest.fn().mockRejectedValue(error);
  const result = insertReceipt({ execute } as unknown as SqlExecutor, receipt);
  if (key === 'uq_webhook_provider_event') await expect(result).resolves.toBe(false);
  else await expect(result).rejects.toBe(error);
  expect(execute).toHaveBeenCalledTimes(key === 'PRIMARY' ? 3 : 1);
});

it('never overwrites another private document on a filename collision', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dz-doc-'));
  const storage = new PrivateStorageService({ PRIVATE_UPLOAD_DIR: dir, MAX_UPLOAD_BYTES: 1024 } as AppConfig);
  const save = (text: string) => storage.savePrivateDocument({ merchantId: 'shop', declaredMimeType: 'application/pdf',
    originalName: 'proof.pdf', buffer: Buffer.from('%PDF-' + text) });
  const id = crypto.randomUUID();
  const random = jest.spyOn(crypto, 'randomUUID').mockReturnValueOnce(id).mockReturnValueOnce(id);
  try {
    const first = await save('first');
    const second = await save('second');
    expect(second.storageKey).not.toBe(first.storageKey);
    expect((await storage.readPrivateDocument(first.storageKey)).toString()).toBe('%PDF-first');
  } finally {
    random.mockRestore();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

it.each(['refunds', 'payout_batches', 'payout_batch_items', 'background_jobs'])(
  'returns only the successful %s identifier and propagates unrelated conflicts', async table => {
    const { insertId } = await import('../../src/database/identifiers');
    const error = { code: 'ER_DUP_ENTRY', sqlMessage: `Duplicate entry 'id' for key '${table}.PRIMARY'` };
    const write = jest.fn().mockRejectedValueOnce(error).mockResolvedValueOnce([]);
    const id = await insertId(table, write);
    expect(write).toHaveBeenCalledTimes(2);
    expect(id).toBe(write.mock.calls[1][0]);
    expect(id).not.toBe(write.mock.calls[0][0]);
    const conflict = jest.fn().mockRejectedValue({ ...error, sqlMessage: "Duplicate entry 'id' for key 'refunds.uq_refunds_idempotency_key'" });
    await expect(insertId(table, conflict)).rejects.toMatchObject({ code: 'ER_DUP_ENTRY' });
    expect(conflict).toHaveBeenCalledTimes(1);
  },
);

it('returns the stored referral after a collision and a concurrent assignment', async () => {
  const { assignReferral } = await import('../../src/modules/auth/account.service');
  const execute = jest.fn().mockRejectedValueOnce({
    code: 'ER_DUP_ENTRY', sqlMessage: "Duplicate entry 'code' for key 'users.uq_users_referral_code'",
  }).mockResolvedValueOnce([{ affectedRows: 0 }]);
  const query = jest.fn().mockResolvedValueOnce([[{ referral_code: 'DZWINNER' }]]);
  expect(await assignReferral({ execute, query } as unknown as SqlExecutor, 'user')).toBe('DZWINNER');
  expect(execute.mock.calls[0][1][0]).not.toBe(execute.mock.calls[1][1][0]);
});
