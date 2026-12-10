import { HttpException, HttpStatus, Inject, Injectable, NestMiddleware } from '@nestjs/common';
import { NextFunction, Request, Response } from 'express';
import { AppConfig } from '../config/env';
import { APP_CONFIG } from '../database/database.service';

interface Bucket {
  count: number;
  resetAt: number;
}

@Injectable()
export class RateLimitMiddleware implements NestMiddleware {
  private readonly buckets = new Map<string, Bucket>();

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  use(req: Request, res: Response, next: NextFunction): void {
    const rawPath = req.originalUrl || req.path || '';
    const path = rawPath.split('?')[0] ?? '';
    if (path.includes('/payments/webhooks')) {
      next();
      return;
    }

    // Allow high-volume concurrency test runs in test env while still validating auth/payment limits via explicit test override
    if (this.config.NODE_ENV === 'test' && req.header('x-enforce-rate-limit') !== 'true') {
      next();
      return;
    }

    let bucketGroup = 'global';
    let limit = this.config.RATE_LIMIT_GLOBAL_PER_MIN;

    if (
      path.includes('/auth/login') ||
      path.includes('/auth/register') ||
      path.includes('/auth/phone/')
    ) {
      bucketGroup = 'auth';
      limit = this.config.RATE_LIMIT_AUTH_PER_MIN;
    } else if (path.includes('/payment/')) {
      bucketGroup = 'payment';
      limit = this.config.RATE_LIMIT_PAYMENT_PER_MIN;
    } else if (path.includes('/merchant/qr/')) {
      bucketGroup = 'qr';
      limit = this.config.RATE_LIMIT_QR_PER_MIN;
    }

    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${bucketGroup}:${ip}`;
    const now = Date.now();
    const windowMs = 60_000;

    if (this.buckets.size > 10_000) {
      for (const [k, b] of this.buckets.entries()) {
        if (b.resetAt <= now) this.buckets.delete(k);
      }
    }

    let bucket = this.buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      this.buckets.set(key, bucket);
    }

    bucket.count += 1;
    const remaining = Math.max(0, limit - bucket.count);
    res.setHeader('X-RateLimit-Limit', String(limit));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    res.setHeader('X-RateLimit-Reset', String(Math.ceil(bucket.resetAt / 1000)));

    if (bucket.count > limit) {
      throw new HttpException(
        {
          code: 'RATE_LIMIT_EXCEEDED',
          message: `Too many ${bucketGroup} requests. Retry after ${Math.ceil((bucket.resetAt - now) / 1000)}s.`,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    next();
  }
}
