import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';

export class DomainError extends HttpException {
  constructor(
    public readonly code: string,
    message: string,
    status: HttpStatus,
    public readonly details?: Record<string, unknown>,
  ) {
    super({ code, message, details }, status);
  }
}

export const Errors = {
  badRequest: (code: string, message: string, details?: Record<string, unknown>) =>
    new BadRequestException({ code, message, details }),
  unauthorized: (code = 'UNAUTHORIZED', message = 'Authentication required') =>
    new UnauthorizedException({ code, message }),
  forbidden: (code = 'FORBIDDEN', message = 'Access denied') =>
    new ForbiddenException({ code, message }),
  notFound: (code: string, message: string) =>
    new NotFoundException({ code, message }),
  conflict: (code: string, message: string, details?: Record<string, unknown>) =>
    new ConflictException({ code, message, details }),
  tooManyRequests: (
    code: string,
    message: string,
    details?: Record<string, unknown>,
  ) => new DomainError(code, message, HttpStatus.TOO_MANY_REQUESTS, details),
  badGateway: (
    code: string,
    message: string,
    details?: Record<string, unknown>,
  ) => new DomainError(code, message, HttpStatus.BAD_GATEWAY, details),
};
