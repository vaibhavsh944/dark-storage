import { Router, Request, Response, NextFunction } from 'express';
import {
  storefrontProductQuerySchema,
  updateStorefrontProductSchema,
  StorefrontProductDto
} from '@dark-storage/shared';
import { callEngine3 } from '../clients/engine3.js';
import { authMiddleware } from '../middleware/auth.js';
import { requirePerm } from '../middleware/rbac.js';

export const storefrontRouter = Router();

// GET /api/storefront/catalog (Public)
storefrontRouter.get('/catalog', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = storefrontProductQuerySchema.parse(req.query);
    const qParams = new URLSearchParams();
    if (parsed.q) qParams.set('q', parsed.q);
    if (parsed.category) qParams.set('category', parsed.category);
    if (parsed.limit) qParams.set('limit', String(parsed.limit));
    if (parsed.cursor) qParams.set('cursor', parsed.cursor);

    const result = await callEngine3<{ products: StorefrontProductDto[] }>({
      method: 'GET',
      path: `/internal/v1/storefront/catalog?${qParams.toString()}`,
      requestId: req.requestId
    });

    res.status(result.status).json(result.data);
  } catch (err) {
    next(err);
  }
});

// GET /api/storefront/products/:slug (Public)
storefrontRouter.get('/products/:slug', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await callEngine3<StorefrontProductDto>({
      method: 'GET',
      path: `/internal/v1/storefront/products/${encodeURIComponent(req.params.slug)}`,
      requestId: req.requestId
    });

    res.status(result.status).json(result.data);
  } catch (err) {
    next(err);
  }
});

// GET /api/storefront/requestable-items (Public / Customer)
storefrontRouter.get('/requestable-items', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const q = req.query.q ? String(req.query.q) : '';
    const result = await callEngine3<{ items: any[] }>({
      method: 'GET',
      path: `/internal/v1/storefront/requestable-items?q=${encodeURIComponent(q)}`,
      requestId: req.requestId
    });

    res.status(result.status).json(result.data);
  } catch (err) {
    next(err);
  }
});

// PUT /api/storefront/products/:sku (Manager Only - storefront:manage)
storefrontRouter.put(
  '/products/:sku',
  authMiddleware,
  requirePerm('storefront:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = updateStorefrontProductSchema.parse(req.body);

      const result = await callEngine3<StorefrontProductDto>({
        method: 'PUT',
        path: `/internal/v1/storefront/products/${encodeURIComponent(req.params.sku)}`,
        body: parsed,
        requestId: req.requestId,
        actor: { id: req.user!.id, role: req.user!.role }
      });

      res.status(result.status).json(result.data);
    } catch (err) {
      next(err);
    }
  }
);
