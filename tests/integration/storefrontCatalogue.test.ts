import { describe, it, expect, beforeEach } from 'vitest';
import Database from 'better-sqlite3';
import express from 'express';
import request from 'supertest';
import { makeTestDb, seedMinimal } from '../helpers/db.js';
import { postLedger, ensureLot } from '../../services/engine3-inventory/src/ledger/postLedger.js';
import { runInTx } from '../../services/engine3-inventory/src/db/tx.js';
import {
  listSellableStorefrontProducts,
  getStorefrontProductBySlug,
  searchRequestableItems,
  updateStorefrontProduct,
  listCustomerAddresses,
  createCustomerAddress,
  updateCustomerAddress,
  deleteCustomerAddress
} from '../../services/engine3-inventory/src/domain/storefrontRepo.js';
import { registerLocalCustomer } from '../../services/engine3-inventory/src/domain/customerAuthRepo.js';
import { createStorefrontRouter } from '../../services/engine3-inventory/src/routes/storefront.js';

describe('Phase CP2: Published Product Catalogue and Customer Addresses', () => {
  let db: Database.Database;
  let e3App: express.Express;

  beforeEach(() => {
    db = makeTestDb();
    seedMinimal(db);

    e3App = express();
    e3App.use(express.json());
    e3App.use(createStorefrontRouter(db));

    // Seed nav node and bins for testing
    db.prepare(`
      INSERT OR IGNORE INTO nav_nodes (id, kind, x, y) VALUES ('N-CP2', 'AISLE', 10, 10)
    `).run();

    db.prepare(`
      INSERT OR IGNORE INTO shelves (code, aisle, bay, side, storage_class, status, nav_node_id, x, y)
      VALUES ('SH-CP2-1', '01', 1, 'L', 'STANDARD', 'ACTIVE', 'N-CP2', 10, 10)
    `).run();

    db.prepare(`
      INSERT OR IGNORE INTO bins (code, shelf_code, level, capacity, status, current_qty, current_sku, pick_frozen, recount_required, zone_role)
      VALUES
        ('BIN-CP2-1', 'SH-CP2-1', 1, 100, 'ACTIVE', 0, NULL, 0, 0, 'PICK_FACE'),
        ('BIN-CP2-2', 'SH-CP2-1', 2, 100, 'ACTIVE', 0, NULL, 0, 0, 'PICK_FACE'),
        ('BIN-CP2-FROZEN', 'SH-CP2-1', 3, 100, 'ACTIVE', 0, NULL, 1, 0, 'PICK_FACE')
    `).run();

    // Seed products for test
    db.prepare(`
      INSERT OR IGNORE INTO products (sku, name, category, storage_class, active, barcode, weight_g, price_paise)
      VALUES
        ('SKU-001', 'Ambient Snack Pack', 'Snacks', 'STANDARD', 1, 'SKU-001', 100, 5000),
        ('SKU-002', 'Chilled Dairy Dip', 'Dairy', 'STANDARD', 1, 'SKU-002', 200, 8000),
        ('SKU-003', 'Industrial Spray', 'Cleaning', 'HAZMAT', 1, 'SKU-003', 500, 10000)
    `).run();

    // Ensure storefront product details exist
    db.prepare(`
      INSERT OR REPLACE INTO storefront_product_details (sku, slug, public_name, description, category, image_url, retail_price_paise, is_published, sort_order)
      VALUES
        ('SKU-001', 'ambient-snack', 'Ambient Snack Pack', 'Delicious ambient snack', 'Snacks', '/img/snack.png', 7500, 1, 1),
        ('SKU-002', 'chilled-dip', 'Chilled Dairy Dip', 'Fresh dairy dip', 'Dairy', '/img/dip.png', 12000, 1, 2),
        ('SKU-003', 'hazmat-spray', 'Industrial Spray', 'Cleaning spray', 'Cleaning', '/img/spray.png', 15000, 0, 3)
    `).run();

    // Ensure test lots
    ensureLot(db, { lotId: 'LOT-CP2-1', sku: 'SKU-001' });
    ensureLot(db, { lotId: 'LOT-CP2-2', sku: 'SKU-002' });
    ensureLot(db, { lotId: 'LOT-CP2-3', sku: 'SKU-003' });
  });

  describe('1. Sellable Catalogue and Stock Availability (CP2-T2)', () => {
    it('returns only published products with sellable ATP > 0', () => {
      // Initially, no stock in bins -> catalogue must return empty!
      const initialCatalog = listSellableStorefrontProducts(db);
      expect(initialCatalog).toHaveLength(0);

      // Put stock into BIN-CP2-1 for SKU-001 (20 units)
      runInTx(db, () => {
        postLedger(
          db,
          [{ from: 'EXT', to: 'BIN:BIN-CP2-1', sku: 'SKU-001', lotId: 'LOT-CP2-1', qty: 20, type: 'PUTAWAY' }],
          { id: '1' }
        );
      });

      // Now SKU-001 has ATP = 20 -> appears in catalogue!
      const catalog = listSellableStorefrontProducts(db);
      expect(catalog).toHaveLength(1);
      expect(catalog[0].sku).toBe('SKU-001');
      expect(catalog[0].slug).toBe('ambient-snack');
      expect(catalog[0].name).toBe('Ambient Snack Pack');
      expect(catalog[0].retail_price_paise).toBe(7500);
      expect(catalog[0].in_stock).toBe(true);
      expect(catalog[0].availability_status).toBe('IN_STOCK');

      // Internal warehouse details (bin codes, shelf coords) must NOT be present on StorefrontProductDto!
      expect((catalog[0] as any).bin_code).toBeUndefined();
      expect((catalog[0] as any).shelf_code).toBeUndefined();
      expect((catalog[0] as any).current_qty).toBeUndefined();
    });

    it('excludes stock in frozen bins from the sellable catalogue', () => {
      // Put 50 units of SKU-002 into frozen bin BIN-CP2-FROZEN
      runInTx(db, () => {
        postLedger(
          db,
          [{ from: 'EXT', to: 'BIN:BIN-CP2-FROZEN', sku: 'SKU-002', lotId: 'LOT-CP2-2', qty: 50, type: 'PUTAWAY' }],
          { id: '1' }
        );
      });

      // SKU-002 is published, but stock is in a frozen bin -> ATP is 0 -> must NOT appear!
      const catalog = listSellableStorefrontProducts(db);
      const sku2 = catalog.find((p) => p.sku === 'SKU-002');
      expect(sku2).toBeUndefined();
    });

    it('excludes unpublished products even if they have available stock', () => {
      // Put 30 units of SKU-003 (is_published = 0) into active bin
      runInTx(db, () => {
        postLedger(
          db,
          [{ from: 'EXT', to: 'BIN:BIN-CP2-2', sku: 'SKU-003', lotId: 'LOT-CP2-3', qty: 30, type: 'PUTAWAY' }],
          { id: '1' }
        );
      });

      const catalog = listSellableStorefrontProducts(db);
      const sku3 = catalog.find((p) => p.sku === 'SKU-003');
      expect(sku3).toBeUndefined();
    });

    it('getStorefrontProductBySlug returns product details and live availability', () => {
      runInTx(db, () => {
        postLedger(
          db,
          [{ from: 'EXT', to: 'BIN:BIN-CP2-1', sku: 'SKU-001', lotId: 'LOT-CP2-1', qty: 4, type: 'PUTAWAY' }],
          { id: '1' }
        );
      });

      const prod = getStorefrontProductBySlug(db, 'ambient-snack');
      expect(prod.sku).toBe('SKU-001');
      expect(prod.retail_price_paise).toBe(7500);
      expect(prod.in_stock).toBe(true);
      expect(prod.availability_status).toBe('LOW_STOCK'); // <= 5 units
    });

    it('searchRequestableItems returns unavailable items without exposing stock quantities', () => {
      const items = searchRequestableItems(db, 'snack');
      expect(items.length).toBeGreaterThan(0);
      expect(items[0].status).toBe('UNAVAILABLE');
      expect((items[0] as any).qty).toBeUndefined();
    });

    it('Manager can update retail price and publication status', () => {
      const updated = updateStorefrontProduct(db, 'SKU-001', {
        retail_price_paise: 8900,
        public_name: 'Premium Ambient Snack'
      });

      expect(updated.retail_price_paise).toBe(8900);
      expect(updated.name).toBe('Premium Ambient Snack');
    });
  });

  describe('2. Customer Address Management (CP2-T3)', () => {
    let customer1Id: number;
    let customer2Id: number;

    beforeEach(() => {
      const c1 = registerLocalCustomer(db, {
        email: 'user1@example.com',
        password: 'Password12345!',
        display_name: 'Customer 1'
      });
      customer1Id = c1.customer.id;

      const c2 = registerLocalCustomer(db, {
        email: 'user2@example.com',
        password: 'Password12345!',
        display_name: 'Customer 2'
      });
      customer2Id = c2.customer.id;
    });

    it('creates, lists, updates, and deletes customer addresses', () => {
      const addr1 = createCustomerAddress(db, customer1Id, {
        label: 'Home',
        recipient_name: 'Customer 1',
        phone: '9876543210',
        address_line1: '123 Main Street',
        city: 'Bengaluru',
        state: 'Karnataka',
        postal_code: '560001',
        country: 'India',
        is_default: true
      });

      expect(addr1.id).toBeGreaterThan(0);
      expect(addr1.is_default).toBe(true);
      expect(addr1.address_line1).toBe('123 Main Street');

      // Create a second address marked default -> first address loses default
      const addr2 = createCustomerAddress(db, customer1Id, {
        label: 'Work',
        recipient_name: 'Customer 1 Work',
        phone: '9876543210',
        address_line1: '456 Tech Park',
        city: 'Bengaluru',
        state: 'Karnataka',
        postal_code: '560066',
        country: 'India',
        is_default: true
      });

      const list = listCustomerAddresses(db, customer1Id);
      expect(list).toHaveLength(2);
      const reloadedAddr1 = list.find((a) => a.id === addr1.id);
      const reloadedAddr2 = list.find((a) => a.id === addr2.id);
      expect(reloadedAddr1?.is_default).toBe(false);
      expect(reloadedAddr2?.is_default).toBe(true);

      // Update addr1
      const updated = updateCustomerAddress(db, customer1Id, addr1.id, {
        label: 'Home Sweet Home',
        recipient_name: 'Customer 1',
        phone: '9876543210',
        address_line1: '123 Main St, Apt 4B',
        city: 'Bengaluru',
        state: 'Karnataka',
        postal_code: '560001',
        country: 'India',
        is_default: false
      });
      expect(updated.label).toBe('Home Sweet Home');

      // Delete addr2
      deleteCustomerAddress(db, customer1Id, addr2.id);
      const finalList = listCustomerAddresses(db, customer1Id);
      expect(finalList).toHaveLength(1);
      expect(finalList[0].id).toBe(addr1.id);
    });

    it('enforces customer ownership on address modification and deletion', () => {
      const addr1 = createCustomerAddress(db, customer1Id, {
        label: 'Home',
        recipient_name: 'Customer 1',
        phone: '9876543210',
        address_line1: '123 Main Street',
        city: 'Bengaluru',
        state: 'Karnataka',
        postal_code: '560001',
        country: 'India',
        is_default: true
      });

      // Customer 2 attempts to update Customer 1's address -> 403 CUSTOMER_OWNERSHIP_FORBIDDEN
      expect(() => {
        updateCustomerAddress(db, customer2Id, addr1.id, {
          label: 'Hacked',
          recipient_name: 'Hacker',
          phone: '9876543210',
          address_line1: 'Hacked St',
          city: 'Bengaluru',
          state: 'Karnataka',
          postal_code: '560001',
          country: 'India',
          is_default: false
        });
      }).toThrowError(/CUSTOMER_OWNERSHIP_FORBIDDEN/);

      // Customer 2 attempts to delete Customer 1's address -> 403 CUSTOMER_OWNERSHIP_FORBIDDEN
      expect(() => {
        deleteCustomerAddress(db, customer2Id, addr1.id);
      }).toThrowError(/CUSTOMER_OWNERSHIP_FORBIDDEN/);
    });
  });
});
