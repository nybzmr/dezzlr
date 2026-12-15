import { BadRequestException, PipeTransform } from '@nestjs/common';
import { ZodSchema } from 'zod';

export class ZodValidationPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodSchema<T>) {}

  transform(value: unknown): T {
    const parsed = this.schema.safeParse(value);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      const fieldLabel =
        firstIssue && firstIssue.path.length > 0
          ? `${firstIssue.path.join('.')}: `
          : '';
      const rawMessage = firstIssue?.message?.trim();
      const message = rawMessage
        ? rawMessage.toLowerCase().includes(
            String(firstIssue?.path[0] ?? '').toLowerCase(),
          ) || !fieldLabel
          ? rawMessage
          : `${fieldLabel}${rawMessage}`
        : 'Request validation failed';
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message,
        details: parsed.error.flatten(),
      });
    }
    return parsed.data;
  }
}
