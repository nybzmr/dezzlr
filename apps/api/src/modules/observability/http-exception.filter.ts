import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Inject,
} from '@nestjs/common';
import { Response } from 'express';
import { ObservabilityService } from './observability.service';
import { requestRoute, RequestWithContext } from './request-context.middleware';

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  constructor(
    @Inject(ObservabilityService)
    private readonly obs: ObservabilityService,
  ) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<RequestWithContext>();
    const requestId = req.requestId ?? 'unknown';

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let code = 'INTERNAL_ERROR';
    let message = 'An unexpected error occurred';
    let details: unknown = undefined;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const body = exception.getResponse();
      if (typeof body === 'string') {
        message = body;
      } else if (body && typeof body === 'object') {
        const obj = body as Record<string, unknown>;
        code = typeof obj.code === 'string' ? obj.code : HttpStatus[status] ?? code;
        message =
          typeof obj.message === 'string'
            ? obj.message
            : Array.isArray(obj.message)
              ? obj.message.join('; ')
              : message;
        details = obj.details;
      }
    } else if (exception instanceof Error) {
      this.obs.log('error', 'unhandled_exception', {
        requestId,
        path: requestRoute(req),
      });
    }

    // Nest's default 404 includes the full URL in its message.
    if (status === HttpStatus.NOT_FOUND && message.startsWith(`Cannot ${req.method} `)) {
      message = 'Route not found';
    }

    res.status(status).json({
      statusCode: status,
      code,
      message,
      details,
      requestId,
      path: requestRoute(req),
      timestamp: new Date().toISOString(),
    });
  }
}
