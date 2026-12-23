import { CallHandler, ExecutionContext, Inject, Injectable, NestInterceptor } from '@nestjs/common';
import { lastValueFrom, of } from 'rxjs';
import { Errors } from '../../common/errors';
import { DatabaseService } from '../../database/database.service';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.types';
import { RequestWithContext } from '../observability/request-context.middleware';

@Injectable()
export class PickupAttempts implements NestInterceptor {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async intercept(context: ExecutionContext, next: CallHandler) {
    const req = context.switchToHttp().getRequest<RequestWithContext & {user: AuthUser}>();
    const actor = req.user;
    const merchant = actor.merchantId;
    if (!merchant) throw Errors.forbidden();
    const manual = !req.body?.qrToken;
    const bucket = [merchant, new Date(Math.floor(Date.now()/3600000)*3600000)];
    try {
      // Spend before lookup, outside the collection transaction. Failed guesses
      // survive rollback, parallel calls and switching staff or endpoints.
      if (manual) {
        await this.db.execute(
          'INSERT IGNORE INTO pickup_attempt_budget (merchant_id,hour_start,attempts) VALUES (?,?,0)',bucket);
        const result = await this.db.execute(
          'UPDATE pickup_attempt_budget SET attempts=attempts+1 WHERE merchant_id=? AND hour_start=? AND attempts<10',bucket);
        if (!result.affectedRows) throw Errors.tooManyRequests('PICKUP_LOCKED',
          'Too many incorrect codes. Scan the customer’s QR or retry next hour.');
      }
      const response = await lastValueFrom(next.handle());
      if (manual) {
        // A failed credit leaves a stricter limit. Never turn committed handover into an error.
        await this.db.execute(
          'UPDATE pickup_attempt_budget SET attempts=attempts-1 WHERE merchant_id=? AND hour_start=? AND attempts>0',bucket)
          .catch(() => undefined);
      }
      return of(response);
    } catch (error) {
      await this.audit.record({actorUserId: actor.id, actorRole: actor.role,
        action:'PICKUP_REJECTED', entityType:'merchant', entityId:merchant,
        after:{method:manual?'manual':'qr', endpoint:context.getHandler().name}, requestId:req.requestId});
      throw error;
    }
  }
}
