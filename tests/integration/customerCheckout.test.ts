import { describe, it, expect, beforeEach } from 'vitest';
import Database from 'better-sqlite3';
import express from 'express';
import request from 'supertest';
import { makeTestDb, seedMinimal } from '../helpers/db.js';
import { postLedger, ensureLot } from '../../services/engine3-inventory/src/ledger/postLedger.js';
import { runInTx } from '../../services/engine3-inventory/src/db/tx.js';
import { registerLocalCustomer } from '../../services/engine3-inventory/src/domain/customerAuthRepo.js';
import { createCustomerAddress } from '../../services/engine3-inventory/src/domain/storefrontRepo.js';
import {
  createCustomerOrder,
  listCustomerOrders,
  getCustomerOrder,
  cancelCustomerOrder
} from '../../services/engine3-inventory/src/domain/customerOrdersRepo.js';
import { createCustomerOrdersRouter } from '../../services/engine3-inventory/src/routes/customerOrders.js';

describe('Phase CP3: Customer Checkout into Existing WMS', () => {
  let db: Database.Database;
  let e3App: express.Express;
  let customerA: any;
  let customerB: any;
  let addressA: any;
  let addressB: any;

  beforeEach(() => {
    db = makeTestDb();
    seedMinimal(db);

    e3App = express();
    e3App.use(express.json());
    e3App.use('/internal/v1/customer/orders', createCustomerOrdersRouter(db));
    e3App.use((err: any, _req: any, res: any, _next: any) => {
      const status = err.statusCode || (err.code === 'NOT_FOUND' ? 404 : 400);
      res.status(status).json({
        error: {
          code: err.code || 'ERROR',
          message: err.message
        }
      });
    });

    // Seed nav node and bins for testing
    db.prepare(`
      INSERT OR IGNORE INTO nav_nodes (id, kind, x, y) VALUES ('N-CP3', 'AISLE', 10, 10)
    `).run();

    db.prepare(`
      INSERT OR IGNORE INTO shelves (code, aisle, bay, side, storage_class, status, nav_node_id, x, y)
      VALUES ('SH-CP3-1', '01', 1, 'L', 'STANDARD', 'ACTIVE', 'N-CP3', 10, 10)
    `).run();

    db.prepare(`
      INSERT OR IGNORE INTO bins (code, shelf_code, level, capacity, status, current_qty, current_sku, pick_frozen, recount_required, zone_role)
      VALUES
        ('BIN-CP3-1', 'SH-CP3-1', 1, 100, 'ACTIVE', 0, NULL, 0, 0, 'PICK_FACE'),
        ('BIN-CP3-2', 'SH-CP3-1', 2, 100, 'ACTIVE', 0, NULL, 0, 0, 'PICK_FACE')
    `).run();

    // Ensure products
    db.prepare(`
      INSERT OR IGNORE INTO products (sku, name, category, storage_class, active, barcode, weight_g, price_paise)
      VALUES
        ('SKU-001', 'Ambient Snack Pack', 'Snacks', 'STANDARD', 1, 'SKU-001', 100, 5000),
        ('SKU-002', 'Chilled Dairy Dip', 'Dairy', 'STANDARD', 1, 'SKU-002', 200, 8000),
        ('SKU-003', 'Industrial Spray', 'Cleaning', 'HAZMAT', 1, 'SKU-003', 500, 10000)
    `).run();

    // Ensure storefront product details with retail prices
    db.prepare(`
      INSERT OR REPLACE INTO storefront_product_details (sku, slug, public_name, description, category, image_url, retail_price_paise, is_published, sort_order)
      VALUES
        ('SKU-001', 'ambient-snack', 'Ambient Snack Pack', 'Delicious ambient snack', 'Snacks', '/img/snack.png', 7500, 1, 1),
        ('SKU-002', 'chilled-dip', 'Chilled Dairy Dip', 'Fresh dairy dip', 'Dairy', '/img/dip.png', 12000, 1, 2),
        ('SKU-003', 'hazmat-spray', 'Industrial Spray', 'Cleaning spray', 'Cleaning', '/img/spray.png', 15000, 0, 3)
    `).run();

    // Ensure test lots
    ensureLot(db, { lotId: 'LOT-CP3-1', sku: 'SKU-001' });
    ensureLot(db, { lotId: 'LOT-CP3-2', sku: 'SKU-002' });

    // Seed stock: 20 units of SKU-001, 15 units of SKU-002
    runInTx(db, () => {
      postLedger(
        db,
        [
          { from: 'EXT', to: 'BIN:BIN-CP3-1', sku: 'SKU-001', lotId: 'LOT-CP3-1', qty: 20, type: 'PUTAWAY' },
          { from: 'EXT', to: 'BIN:BIN-CP3-2', sku: 'SKU-002', lotId: 'LOT-CP3-2', qty: 15, type: 'PUTAWAY' }
        ],
        { id: '1' }
      );
    });

    // Register two customers
    customerA = registerLocalCustomer(db, {
      email: 'customera@example.com',
      password: 'StrongPassword123!',
      display_name: 'Customer Alpha'
    }).customer;

    customerB = registerLocalCustomer(db, {
      email: 'customerb@example.com',
      password: 'StrongPassword123!',
      display_name: 'Customer Beta'
    }).customer;

    // Add addresses
    addressA = createCustomerAddress(db, customerA.id, {
      label: 'Home',
      recipient_name: 'Customer Alpha',
      phone: '9876543210',
      address_line1: '123 Market Street',
      city: 'Mumbai',
      state: 'MH',
      postal_code: '400001',
      is_default: true,
      country: 'India'
    });

    addressB = createCustomerAddress(db, customerB.id, {
      label: 'Office',
      recipient_name: 'Customer Beta',
      phone: '9876543211',
      address_line1: '456 Business Park',
      city: 'Mumbai',
      state: 'MH',
      postal_code: '400051',
      is_default: true,
      country: 'India'
    });
  });

  describe('1. Customer Checkout & WMS Order Integration (CP3-T1 & CP3-T2)', () => {
    it('creates exactly one WMS order with correct reservations, channel, and snapshot', () => {
      const order = createCustomerOrder(db, {
        customerId: customerA.id,
        addressId: addressA.id,
        items: [
          { sku: 'SKU-001', qty: 2 },
          { sku: 'SKU-002', qty: 1 }
        ],
        deliveryInstructions: 'Ring doorbell twice'
      });

      expect(order.customerOrderRef).toMatch(/^CUST-/);
      expect(order.orderRef).toMatch(/^ORD-/);
      expect(order.status).toBe('RESERVED');
      expect(order.statusLabel).toBe('Order Placed');
      // Server recalculated price: (2 * 7500) + (1 * 12000) = 27000 paise
      expect(order.totalPaise).toBe(27000);
      expect(order.items).toHaveLength(2);
      expect(order.deliveryAddress.recipientName).toBe('Customer Alpha');

      // Verify WMS orders table
      const wmsOrder = db.prepare('SELECT * FROM orders WHERE ref = ?').get(order.orderRef) as any;
      expect(wmsOrder).toBeDefined();
      expect(wmsOrder.channel).toBe('CUSTOMER_PORTAL');
      expect(wmsOrder.status).toBe('RESERVED');

      // Verify WMS reservations table
      const reservations = db.prepare('SELECT * FROM reservations WHERE order_id = ?').all(wmsOrder.id) as any[];
      expect(reservations).toHaveLength(2);
      const r1 = reservations.find((r) => r.sku === 'SKU-001');
      const r2 = reservations.find((r) => r.sku === 'SKU-002');
      expect(r1.qty).toBe(2);
      expect(r1.status).toBe('HELD');
      expect(r2.qty).toBe(1);
      expect(r2.status).toBe('HELD');

      // Verify customer_order_links table
      const link = db.prepare('SELECT * FROM customer_order_links WHERE customer_order_ref = ?').get(order.customerOrderRef) as any;
      expect(link).toBeDefined();
      expect(link.customer_id).toBe(customerA.id);
      expect(link.order_ref).toBe(order.orderRef);
      expect(link.channel).toBe('CUSTOMER_PORTAL');
      expect(link.total_price_paise).toBe(27000);

      // Verify order_events table
      const events = db.prepare("SELECT * FROM order_events WHERE order_ref = ? AND event = 'customer.order_placed'").all(order.orderRef);
      expect(events).toHaveLength(1);
    });

    it('rejects checkout of unpublished products', () => {
      expect(() => {
        createCustomerOrder(db, {
          customerId: customerA.id,
          addressId: addressA.id,
          items: [{ sku: 'SKU-003', qty: 1 }] // SKU-003 is_published = 0
        });
      }).toThrow(/not available for online purchase/);
    });
  });

  describe('2. Idempotency & Stock Concurrency (CP3-T2)', () => {
    it('idempotent replay returns original order without duplicating orders or reservations', () => {
      const idempotencyKey = 'cust-test-idem-001';

      const order1 = createCustomerOrder(db, {
        customerId: customerA.id,
        addressId: addressA.id,
        items: [{ sku: 'SKU-001', qty: 3 }],
        idempotencyKey
      });

      // Repeat with same key and body
      const order2 = createCustomerOrder(db, {
        customerId: customerA.id,
        addressId: addressA.id,
        items: [{ sku: 'SKU-001', qty: 3 }],
        idempotencyKey
      });

      expect(order2.customerOrderRef).toBe(order1.customerOrderRef);
      expect(order2.orderRef).toBe(order1.orderRef);

      // Verify only 1 order exists in database
      const orderCount = db.prepare('SELECT COUNT(*) as count FROM customer_order_links').get() as { count: number };
      expect(orderCount.count).toBe(1);
    });

    it('idempotency key reused with different body throws IDEMPOTENCY_KEY_REUSED', () => {
      const idempotencyKey = 'cust-test-idem-002';

      createCustomerOrder(db, {
        customerId: customerA.id,
        addressId: addressA.id,
        items: [{ sku: 'SKU-001', qty: 2 }],
        idempotencyKey
      });

      expect(() => {
        createCustomerOrder(db, {
          customerId: customerA.id,
          addressId: addressA.id,
          items: [{ sku: 'SKU-001', qty: 5 }], // different quantity!
          idempotencyKey
        });
      }).toThrow(/Same key used with different request body/);
    });

    it('fails all-or-nothing without leaving orphan reservations when stock is insufficient', () => {
      expect(() => {
        createCustomerOrder(db, {
          customerId: customerA.id,
          addressId: addressA.id,
          items: [
            { sku: 'SKU-001', qty: 2 },
            { sku: 'SKU-002', qty: 999 } // insufficient stock!
          ]
        });
      }).toThrow();

      // Ensure no orphan reservations exist for SKU-001
      const reservations = db.prepare('SELECT * FROM reservations').all();
      expect(reservations).toHaveLength(0);

      // Ensure no orphan orders exist
      const orders = db.prepare('SELECT * FROM orders').all();
      expect(orders).toHaveLength(0);
    });

    it('prevents overselling when two customers race for the last units', () => {
      // Stock of SKU-001 is 20 units.
      // Customer A takes 15 units.
      const o1 = createCustomerOrder(db, {
        customerId: customerA.id,
        addressId: addressA.id,
        items: [{ sku: 'SKU-001', qty: 15 }]
      });
      expect(o1.status).toBe('RESERVED');

      // Now only 5 units of SKU-001 remain available.
      // Customer B attempts to purchase 10 units -> MUST FAIL!
      expect(() => {
        createCustomerOrder(db, {
          customerId: customerB.id,
          addressId: addressB.id,
          items: [{ sku: 'SKU-001', qty: 10 }]
        });
      }).toThrow();

      // Customer B purchases 5 units -> MUST SUCCEED!
      const o2 = createCustomerOrder(db, {
        customerId: customerB.id,
        addressId: addressB.id,
        items: [{ sku: 'SKU-001', qty: 5 }]
      });
      expect(o2.status).toBe('RESERVED');

      // Now 0 units remain -> any further order throws!
      expect(() => {
        createCustomerOrder(db, {
          customerId: customerA.id,
          addressId: addressA.id,
          items: [{ sku: 'SKU-001', qty: 1 }]
        });
      }).toThrow();
    });
  });

  describe('3. Customer Order Tracking & Isolation (CP3-T3)', () => {
    it('customer can list and track their own orders', () => {
      createCustomerOrder(db, {
        customerId: customerA.id,
        addressId: addressA.id,
        items: [{ sku: 'SKU-001', qty: 1 }]
      });

      const list = listCustomerOrders(db, customerA.id);
      expect(list).toHaveLength(1);
      expect(list[0].status).toBe('RESERVED');
      expect(list[0].statusLabel).toBe('Order Placed');

      const detail = getCustomerOrder(db, customerA.id, list[0].customerOrderRef);
      expect(detail.customerOrderRef).toBe(list[0].customerOrderRef);
      expect(detail.canCancel).toBe(true);
      expect(detail.timeline.find((t) => t.step === 'ORDER_PLACED')?.completed).toBe(true);
    });

    it('enforces customer ownership isolation: Customer B cannot read Customer A order', () => {
      const orderA = createCustomerOrder(db, {
        customerId: customerA.id,
        addressId: addressA.id,
        items: [{ sku: 'SKU-001', qty: 1 }]
      });

      // Customer B requests Customer A's order -> throws FORBIDDEN!
      expect(() => {
        getCustomerOrder(db, customerB.id, orderA.customerOrderRef);
      }).toThrow(/Access to customer order forbidden/);
    });

    it('customer can cancel an order while in RESERVED status, releasing stock', () => {
      const order = createCustomerOrder(db, {
        customerId: customerA.id,
        addressId: addressA.id,
        items: [{ sku: 'SKU-001', qty: 5 }]
      });

      // Cancel order
      const cancelled = cancelCustomerOrder(db, customerA.id, order.customerOrderRef);
      expect(cancelled.status).toBe('CANCELLED');
      expect(cancelled.canCancel).toBe(false);

      // Verify reservations in WMS were released!
      const reservations = db.prepare('SELECT * FROM reservations WHERE status = ?').all('RELEASED');
      expect(reservations.length).toBeGreaterThan(0);
    });
  });

  describe('4. Engine 3 HTTP Endpoints', () => {
    it('POST /internal/v1/customer/orders creates customer order over HTTP', async () => {
      const res = await request(e3App)
        .post('/internal/v1/customer/orders')
        .set('x-customer-id', String(customerA.id))
        .set('x-idempotency-key', 'http-idem-001')
        .send({
          addressId: addressA.id,
          items: [{ sku: 'SKU-001', qty: 1 }],
          deliveryInstructions: 'Leave with guard'
        });

      expect(res.status).toBe(201);
      expect(res.body.customerOrderRef).toBeDefined();
      expect(res.body.orderRef).toBeDefined();
    });

    it('GET /internal/v1/customer/orders lists orders over HTTP', async () => {
      const res = await request(e3App)
        .get('/internal/v1/customer/orders')
        .set('x-customer-id', String(customerA.id));

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.orders)).toBe(true);
    });
  });
});
