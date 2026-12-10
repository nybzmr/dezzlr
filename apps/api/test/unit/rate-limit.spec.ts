import { HttpException, HttpStatus } from '@nestjs/common';
import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { RateLimitMiddleware } from '../../src/common/rate-limit.middleware';
import { getAppConfig } from '../../src/config/env';

function createMockReq(
  originalUrl: string,
  headers: Record<string, string> = {},
  ip = '203.0.113.10',
  method = 'POST',
): Request {
  const lowerHeaders = Object.fromEntries(
    Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]),
  );
  return {
    method,
    originalUrl,
    path: originalUrl.split('?')[0],
    ip,
    socket: { remoteAddress: ip },
    header: (name: string) => lowerHeaders[name.toLowerCase()],
  } as unknown as Request;
}

function createMockRes() {
  const headers: Record<string, string> = {};
  const res = {
    setHeader: jest.fn((key: string, val: string) => {
      headers[key] = val;
    }),
  } as unknown as Response;
  return { res, headers };
}

describe('RateLimitMiddleware', () => {
  test('exempts paths containing /payments/webhooks from all rate limits', () => {
    const cfg = {
      ...getAppConfig(true),
      NODE_ENV: 'production' as const,
      RATE_LIMIT_PAYMENT_PER_MIN: 5,
      RATE_LIMIT_GLOBAL_PER_MIN: 20,
    };
    const middleware = new RateLimitMiddleware(cfg);

    for (let i = 0; i < 100; i++) {
      const req = createMockReq(
        `/api/v1/payments/webhooks/razorpay?attempt=${i}`,
      );
      const { res, headers } = createMockRes();
      const next = jest.fn() as NextFunction;

      middleware.use(req, res, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(headers['X-RateLimit-Limit']).toBeUndefined();
    }

    // Ensure webhook traffic did not consume the payment bucket for other endpoints
    for (let i = 0; i < cfg.RATE_LIMIT_PAYMENT_PER_MIN; i++) {
      const req = createMockReq('/api/v1/orders/ord-1/payment/initiate');
      const { res } = createMockRes();
      const next = jest.fn() as NextFunction;
      middleware.use(req, res, next);
      expect(next).toHaveBeenCalledTimes(1);
    }
  });

  test('also exempts /payments/webhooks in test mode when x-enforce-rate-limit is true', () => {
    const cfg = {
      ...getAppConfig(true),
      NODE_ENV: 'test' as const,
      RATE_LIMIT_PAYMENT_PER_MIN: 5,
    };
    const middleware = new RateLimitMiddleware(cfg);

    for (let i = 0; i < 25; i++) {
      const req = createMockReq('/api/v1/payments/webhooks/razorpay', {
        'x-enforce-rate-limit': 'true',
      });
      const { res } = createMockRes();
      const next = jest.fn() as NextFunction;

      middleware.use(req, res, next);
      expect(next).toHaveBeenCalledTimes(1);
    }
  });

  test('continues to rate-limit non-webhook payment and auth endpoints', () => {
    const cfg = {
      ...getAppConfig(true),
      NODE_ENV: 'production' as const,
      RATE_LIMIT_PAYMENT_PER_MIN: 5,
      RATE_LIMIT_AUTH_PER_MIN: 3,
    };
    const middleware = new RateLimitMiddleware(cfg);

    for (let i = 0; i < 5; i++) {
      const { res } = createMockRes();
      const next = jest.fn() as NextFunction;
      middleware.use(
        createMockReq('/api/v1/orders/ord-1/payment/initiate'),
        res,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
    }

    let thrown: unknown;
    try {
      const { res } = createMockRes();
      middleware.use(
        createMockReq('/api/v1/orders/ord-1/payment/initiate'),
        res,
        jest.fn(),
      );
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBeInstanceOf(HttpException);
    expect((thrown as HttpException).getStatus()).toBe(
      HttpStatus.TOO_MANY_REQUESTS,
    );

    for (let i = 0; i < 3; i++) {
      const { res } = createMockRes();
      const next = jest.fn() as NextFunction;
      middleware.use(createMockReq('/api/v1/auth/login'), res, next);
      expect(next).toHaveBeenCalledTimes(1);
    }

    let authThrown: unknown;
    try {
      const { res } = createMockRes();
      middleware.use(createMockReq('/api/v1/auth/login'), res, jest.fn());
    } catch (err) {
      authThrown = err;
    }
    expect(authThrown).toBeInstanceOf(HttpException);
    expect((authThrown as HttpException).getStatus()).toBe(
      HttpStatus.TOO_MANY_REQUESTS,
    );
  });

  test('enforces 10/min per-user rate limit on POST /reservations and /payment/initiate in addition to IP buckets', () => {
    const cfg = {
      ...getAppConfig(true),
      NODE_ENV: 'production' as const,
      RATE_LIMIT_GLOBAL_PER_MIN: 180,
      RATE_LIMIT_PAYMENT_PER_MIN: 30,
      RATE_LIMIT_USER_CHECKOUT_PER_MIN: 10,
    };
    const middleware = new RateLimitMiddleware(cfg);

    const tokenUser1 = jwt.sign(
      { sub: 'user-1', email: 'u1@test.local', fullName: 'U1', role: 'CUSTOMER', type: 'access' },
      cfg.JWT_ACCESS_SECRET,
      { expiresIn: 900 },
    );
    const tokenUser2 = jwt.sign(
      { sub: 'user-2', email: 'u2@test.local', fullName: 'U2', role: 'CUSTOMER', type: 'access' },
      cfg.JWT_ACCESS_SECRET,
      { expiresIn: 900 },
    );

    // 10 POST /reservations for user-1 pass; 11th returns 429
    for (let i = 0; i < 10; i++) {
      const { res } = createMockRes();
      const next = jest.fn() as NextFunction;
      middleware.use(
        createMockReq('/api/v1/reservations', { authorization: `Bearer ${tokenUser1}` }),
        res,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
    }
    expect(() => {
      const { res } = createMockRes();
      middleware.use(
        createMockReq('/api/v1/reservations', { authorization: `Bearer ${tokenUser1}` }),
        res,
        jest.fn(),
      );
    }).toThrow(HttpException);

    // Different user on the same IP still has their own 10/min reservation bucket
    const { res: resU2 } = createMockRes();
    const nextU2 = jest.fn() as NextFunction;
    middleware.use(
      createMockReq('/api/v1/reservations', { authorization: `Bearer ${tokenUser2}` }),
      resU2,
      nextU2,
    );
    expect(nextU2).toHaveBeenCalledTimes(1);

    // 10 POST /orders/:id/payment/initiate for user-1 pass; 11th returns 429
    for (let i = 0; i < 10; i++) {
      const { res } = createMockRes();
      const next = jest.fn() as NextFunction;
      middleware.use(
        createMockReq(`/api/v1/orders/ord-${i}/payment/initiate`, {
          authorization: `Bearer ${tokenUser1}`,
        }),
        res,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
    }
    let payErr: unknown;
    try {
      const { res } = createMockRes();
      middleware.use(
        createMockReq('/api/v1/orders/ord-11/payment/initiate', {
          authorization: `Bearer ${tokenUser1}`,
        }),
        res,
        jest.fn(),
      );
    } catch (err) {
      payErr = err;
    }
    expect(payErr).toBeInstanceOf(HttpException);
    expect((payErr as HttpException).getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);

    // User-2 can still initiate payment on the same IP
    const { res: resPayU2 } = createMockRes();
    const nextPayU2 = jest.fn() as NextFunction;
    middleware.use(
      createMockReq('/api/v1/orders/ord-u2/payment/initiate', {
        authorization: `Bearer ${tokenUser2}`,
      }),
      resPayU2,
      nextPayU2,
    );
    expect(nextPayU2).toHaveBeenCalledTimes(1);
  });
});
