import { Router, Request, Response, NextFunction } from 'express';
import Database from 'better-sqlite3';
import {
  listSellableStorefrontProducts,
  getStorefrontProductBySlug,
  searchRequestableItems,
  updateStorefrontProduct,
  listCustomerAddresses,
  createCustomerAddress,
  updateCustomerAddress,
  deleteCustomerAddress
} from '../domain/storefrontRepo.js';

export function createStorefrontRouter(db: Database.Database): Router {
  const router = Router();

  // GET /internal/v1/storefront/catalog
  router.get('/internal/v1/storefront/catalog', (req: Request, res: Response, next: NextFunction) => {
    try {
      const { q, category, limit, cursor } = req.query;
      const products = listSellableStorefrontProducts(db, {
        q: q ? String(q) : undefined,
        category: category ? String(category) : undefined,
        limit: limit ? Number(limit) : 50,
        cursor: cursor ? String(cursor) : undefined
      });
      res.json({ products });
    } catch (err) {
      next(err);
    }
  });

  // GET /internal/v1/storefront/products/:slug
  router.get('/internal/v1/storefront/products/:slug', (req: Request, res: Response, next: NextFunction) => {
    try {
      const product = getStorefrontProductBySlug(db, req.params.slug);
      res.json(product);
    } catch (err) {
      next(err);
    }
  });

  // GET /internal/v1/storefront/requestable-items
  router.get('/internal/v1/storefront/requestable-items', (req: Request, res: Response, next: NextFunction) => {
    try {
      const q = req.query.q ? String(req.query.q) : '';
      const items = searchRequestableItems(db, q);
      res.json({ items });
    } catch (err) {
      next(err);
    }
  });

  // PUT /internal/v1/storefront/products/:sku (Manager only)
  router.put('/internal/v1/storefront/products/:sku', (req: Request, res: Response, next: NextFunction) => {
    try {
      const updated = updateStorefrontProduct(db, req.params.sku, req.body);
      res.json(updated);
    } catch (err) {
      next(err);
    }
  });

  // Customer Addresses
  // GET /internal/v1/customer/:customerId/addresses
  router.get('/internal/v1/customer/:customerId/addresses', (req: Request, res: Response, next: NextFunction) => {
    try {
      const addresses = listCustomerAddresses(db, Number(req.params.customerId));
      res.json({ addresses });
    } catch (err) {
      next(err);
    }
  });

  // POST /internal/v1/customer/:customerId/addresses
  router.post('/internal/v1/customer/:customerId/addresses', (req: Request, res: Response, next: NextFunction) => {
    try {
      const address = createCustomerAddress(db, Number(req.params.customerId), req.body);
      res.status(201).json(address);
    } catch (err) {
      next(err);
    }
  });

  // PUT /internal/v1/customer/:customerId/addresses/:addressId
  router.put('/internal/v1/customer/:customerId/addresses/:addressId', (req: Request, res: Response, next: NextFunction) => {
    try {
      const address = updateCustomerAddress(
        db,
        Number(req.params.customerId),
        Number(req.params.addressId),
        req.body
      );
      res.json(address);
    } catch (err) {
      next(err);
    }
  });

  // DELETE /internal/v1/customer/:customerId/addresses/:addressId
  router.delete('/internal/v1/customer/:customerId/addresses/:addressId', (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = deleteCustomerAddress(
        db,
        Number(req.params.customerId),
        Number(req.params.addressId)
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
