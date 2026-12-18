import { Request, Response, NextFunction } from 'express';
import { can, type Role, ROLE_PERMISSIONS, DomainError } from '@dark-storage/shared';

export function requirePerm(perm: string | readonly string[]): (req: Request, res: Response, next: NextFunction) => void {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) {
      throw new DomainError('UNAUTHENTICATED', 'Authentication required');
    }

    const userWithPerms = {
      role: req.user.role as Role,
      permissions: req.user.permissions ?? (req.user.role ? (ROLE_PERMISSIONS[req.user.role as Role] as readonly string[]) : [])
    };

    const perms = Array.isArray(perm) ? perm : [perm];
    const allowed = perms.some((p) => can(userWithPerms, p));

    if (!allowed) {
      throw new DomainError('FORBIDDEN', `Permission denied. Required: ${perms.join(' or ')}`);
    }

    next();
  };
}

export function rbacMiddleware(allowedRoles: Role[]): (req: Request, res: Response, next: NextFunction) => void {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) {
      throw new DomainError('UNAUTHENTICATED', 'Authentication required');
    }

    if (!allowedRoles.includes(req.user.role as Role)) {
      throw new DomainError('FORBIDDEN', `Role ${req.user.role} not permitted for this action`);
    }

    next();
  };
}
