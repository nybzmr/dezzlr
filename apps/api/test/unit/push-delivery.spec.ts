import { getAppConfig } from '../../src/config/env';
import { DatabaseService } from '../../src/database/database.service';
import { NotificationsService } from '../../src/modules/notifications/notifications.service';
import { ObservabilityService } from '../../src/modules/observability/observability.service';

const message = { userId: 'user', notificationId: 'existing', type: 'GENERAL', title: 'Test', body: 'Test' };
function fixture() {
  const query = jest.fn().mockResolvedValue([{ id: 'row', expo_push_token: 'test', last_seen_at: new Date() }]);
  const execute = jest.fn().mockResolvedValue({ affectedRows: 1 });
  const obs = new ObservabilityService();
  jest.spyOn(obs, 'log').mockImplementation(() => {});
  const service = new NotificationsService({ query, execute } as unknown as DatabaseService,
    { ...getAppConfig(), NODE_ENV: 'staging', PUSH_DELIVERY_ENABLED: true }, obs);
  return { service, execute, transport: jest.spyOn(global, 'fetch') };
}
afterEach(() => jest.restoreAllMocks());

it('keeps missing tickets unknown without changing a device record', async () => {
  const { service, execute, transport } = fixture();
  transport.mockResolvedValue(new Response(JSON.stringify({ data: [] })));
  expect(await service.deliverNotificationJob(message)).toMatchObject({
    pushAttempted: 1, pushAccepted: 0, pushUnknown: 1, pushRejected: 0,
  });
  expect(execute).not.toHaveBeenCalled();
});

it('keeps transport failures unknown and preserves the inbox', async () => {
  const { service, execute, transport } = fixture();
  transport.mockRejectedValue(new Error('offline'));
  expect(await service.deliverNotificationJob(message)).toMatchObject({
    inboxStored: true, pushAttempted: 1, pushAccepted: 0, pushUnknown: 1,
  });
  expect(execute).not.toHaveBeenCalled();
});

it('does not retry an accepted send when the receipt job cannot be saved', async () => {
  const { service, execute, transport } = fixture();
  execute.mockRejectedValueOnce(new Error('fixture write failure'));
  transport.mockResolvedValue(new Response(JSON.stringify({ data: [{ status: 'ok', id: 'accepted' }] })));
  await expect(service.deliverNotificationJob(message)).resolves.toMatchObject({
    pushAccepted: 1, pushAttempted: 1, pushReceiptUntracked: 1,
  });
  expect(transport).toHaveBeenCalledTimes(1);
});
