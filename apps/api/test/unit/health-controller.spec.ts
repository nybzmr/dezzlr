import { UnauthorizedException } from '@nestjs/common';
import { getAppConfig, validateEnvObject } from '../../src/config/env';
import { DatabaseService } from '../../src/database/database.service';
import { HealthController } from '../../src/modules/observability/health.controller';
import { ObservabilityService } from '../../src/modules/observability/observability.service';

describe('HealthController & METRICS_TOKEN protection', () => {
  const mockDb = {
    ping: jest.fn().mockResolvedValue(true),
  } as unknown as DatabaseService;

  const mockObs = {
    renderPrometheus: jest.fn().mockReturnValue('dezzlr_up 1\n'),
  } as unknown as ObservabilityService;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('env schema treats METRICS_TOKEN as optional and blanks as undefined', () => {
    expect(validateEnvObject({}).METRICS_TOKEN).toBeUndefined();
    expect(validateEnvObject({ METRICS_TOKEN: '' }).METRICS_TOKEN).toBeUndefined();
    expect(validateEnvObject({ METRICS_TOKEN: '   ' }).METRICS_TOKEN).toBeUndefined();
    expect(
      validateEnvObject({ METRICS_TOKEN: 'ops-metrics-secret' }).METRICS_TOKEN,
    ).toBe('ops-metrics-secret');
  });

  test('allows /ready and /metrics without header when METRICS_TOKEN is unset', async () => {
    const cfg = { ...getAppConfig(true), METRICS_TOKEN: undefined };
    const controller = new HealthController(mockDb, mockObs, cfg);

    expect(controller.health().status).toBe('ok');
    await expect(controller.ready(undefined)).resolves.toEqual({
      status: 'ready',
      database: 'connected',
    });
    expect(controller.metrics(undefined)).toBe('dezzlr_up 1\n');
  });

  test('requires matching X-Metrics-Token on /ready and /metrics when METRICS_TOKEN is set', async () => {
    const cfg = { ...getAppConfig(true), METRICS_TOKEN: 'secret-metrics-token-123' };
    const controller = new HealthController(mockDb, mockObs, cfg);

    // /health remains open
    expect(controller.health().status).toBe('ok');

    // Missing or wrong token -> 401
    await expect(controller.ready(undefined)).rejects.toThrow(
      UnauthorizedException,
    );
    await expect(controller.ready('wrong-token')).rejects.toThrow(
      UnauthorizedException,
    );
    expect(() => controller.metrics(undefined)).toThrow(UnauthorizedException);
    expect(() => controller.metrics('wrong-token')).toThrow(
      UnauthorizedException,
    );

    // Matching token -> succeeds
    await expect(
      controller.ready('secret-metrics-token-123'),
    ).resolves.toEqual({
      status: 'ready',
      database: 'connected',
    });
    expect(controller.metrics('secret-metrics-token-123')).toBe('dezzlr_up 1\n');
  });
});
