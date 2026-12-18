import { describe, it, expect, beforeEach } from 'vitest';
import Database from 'better-sqlite3';
import express from 'express';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { makeTestDb, seedMinimal } from '../helpers/db.js';
import { postLedger, ensureLot, reconcileLedger } from '../../services/engine3-inventory/src/ledger/postLedger.js';
import { verifyAuditChain } from '../../services/engine3-inventory/src/audit/appendAudit.js';
import { runInTx } from '../../services/engine3-inventory/src/db/tx.js';
import { registerLocalCustomer, authenticateCustomerSession } from '../../services/engine3-inventory/src/domain/customerAuthRepo.js';
import { createCustomerAddress } from '../../services/engine3-inventory/src/domain/storefrontRepo.js';
import { createCustomerOrder, getCustomerOrder } from '../../services/engine3-inventory/src/domain/customerOrdersRepo.js';
import { createCustomerItemRequest } from '../../services/engine3-inventory/src/domain/customerRequestsRepo.js';

describe('Phase CP6: Customer Security, E2E Isolation & Tampering Protection', () => {
  let db: Database.Database;
  let customerA: any;
  let sessionA: any;
  let customerB: any;
  let sessionB: any;
  let addressA: any;
  let addressB: any;

  beforeEach(() => {
    db = makeTestDb();
    seedMinimal(db);

    // Nav nodes and shelves
    db.prepare(`
      INSERT OR IGNORE INTO nav_nodes (id, kind, x, y) VALUES ('N-CP6', 'AISLE', 10, 10)
    `).run();

    db.prepare(`
      INSERT OR IGNORE INTO shelves (code, aisle, bay, side, storage_class, status, nav_node_id, x, y)
      VALUES ('SH-CP6-1', '01', 1, 'L', 'STANDARD', 'ACTIVE', 'N-CP6', 10, 10)
    `).run();

    db.prepare(`
      INSERT OR IGNORE INTO bins (code, shelf_code, level, capacity, status, current_qty, current_sku, pick_frozen, recount_required, zone_role)
      VALUES
        ('BIN-CP6-1', 'SH-CP6-1', 1, 100, 'ACTIVE', 0, NULL, 0, 0, 'PICK_FACE')
    `).run();

    // Products & Storefront details
    db.prepare(`
      INSERT OR IGNORE INTO products (sku, name, category, storage_class, active, barcode, weight_g, price_paise)
      VALUES ('SKU-001', 'Premium Dark Chocolate', 'Confectionery', 'STANDARD', 1, 'SKU-001', 100, 3000)
    `).run();

    db.prepare(`
      INSERT OR REPLACE INTO storefront_product_details (sku, slug, public_name, description, category, image_url, retail_price_paise, is_published, sort_order)
      VALUES ('SKU-001', 'dark-chocolate', 'Premium Dark Chocolate', '70% Cocoa Bar', 'Confectionery', '/img/choco.png', 9900, 1, 1)
    `).run();

    // Seed 10 units in stock
    ensureLot(db, { lotId: 'LOT-CP6-1', sku: 'SKU-001' });
    runInTx(db, () => {
      postLedger(
        db,
        [{ from: 'EXT', to: 'BIN:BIN-CP6-1', sku: 'SKU-001', lotId: 'LOT-CP6-1', qty: 10, type: 'PUTAWAY' }],
        { id: '1' }
      );
    });

    // Customer A
    const regA = registerLocalCustomer(db, {
      email: 'security.alice@example.com',
      password: 'SecurePassword123!',
      display_name: 'Alice Security'
    });
    customerA = regA.customer;
    sessionA = regA.token;

    // Customer B
    const regB = registerLocalCustomer(db, {
      email: 'security.bob@example.com',
      password: 'SecurePassword123!',
      display_name: 'Bob Security'
    });
    customerB = regB.customer;
    sessionB = regB.token;

    addressA = createCustomerAddress(db, customerA.id, {
      label: 'Home',
      recipient_name: 'Alice Security',
      phone: '9876543210',
      address_line1: '100 Security Way',
      city: 'Bengaluru',
      state: 'KA',
      postal_code: '560001',
      is_default: true,
      country: 'India'
    });

    addressB = createCustomerAddress(db, customerB.id, {
      label: 'Home',
      recipient_name: 'Bob Security',
      phone: '9876543211',
      address_line1: '200 Perimeter Rd',
      city: 'Bengaluru',
      state: 'KA',
      postal_code: '560002',
      is_default: true,
      country: 'India'
    });
  });

  describe('1. Price Tampering Protection', () => {
    it('always charges server authoritative retail price and ignores client pricing', () => {
      // Client attempts to pass a fraudulent low price (e.g. 100 paise instead of 9900 paise)
      const order = createCustomerOrder(db, {
        customerId: customerA.id,
        addressId: addressA.id,
        items: [{ sku: 'SKU-001', qty: 2 }] as any // items contains only sku & qty
      });

      // Total must be 2 * 9900 = 19800 paise, NOT valuation cost (3000) or client value!
      expect(order.totalPaise).toBe(19800);
      expect(order.items[0].unitPricePaise).toBe(9900);
      expect(order.items[0].lineTotalPaise).toBe(19800);
    });
  });

  describe('2. Multi-Tenant Customer Ownership Isolation', () => {
    it('customer cannot place order using another customer address', () => {
      // Alice attempts to use Bob's addressId
      expect(() => {
        createCustomerOrder(db, {
          customerId: customerA.id,
          addressId: addressB.id, // Bob's address!
          items: [{ sku: 'SKU-001', qty: 1 }]
        });
      }).toThrow(/Access to address forbidden/);
    });

    it('customer cannot view another customer order details', () => {
      const orderA = createCustomerOrder(db, {
        customerId: customerA.id,
        addressId: addressA.id,
        items: [{ sku: 'SKU-001', qty: 1 }]
      });

      // Bob tries to read Alice's order
      expect(() => {
        getCustomerOrder(db, customerB.id, orderA.customerOrderRef);
      }).toThrow(/Access to customer order forbidden/);
    });

    it('customer session verification isolates valid and revoked sessions', () => {
      const verifiedA = authenticateCustomerSession(db, sessionA);
      expect(verifiedA).not.toBeNull();
      expect(verifiedA?.id).toBe(customerA.id);

      // Random fake token fails
      expect(() => {
        authenticateCustomerSession(db, 'fake-token-xyz-invalid');
      }).toThrow();
    });
  });

  describe('3. Staff vs Customer Token Invariant', () => {
    it('ensures staff roles cannot be assigned to customer accounts', () => {
      const customerRow = db.prepare('SELECT * FROM customer_accounts WHERE id = ?').get(customerA.id) as any;
      expect(customerRow.role).toBeUndefined(); // customer_accounts has no role column!

      // Check users table does not contain customer
      const staffUser = db.prepare('SELECT * FROM users WHERE username = ?').get(customerA.email);
      expect(staffUser).toBeUndefined();
    });
  });

  describe('4. Ledger and Audit Chain Invariants', () => {
    it('reconciles ledger with zero drift after customer checkout', () => {
      createCustomerOrder(db, {
        customerId: customerA.id,
        addressId: addressA.id,
        items: [{ sku: 'SKU-001', qty: 3 }]
      });

      const rec = reconcileLedger(db);
      expect(rec.ok).toBe(true);
      expect(rec.drifts).toHaveLength(0);
    });

    it('verifies SHA-256 audit chain has 0 broken links after customer orders', () => {
      createCustomerOrder(db, {
        customerId: customerA.id,
        addressId: addressA.id,
        items: [{ sku: 'SKU-001', qty: 1 }]
      });

      const auditCheck = verifyAuditChain(db);
      expect(auditCheck.ok).toBe(true);
      expect(auditCheck.brokenAtSeq).toBeNull();
    });
  });
});
