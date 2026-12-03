import { UserRole } from '@dezzlr/shared';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  merchantId?: string | null;
}

export interface JwtAccessClaims {
  sub: string;
  email: string;
  fullName: string;
  role: UserRole;
  type: 'access';
}

export interface JwtRefreshClaims {
  sub: string;
  jti: string;
  familyId: string;
  type: 'refresh';
}
