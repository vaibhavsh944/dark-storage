import { Router, Request, Response, NextFunction } from 'express';
import {
  createCustomerItemRequestSchema,
  suggestCustomerItemRequestSchema,
  CustomerItemRequestDto
} from '@dark-storage/shared';
import { callEngine3 } from '../clients/engine3.js';
import { customerAuthMiddleware } from '../middleware/customerAuth.js';

export const customerRequestsRouter = Router();

// Require customer authentication on all customer-facing request routes
customerRequestsRouter.use(customerAuthMiddleware);

// POST /api/customer/item-requests
customerRequestsRouter.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const customerId = req.customer!.id;
    const parsed = createCustomerItemRequestSchema.parse(req.body);

    const result = await callEngine3<CustomerItemRequestDto>({
      method: 'POST',
      path: '/internal/v1/customer/item-requests',
      headers: {
        'x-customer-id': String(customerId)
      },
      body: {
        ...parsed,
        customerId
      },
      requestId: req.requestId
    });

    res.status(result.status).json(result.data);
  } catch (err) {
    next(err);
  }
});

// POST /api/customer/item-requests/suggest
customerRequestsRouter.post('/suggest', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const customerId = req.customer!.id;
    const parsed = suggestCustomerItemRequestSchema.parse(req.body);

    const result = await callEngine3<CustomerItemRequestDto>({
      method: 'POST',
      path: '/internal/v1/customer/item-requests/suggest',
      headers: {
        'x-customer-id': String(customerId)
      },
      body: {
        ...parsed,
        customerId
      },
      requestId: req.requestId
    });

    res.status(result.status).json(result.data);
  } catch (err) {
    next(err);
  }
});

// GET /api/customer/item-requests
customerRequestsRouter.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const customerId = req.customer!.id;
    const result = await callEngine3<{ requests: CustomerItemRequestDto[] }>({
      method: 'GET',
      path: '/internal/v1/customer/item-requests',
      headers: {
        'x-customer-id': String(customerId)
      },
      requestId: req.requestId
    });

    res.status(result.status).json(result.data);
  } catch (err) {
    next(err);
  }
});

// GET /api/customer/item-requests/:ref
customerRequestsRouter.get('/:ref', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const customerId = req.customer!.id;
    const result = await callEngine3<{ request: CustomerItemRequestDto }>({
      method: 'GET',
      path: `/internal/v1/customer/item-requests/${req.params.ref}`,
      headers: {
        'x-customer-id': String(customerId)
      },
      requestId: req.requestId
    });

    res.status(result.status).json(result.data);
  } catch (err) {
    next(err);
  }
});
