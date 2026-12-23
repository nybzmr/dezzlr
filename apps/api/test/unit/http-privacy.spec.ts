import { EventEmitter } from 'node:events';
import { ArgumentsHost, NotFoundException } from '@nestjs/common';
import { Response } from 'express';
import { GlobalExceptionFilter } from '../../src/modules/observability/http-exception.filter';
import { ObservabilityService } from '../../src/modules/observability/observability.service';
import { RequestContextMiddleware, RequestWithContext } from '../../src/modules/observability/request-context.middleware';

function fixture() {
  const obs = new ObservabilityService();
  const logs = jest.spyOn(obs, 'log').mockImplementation(() => {});
  const req = {
    method: 'GET',
    originalUrl: '/orders/sample-record?note=sample-private-data',
    route: { path: '/orders/:id' },
    header: () => 'sample-client-value',
  } as unknown as RequestWithContext;
  const res = Object.assign(new EventEmitter(), {
    statusCode: 200, setHeader: jest.fn(), status: jest.fn().mockReturnThis(), json: jest.fn(),
  });
  const host = {
    switchToHttp: () => ({ getRequest: () => req, getResponse: () => res }),
  } as unknown as ArgumentsHost;
  new RequestContextMiddleware(obs).use(req, res as unknown as Response, jest.fn());
  return { logs, req, res, host, filter: new GlobalExceptionFilter(obs) };
}

it('correlates requests by UUID and logs only the route template', () => {
  const { logs, req, res } = fixture();
  res.emit('finish');
  expect(req.requestId).toMatch(/^[a-f0-9-]{36}$/);
  expect(res.setHeader).toHaveBeenCalledWith('x-request-id', req.requestId);
  expect(logs).toHaveBeenCalledWith('info', 'http_request',
    expect.objectContaining({ requestId: req.requestId, path: '/orders/:id' }));
  expect(JSON.stringify(logs.mock.calls)).not.toContain('sample-');
});

it('keeps request values and internal error text out of logs and responses', () => {
  const { logs, req, res, filter, host } = fixture();
  filter.catch(new Error('sample-storage-message'), host);
  expect(res.status).toHaveBeenCalledWith(500);
  expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
    path: '/orders/:id', code: 'INTERNAL_ERROR', requestId: req.requestId,
  }));
  expect(JSON.stringify([logs.mock.calls, res.json.mock.calls])).not.toContain('sample-');
});

it('uses a constant for unmatched routes including framework-generated messages', () => {
  const { logs, req, res, filter, host } = fixture();
  delete req.route;
  filter.catch(new NotFoundException('Cannot GET ' + req.originalUrl), host);
  res.emit('finish');
  expect(res.status).toHaveBeenCalledWith(404);
  expect(JSON.stringify([logs.mock.calls, res.json.mock.calls])).not.toContain('sample-');
});

it('retains operational fields while dropping personal and free-form provider data from structured logs', () => {
  const output = jest.spyOn(console, 'warn').mockImplementation(() => {});
  const obs = new ObservabilityService();
  try {
    const privateFields = {
      body: 'sample-body', error: 'sample-error', userId: 'sample-user',
      phone: 'sample-phone', extra: { provider: 'sample-provider' },
    };
    obs.log('warn', 'expo_push_http_error', { ...privateFields, status: 503 });
    obs.log('warn', 'hosted_checkout_verify_failed', { ...privateFields, orderId: 'sample-order' });
    obs.log('warn', 'job_worker_tick_error', privateFields);
    expect(output).toHaveBeenCalledTimes(3);
    expect(JSON.parse(output.mock.calls[0]![0])).toMatchObject({
      event: 'expo_push_http_error', status: 503, service: 'dezzlr-api',
    });
    expect(JSON.stringify(output.mock.calls)).not.toContain('sample-');
  } finally {
    output.mockRestore();
  }
});
