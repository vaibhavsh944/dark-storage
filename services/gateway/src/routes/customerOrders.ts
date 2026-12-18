import { Router, Request, Response, NextFunction } from 'express';
import {
  DomainError,
  customerCheckoutSchema,
  CustomerOrderSummaryDto,
  CustomerOrderDetailDto
} from '@dark-storage/shared';
import { callEngine3 } from '../clients/engine3.js';
import { customerAuthMiddleware } from '../middleware/customerAuth.js';

export const customerOrdersRouter = Router();

// Protect all customer order endpoints with customerAuthMiddleware
customerOrdersRouter.use(customerAuthMiddleware);

// POST /api/customer/orders (Idempotent checkout)
customerOrdersRouter.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const customerId = req.customer!.id;
    const idempotencyKey =
      (req.headers['x-idempotency-key'] as string) ||
      (req.headers['idempotency-key'] as string) ||
      undefined;

    if (!idempotencyKey) {
      throw new DomainError('IDEMPOTENCY_KEY_REQUIRED', 'Idempotency-Key header is required for customer checkout');
    }

    const parsed = customerCheckoutSchema.parse(req.body);

    const headers: Record<string, string> = {
      'x-customer-id': String(customerId),
      'x-idempotency-key': idempotencyKey
    };

    const result = await callEngine3<CustomerOrderDetailDto>({
      method: 'POST',
      path: '/internal/v1/customer/orders',
      headers,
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

// GET /api/customer/orders (List current customer's orders)
customerOrdersRouter.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const customerId = req.customer!.id;
    const result = await callEngine3<{ orders: CustomerOrderSummaryDto[] }>({
      method: 'GET',
      path: '/internal/v1/customer/orders',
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

// GET /api/customer/orders/:ref (Get single order detail and tracking timeline)
customerOrdersRouter.get('/:ref', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const customerId = req.customer!.id;
    const result = await callEngine3<{ order: CustomerOrderDetailDto }>({
      method: 'GET',
      path: `/internal/v1/customer/orders/${req.params.ref}`,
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

// POST /api/customer/orders/:ref/cancel (Customer cancel order)
customerOrdersRouter.post('/:ref/cancel', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const customerId = req.customer!.id;
    const result = await callEngine3<{ order: CustomerOrderDetailDto; message: string }>({
      method: 'POST',
      path: `/internal/v1/customer/orders/${req.params.ref}/cancel`,
      headers: {
        'x-customer-id': String(customerId)
      },
      body: {
        customerId,
        reason: req.body?.reason || 'Customer requested online cancellation'
      },
      requestId: req.requestId
    });

    res.status(result.status).json(result.data);
  } catch (err) {
    next(err);
  }
});
