import { Router, Request, Response, NextFunction } from 'express';
import { authMiddleware } from '../middleware/auth.js';
import { requirePerm } from '../middleware/rbac.js';
import { callEngine3 } from '../clients/engine3.js';

export const reslotRouter = Router();

reslotRouter.use(authMiddleware);

// POST /api/reslot/simulate (reslot:simulate - MANAGER only)
reslotRouter.post('/simulate', requirePerm('reslot:simulate'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const actor = req.user
      ? { id: req.user.id, role: req.user.role, username: req.user.username, display_name: req.user.name }
      : null;

    const result = await callEngine3({
      method: 'POST',
      path: '/internal/v1/reslot/simulate',
      body: req.body,
      requestId: req.requestId,
      actor
    });

    res.status(result.status).json(result.data);
  } catch (err) {
    next(err);
  }
});

// POST /api/reslot/:ref/approve (reslot:approve - MANAGER only)
reslotRouter.post('/:ref/approve', requirePerm('reslot:approve'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const actor = req.user
      ? { id: req.user.id, role: req.user.role, username: req.user.username, display_name: req.user.name }
      : null;

    const result = await callEngine3({
      method: 'POST',
      path: `/internal/v1/reslot/${encodeURIComponent(req.params.ref)}/approve`,
      body: req.body,
      requestId: req.requestId,
      actor
    });

    res.status(result.status).json(result.data);
  } catch (err) {
    next(err);
  }
});

// GET /api/reslot/:ref (reslot:simulate - MANAGER only)
reslotRouter.get('/:ref', requirePerm('reslot:simulate'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const actor = req.user
      ? { id: req.user.id, role: req.user.role, username: req.user.username, display_name: req.user.name }
      : null;

    const result = await callEngine3({
      method: 'GET',
      path: `/internal/v1/reslot/${encodeURIComponent(req.params.ref)}`,
      requestId: req.requestId,
      actor
    });

    res.status(result.status).json(result.data);
  } catch (err) {
    next(err);
  }
});

// GET /api/reslot (reslot:simulate - MANAGER only)
reslotRouter.get('/', requirePerm('reslot:simulate'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const actor = req.user
      ? { id: req.user.id, role: req.user.role, username: req.user.username, display_name: req.user.name }
      : null;

    const queryParams = new URLSearchParams(req.query as Record<string, string>);

    const result = await callEngine3({
      method: 'GET',
      path: `/internal/v1/reslot?${queryParams.toString()}`,
      requestId: req.requestId,
      actor
    });

    res.status(result.status).json(result.data);
  } catch (err) {
    next(err);
  }
});
