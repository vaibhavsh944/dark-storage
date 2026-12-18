import { Router, Request, Response, NextFunction } from 'express';
import {
  reviewCustomerItemRequestSchema,
  linkReplenishmentSchema,
  linkPOSchema,
  CustomerItemRequestDto
} from '@dark-storage/shared';
import { authMiddleware } from '../middleware/auth.js';
import { requirePerm } from '../middleware/rbac.js';
import { callEngine3 } from '../clients/engine3.js';

export const internalCustomerRequestsRouter = Router();

// Staff authentication required for all internal demand routes
internalCustomerRequestsRouter.use(authMiddleware);

// GET /api/internal/customer-item-requests (customerrequest:view)
internalCustomerRequestsRouter.get(
  '/',
  requirePerm('customerrequest:view'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const queryParams = new URLSearchParams();
      if (req.query.status) queryParams.set('status', String(req.query.status));
      if (req.query.sku) queryParams.set('sku', String(req.query.sku));

      const path = `/internal/v1/customer-requests/internal-queue${queryParams.toString() ? '?' + queryParams.toString() : ''}`;
      const result = await callEngine3<{ requests: CustomerItemRequestDto[] }>({
        method: 'GET',
        path,
        actor: req.user,
        requestId: req.requestId
      });

      res.status(result.status).json(result.data);
    } catch (err) {
      next(err);
    }
  }
);

// POST /api/internal/customer-item-requests/:ref/review (customerrequest:review)
internalCustomerRequestsRouter.post(
  '/:ref/review',
  requirePerm('customerrequest:review'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = reviewCustomerItemRequestSchema.parse(req.body);
      const result = await callEngine3<CustomerItemRequestDto>({
        method: 'POST',
        path: `/internal/v1/customer-requests/internal-queue/${req.params.ref}/review`,
        body: {
          ...parsed,
          actorId: req.user!.id
        },
        actor: req.user,
        requestId: req.requestId
      });

      res.status(result.status).json(result.data);
    } catch (err) {
      next(err);
    }
  }
);

// POST /api/internal/customer-item-requests/:ref/link-replenishment (customerrequest:link_supply)
internalCustomerRequestsRouter.post(
  '/:ref/link-replenishment',
  requirePerm('customerrequest:link_supply'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = linkReplenishmentSchema.parse(req.body);
      const result = await callEngine3<CustomerItemRequestDto>({
        method: 'POST',
        path: `/internal/v1/customer-requests/internal-queue/${req.params.ref}/link-replenishment`,
        body: {
          ...parsed,
          actorId: req.user!.id
        },
        actor: req.user,
        requestId: req.requestId
      });

      res.status(result.status).json(result.data);
    } catch (err) {
      next(err);
    }
  }
);

// POST /api/internal/customer-item-requests/:ref/link-po (customerrequest:link_supply)
internalCustomerRequestsRouter.post(
  '/:ref/link-po',
  requirePerm('customerrequest:link_supply'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = linkPOSchema.parse(req.body);
      const result = await callEngine3<CustomerItemRequestDto>({
        method: 'POST',
        path: `/internal/v1/customer-requests/internal-queue/${req.params.ref}/link-po`,
        body: {
          ...parsed,
          actorId: req.user!.id
        },
        actor: req.user,
        requestId: req.requestId
      });

      res.status(result.status).json(result.data);
    } catch (err) {
      next(err);
    }
  }
);

// POST /api/internal/customer-item-requests/:ref/close (customerrequest:review)
internalCustomerRequestsRouter.post(
  '/:ref/close',
  requirePerm('customerrequest:review'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await callEngine3<CustomerItemRequestDto>({
        method: 'POST',
        path: `/internal/v1/customer-requests/internal-queue/${req.params.ref}/close`,
        body: {
          note: req.body?.note,
          actorId: req.user!.id
        },
        actor: req.user,
        requestId: req.requestId
      });

      res.status(result.status).json(result.data);
    } catch (err) {
      next(err);
    }
  }
);
