import { describe, it, expect, beforeEach } from 'vitest';
import Database from 'better-sqlite3';
import { makeTestDb, seedMinimal } from '../helpers/db.js';
import { postLedger, ensureLot, reconcileLedger } from '../../services/engine3-inventory/src/ledger/postLedger.js';
import {
  createPurchaseOrder,
  getPurchaseOrders,
  getPurchaseOrder,
  cancelPurchaseOrder
} from '../../services/engine3-inventory/src/domain/purchaseOrdersRepo.js';
import { createReceipt } from '../../services/engine3-inventory/src/domain/receivingRepo.js';
import { executePutaway } from '../../services/engine3-inventory/src/domain/putawayRepo.js';
import { executeReserveOrder, allocateStock, getEligibleStock } from '../../services/engine3-inventory/src/domain/ordersRepo.js';
import { executeRtv, listRtvRecords, getQuarantineInventory } from '../../services/engine3-inventory/src/domain/rtvRepo.js';

describe('Phase 8: Inbound Management, Lots, QC, FEFO, and RTV Integration Tests', () => {
  let db: Database.Database;

  const operator = { id: 3, role: 'OPERATOR', username: 'operator1', name: 'Operator 1' };
  const manager = { id: 1, role: 'MANAGER', username: 'manager1', name: 'Manager 1' };

  beforeEach(() => {
    db = makeTestDb();
    seedMinimal(db);

    // Seed test products
    db.prepare(`
      INSERT OR IGNORE INTO products (sku, name, category, storage_class, active, barcode, weight_g, price_paise, shelf_life_days)
      VALUES
        ('SKU-FEFO-01', 'Perishable Snack', 'Food', 'STANDARD', 1, 'SKU-FEFO-01', 100, 5000, 180),
        ('SKU-FEFO-02', 'Beverage Can', 'Drink', 'STANDARD', 1, 'SKU-FEFO-02', 330, 8000, 365)
    `).run();

    // Seed nav nodes, shelves & bins
    db.prepare(`
      INSERT OR IGNORE INTO nav_nodes (id, kind, x, y)
      VALUES ('NODE-F1', 'AISLE', 10, 10), ('NODE-F2', 'AISLE', 20, 10)
    `).run();

    db.prepare(`
      INSERT OR IGNORE INTO shelves (code, aisle, bay, side, storage_class, status, nav_node_id, x, y)
      VALUES
        ('S-F01', 'F', 1, 'L', 'STANDARD', 'ACTIVE', 'NODE-F1', 10, 10),
        ('S-F02', 'F', 2, 'L', 'STANDARD', 'ACTIVE', 'NODE-F2', 20, 10)
    `).run();

    db.prepare(`
      INSERT OR IGNORE INTO bins (code, shelf_code, level, capacity, status)
      VALUES
        ('BIN-F01-1', 'S-F01', 1, 100, 'ACTIVE'),
        ('BIN-F01-2', 'S-F01', 2, 100, 'ACTIVE'),
        ('BIN-F02-1', 'S-F02', 1, 100, 'ACTIVE')
    `).run();
  });

  it('P8-T1: Purchase Order Lifecycle: creation, retrieval, and status tracking', () => {
    const po = createPurchaseOrder(
      db,
      {
        supplier: 'Fresh Foods Co',
        notes: 'Weekly fresh delivery',
        lines: [
          { sku: 'SKU-FEFO-01', expected_qty: 50, unit_price_paise: 4000 },
          { sku: 'SKU-FEFO-02', expected_qty: 100, unit_price_paise: 6500 }
        ]
      },
      manager
    );

    expect(po.ref).toMatch(/^PO-\d+/);
    expect(po.status).toBe('OPEN');
    expect(po.lines).toHaveLength(2);
    expect(po.lines![0].expected_qty).toBe(50);
    expect(po.lines![0].received_qty).toBe(0);

    const fetchedPo = getPurchaseOrder(db, po.ref);
    expect(fetchedPo).not.toBeNull();
    expect(fetchedPo!.supplier).toBe('Fresh Foods Co');
    expect(fetchedPo!.total_expected_qty).toBe(150);

    const openPos = getPurchaseOrders(db, 'OPEN');
    expect(openPos.some((p) => p.ref === po.ref)).toBe(true);
  });

  it('P8-T2: Inbound receiving against PO with Good & Damaged stock, QC, and Lot tracking', () => {
    const po = createPurchaseOrder(
      db,
      {
        supplier: 'Fresh Foods Co',
        lines: [{ sku: 'SKU-FEFO-01', expected_qty: 50 }]
      },
      manager
    );

    // Receive 30 good, 5 damaged
    const now = Date.now();
    const freshMfg = new Date(now - 10 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
    const freshExpiry = new Date(now + 170 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

    const receipt = createReceipt(db, {
      po_ref: po.ref,
      supplier: 'Fresh Foods Co',
      reference_no: 'INV-9921',
      lines: [
        {
          sku: 'SKU-FEFO-01',
          qty: 30,
          damaged_qty: 5,
          lot_code: 'LOT-2027A',
          mfg_date: freshMfg,
          expiry_date: freshExpiry,
          qc_status: 'PASSED',
          discrepancy_reason: '5 cans dented during shipment'
        }
      ],
      actor: operator
    });

    expect(receipt.ref).toMatch(/^RCV-\d+/);
    expect(receipt.lines[0].qty_received).toBe(30);
    expect(receipt.lines[0].damaged_qty).toBe(5);

    // Verify PO was updated to PARTIAL
    const updatedPo = getPurchaseOrder(db, po.ref);
    expect(updatedPo!.status).toBe('PARTIAL');
    expect(updatedPo!.lines![0].received_qty).toBe(30);
    expect(updatedPo!.lines![0].damaged_qty).toBe(5);

    // Verify stock movements in location balances:
    // Good stock: 30 units in STAGED:receipt.ref
    const stagedBal = db.prepare(`
      SELECT qty FROM location_balances WHERE location_key = ? AND sku = ?
    `).get(`STAGED:${receipt.ref}`, 'SKU-FEFO-01') as { qty: number };
    expect(stagedBal.qty).toBe(30);

    // Damaged stock: 5 units in QUAR
    const quarBal = db.prepare(`
      SELECT qty FROM location_balances WHERE location_key = 'QUAR' AND sku = ?
    `).get('SKU-FEFO-01') as { qty: number };
    expect(quarBal.qty).toBe(5);

    // Double-entry ledger reconciliation
    const recon = reconcileLedger(db);
    expect(recon.ok).toBe(true);
    expect(recon.zeroSumOk).toBe(true);
  });

  it('P8-T3: PO quantity matching: rejects over-receiving and unknown SKUs with PO_MISMATCH', () => {
    const po = createPurchaseOrder(
      db,
      {
        supplier: 'Fresh Foods Co',
        lines: [{ sku: 'SKU-FEFO-01', expected_qty: 20 }]
      },
      manager
    );

    // Attempt to receive 25 units when only 20 expected
    expect(() => {
      createReceipt(db, {
        po_ref: po.ref,
        lines: [{ sku: 'SKU-FEFO-01', qty: 25 }],
        actor: operator
      });
    }).toThrowError(/PO_MISMATCH|exceeds PO remaining quantity/);

    // Attempt to receive SKU not in PO
    expect(() => {
      createReceipt(db, {
        po_ref: po.ref,
        lines: [{ sku: 'SKU-FEFO-02', qty: 10 }],
        actor: operator
      });
    }).toThrowError(/PO_MISMATCH|not part of purchase order/);
  });

  it('P8-T4: Shelf-life validation: rejects expired lots and lots below minimum remaining threshold', () => {
    // 1. Product is already expired
    expect(() => {
      createReceipt(db, {
        lines: [
          {
            sku: 'SKU-FEFO-01',
            qty: 10,
            expiry_date: '2026-01-01' // in the past relative to current date 2026-11
          }
        ],
        actor: operator
      });
    }).toThrowError(/SHELF_LIFE_TOO_SHORT|already expired/);

    // 2. Product has only 10% shelf life remaining (min threshold is 50%)
    // If received today, mfg was 170 days ago and expiry is 10 days from now (10 / 180 = ~5.5% < 50%)
    const now = new Date();
    const tenDaysLater = new Date(now.getTime() + 10 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
    const pastMfg = new Date(now.getTime() - 170 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

    expect(() => {
      createReceipt(db, {
        lines: [
          {
            sku: 'SKU-FEFO-01',
            qty: 10,
            mfg_date: pastMfg,
            expiry_date: tenDaysLater
          }
        ],
        actor: operator
      });
    }).toThrowError(/SHELF_LIFE_TOO_SHORT|below the minimum required/);
  });

  it('P8-T5: FEFO Allocation: chooses earliest eligible expiry and excludes near-expiry stock', () => {
    // Putaway two lots into two separate bins:
    // Lot 1: expires in 60 days
    // Lot 2: expires in 180 days
    const now = Date.now();
    const expiryEarly = new Date(now + 60 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
    const expiryLate = new Date(now + 180 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
    const expiryTooSoon = new Date(now + 12 * 60 * 60 * 1000).toISOString().split('T')[0]; // < 1 day (near expiry)

    ensureLot(db, {
      lotId: 'LOT-FEFO-EARLY',
      sku: 'SKU-FEFO-01',
      expiryDate: expiryEarly
    });
    ensureLot(db, {
      lotId: 'LOT-FEFO-LATE',
      sku: 'SKU-FEFO-01',
      expiryDate: expiryLate
    });
    ensureLot(db, {
      lotId: 'LOT-FEFO-SOON',
      sku: 'SKU-FEFO-01',
      expiryDate: expiryTooSoon
    });

    db.transaction(() => {
      // 20 units in BIN-F01-1 (Late expiry)
      postLedger(
        db,
        [{ from: 'EXT', to: 'BIN:BIN-F01-1', sku: 'SKU-FEFO-01', lotId: 'LOT-FEFO-LATE', qty: 20, type: 'PUTAWAY' }],
        { id: '1' }
      );
      // 20 units in BIN-F01-2 (Early expiry)
      postLedger(
        db,
        [{ from: 'EXT', to: 'BIN:BIN-F01-2', sku: 'SKU-FEFO-01', lotId: 'LOT-FEFO-EARLY', qty: 20, type: 'PUTAWAY' }],
        { id: '1' }
      );
      // 20 units in BIN-F02-1 (Too soon / near-expiry)
      postLedger(
        db,
        [{ from: 'EXT', to: 'BIN:BIN-F02-1', sku: 'SKU-FEFO-01', lotId: 'LOT-FEFO-SOON', qty: 20, type: 'PUTAWAY' }],
        { id: '1' }
      );
    })();

    // Check eligible stock: BIN-F02-1 must be excluded because it expires in < 1 day
    const eligible = getEligibleStock(db, 'SKU-FEFO-01');
    const eligibleBins = eligible.map((e) => e.bin_code);
    expect(eligibleBins).toContain('BIN-F01-1');
    expect(eligibleBins).toContain('BIN-F01-2');
    expect(eligibleBins).not.toContain('BIN-F02-1'); // excluded by FEFO threshold!

    // Reserve 10 units: must pick BIN-F01-2 because it has the earlier expiry date!
    const allocPlan = allocateStock(db, 'SKU-FEFO-01', 10);
    expect(allocPlan).not.toBeNull();
    expect(allocPlan).toHaveLength(1);
    expect(allocPlan![0].bin).toBe('BIN-F01-2'); // Earliest expiry!
    expect(allocPlan![0].qty).toBe(10);

    // Place an actual customer order for 25 units
    // Should take all 20 units of earliest expiry (BIN-F01-2), and 5 units from later expiry (BIN-F01-1)
    const order = executeReserveOrder(db, {
      customer_ref: 'CUST-FEFO-01',
      lines: [{ sku: 'SKU-FEFO-01', qty: 25 }],
      actor: manager
    });

    expect(order.status).toBe('RESERVED');
    const reservations = db.prepare(`
      SELECT r.bin_code, r.qty
      FROM reservations r
      JOIN orders o ON o.id = r.order_id
      WHERE o.ref = ?
      ORDER BY r.bin_code ASC
    `).all(order.ref) as Array<{
      bin_code: string;
      qty: number;
    }>;

    expect(reservations).toHaveLength(2);
    // BIN-F01-2 (early expiry) gets 20 units
    const rEarly = reservations.find((r) => r.bin_code === 'BIN-F01-2');
    expect(rEarly?.qty).toBe(20);
    // BIN-F01-1 (late expiry) gets 5 units
    const rLate = reservations.find((r) => r.bin_code === 'BIN-F01-1');
    expect(rLate?.qty).toBe(5);
  });

  it('P8-T6: Return to Vendor (RTV): moves stock QUAR -> EXT and records audit', () => {
    // Put 15 units into quarantine
    ensureLot(db, {
      lotId: 'LOT-DAMAGED-01',
      sku: 'SKU-FEFO-01',
      supplier: 'Bad Vendor Inc'
    });

    db.transaction(() => {
      postLedger(
        db,
        [{ from: 'EXT', to: 'QUAR', sku: 'SKU-FEFO-01', lotId: 'LOT-DAMAGED-01', qty: 15, type: 'QUARANTINE' }],
        { id: '1' }
      );
    })();

    const quarItems = getQuarantineInventory(db);
    expect(quarItems.some((q) => q.lot_id === 'LOT-DAMAGED-01' && q.qty === 15)).toBe(true);

    // Execute RTV for 10 units
    const rtvResult = executeRtv(
      db,
      {
        supplier: 'Bad Vendor Inc',
        sku: 'SKU-FEFO-01',
        lot_id: 'LOT-DAMAGED-01',
        qty: 10,
        reason: 'Broken seals during transport',
        reason_code: 'DAMAGED'
      },
      operator
    );

    expect(rtvResult.ok).toBe(true);
    expect(rtvResult.ref).toMatch(/^RTV-\d+/);

    // Check remaining in quarantine: 15 - 10 = 5
    const quarBal = db.prepare(`
      SELECT qty FROM location_balances WHERE location_key = 'QUAR' AND sku = ? AND lot_id = ?
    `).get('SKU-FEFO-01', 'LOT-DAMAGED-01') as { qty: number };
    expect(quarBal.qty).toBe(5);

    // Verify RTV list
    const rtvList = listRtvRecords(db);
    expect(rtvList.some((r) => r.ref === rtvResult.ref)).toBe(true);

    // Attempting to return more than remaining 5 fails with NEGATIVE_BALANCE
    expect(() => {
      executeRtv(
        db,
        {
          supplier: 'Bad Vendor Inc',
          sku: 'SKU-FEFO-01',
          lot_id: 'LOT-DAMAGED-01',
          qty: 10,
          reason: 'Excess return'
        },
        operator
      );
    }).toThrowError(/NEGATIVE_BALANCE/);

    const recon = reconcileLedger(db);
    expect(recon.ok).toBe(true);
  });

  it('P8-T7: Manual Putaway Override: requires reason code/note, audits override, spawns COUNT on BIN_FULL', () => {
    // Receive 10 units of SKU-FEFO-01
    const receipt = createReceipt(db, {
      supplier: 'Apex Co',
      lines: [{ sku: 'SKU-FEFO-01', qty: 10 }],
      actor: operator
    });

    const receiptLineId = receipt.lines[0].line_id;

    // 1. Override without reason code throws REASON_REQUIRED
    expect(() => {
      executePutaway(db, {
        receipt_line_id: receiptLineId,
        qty: 5,
        dest_bin: 'BIN-F01-2',
        recommended_bin: 'BIN-F01-1', // Override!
        actor: operator
      });
    }).toThrowError(/REASON_REQUIRED/);

    // 2. Override with BIN_FULL and note -> succeeds and creates COUNT task
    const putawayRes = executePutaway(db, {
      receipt_line_id: receiptLineId,
      qty: 5,
      dest_bin: 'BIN-F01-2',
      recommended_bin: 'BIN-F01-1',
      reason_code: 'BIN_FULL',
      note: 'Recommended bin BIN-F01-1 is physically overcrowded',
      actor: operator
    });

    expect(putawayRes.selection_mode).toBe('MANUAL');

    // Verify audit log has PUTAWAY_OVERRIDE
    const auditRow = db.prepare(`
      SELECT action, reason_code, details_json FROM audit_log WHERE action = 'PUTAWAY_OVERRIDE'
    `).get() as { action: string; reason_code: string; details_json: string };
    expect(auditRow).toBeDefined();
    expect(auditRow.reason_code).toBe('BIN_FULL');
    expect(auditRow.details_json).toContain('overcrowded');

    // Verify a COUNT floor task was automatically created for BIN-F01-1
    const countTask = db.prepare(`
      SELECT * FROM floor_tasks WHERE bin_code = 'BIN-F01-1' AND type = 'COUNT'
    `).get() as { type: string; status: string; priority: number };
    expect(countTask).toBeDefined();
    expect(countTask.type).toBe('COUNT');
    expect(countTask.status).toBe('OPEN');
    expect(countTask.priority).toBe(100);

    // Verify ledger balance
    const recon = reconcileLedger(db);
    expect(recon.ok).toBe(true);
  });
});
