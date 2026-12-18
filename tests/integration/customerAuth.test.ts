import { describe, it, expect, beforeEach } from 'vitest';
import Database from 'better-sqlite3';
import express from 'express';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { makeTestDb } from '../helpers/db.js';
import {
  registerLocalCustomer,
  loginLocalCustomer,
  loginOrRegisterGoogleCustomer,
  linkGoogleToExistingAccount,
  authenticateCustomerSession,
  revokeCustomerSession,
  getCustomerProfile
} from '../../services/engine3-inventory/src/domain/customerAuthRepo.js';
import { createCustomerAuthRouter } from '../../services/engine3-inventory/src/routes/customerAuth.js';
import { verifyGoogleIdToken } from '../../services/gateway/src/utils/googleAuth.js';
import { createRateLimiter } from '../../services/gateway/src/middleware/rateLimiter.js';

describe('Phase CP1: Customer Identity and Authentication', () => {
  let db: Database.Database;
  let e3App: express.Express;

  beforeEach(() => {
    db = makeTestDb();
    e3App = express();
    e3App.use(express.json());
    e3App.use(createCustomerAuthRouter(db));
  });

  describe('1. Local Customer Registration (CP1-T1)', () => {
    it('registers a new customer with password >= 12 chars, hashes password with bcrypt, and creates a valid session', () => {
      const res = registerLocalCustomer(db, {
        email: 'Alice.Smith@Example.Com',
        password: 'ValidPassword123!',
        display_name: 'Alice Smith',
        phone: '+919876543210'
      });

      expect(res.token).toBeTruthy();
      expect(res.customer.id).toBeGreaterThan(0);
      expect(res.customer.email).toBe('alice.smith@example.com');
      expect(res.customer.display_name).toBe('Alice Smith');
      expect(res.customer.phone).toBe('+919876543210');
      expect(res.customer.status).toBe('ACTIVE');
      expect(res.customer.identities).toHaveLength(1);
      expect(res.customer.identities[0].provider).toBe('LOCAL');

      // Verify DB row: password_hash must be bcrypt ($2a$ or $2b$), never plaintext!
      const identity = db
        .prepare('SELECT password_hash FROM customer_auth_identities WHERE customer_id = ? AND provider = ?')
        .get(res.customer.id, 'LOCAL') as { password_hash: string };

      expect(identity.password_hash).toMatch(/^\$2[ab]\$\d+\$/);
      expect(identity.password_hash).not.toContain('ValidPassword123!');
    });

    it('rejects duplicate email registration with EMAIL_ALREADY_REGISTERED (409)', () => {
      registerLocalCustomer(db, {
        email: 'alice@example.com',
        password: 'ValidPassword123!',
        display_name: 'Alice'
      });

      expect(() => {
        registerLocalCustomer(db, {
          email: 'ALICE@EXAMPLE.COM', // Case-insensitive collision
          password: 'AnotherPassword123!',
          display_name: 'Alice Twin'
        });
      }).toThrowError(/EMAIL_ALREADY_REGISTERED|already exists/);
    });

    it('via HTTP endpoint POST /internal/v1/customer/auth/register', async () => {
      const res = await request(e3App)
        .post('/internal/v1/customer/auth/register')
        .send({
          email: 'bob@example.com',
          password: 'SecureBobPassword123!',
          display_name: 'Bob Jones'
        });

      expect(res.status).toBe(201);
      expect(res.body.token).toBeTruthy();
      expect(res.body.customer.email).toBe('bob@example.com');
    });
  });

  describe('2. Local Customer Login and Session Lifecycle (CP1-T2)', () => {
    beforeEach(() => {
      registerLocalCustomer(db, {
        email: 'charlie@example.com',
        password: 'CharliePassword123!',
        display_name: 'Charlie'
      });
    });

    it('authenticates with correct credentials and returns session token', () => {
      const loginRes = loginLocalCustomer(db, {
        email: 'CHARLIE@example.com',
        password: 'CharliePassword123!'
      });

      expect(loginRes.token).toBeTruthy();
      expect(loginRes.customer.email).toBe('charlie@example.com');

      // Verify session is active
      const profile = authenticateCustomerSession(db, loginRes.token);
      expect(profile.id).toBe(loginRes.customer.id);
      expect(profile.email).toBe('charlie@example.com');
    });

    it('rejects wrong password with UNAUTHENTICATED (401)', () => {
      expect(() => {
        loginLocalCustomer(db, {
          email: 'charlie@example.com',
          password: 'WrongPassword999!'
        });
      }).toThrowError(/UNAUTHENTICATED|Invalid email or password/);
    });

    it('rejects unknown email with UNAUTHENTICATED (401)', () => {
      expect(() => {
        loginLocalCustomer(db, {
          email: 'unknown@example.com',
          password: 'CharliePassword123!'
        });
      }).toThrowError(/UNAUTHENTICATED|Invalid email or password/);
    });

    it('rejects disabled account with CUSTOMER_ACCOUNT_DISABLED (403)', () => {
      db.prepare("UPDATE customer_accounts SET status = 'DISABLED' WHERE email_normalized = ?").run(
        'charlie@example.com'
      );

      expect(() => {
        loginLocalCustomer(db, {
          email: 'charlie@example.com',
          password: 'CharliePassword123!'
        });
      }).toThrowError(/CUSTOMER_ACCOUNT_DISABLED/);
    });

    it('logout revokes session token immediately', () => {
      const loginRes = loginLocalCustomer(db, {
        email: 'charlie@example.com',
        password: 'CharliePassword123!'
      });

      // Session is valid
      const p1 = authenticateCustomerSession(db, loginRes.token);
      expect(p1.email).toBe('charlie@example.com');

      // Revoke
      revokeCustomerSession(db, loginRes.token);

      // Session is now revoked
      expect(() => {
        authenticateCustomerSession(db, loginRes.token);
      }).toThrowError(/CUSTOMER_AUTH_REQUIRED|invalid or expired/);
    });
  });

  describe('3. Google Identity Services Sign-In & Explicit Account Linking (CP1-T3)', () => {
    it('creates a new customer account when first signing in with Google', () => {
      const googleSub = 'google-sub-1234567890';
      const email = 'google.user@example.com';

      const res = loginOrRegisterGoogleCustomer(db, {
        googleSub,
        email,
        displayName: 'Google User',
        emailVerified: true
      });

      expect(res.token).toBeTruthy();
      expect(res.customer.email).toBe('google.user@example.com');
      expect(res.customer.email_verified).toBe(true);
      expect(res.customer.identities).toHaveLength(1);
      expect(res.customer.identities[0].provider).toBe('GOOGLE');

      // Subsequent login with same googleSub returns existing account
      const res2 = loginOrRegisterGoogleCustomer(db, {
        googleSub,
        email,
        displayName: 'Google User Updated'
      });
      expect(res2.customer.id).toBe(res.customer.id);
    });

    it('refuses silent account merge if email exists on local account (ACCOUNT_LINK_REQUIRED 409)', () => {
      // Create local account
      registerLocalCustomer(db, {
        email: 'shared@example.com',
        password: 'LocalPassword123!',
        display_name: 'Shared User'
      });

      // Attempting to sign in with Google using same email must NOT silently merge!
      expect(() => {
        loginOrRegisterGoogleCustomer(db, {
          googleSub: 'google-sub-different',
          email: 'shared@example.com',
          displayName: 'Shared User'
        });
      }).toThrowError(/ACCOUNT_LINK_REQUIRED/);
    });

    it('links Google identity explicitly after user provides current password', () => {
      const local = registerLocalCustomer(db, {
        email: 'linkme@example.com',
        password: 'LocalPassword123!',
        display_name: 'Link Me'
      });

      // Wrong password fails
      expect(() => {
        linkGoogleToExistingAccount(db, {
          customerId: local.customer.id,
          password: 'WrongPassword!',
          googleSub: 'google-sub-link-999'
        });
      }).toThrowError(/UNAUTHENTICATED/);

      // Correct password links Google identity
      const updated = linkGoogleToExistingAccount(db, {
        customerId: local.customer.id,
        password: 'LocalPassword123!',
        googleSub: 'google-sub-link-999'
      });

      expect(updated.identities).toHaveLength(2);
      expect(updated.identities.some((i) => i.provider === 'LOCAL')).toBe(true);
      expect(updated.identities.some((i) => i.provider === 'GOOGLE')).toBe(true);

      // Now Google sign-in works directly!
      const googleLogin = loginOrRegisterGoogleCustomer(db, {
        googleSub: 'google-sub-link-999',
        email: 'linkme@example.com',
        displayName: 'Link Me'
      });
      expect(googleLogin.customer.id).toBe(local.customer.id);
    });

    it('verifyGoogleIdToken validates claims correctly', async () => {
      const tokenPayload = {
        sub: 'google-sub-888',
        email: 'test@example.com',
        name: 'Test Google',
        iss: 'https://accounts.google.com',
        aud: 'test-client-id.apps.googleusercontent.com',
        exp: Math.floor(Date.now() / 1000) + 3600,
        email_verified: true
      };

      const validToken = jwt.sign(tokenPayload, 'test-secret');

      const verified = await verifyGoogleIdToken(validToken, 'test-client-id.apps.googleusercontent.com');
      expect(verified.sub).toBe('google-sub-888');
      expect(verified.email).toBe('test@example.com');
      expect(verified.email_verified).toBe(true);

      // Expired token
      const expiredPayload = { ...tokenPayload, exp: Math.floor(Date.now() / 1000) - 3600 };
      const expiredToken = jwt.sign(expiredPayload, 'test-secret');
      await expect(verifyGoogleIdToken(expiredToken)).rejects.toThrowError(/expired/);

      // Wrong audience
      await expect(
        verifyGoogleIdToken(validToken, 'different-client-id.apps.googleusercontent.com')
      ).rejects.toThrowError(/audience mismatch/);
    });
  });

  describe('4. Rate Limiting on Auth Endpoints', () => {
    it('enforces maximum request limits per IP', async () => {
      const app = express();
      const limiter = createRateLimiter({
        windowMs: 1000,
        maxRequests: 3
      });

      app.get('/test-rate', limiter, (_req, res) => res.json({ ok: true }));

      // 3 successful requests
      await request(app).get('/test-rate').expect(200);
      await request(app).get('/test-rate').expect(200);
      await request(app).get('/test-rate').expect(200);

      // 4th request must be blocked with 429
      const blocked = await request(app).get('/test-rate');
      expect(blocked.status).toBe(429);
      expect(blocked.body.code).toBe('RATE_LIMIT_EXCEEDED');
    });
  });

  describe('5. Customer vs Staff Isolation (Segregation of Duties)', () => {
    it('proves customer session tokens are rejected on staff routes (401 UNAUTHENTICATED)', async () => {
      // Import Gateway app
      const { createApp } = await import('../../services/gateway/src/server.js');
      const gwApp = createApp();

      // Register customer
      const cust = registerLocalCustomer(db, {
        email: 'isolation@example.com',
        password: 'ValidPassword123!',
        display_name: 'Isolation Test'
      });

      // Customer attempts to call staff route GET /api/inventory/summary
      const staffRes = await request(gwApp)
        .get('/api/inventory/summary')
        .set('Authorization', `Bearer ${cust.token}`);

      expect(staffRes.status).toBe(401);
      expect(staffRes.body.code).toBe('UNAUTHENTICATED');
    });

    it('proves staff JWT tokens are rejected on customer routes (401 CUSTOMER_AUTH_REQUIRED)', async () => {
      const { createApp } = await import('../../services/gateway/src/server.js');
      const gwApp = createApp();

      // Generate staff JWT
      const staffJwt = jwt.sign(
        { sub: 1, role: 'MANAGER', name: 'manager1', permissions: ['control:view'] },
        'dev-jwt-secret-key-at-least-32-chars-long!!'
      );

      // Staff attempts to call customer route GET /api/customer/auth/me
      const custRes = await request(gwApp)
        .get('/api/customer/auth/me')
        .set('Authorization', `Bearer ${staffJwt}`);

      expect(custRes.status).toBe(401);
      expect(custRes.body.code).toBe('CUSTOMER_AUTH_REQUIRED');
    });
  });
});
