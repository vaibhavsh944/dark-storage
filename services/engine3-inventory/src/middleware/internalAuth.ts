import { Request, Response, NextFunction } from 'express';
import { ROLE_PERMISSIONS, Role } from '@dark-storage/shared';
import { config } from '../config.js';

export interface InternalActor {
  id: number;
  role: string;
  permissions: string[];
}

declare global {
  namespace Express {
    interface Request {
      requestId?: string;
      actor?: InternalActor | null;
    }
  }
}

export function internalAuth(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
  const token = req.headers['x-internal-token'] || bearerToken;
  const requestId = (req.headers['x-request-id'] as string) || crypto.randomUUID();
  req.requestId = requestId;

  if (!token || token !== config.INTERNAL_TOKEN) {
    res.status(401).json({
      error: {
        code: 'UNAUTHENTICATED',
        message: 'Invalid or missing internal token',
        request_id: requestId
      }
    });
    return;
  }

  const actorIdHeader = req.headers['x-actor-id'];
  const actorRoleHeader = req.headers['x-actor-role'];

  if (actorIdHeader && actorRoleHeader) {
    const role = actorRoleHeader as string;
    const permissions = (ROLE_PERMISSIONS[role as Role] ? [...ROLE_PERMISSIONS[role as Role]] : []);
    req.actor = {
      id: parseInt(actorIdHeader as string, 10),
      role,
      permissions
    };
  } else {
    req.actor = null;
  }

  next();
}

export function requireInternalPerm(perm: string | readonly string[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.actor) {
      res.status(401).json({
        error: {
          code: 'UNAUTHENTICATED',
          message: 'Actor identification required',
          request_id: req.requestId
        }
      });
      return;
    }

    const perms = Array.isArray(perm) ? perm : [perm];
    const hasPerm = perms.some((p) => req.actor!.permissions.includes(p));

    if (!hasPerm) {
      res.status(403).json({
        error: {
          code: 'FORBIDDEN',
          message: `Role ${req.actor.role} does not have required permission: ${perms.join(' or ')}`,
          request_id: req.requestId
        }
      });
      return;
    }

    next();
  };
}
