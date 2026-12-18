import { Router, Request, Response, NextFunction } from 'express';
import Database from 'better-sqlite3';
import { AppError } from '@dark-storage/shared';
import {
  checkAndCreateReplenishment,
  executeReplenishmentTask
} from '../domain/replenishmentRepo.js';

function extractActor(req: Request) {
  const actorId = req.headers['x-actor-id'] ? Number(req.headers['x-actor-id']) : (req.actor?.id || 1);
  const actorRole = (req.headers['x-actor-role'] as string) || req.actor?.role || 'OPERATOR';
  const username = (req.headers['x-actor-username'] as string) || (req.actor as any)?.username || (req.actor as any)?.display_name || (req.actor as any)?.name || 'operator1';
  return { id: actorId, role: actorRole, username, name: username };
}

export function createReplenishmentRouter(db: Database.Database): Router {
  const router = Router();

  // POST /internal/v1/replenishment/check
  router.post('/internal/v1/replenishment/check', (req: Request, res: Response, next: NextFunction) => {
    try {
      const options = {
        binCode: req.body?.binCode || req.body?.bin_code,
        sku: req.body?.sku
      };
      const result = checkAndCreateReplenishment(db, options);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // POST /internal/v1/floor-tasks/:ref/replenish
  router.post('/internal/v1/floor-tasks/:ref/replenish', (req: Request, res: Response, next: NextFunction) => {
    try {
      const { ref } = req.params;
      const { fromScan, itemScan, toScan } = req.body;
      if (!fromScan || !itemScan || !toScan) {
        throw new AppError('VALIDATION_FAILED', 400, 'fromScan, itemScan, and toScan are required');
      }
      const actor = extractActor(req);

      const result = executeReplenishmentTask(db, ref, { fromScan, itemScan, toScan }, actor);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
