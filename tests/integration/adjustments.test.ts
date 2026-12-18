import { describe, it, expect, beforeEach } from 'vitest';
import Database from 'better-sqlite3';
import { makeTestDb, seedMinimal } from '../helpers/db.js';
import { postLedger, ensureLot, reconcileLedger } from '../../services/engine3-inventory/src/ledger/postLedger.js';
import {
  requestAdjustment,
  approveAdjustment,
  rejectAdjustment,
  flagDamageStock,
} from '../../services/engine3-inventory/src/domain/adjustmentsRepo.js';

describe('Phase 7: Adjustments & Dual-Control Integration Tests', () => {
  let db: Database.Database;

  const operator = { id: 3, role: 'OPERATOR', username: 'operator1' };
  const manager1 = { id: 1, role: 'MANAGER', username: 'manager1' };
  const manager2 = { id: 2, role: 'MANAGER', username: 'manager2' };

  beforeEach(() => {
    db = makeTestDb();
    seedMinimal(db);

    db.prepare(`
      INSERT OR IGNORE INTO products (sku, name, category, storage_class, active, barcode, weight_g, price_paise)
      VALUES ('SKU-TEST-001', 'Test Product', 'STANDARD', 'STANDARD', 1, 'SKU-TEST-001', 100, 60000)
    `).run();

    db.prepare(`
      INSERT OR IGNORE INTO shelves (code, aisle, bay, side, storage_class, status, nav_node_id, x, y)
      VALUES ('S-A01', 'A', 2, 'L', 'STANDARD', 'ACTIVE', 'NODE-01', 10, 10)
    `).run();

    db.prepare(`
      INSERT OR IGNORE INTO bins (code, shelf_code, level, capacity, status)
      VALUES ('BIN-A01-1', 'S-A01', 1, 50, 'ACTIVE')
    `).run();

    ensureLot(db, {
      lotId: 'LOT-TEST-001',
      sku: 'SKU-TEST-001',
      supplier: 'Test Supplier',
    });

    // Stock 20 units in BIN-A01-1
    db.transaction(() => {
      postLedger(
        db,
        [
          {
            sku: 'SKU-TEST-001',
            lotId: 'LOT-TEST-001',
            qty: 20,
            from: 'EXT',
            to: 'BIN:BIN-A01-1',
            type: 'PUTAWAY',
          },
        ],
        { id: '1' }
      );
    })();
  });

  it('promotes high-value adjustment (>= 5000 INR) to PENDING_SECOND_MANAGER, prevents same-user second approval, and completes on second manager approval', () => {
    // 1. Operator requests adjustment for -10 units (Value = 10 * 600 = 6,000 INR >= 5,000 INR)
    const reqRes = requestAdjustment(
      db,
      {
        binCode: 'BIN-A01-1',
        sku: 'SKU-TEST-001',
        deltaQty: -10,
        reasonCode: 'CYCLE_COUNT',
        note: 'High-value variance detected',
      },
      operator
    );
    expect(reqRes.ok).toBe(true);
    expect(reqRes.status).toBe('PENDING_MANAGER');
    const adjRef = reqRes.adjRef;

    // 2. Requester cannot approve their own adjustment
    expect(() => {
      approveAdjustment(db, adjRef, {}, operator);
    }).toThrow(/SELF_APPROVAL_FORBIDDEN/);

    // 3. Manager 1 approves: since value >= 5,000 INR, promoted to PENDING_SECOND_MANAGER
    const mgrApproveRes = approveAdjustment(db, adjRef, { note: 'Manager 1 verification ok' }, manager1);
    expect(mgrApproveRes.ok).toBe(true);
    expect(mgrApproveRes.status).toBe('PENDING_SECOND_MANAGER');

    const adjAfterMgr = db.prepare('SELECT status, manager1_id FROM inventory_adjustments WHERE adj_ref = ?').get(adjRef) as any;
    expect(adjAfterMgr.status).toBe('PENDING_SECOND_MANAGER');
    expect(adjAfterMgr.manager1_id).toBe(String(manager1.id));

    // 4. Same manager cannot perform second approval
    expect(() => {
      approveAdjustment(db, adjRef, {}, manager1);
    }).toThrow(/SELF_APPROVAL_FORBIDDEN/);

    // 5. Manager 2 performs second approval
    const mgr2ApproveRes = approveAdjustment(db, adjRef, { note: 'Manager 2 signoff' }, manager2);
    expect(mgr2ApproveRes.ok).toBe(true);
    expect(mgr2ApproveRes.status).toBe('APPLIED');

    const adjAfterMgr2 = db.prepare('SELECT status, manager2_id FROM inventory_adjustments WHERE adj_ref = ?').get(adjRef) as any;
    expect(adjAfterMgr2.status).toBe('APPLIED');
    expect(adjAfterMgr2.manager2_id).toBe(String(manager2.id));

    // 6. Verify ledger entry ADJUST_OUT
    const ledgerEntry = db.prepare(`
      SELECT * FROM ledger_entries
      WHERE sku = 'SKU-TEST-001' AND from_loc = 'BIN:BIN-A01-1' AND to_loc = 'LOST'
    `).get() as any;
    expect(ledgerEntry).toBeDefined();
    expect(ledgerEntry.qty).toBe(10);
    expect(ledgerEntry.entry_type).toBe('ADJUST_OUT');

    // 7. Verify inventory balance updated to 10
    const inv = db.prepare('SELECT qty FROM inventory WHERE bin_code = ?').get('BIN-A01-1') as any;
    expect(inv.qty).toBe(10);

    const recon = reconcileLedger(db);
    expect(recon.ok).toBe(true);
    expect(recon.drift_count).toBe(0);
  });

  it('quarantines stock on damage flag and restores stock from QUAR to BIN if write-off is rejected', () => {
    // 1. Flag 3 units in BIN-A01-1 as damaged
    const flagRes = flagDamageStock(
      db,
      { binCode: 'BIN-A01-1', qty: 3, note: 'Water leak from ceiling' },
      operator
    );
    expect(flagRes.ok).toBe(true);
    expect(flagRes.quarantinedQty).toBe(3);

    // Verify stock moved from BIN:BIN-A01-1 to QUAR
    const invAfterFlag = db.prepare('SELECT qty FROM inventory WHERE bin_code = ?').get('BIN-A01-1') as any;
    expect(invAfterFlag.qty).toBe(17); // 20 - 3 = 17

    const quarBal = db.prepare("SELECT qty FROM location_balances WHERE location_key = 'QUAR' AND sku = 'SKU-TEST-001'").get() as any;
    expect(quarBal.qty).toBe(3);

    // 2. Find created DAMAGE_WRITE_OFF adjustment
    const adj = db.prepare("SELECT * FROM inventory_adjustments WHERE bin_code = 'BIN-A01-1' AND kind = 'DAMAGE_WRITE_OFF'").get() as any;
    expect(adj).toBeDefined();
    expect(adj.status).toBe('PENDING_MANAGER');
    expect(adj.delta_qty).toBe(-3);

    // 3. Manager rejects the damage write-off (e.g. items inspected and found undamaged)
    const rejectRes = rejectAdjustment(
      db,
      adj.adj_ref,
      { reasonCode: 'FALSE_ALARM', note: 'Packaging slightly damp, products intact' },
      manager1
    );
    expect(rejectRes.ok).toBe(true);
    expect(rejectRes.status).toBe('REJECTED');

    // 4. Verify stock released from QUAR back to BIN:BIN-A01-1
    const invAfterReject = db.prepare('SELECT qty FROM inventory WHERE bin_code = ?').get('BIN-A01-1') as any;
    expect(invAfterReject.qty).toBe(20); // Restored!

    const quarBalAfterReject = db.prepare("SELECT qty FROM location_balances WHERE location_key = 'QUAR' AND sku = 'SKU-TEST-001'").get() as any;
    expect(quarBalAfterReject.qty).toBe(0);

    // Verify ledger has QUARANTINE_RELEASE entry
    const releaseEntry = db.prepare(`
      SELECT * FROM ledger_entries
      WHERE sku = 'SKU-TEST-001' AND from_loc = 'QUAR' AND to_loc = 'BIN:BIN-A01-1'
    `).get() as any;
    expect(releaseEntry).toBeDefined();
    expect(releaseEntry.entry_type).toBe('QUARANTINE_RELEASE');
    expect(releaseEntry.qty).toBe(3);

    const recon = reconcileLedger(db);
    expect(recon.ok).toBe(true);
    expect(recon.drift_count).toBe(0);
  });
});
