import { Router, Request, Response, NextFunction } from 'express';
import Database from 'better-sqlite3';
import { DomainError, customerCheckoutSchema } from '@dark-storage/shared';
import {
  createCustomerOrder,
  listCustomerOrders,
  getCustomerOrder,
  cancelCustomerOrder
} from '../domain/customerOrdersRepo.js';

export function createCustomerOrdersRouter(db: Database.Database): Router {
  const router = Router();

  // POST /internal/v1/customer/orders - Place customer order
  router.post('/', (req: Request, res: Response, next: NextFunction) => {
    try {
      const customerId = Number(req.headers['x-customer-id'] || req.body.customerId);
      if (!customerId || isNaN(customerId)) {
        throw new DomainError('CUSTOMER_AUTH_REQUIRED', 'Customer identity required');
      }

      const idempotencyKey =
        (req.headers['x-idempotency-key'] as string) ||
        (req.headers['idempotency-key'] as string) ||
        undefined;

      const parsed = customerCheckoutSchema.parse(req.body);

      const order = createCustomerOrder(db, {
        customerId,
        addressId: parsed.addressId,
        items: parsed.items,
        deliveryInstructions: parsed.deliveryInstructions,
        idempotencyKey
      });

      res.status(201).json(order);
    } catch (err) {
      next(err);
    }
  });

  // GET /internal/v1/customer/orders - List customer's orders
  router.get('/', (req: Request, res: Response, next: NextFunction) => {
    try {
      const customerId = Number(req.headers['x-customer-id'] || req.query.customerId);
      if (!customerId || isNaN(customerId)) {
        throw new DomainError('CUSTOMER_AUTH_REQUIRED', 'Customer identity required');
      }

      const orders = listCustomerOrders(db, customerId);
      res.json({ orders });
    } catch (err) {
      next(err);
    }
  });

  // GET /internal/v1/customer/orders/:ref - Get single customer order details
  router.get('/:ref', (req: Request, res: Response, next: NextFunction) => {
    try {
      const customerId = Number(req.headers['x-customer-id'] || req.query.customerId);
      if (!customerId || isNaN(customerId)) {
        throw new DomainError('CUSTOMER_AUTH_REQUIRED', 'Customer identity required');
      }

      const order = getCustomerOrder(db, customerId, req.params.ref);
      res.json({ order });
    } catch (err) {
      next(err);
    }
  });

  // POST /internal/v1/customer/orders/:ref/cancel - Customer cancel order
  router.post('/:ref/cancel', (req: Request, res: Response, next: NextFunction) => {
    try {
      const customerId = Number(req.headers['x-customer-id'] || req.body.customerId);
      if (!customerId || isNaN(customerId)) {
        throw new DomainError('CUSTOMER_AUTH_REQUIRED', 'Customer identity required');
      }

      const order = cancelCustomerOrder(db, customerId, req.params.ref, req.body.reason);
      res.json({ order, message: 'Order cancelled successfully' });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
