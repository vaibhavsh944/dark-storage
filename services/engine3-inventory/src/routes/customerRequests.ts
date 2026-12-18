import { Router, Request, Response, NextFunction } from 'express';
import Database from 'better-sqlite3';
import {
  DomainError,
  createCustomerItemRequestSchema,
  suggestCustomerItemRequestSchema,
  reviewCustomerItemRequestSchema,
  linkReplenishmentSchema,
  linkPOSchema
} from '@dark-storage/shared';
import {
  createCustomerItemRequest,
  suggestCustomerItem,
  listCustomerItemRequests,
  getCustomerItemRequest,
  listInternalItemRequests,
  reviewItemRequest,
  linkReplenishmentTask,
  linkPurchaseOrder,
  closeItemRequest,
  checkAndRestockRequests
} from '../domain/customerRequestsRepo.js';

export function createCustomerRequestsRouter(db: Database.Database): Router {
  const router = Router();

  // POST /internal/v1/customer/item-requests - Customer request out-of-stock item
  router.post('/item-requests', (req: Request, res: Response, next: NextFunction) => {
    try {
      const customerId = Number(req.headers['x-customer-id'] || req.body.customerId);
      if (!customerId || isNaN(customerId)) {
        throw new DomainError('CUSTOMER_AUTH_REQUIRED', 'Customer identity required');
      }

      const parsed = createCustomerItemRequestSchema.parse(req.body);
      const result = createCustomerItemRequest(db, {
        customerId,
        sku: parsed.sku,
        requestedQty: parsed.requestedQty,
        customerNote: parsed.customerNote
      });

      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  // POST /internal/v1/customer/item-requests/suggest - Customer suggest new product
  router.post('/item-requests/suggest', (req: Request, res: Response, next: NextFunction) => {
    try {
      const customerId = Number(req.headers['x-customer-id'] || req.body.customerId);
      if (!customerId || isNaN(customerId)) {
        throw new DomainError('CUSTOMER_AUTH_REQUIRED', 'Customer identity required');
      }

      const parsed = suggestCustomerItemRequestSchema.parse(req.body);
      const result = suggestCustomerItem(db, {
        customerId,
        name: parsed.name,
        description: parsed.description,
        requestedQty: parsed.requestedQty,
        customerNote: parsed.customerNote
      });

      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  // GET /internal/v1/customer/item-requests - List current customer's requests
  router.get('/item-requests', (req: Request, res: Response, next: NextFunction) => {
    try {
      const customerId = Number(req.headers['x-customer-id'] || req.query.customerId);
      if (!customerId || isNaN(customerId)) {
        throw new DomainError('CUSTOMER_AUTH_REQUIRED', 'Customer identity required');
      }

      const requests = listCustomerItemRequests(db, customerId);
      res.json({ requests });
    } catch (err) {
      next(err);
    }
  });

  // GET /internal/v1/customer/item-requests/:ref - Single customer request and event timeline
  router.get('/item-requests/:ref', (req: Request, res: Response, next: NextFunction) => {
    try {
      const customerId = Number(req.headers['x-customer-id'] || req.query.customerId);
      if (!customerId || isNaN(customerId)) {
        throw new DomainError('CUSTOMER_AUTH_REQUIRED', 'Customer identity required');
      }

      const requestItem = getCustomerItemRequest(db, customerId, req.params.ref);
      res.json({ request: requestItem });
    } catch (err) {
      next(err);
    }
  });

  // Staff endpoints:
  // GET /internal/v1/internal/customer-item-requests
  router.get('/internal-queue', (req: Request, res: Response, next: NextFunction) => {
    try {
      const filter = {
        status: req.query.status as string | undefined,
        sku: req.query.sku as string | undefined
      };
      const requests = listInternalItemRequests(db, filter);
      res.json({ requests });
    } catch (err) {
      next(err);
    }
  });

  // POST /internal/v1/internal/customer-item-requests/:ref/review
  router.post('/internal-queue/:ref/review', (req: Request, res: Response, next: NextFunction) => {
    try {
      const actorId = Number(req.headers['x-actor-id'] || req.body.actorId || 1);
      const parsed = reviewCustomerItemRequestSchema.parse(req.body);
      const result = reviewItemRequest(db, req.params.ref, actorId, parsed);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // POST /internal/v1/internal/customer-item-requests/:ref/link-replenishment
  router.post('/internal-queue/:ref/link-replenishment', (req: Request, res: Response, next: NextFunction) => {
    try {
      const actorId = Number(req.headers['x-actor-id'] || req.body.actorId || 1);
      const parsed = linkReplenishmentSchema.parse(req.body);
      const result = linkReplenishmentTask(db, req.params.ref, actorId, parsed.floorTaskRef, parsed.note);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // POST /internal/v1/internal/customer-item-requests/:ref/link-po
  router.post('/internal-queue/:ref/link-po', (req: Request, res: Response, next: NextFunction) => {
    try {
      const actorId = Number(req.headers['x-actor-id'] || req.body.actorId || 1);
      const parsed = linkPOSchema.parse(req.body);
      const result = linkPurchaseOrder(db, req.params.ref, actorId, parsed.poRef, parsed.note);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // POST /internal/v1/internal/customer-item-requests/:ref/close
  router.post('/internal-queue/:ref/close', (req: Request, res: Response, next: NextFunction) => {
    try {
      const actorId = Number(req.headers['x-actor-id'] || req.body.actorId || 1);
      const result = closeItemRequest(db, req.params.ref, actorId, req.body.note);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // POST /internal/v1/internal/customer-item-requests/check-restock/:sku
  router.post('/check-restock/:sku', (req: Request, res: Response, next: NextFunction) => {
    try {
      const updated = checkAndRestockRequests(db, req.params.sku);
      res.json({ restockedCount: updated });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
