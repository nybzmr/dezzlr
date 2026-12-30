import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { requireAdminSession } from './admin-factor';
import jwt from 'jsonwebtoken';
import { RowDataPacket } from 'mysql2/promise';
import { UserRole } from '@dezzlr/shared';
import { Errors } from '../../common/errors';
import { AppConfig } from '../../config/env';
import { APP_CONFIG, DatabaseService } from '../../database/database.service';
import { PUBLIC_KEY, ROLES_KEY } from './auth.decorators';
import { AuthUser, JwtAccessClaims } from './auth.types';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(DatabaseService) private readonly db: DatabaseService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest<{
      headers: Record<string, string | string[] | undefined>;
      user?: AuthUser;
    }>();
    const authHeader = req.headers.authorization;
    if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
      throw Errors.unauthorized('MISSING_TOKEN', 'Bearer token required');
    }

    const token = authHeader.slice(7).trim();
    let claims: JwtAccessClaims;
    try {
      claims = jwt.verify(token, this.config.JWT_ACCESS_SECRET) as JwtAccessClaims;
    } catch {
      throw Errors.unauthorized('INVALID_TOKEN', 'Access token is invalid or expired');
    }

    if (claims.type !== 'access' || !claims.sub) {
      throw Errors.unauthorized('INVALID_TOKEN', 'Invalid token type');
    }

    const rows = await this.db.query<RowDataPacket[]>(
      `SELECT u.id, u.email, u.full_name, u.role, u.status,
              COALESCE(m.id, ms.merchant_id) AS merchant_id
       FROM users u
       LEFT JOIN merchants m ON m.owner_user_id = u.id
       LEFT JOIN merchant_staff ms ON ms.user_id = u.id AND ms.is_active = 1
       WHERE u.id = ?
       LIMIT 1`,
      [claims.sub],
    );

    const userRow = rows[0];
    if (!userRow) {
      throw Errors.unauthorized('USER_NOT_FOUND', 'User account no longer exists');
    }
    if (userRow.status !== 'ACTIVE') {
      throw Errors.forbidden('ACCOUNT_SUSPENDED', 'Account has been suspended');
    }

    if (userRow.role === 'ADMIN') requireAdminSession(this.config, String(userRow.id), claims.adminFactor);
    req.user = {
      id: String(userRow.id),
      email: String(userRow.email),
      fullName: String(userRow.full_name),
      role: userRow.role as UserRole,
      merchantId: userRow.merchant_id ? String(userRow.merchant_id) : null,
    };

    const requiredRoles = this.reflector.getAllAndOverride<UserRole[]>(
      ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (requiredRoles && requiredRoles.length > 0) {
      if (!requiredRoles.includes(req.user.role)) {
        throw Errors.forbidden(
          'INSUFFICIENT_ROLE',
          `Requires one of roles: ${requiredRoles.join(', ')}`,
        );
      }
    }

    return true;
  }
}
