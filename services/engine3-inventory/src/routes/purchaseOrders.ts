import { Router, Request, Response, NextFunction } from 'express';
import Database from 'better-sqlite3';
import { AppError } from '@dark-storage/shared';
import {
  createPurchaseOrder,
  getPurchaseOrders,
  getPurchaseOrder,
  cancelPurchaseOrder
} from '../domain/purchaseOrdersRepo.js';

function extractActor(req: Request) {
  const actorId = req.headers['x-actor-id'] ? Number(req.headers['x-actor-id']) : ((req.actor as any)?.id || 1);
  const actorRole = (req.headers['x-actor-role'] as string) || (req.actor as any)?.role || 'MANAGER';
  const username = (req.headers['x-actor-username'] as string) || (req.actor as any)?.username || (req.actor as any)?.display_name || (req.actor as any)?.name || 'manager1';
  return { id: actorId, role: actorRole, username, name: username };
}

export function createPurchaseOrdersRouter(db: Database.Database): Router {
  const router = Router();

  // POST /internal/v1/purchase-orders
  router.post('/', (req: Request, res: Response, next: NextFunction) => {
    try {
      const actor = extractActor(req);
      const result = createPurchaseOrder(db, req.body, actor);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  // GET /internal/v1/purchase-orders
  router.get('/', (req: Request, res: Response, next: NextFunction) => {
    try {
      const statusFilter = req.query.status as string | undefined;
      const results = getPurchaseOrders(db, statusFilter);
      res.json(results);
    } catch (err) {
      next(err);
    }
  });

  // GET /internal/v1/purchase-orders/:ref
  router.get('/:ref', (req: Request, res: Response, next: NextFunction) => {
    try {
      const po = getPurchaseOrder(db, req.params.ref);
      if (!po) {
        throw new AppError('NOT_FOUND', 404, `Purchase order ${req.params.ref} not found`);
      }
      res.json(po);
    } catch (err) {
      next(err);
    }
  });

  // POST /internal/v1/purchase-orders/:ref/cancel
  router.post('/:ref/cancel', (req: Request, res: Response, next: NextFunction) => {
    try {
      const actor = extractActor(req);
      const result = cancelPurchaseOrder(db, req.params.ref, actor);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
