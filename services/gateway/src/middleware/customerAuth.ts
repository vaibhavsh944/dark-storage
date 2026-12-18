import { Request, Response, NextFunction } from 'express';
import { DomainError, CustomerProfileDto } from '@dark-storage/shared';
import { callEngine3 } from '../clients/engine3.js';

declare global {
  namespace Express {
    interface Request {
      customer?: CustomerProfileDto;
      principalType?: 'staff' | 'customer';
    }
  }
}

export async function customerAuthMiddleware(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const authHeader = req.headers.authorization;
    let token: string | undefined;

    if (authHeader && authHeader.startsWith('Bearer ')) {
      token = authHeader.substring(7).trim();
    } else if (req.headers['x-customer-session']) {
      token = String(req.headers['x-customer-session']).trim();
    }

    if (!token) {
      throw new DomainError('CUSTOMER_AUTH_REQUIRED', 'Missing or invalid customer session token');
    }

    // Reject internal staff JWT tokens immediately - customers use opaque session tokens
    if (token.split('.').length === 3) {
      throw new DomainError('CUSTOMER_AUTH_REQUIRED', 'Staff JWT token cannot be used for customer authentication');
    }

    const result = await callEngine3<{ ok: boolean; customer: CustomerProfileDto }>({
      method: 'POST',
      path: '/internal/v1/customer/auth/verify-session',
      body: { token },
      requestId: req.requestId
    });

    if (result.status !== 200 || !result.data?.customer) {
      throw new DomainError('CUSTOMER_AUTH_REQUIRED', 'Customer session is invalid or expired');
    }

    req.customer = result.data.customer;
    req.principalType = 'customer';
    req.user = undefined; // Never populate staff user on customer session
    next();
  } catch (err: any) {
    if (err instanceof DomainError) {
      next(err);
      return;
    }
    next(new DomainError('CUSTOMER_AUTH_REQUIRED', 'Invalid or expired customer session'));
  }
}
