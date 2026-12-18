import { Router, Request, Response, NextFunction } from 'express';
import {
  customerRegisterSchema,
  customerLoginSchema,
  customerGoogleAuthSchema,
  customerLinkGoogleSchema,
  CustomerAuthResponse,
  CustomerProfileDto
} from '@dark-storage/shared';
import { callEngine3 } from '../clients/engine3.js';
import { createRateLimiter } from '../middleware/rateLimiter.js';
import { customerAuthMiddleware } from '../middleware/customerAuth.js';
import { verifyGoogleIdToken } from '../utils/googleAuth.js';

export const customerAuthRouter = Router();

// Rate limit: 20 auth attempts per minute per IP
const authLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 20,
  message: 'Too many authentication attempts. Please try again in a minute.',
  code: 'AUTH_RATE_LIMIT_EXCEEDED'
});

// POST /api/customer/auth/register
customerAuthRouter.post('/register', authLimiter, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = customerRegisterSchema.parse(req.body);

    const result = await callEngine3<CustomerAuthResponse>({
      method: 'POST',
      path: '/internal/v1/customer/auth/register',
      body: parsed,
      requestId: req.requestId
    });

    res.status(result.status).json({
      ...result.data,
      sessionToken: result.data.token,
      token: result.data.token
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/customer/auth/login
customerAuthRouter.post('/login', authLimiter, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = customerLoginSchema.parse(req.body);

    const result = await callEngine3<CustomerAuthResponse>({
      method: 'POST',
      path: '/internal/v1/customer/auth/login',
      body: parsed,
      requestId: req.requestId
    });

    res.status(result.status).json({
      ...result.data,
      sessionToken: result.data.token,
      token: result.data.token
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/customer/auth/google
customerAuthRouter.post('/google', authLimiter, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = customerGoogleAuthSchema.parse(req.body);

    // Verify token claims and signature
    const verified = await verifyGoogleIdToken(parsed.credential, parsed.client_id);

    const result = await callEngine3<CustomerAuthResponse>({
      method: 'POST',
      path: '/internal/v1/customer/auth/google',
      body: {
        googleSub: verified.sub,
        email: verified.email,
        displayName: verified.name || verified.email.split('@')[0],
        emailVerified: verified.email_verified
      },
      requestId: req.requestId
    });

    res.status(result.status).json({
      ...result.data,
      sessionToken: result.data.token,
      token: result.data.token
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/customer/auth/link/google
customerAuthRouter.post(
  '/link/google',
  authLimiter,
  customerAuthMiddleware,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = customerLinkGoogleSchema.parse(req.body);
      const verified = await verifyGoogleIdToken(parsed.credential);

      const result = await callEngine3<{ ok: boolean; customer: CustomerProfileDto }>({
        method: 'POST',
        path: '/internal/v1/customer/auth/link-google',
        body: {
          customerId: req.customer!.id,
          password: parsed.password,
          googleSub: verified.sub
        },
        requestId: req.requestId
      });

      res.status(result.status).json(result.data);
    } catch (err) {
      next(err);
    }
  }
);

// POST /api/customer/auth/logout
customerAuthRouter.post('/logout', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const authHeader = req.headers.authorization;
    let token: string | undefined;

    if (authHeader && authHeader.startsWith('Bearer ')) {
      token = authHeader.substring(7).trim();
    } else if (req.headers['x-customer-session']) {
      token = String(req.headers['x-customer-session']).trim();
    }

    if (token) {
      await callEngine3({
        method: 'POST',
        path: '/internal/v1/customer/auth/logout',
        body: { token },
        requestId: req.requestId
      });
    }

    res.json({ ok: true, message: 'Logged out successfully' });
  } catch (err) {
    next(err);
  }
});

// GET /api/customer/auth/me
customerAuthRouter.get('/me', customerAuthMiddleware, (req: Request, res: Response) => {
  res.json({ customer: req.customer });
});
