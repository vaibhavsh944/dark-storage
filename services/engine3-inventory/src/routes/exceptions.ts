import { Router, Request, Response, NextFunction } from 'express';
import Database from 'better-sqlite3';
import { AppError } from '@dark-storage/shared';
import {
  reportPickException,
  getExceptions,
  requestCountForException,
  resolveException,
  getExceptionRates,
} from '../domain/exceptionsRepo.js';

function extractActor(req: Request) {
  const actorId = req.headers['x-actor-id'] ? Number(req.headers['x-actor-id']) : (req.actor?.id || 1);
  const actorRole = (req.headers['x-actor-role'] as string) || req.actor?.role || 'MANAGER';
  const username = (req.headers['x-actor-username'] as string) || (req.actor as any)?.username || (req.actor as any)?.display_name || (req.actor as any)?.name || 'manager1';
  return { id: actorId, role: actorRole, username, name: username };
}

export function createExceptionsRouter(db: Database.Database): Router {
  const router = Router();

  // POST /internal/v1/pick-stops/:stopRef/report-exception
  router.post('/internal/v1/pick-stops/:stopRef/report-exception', (req: Request, res: Response, next: NextFunction) => {
    try {
      const { stopRef } = req.params;
      const { kind, note } = req.body;
      if (!kind) {
        throw new AppError('VALIDATION_FAILED', 400, 'kind is required');
      }
      const actor = extractActor(req);

      const refreshedMission = reportPickException(db, stopRef, { kind, note }, actor);
      res.json(refreshedMission);
    } catch (err) {
      next(err);
    }
  });

  // GET /internal/v1/exceptions
  router.get('/internal/v1/exceptions', (req: Request, res: Response, next: NextFunction) => {
    try {
      const status = req.query.status as string | undefined;
      const data = getExceptions(db, status);
      res.json(data);
    } catch (err) {
      next(err);
    }
  });

  // GET /internal/v1/exceptions/:ref
  router.get('/internal/v1/exceptions/:ref', (req: Request, res: Response, next: NextFunction) => {
    try {
      const { ref } = req.params;
      const exc = db.prepare(`
        SELECT id, ref, exc_ref, mission_id, order_id, stop_id, bin_code, sku,
               exception_type, exception_type AS kind, expected_qty, actual_qty, notes,
               reported_by, reported_at, status, resolution, resolved_by, resolved_at,
               resolution_notes, escalated, due_at, count_task_ref, order_ref, resolution_reason
        FROM pick_exceptions
        WHERE ref = ? OR exc_ref = ? OR id = ?
      `).get(ref, ref, Number(ref) || -1) as any;

      if (!exc) {
        throw new AppError('NOT_FOUND', 404, `Exception ${ref} not found`);
      }
      res.json(exc);
    } catch (err) {
      next(err);
    }
  });

  // POST /internal/v1/exceptions/:ref/request-count
  router.post('/internal/v1/exceptions/:ref/request-count', (req: Request, res: Response, next: NextFunction) => {
    try {
      const { ref } = req.params;
      const { note } = req.body;
      const actor = extractActor(req);

      const result = requestCountForException(db, ref, note, actor);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // POST /internal/v1/exceptions/:ref/resolve
  router.post('/internal/v1/exceptions/:ref/resolve', (req: Request, res: Response, next: NextFunction) => {
    try {
      const { ref } = req.params;
      const { reasonCode, note, unfreeze } = req.body;
      if (!reasonCode) {
        throw new AppError('REASON_REQUIRED', 400, 'reasonCode is required to resolve exception');
      }
      const actor = extractActor(req);

      const result = resolveException(db, ref, { reasonCode, note, unfreeze }, actor);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // GET /internal/v1/exceptions/rates
  router.get('/internal/v1/exceptions/rates', (_req: Request, res: Response, next: NextFunction) => {
    try {
      const data = getExceptionRates(db);
      res.json(data);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
