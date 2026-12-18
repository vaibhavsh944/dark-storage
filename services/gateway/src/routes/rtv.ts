import { Router, Request, Response, NextFunction } from 'express';
import { authMiddleware } from '../middleware/auth.js';
import { requirePerm } from '../middleware/rbac.js';
import { callEngine3 } from '../clients/engine3.js';

export const rtvRouter = Router();

rtvRouter.use(authMiddleware);

// POST /api/rtv (rtv:execute - OPERATOR only)
rtvRouter.post('/', requirePerm('rtv:execute'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const actor = req.user
      ? { id: req.user.id, role: req.user.role, username: req.user.username, display_name: req.user.name }
      : null;

    const result = await callEngine3({
      method: 'POST',
      path: '/internal/v1/rtv',
      body: req.body,
      requestId: req.requestId,
      actor,
    });

    res.status(result.status).json(result.data);
  } catch (err) {
    next(err);
  }
});

// GET /api/rtv/quarantine (rtv:view - MANAGER, OPERATOR)
rtvRouter.get('/quarantine', requirePerm('rtv:view'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const actor = req.user
      ? { id: req.user.id, role: req.user.role, username: req.user.username, display_name: req.user.name }
      : null;

    const result = await callEngine3({
      method: 'GET',
      path: '/internal/v1/rtv/quarantine',
      requestId: req.requestId,
      actor,
    });

    res.status(result.status).json(result.data);
  } catch (err) {
    next(err);
  }
});

// GET /api/rtv (rtv:view - MANAGER, OPERATOR)
rtvRouter.get('/', requirePerm('rtv:view'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const actor = req.user
      ? { id: req.user.id, role: req.user.role, username: req.user.username, display_name: req.user.name }
      : null;

    const result = await callEngine3({
      method: 'GET',
      path: '/internal/v1/rtv',
      requestId: req.requestId,
      actor,
    });

    res.status(result.status).json(result.data);
  } catch (err) {
    next(err);
  }
});
