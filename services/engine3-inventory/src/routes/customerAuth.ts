import { Router, Request, Response, NextFunction } from 'express';
import Database from 'better-sqlite3';
import {
  registerLocalCustomer,
  loginLocalCustomer,
  loginOrRegisterGoogleCustomer,
  linkGoogleToExistingAccount,
  authenticateCustomerSession,
  revokeCustomerSession,
  getCustomerProfile
} from '../domain/customerAuthRepo.js';

export function createCustomerAuthRouter(db: Database.Database): Router {
  const router = Router();

  // POST /internal/v1/customer/auth/register
  router.post('/internal/v1/customer/auth/register', (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = registerLocalCustomer(db, req.body);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  // POST /internal/v1/customer/auth/login
  router.post('/internal/v1/customer/auth/login', (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = loginLocalCustomer(db, {
        ...req.body,
        ip: req.ip,
        userAgent: req.headers['user-agent']
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // POST /internal/v1/customer/auth/google
  router.post('/internal/v1/customer/auth/google', (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = loginOrRegisterGoogleCustomer(db, {
        ...req.body,
        ip: req.ip,
        userAgent: req.headers['user-agent']
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // POST /internal/v1/customer/auth/link-google
  router.post('/internal/v1/customer/auth/link-google', (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = linkGoogleToExistingAccount(db, req.body);
      res.json({ ok: true, customer: result });
    } catch (err) {
      next(err);
    }
  });

  // POST /internal/v1/customer/auth/verify-session
  router.post('/internal/v1/customer/auth/verify-session', (req: Request, res: Response, next: NextFunction) => {
    try {
      const { token } = req.body;
      const customer = authenticateCustomerSession(db, token);
      res.json({ ok: true, customer });
    } catch (err) {
      next(err);
    }
  });

  // POST /internal/v1/customer/auth/logout
  router.post('/internal/v1/customer/auth/logout', (req: Request, res: Response, next: NextFunction) => {
    try {
      const { token } = req.body;
      const result = revokeCustomerSession(db, token);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // GET /internal/v1/customer/auth/profile/:id
  router.get('/internal/v1/customer/auth/profile/:id', (req: Request, res: Response, next: NextFunction) => {
    try {
      const profile = getCustomerProfile(db, Number(req.params.id));
      res.json(profile);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
