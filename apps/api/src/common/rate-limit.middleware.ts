import { HttpException, HttpStatus, Inject, Injectable, NestMiddleware } from '@nestjs/common';
import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { AppConfig } from '../config/env';
import { APP_CONFIG } from '../database/database.service';
import { JwtAccessClaims } from '../modules/auth/auth.types';

interface Bucket {
  count: number;
  resetAt: number;
}

@Injectable()
export class RateLimitMiddleware implements NestMiddleware {
  private readonly buckets = new Map<string, Bucket>();

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  private consumeBucket(
    key: string,
    limit: number,
    now: number,
  ): { bucket: Bucket; remaining: number; exceeded: boolean } {
    if (this.buckets.size > 10_000) {
      for (const [k, b] of this.buckets.entries()) {
        if (b.resetAt <= now) this.buckets.delete(k);
      }
    }

    const windowMs = 60_000;
    let bucket = this.buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      this.buckets.set(key, bucket);
    }

    bucket.count += 1;
    const remaining = Math.max(0, limit - bucket.count);
    return { bucket, remaining, exceeded: bucket.count > limit };
  }

  private extractUserId(req: Request): string | null {
    const reqWithUser = req as Request & { user?: { id?: string } };
    if (reqWithUser.user?.id) {
      return String(reqWithUser.user.id);
    }

    const authHeader =
      typeof req.header === 'function'
        ? req.header('authorization')
        : req.headers?.authorization;
    if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
      return null;
    }

    const token = authHeader.slice(7).trim();
    if (!token) return null;
    try {
      const claims = jwt.verify(
        token,
        this.config.JWT_ACCESS_SECRET,
      ) as JwtAccessClaims;
      if (claims.type === 'access' && typeof claims.sub === 'string' && claims.sub.length > 0) {
        return claims.sub;
      }
    } catch {
      // Let JwtAuthGuard handle invalid/expired auth tokens; middleware skips per-user bucket.
    }
    return null;
  }

  use(req: Request, res: Response, next: NextFunction): void {
    const rawPath = req.originalUrl || req.path || '';
    const path = rawPath.split('?')[0] ?? '';
    if (path.includes('/payments/webhooks')) {
      next();
      return;
    }

    // Allow high-volume concurrency test runs in test env while still validating limits via explicit test override
    if (this.config.NODE_ENV === 'test' && req.header('x-enforce-rate-limit') !== 'true') {
      next();
      return;
    }

    let bucketGroup = 'global';
    let limit = this.config.RATE_LIMIT_GLOBAL_PER_MIN;

    if (
      path.includes('/auth/login') ||
      path.includes('/auth/register') ||
      path.includes('/auth/google') ||
      path.includes('/auth/phone/') ||
      path.includes('/auth/email/') ||
      path.includes('/auth/password/')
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
    const now = Date.now();

    const ipResult = this.consumeBucket(`${bucketGroup}:${ip}`, limit, now);
    res.setHeader('X-RateLimit-Limit', String(limit));
    res.setHeader('X-RateLimit-Remaining', String(ipResult.remaining));
    res.setHeader(
      'X-RateLimit-Reset',
      String(Math.ceil(ipResult.bucket.resetAt / 1000)),
    );

    if (ipResult.exceeded) {
      throw new HttpException(
        {
          code: 'RATE_LIMIT_EXCEEDED',
          message: `Too many ${bucketGroup} requests. Retry after ${Math.ceil((ipResult.bucket.resetAt - now) / 1000)}s.`,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const method = (req.method ?? 'POST').toUpperCase();
    let userBucketGroup: string | null = null;
    if (method === 'POST' && /\/reservations\/?$/.test(path)) {
      userBucketGroup = 'user_reservations';
    } else if (method === 'POST' && /\/payment\/initiate\/?$/.test(path)) {
      userBucketGroup = 'user_payment_initiate';
    }

    if (userBucketGroup) {
      const userId = this.extractUserId(req);
      if (userId) {
        const userLimit = this.config.RATE_LIMIT_USER_CHECKOUT_PER_MIN;
        const userResult = this.consumeBucket(
          `${userBucketGroup}:${userId}`,
          userLimit,
          now,
        );
        if (userResult.exceeded || userResult.remaining < ipResult.remaining) {
          res.setHeader('X-RateLimit-Limit', String(userLimit));
          res.setHeader('X-RateLimit-Remaining', String(userResult.remaining));
          res.setHeader(
            'X-RateLimit-Reset',
            String(Math.ceil(userResult.bucket.resetAt / 1000)),
          );
        }
        if (userResult.exceeded) {
          throw new HttpException(
            {
              code: 'RATE_LIMIT_EXCEEDED',
              message: `Too many requests for this account. Retry after ${Math.ceil((userResult.bucket.resetAt - now) / 1000)}s.`,
            },
            HttpStatus.TOO_MANY_REQUESTS,
          );
        }
      }
    }

    next();
  }
}
