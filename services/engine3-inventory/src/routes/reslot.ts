import { Router, Request, Response, NextFunction } from 'express';
import Database from 'better-sqlite3';
import { AppError } from '@dark-storage/shared';
import {
  simulateReslot,
  approveReslotRun,
  getReslotRun,
  listReslotRuns
} from '../domain/reslotRepo.js';

function extractActor(req: Request) {
  const actorId = req.headers['x-actor-id'] ? Number(req.headers['x-actor-id']) : (req.actor?.id || 1);
  const actorRole = (req.headers['x-actor-role'] as string) || req.actor?.role || 'MANAGER';
  const username = (req.headers['x-actor-username'] as string) || (req.actor as any)?.username || (req.actor as any)?.display_name || (req.actor as any)?.name || 'manager1';
  return { id: actorId, role: actorRole, username, name: username };
}

export function createReslotRouter(db: Database.Database): Router {
  const router = Router();

  // POST /internal/v1/reslot/simulate
  router.post('/internal/v1/reslot/simulate', (req: Request, res: Response, next: NextFunction) => {
    try {
      const actor = extractActor(req);
      const result = simulateReslot(db, actor, req.body);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // POST /internal/v1/reslot/:ref/approve
  router.post('/internal/v1/reslot/:ref/approve', (req: Request, res: Response, next: NextFunction) => {
    try {
      const { ref } = req.params;
      const actor = extractActor(req);
      const result = approveReslotRun(db, ref, actor);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // GET /internal/v1/reslot/:ref
  router.get('/internal/v1/reslot/:ref', (req: Request, res: Response, next: NextFunction) => {
    try {
      const { ref } = req.params;
      const run = getReslotRun(db, ref);
      if (!run) {
        throw new AppError('NOT_FOUND', 404, `Re-slot run ${ref} not found`);
      }
      res.json(run);
    } catch (err) {
      next(err);
    }
  });

  // GET /internal/v1/reslot
  router.get('/internal/v1/reslot', (req: Request, res: Response, next: NextFunction) => {
    try {
      const status = req.query.status as string | undefined;
      const runs = listReslotRuns(db, status);
      res.json({ items: runs, total: runs.length });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
