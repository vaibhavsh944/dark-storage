import { Router, Request, Response, NextFunction } from 'express';
import Database from 'better-sqlite3';
import { executeRtv, listRtvRecords, getQuarantineInventory } from '../domain/rtvRepo.js';

function extractActor(req: Request) {
  const actorId = req.headers['x-actor-id'] ? Number(req.headers['x-actor-id']) : ((req.actor as any)?.id || 1);
  const actorRole = (req.headers['x-actor-role'] as string) || (req.actor as any)?.role || 'OPERATOR';
  const username = (req.headers['x-actor-username'] as string) || (req.actor as any)?.username || (req.actor as any)?.display_name || (req.actor as any)?.name || 'operator1';
  return { id: actorId, role: actorRole, username, name: username };
}

export function createRtvRouter(db: Database.Database): Router {
  const router = Router();

  // POST /internal/v1/rtv
  router.post('/', (req: Request, res: Response, next: NextFunction) => {
    try {
      const actor = extractActor(req);
      const result = executeRtv(db, req.body, actor);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  // GET /internal/v1/rtv/quarantine (MUST be before /)
  router.get('/quarantine', (req: Request, res: Response, next: NextFunction) => {
    try {
      const items = getQuarantineInventory(db);
      res.json(items);
    } catch (err) {
      next(err);
    }
  });

  // GET /internal/v1/rtv
  router.get('/', (req: Request, res: Response, next: NextFunction) => {
    try {
      const records = listRtvRecords(db);
      res.json(records);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
