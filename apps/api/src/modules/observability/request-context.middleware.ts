import crypto from 'node:crypto';
import { Inject, Injectable, NestMiddleware } from '@nestjs/common';
import { NextFunction, Request, Response } from 'express';
import { ObservabilityService } from './observability.service';

export interface RequestWithContext extends Request {
  requestId?: string;
  rawBody?: Buffer;
}

// Use the registered Express pattern, never identifiers or a query string.
export function requestRoute(req: RequestWithContext): string {
  return typeof req.route?.path === 'string' ? req.route.path : 'unmatched';
}

@Injectable()
export class RequestContextMiddleware implements NestMiddleware {
  constructor(
    @Inject(ObservabilityService)
    private readonly obs: ObservabilityService,
  ) {}

  use(req: RequestWithContext, res: Response, next: NextFunction): void {
    const incoming = req.header('x-request-id');
    const requestId =
      incoming && /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(incoming)
        ? incoming
        : crypto.randomUUID();
    req.requestId = requestId;
    res.setHeader('x-request-id', requestId);

    const startNs = process.hrtime.bigint();
    res.on('finish', () => {
      const durationMs = Number(process.hrtime.bigint() - startNs) / 1_000_000;
      this.obs.inc('dezzlr_http_requests_total', {
        method: req.method,
        status: res.statusCode,
      });
      this.obs.log('info', 'http_request', {
        requestId,
        method: req.method,
        path: requestRoute(req),
        statusCode: res.statusCode,
        durationMs: Number(durationMs.toFixed(2)),
      });
    });

    next();
  }
}
