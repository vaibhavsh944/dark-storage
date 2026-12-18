import { describe, it, expect, beforeEach } from 'vitest';
import Database from 'better-sqlite3';
import express from 'express';
import request from 'supertest';
import { makeTestDb, seedMinimal } from '../helpers/db.js';
import { postLedger, ensureLot } from '../../services/engine3-inventory/src/ledger/postLedger.js';
import { runInTx } from '../../services/engine3-inventory/src/db/tx.js';
import { registerLocalCustomer } from '../../services/engine3-inventory/src/domain/customerAuthRepo.js';
import {
  createCustomerItemRequest,
  suggestCustomerItem,
  listCustomerItemRequests,
  getCustomerItemRequest,
  listInternalItemRequests,
  reviewItemRequest,
  linkReplenishmentTask,
  linkPurchaseOrder,
  checkAndRestockRequests
} from '../../services/engine3-inventory/src/domain/customerRequestsRepo.js';
import { createCustomerRequestsRouter } from '../../services/engine3-inventory/src/routes/customerRequests.js';

describe('Phase CP4: Out-of-Stock Item Requests & Replenishment Demand Signals', () => {
  let db: Database.Database;
  let e3App: express.Express;
  let customerA: any;
  let customerB: any;

  beforeEach(() => {
    db = makeTestDb();
    seedMinimal(db);

    e3App = express();
    e3App.use(express.json());
    e3App.use('/internal/v1/customer', createCustomerRequestsRouter(db));
    e3App.use('/internal/v1/customer-requests', createCustomerRequestsRouter(db));
    e3App.use((err: any, _req: any, res: any, _next: any) => {
      const status = err.statusCode || (err.code === 'NOT_FOUND' ? 404 : 400);
      res.status(status).json({
        error: {
          code: err.code || 'ERROR',
          message: err.message
        }
      });
    });

    // Seed nav node, shelf and bins
    db.prepare(`
      INSERT OR IGNORE INTO nav_nodes (id, kind, x, y) VALUES ('N-CP4', 'AISLE', 10, 10)
    `).run();

    db.prepare(`
      INSERT OR IGNORE INTO shelves (code, aisle, bay, side, storage_class, status, nav_node_id, x, y)
      VALUES ('SH-CP4-1', '01', 1, 'L', 'STANDARD', 'ACTIVE', 'N-CP4', 10, 10)
    `).run();

    db.prepare(`
      INSERT OR IGNORE INTO bins (code, shelf_code, level, capacity, status, current_qty, current_sku, pick_frozen, recount_required, zone_role)
      VALUES
        ('BIN-CP4-1', 'SH-CP4-1', 1, 100, 'ACTIVE', 0, NULL, 0, 0, 'PICK_FACE'),
        ('BIN-CP4-RESERVE', 'SH-CP4-1', 2, 500, 'ACTIVE', 0, NULL, 0, 0, 'RESERVE')
    `).run();

    // Update product names for test
    db.prepare("UPDATE products SET name = 'Artisan Coffee Beans' WHERE sku = 'SKU-001'").run();
    db.prepare("UPDATE products SET name = 'Organic Granola' WHERE sku = 'SKU-002'").run();

    db.prepare(`
      INSERT OR REPLACE INTO storefront_product_details (sku, slug, public_name, description, category, image_url, retail_price_paise, is_published, sort_order)
      VALUES
        ('SKU-001', 'coffee-beans', 'Artisan Coffee Beans', 'Premium roast beans', 'Beverages', '/img/coffee.png', 55000, 1, 1),
        ('SKU-002', 'granola', 'Organic Granola', 'Wholesome oats', 'Cereal', '/img/granola.png', 45000, 1, 2)
    `).run();

    // Register customers
    customerA = registerLocalCustomer(db, {
      email: 'alex@example.com',
      password: 'StrongPassword123!',
      display_name: 'Alex Rivera'
    }).customer;

    customerB = registerLocalCustomer(db, {
      email: 'bella@example.com',
      password: 'StrongPassword123!',
      display_name: 'Bella Swan'
    }).customer;
  });

  describe('1. Customer Restock & Item Suggestions (CP4-T1)', () => {
    it('customer submits restock request for out-of-stock SKU', () => {
      const req = createCustomerItemRequest(db, {
        customerId: customerA.id,
        sku: 'SKU-001',
        requestedQty: 3,
        customerNote: 'Need for weekend brunch'
      });

      expect(req.requestRef).toMatch(/^REQ-/);
      expect(req.sku).toBe('SKU-001');
      expect(req.productName).toBe('Artisan Coffee Beans');
      expect(req.requestedQty).toBe(3);
      expect(req.customerNote).toBe('Need for weekend brunch');
      expect(req.status).toBe('SUBMITTED');

      // Verify event history recorded
      const detail = getCustomerItemRequest(db, customerA.id, req.requestRef);
      expect(detail.events).toHaveLength(1);
      expect(detail.events![0].toStatus).toBe('SUBMITTED');
      expect(detail.events![0].actorType).toBe('CUSTOMER');
    });

    it('customer suggests a new product not in the warehouse catalogue', () => {
      const suggestion = suggestCustomerItem(db, {
        customerId: customerA.id,
        name: 'Matcha Green Tea Powder 100g',
        description: 'Ceremonial grade organic Japanese matcha',
        requestedQty: 2,
        customerNote: 'Please stock this brand!'
      });

      expect(suggestion.requestRef).toMatch(/^REQ-/);
      expect(suggestion.sku).toBeNull();
      expect(suggestion.requestedName).toBe('Matcha Green Tea Powder 100g');
      expect(suggestion.details).toBe('Ceremonial grade organic Japanese matcha');
      expect(suggestion.status).toBe('SUBMITTED');
    });

    it('prevents duplicate active restock requests for the same SKU by same customer', () => {
      createCustomerItemRequest(db, {
        customerId: customerA.id,
        sku: 'SKU-001',
        requestedQty: 1
      });

      expect(() => {
        createCustomerItemRequest(db, {
          customerId: customerA.id,
          sku: 'SKU-001',
          requestedQty: 2
        });
      }).toThrow(/already have an active restock request/);
    });

    it('PROVES demand signal never alters inventory or ledger directly (Zero Mutation Guard)', () => {
      // Record initial inventory counts and ledger row count
      const initialBalances = db.prepare('SELECT COUNT(*) as count FROM location_balances').get() as { count: number };
      const initialLedger = db.prepare('SELECT COUNT(*) as count FROM ledger_entries').get() as { count: number };
      const initialStock = db.prepare('SELECT COALESCE(SUM(current_qty), 0) as total FROM bins').get() as { total: number };

      // Submit restock request
      createCustomerItemRequest(db, {
        customerId: customerA.id,
        sku: 'SKU-001',
        requestedQty: 50
      });

      // Submit item suggestion
      suggestCustomerItem(db, {
        customerId: customerA.id,
        name: 'Super Rare Truffle Oil',
        requestedQty: 10
      });

      // Assert inventory tables remain completely untouched
      const postBalances = db.prepare('SELECT COUNT(*) as count FROM location_balances').get() as { count: number };
      const postLedger = db.prepare('SELECT COUNT(*) as count FROM ledger_entries').get() as { count: number };
      const postStock = db.prepare('SELECT COALESCE(SUM(current_qty), 0) as total FROM bins').get() as { total: number };

      expect(postBalances.count).toBe(initialBalances.count);
      expect(postLedger.count).toBe(initialLedger.count);
      expect(postStock.total).toBe(initialStock.total);
    });
  });

  describe('2. Customer Isolation & History (CP4-T1 & CP4-T5)', () => {
    it('customer can list only their own requests', () => {
      createCustomerItemRequest(db, { customerId: customerA.id, sku: 'SKU-001', requestedQty: 2 });
      createCustomerItemRequest(db, { customerId: customerB.id, sku: 'SKU-002', requestedQty: 5 });

      const listA = listCustomerItemRequests(db, customerA.id);
      expect(listA).toHaveLength(1);
      expect(listA[0].sku).toBe('SKU-001');

      const listB = listCustomerItemRequests(db, customerB.id);
      expect(listB).toHaveLength(1);
      expect(listB[0].sku).toBe('SKU-002');
    });

    it('enforces customer ownership isolation: Customer B cannot read Customer A request', () => {
      const reqA = createCustomerItemRequest(db, { customerId: customerA.id, sku: 'SKU-001', requestedQty: 2 });

      expect(() => {
        getCustomerItemRequest(db, customerB.id, reqA.requestRef);
      }).toThrow(/Access to customer request forbidden/);
    });
  });

  describe('3. Manager Review & Supply Linking (CP4-T2 & CP4-T3)', () => {
    it('Manager approves request and chooses reserve replenishment path', () => {
      const req = createCustomerItemRequest(db, { customerId: customerA.id, sku: 'SKU-001', requestedQty: 5 });

      // Manager reviews and approves
      const reviewed = reviewItemRequest(db, req.requestRef, 1, {
        action: 'APPROVE',
        decisionNote: 'Reserve stock available in bulk rack',
        path: 'RESERVE_REPLENISHMENT'
      });

      expect(reviewed.status).toBe('REPLENISHMENT_QUEUED');
      expect(reviewed.reviewedBy).toBe(1);
      expect(reviewed.decisionNote).toBe('Reserve stock available in bulk rack');

      // Check event history
      const detail = getCustomerItemRequest(db, customerA.id, req.requestRef);
      expect(detail.events).toHaveLength(2);
      expect(detail.events![1].toStatus).toBe('REPLENISHMENT_QUEUED');
      expect(detail.events![1].actorType).toBe('STAFF');
    });

    it('Manager rejects request with a reason note', () => {
      const req = createCustomerItemRequest(db, { customerId: customerA.id, sku: 'SKU-001', requestedQty: 10 });

      const reviewed = reviewItemRequest(db, req.requestRef, 1, {
        action: 'REJECT',
        decisionNote: 'Supplier discontinued this item'
      });

      expect(reviewed.status).toBe('REJECTED');
      expect(reviewed.decisionNote).toBe('Supplier discontinued this item');
    });

    it('Manager links approved request to a Purchase Order', () => {
      // Create a PO in purchase_orders
      db.prepare(`
        INSERT INTO purchase_orders (ref, supplier, status, created_by)
        VALUES ('PO-TEST-001', 'Bean Roasters Co.', 'OPEN', 1)
      `).run();

      const req = createCustomerItemRequest(db, { customerId: customerA.id, sku: 'SKU-001', requestedQty: 20 });

      const linked = linkPurchaseOrder(db, req.requestRef, 1, 'PO-TEST-001', 'Included in weekly order');
      expect(linked.linkedPoRef).toBe('PO-TEST-001');
      expect(linked.status).toBe('WAITING_FOR_SUPPLY');
    });

    it('Manager links approved request to a Floor Task', () => {
      // Create a floor task
      db.prepare(`
        INSERT INTO floor_tasks (task_ref, type, status, bin_code, dest_bin_code, sku, qty, priority, created_by)
        VALUES ('FT-TEST-001', 'REPLENISH', 'OPEN', 'BIN-CP4-RESERVE', 'BIN-CP4-1', 'SKU-001', 20, 20, 'manager1')
      `).run();

      const req = createCustomerItemRequest(db, { customerId: customerA.id, sku: 'SKU-001', requestedQty: 5 });

      const linked = linkReplenishmentTask(db, req.requestRef, 1, 'FT-TEST-001');
      expect(linked.linkedFloorTaskRef).toBe('FT-TEST-001');
      expect(linked.status).toBe('REPLENISHMENT_QUEUED');
    });
  });

  describe('4. Authoritative Restock Trigger (CP4-T4)', () => {
    it('transitions request to RESTOCKED only when sellable ATP becomes positive', () => {
      const req = createCustomerItemRequest(db, { customerId: customerA.id, sku: 'SKU-001', requestedQty: 4 });
      reviewItemRequest(db, req.requestRef, 1, { action: 'APPROVE', path: 'RESERVE_REPLENISHMENT' });

      // Before stock arrives, checking restock returns 0
      const restockedBefore = checkAndRestockRequests(db, 'SKU-001');
      expect(restockedBefore).toBe(0);

      // Now replenish sellable stock into pick face bin BIN-CP4-1
      ensureLot(db, { lotId: 'LOT-CP4-1', sku: 'SKU-001' });
      runInTx(db, () => {
        postLedger(
          db,
          [{ from: 'EXT', to: 'BIN:BIN-CP4-1', sku: 'SKU-001', lotId: 'LOT-CP4-1', qty: 10, type: 'PUTAWAY' }],
          { id: '1' }
        );
      });

      // Stock is now in active pick face bin -> checkAndRestockRequests updates request!
      const restockedAfter = checkAndRestockRequests(db, 'SKU-001');
      expect(restockedAfter).toBe(1);

      const updatedReq = getCustomerItemRequest(db, customerA.id, req.requestRef);
      expect(updatedReq.status).toBe('RESTOCKED');
      expect(updatedReq.events!.some((e) => e.toStatus === 'RESTOCKED')).toBe(true);
    });
  });

  describe('5. HTTP Endpoints', () => {
    it('POST /internal/v1/customer/item-requests creates restock request via HTTP', async () => {
      const res = await request(e3App)
        .post('/internal/v1/customer/item-requests')
        .set('x-customer-id', String(customerA.id))
        .send({ sku: 'SKU-001', requestedQty: 2, customerNote: 'HTTP test' });

      expect(res.status).toBe(201);
      expect(res.body.requestRef).toBeDefined();
    });

    it('GET /internal/v1/customer/item-requests returns list via HTTP', async () => {
      const res = await request(e3App)
        .get('/internal/v1/customer/item-requests')
        .set('x-customer-id', String(customerA.id));

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.requests)).toBe(true);
    });

    it('GET /internal/v1/customer-requests/internal-queue returns staff demand list via HTTP', async () => {
      const res = await request(e3App).get('/internal/v1/customer-requests/internal-queue');
      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.requests)).toBe(true);
    });
  });
});
