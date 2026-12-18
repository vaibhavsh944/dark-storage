import { Router, Request, Response, NextFunction } from 'express';
import { authMiddleware } from '../middleware/auth.js';
import { requirePerm } from '../middleware/rbac.js';
import { callEngine3 } from '../clients/engine3.js';

export const purchaseOrdersRouter = Router();

purchaseOrdersRouter.use(authMiddleware);

// POST /api/purchase-orders (po:create - MANAGER only)
purchaseOrdersRouter.post('/', requirePerm('po:create'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const actor = req.user
      ? { id: req.user.id, role: req.user.role, username: req.user.username, display_name: req.user.name }
      : null;

    const result = await callEngine3({
      method: 'POST',
      path: '/internal/v1/purchase-orders',
      body: req.body,
      requestId: req.requestId,
      actor,
    });

    res.status(result.status).json(result.data);
  } catch (err) {
    next(err);
  }
});

// GET /api/purchase-orders (po:view - MANAGER, OPERATOR)
purchaseOrdersRouter.get('/', requirePerm('po:view'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const query = new URLSearchParams(req.query as Record<string, string>).toString();
    const actor = req.user
      ? { id: req.user.id, role: req.user.role, username: req.user.username, display_name: req.user.name }
      : null;

    const result = await callEngine3({
      method: 'GET',
      path: `/internal/v1/purchase-orders?${query}`,
      requestId: req.requestId,
      actor,
    });

    res.status(result.status).json(result.data);
  } catch (err) {
    next(err);
  }
});

// GET /api/purchase-orders/:ref (po:view - MANAGER, OPERATOR)
purchaseOrdersRouter.get('/:ref', requirePerm('po:view'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const actor = req.user
      ? { id: req.user.id, role: req.user.role, username: req.user.username, display_name: req.user.name }
      : null;

    const result = await callEngine3({
      method: 'GET',
      path: `/internal/v1/purchase-orders/${encodeURIComponent(req.params.ref)}`,
      requestId: req.requestId,
      actor,
    });

    res.status(result.status).json(result.data);
  } catch (err) {
    next(err);
  }
});

// POST /api/purchase-orders/:ref/cancel (po:create - MANAGER only)
purchaseOrdersRouter.post('/:ref/cancel', requirePerm('po:create'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const actor = req.user
      ? { id: req.user.id, role: req.user.role, username: req.user.username, display_name: req.user.name }
      : null;

    const result = await callEngine3({
      method: 'POST',
      path: `/internal/v1/purchase-orders/${encodeURIComponent(req.params.ref)}/cancel`,
      body: req.body,
      requestId: req.requestId,
      actor,
    });

    res.status(result.status).json(result.data);
  } catch (err) {
    next(err);
  }
});
