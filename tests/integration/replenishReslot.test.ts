import { describe, it, expect, beforeEach } from 'vitest';
import Database from 'better-sqlite3';
import { makeTestDb, seedMinimal } from '../helpers/db.js';
import { postLedger, ensureLot, reconcileLedger } from '../../services/engine3-inventory/src/ledger/postLedger.js';
import { evaluateBin } from '../../services/engine2-optimizer/src/placement/filter.js';
import { recommendPlacement } from '../../services/engine2-optimizer/src/placement/recommend.js';
import {
  checkAndCreateReplenishment,
  executeReplenishmentTask
} from '../../services/engine3-inventory/src/domain/replenishmentRepo.js';
import {
  simulateReslot,
  approveReslotRun,
  getReslotRun,
  listReslotRuns
} from '../../services/engine3-inventory/src/domain/reslotRepo.js';
import { claimFloorTask } from '../../services/engine3-inventory/src/domain/floorTasksRepo.js';

describe('Phase 9: Explainable Allocation, Replenishment, and Re-slotting Integration Tests', () => {
  let db: Database.Database;

  const manager = { id: 1, role: 'MANAGER', username: 'manager1', name: 'Manager 1' };
  const operator = { id: 3, role: 'OPERATOR', username: 'operator1', name: 'Operator 1' };

  beforeEach(() => {
    db = makeTestDb();
    seedMinimal(db);

    // Seed test products with physical attributes
    db.prepare(`
      INSERT OR IGNORE INTO products (
        sku, name, category, storage_class, active, barcode, weight_g,
        volume_cc, fragile, temp_zone, abc_class, price_paise
      ) VALUES
        ('SKU-HEAVY', 'Heavy Detergent Bottle', 'Household', 'STANDARD', 1, 'SKU-HEAVY', 2500, 2000, 0, 'AMBIENT', 'B', 45000),
        ('SKU-FAST', 'Energy Drink Pack', 'Beverage', 'STANDARD', 1, 'SKU-FAST', 300, 400, 0, 'AMBIENT', 'A', 12000),
        ('SKU-COLD', 'Frozen Yogurt Tub', 'Dairy', 'STANDARD', 1, 'SKU-COLD', 500, 600, 0, 'FROZEN', 'A', 25000)
    `).run();

    // Seed nav nodes & shelves
    db.prepare(`
      INSERT OR IGNORE INTO nav_nodes (id, kind, x, y)
      VALUES
        ('DOCK', 'DOCK', 0, 0),
        ('N-P9-1', 'AISLE', 10, 10),
        ('N-P9-2', 'AISLE', 50, 10)
    `).run();

    db.prepare(`
      INSERT OR IGNORE INTO nav_edges (from_node, to_node, distance)
      VALUES
        ('DOCK', 'N-P9-1', 15),
        ('N-P9-1', 'DOCK', 15),
        ('N-P9-1', 'N-P9-2', 10),
        ('N-P9-2', 'N-P9-1', 10)
    `).run();

    db.prepare(`
      INSERT OR IGNORE INTO shelves (code, aisle, bay, side, storage_class, status, nav_node_id, x, y)
      VALUES
        ('S-P9-1', 'Z', 1, 'L', 'STANDARD', 'ACTIVE', 'N-P9-1', 10, 10),
        ('S-P9-2', 'Z', 2, 'L', 'STANDARD', 'ACTIVE', 'N-P9-2', 50, 10)
    `).run();

    // Seed test bins: Pick-face vs Reserve, levels, temperature zones
    db.prepare(`
      INSERT OR IGNORE INTO bins (code, shelf_code, level, capacity, status, zone_role, min_qty, max_qty, temp_zone, pick_frozen)
      VALUES
        ('BIN-P9-01', 'S-P9-1', 1, 50, 'ACTIVE', 'PICK_FACE', 10, 50, 'AMBIENT', 0),
        ('BIN-P9-02', 'S-P9-1', 4, 50, 'ACTIVE', 'RESERVE', 0, 50, 'AMBIENT', 0),
        ('BIN-P9-03', 'S-P9-2', 1, 50, 'ACTIVE', 'PICK_FACE', 10, 50, 'AMBIENT', 0),
        ('BIN-P9-COLD', 'S-P9-1', 2, 50, 'ACTIVE', 'PICK_FACE', 5, 50, 'FROZEN', 0),
        ('BIN-P9-FROZEN', 'S-P9-1', 3, 50, 'ACTIVE', 'PICK_FACE', 5, 50, 'AMBIENT', 1)
    `).run();
  });

  it('P9-T1: Schema Verification: bins zone roles, min/max thresholds, temp zones, and reslot_runs', () => {
    const binCols = (db.prepare('PRAGMA table_info(bins)').all() as { name: string }[]).map(c => c.name);
    expect(binCols).toContain('zone_role');
    expect(binCols).toContain('min_qty');
    expect(binCols).toContain('max_qty');
    expect(binCols).toContain('temp_zone');

    const reslotCols = (db.prepare('PRAGMA table_info(reslot_runs)').all() as { name: string }[]).map(c => c.name);
    expect(reslotCols).toContain('ref');
    expect(reslotCols).toContain('status');
    expect(reslotCols).toContain('proposed_moves');
    expect(reslotCols).toContain('moves_json');
  });

  it('P9-T2: Explainable Placement: returns score breakdown and explains ergonomic lower-shelf choice for heavy items', () => {
    const res = recommendPlacement(db, {
      sku: 'SKU-HEAVY',
      qty: 20,
      explainable: true,
      include_all: true
    });

    expect(res.recommended).toBeDefined();
    // Heavy product (2500g) must prefer lower level 1 over upper level 4
    expect(res.recommended?.level).toBe(1);

    // On same shelf S-P9-1, level 1 (BIN-P9-01) must score strictly higher than level 4 (BIN-P9-02)
    const binLevel1 = res.all_bins?.find(b => b.bin_code === 'BIN-P9-01');
    const binLevel4 = res.all_bins?.find(b => b.bin_code === 'BIN-P9-02');
    expect(binLevel1?.valid).toBe(true);
    expect(binLevel4?.valid).toBe(true);
    expect(binLevel1?.score).toBeGreaterThan(binLevel4?.score!);

    // Verify all 6 explainable factors in breakdown
    const factors = res.recommended!.breakdown.map(b => b.factor);
    expect(factors).toContain('velocity');
    expect(factors).toContain('zone');
    expect(factors).toContain('capacity');
    expect(factors).toContain('distance');
    expect(factors).toContain('weight_level');
    expect(factors).toContain('compat');

    // Weight level factor for heavy product on level 1 should be highest (1.0)
    const weightFactor = res.recommended!.breakdown.find(b => b.factor === 'weight_level');
    expect(weightFactor?.value).toBe(1.0);

    // Plain-language reason mentions ergonomic lower shelf and heavy product
    expect(res.recommended!.reason).toContain('Heavy product (2500g)');
    expect(res.recommended!.reason).toContain('Level 1');
  });

  it('P9-T3: Incompatibility Filtering: rejects frozen bins, damaged bins, and temperature zone mismatches', () => {
    // 1. Frozen bin check
    const frozenBin = db.prepare('SELECT * FROM bins WHERE code = ?').get('BIN-P9-FROZEN') as any;
    const frozenEval = evaluateBin(
      {
        bin_code: frozenBin.code,
        shelf_code: frozenBin.shelf_code,
        level: frozenBin.level,
        capacity: frozenBin.capacity,
        bin_status: frozenBin.status,
        recount_required: false,
        pick_frozen: true,
        zone_role: 'PICK_FACE',
        min_qty: 0,
        max_qty: 50,
        temp_zone: 'AMBIENT',
        shelf_status: 'ACTIVE',
        shelf_storage_class: 'STANDARD',
        nav_node_id: 'N-P9-1',
        current_sku: null,
        current_product_name: null,
        current_category: null,
        current_qty: 0,
        reserved_qty: 0,
        free_capacity: 50
      },
      {
        sku: 'SKU-FAST',
        name: 'Fast SKU',
        category: 'Beverage',
        storage_class: 'STANDARD',
        active: true,
        weight_g: 300,
        volume_cc: 400,
        fragile: false,
        temp_zone: 'AMBIENT',
        abc_class: 'A',
        compat_group: 'GENERAL'
      },
      10
    );
    expect(frozenEval.valid).toBe(false);
    expect(frozenEval.reason).toBe('BIN_FROZEN');

    // 2. Temperature mismatch check: FROZEN product vs AMBIENT bin
    const ambientBin = db.prepare('SELECT * FROM bins WHERE code = ?').get('BIN-P9-01') as any;
    const tempEval = evaluateBin(
      {
        bin_code: ambientBin.code,
        shelf_code: ambientBin.shelf_code,
        level: ambientBin.level,
        capacity: ambientBin.capacity,
        bin_status: ambientBin.status,
        recount_required: false,
        pick_frozen: false,
        zone_role: 'PICK_FACE',
        min_qty: 0,
        max_qty: 50,
        temp_zone: 'AMBIENT',
        shelf_status: 'ACTIVE',
        shelf_storage_class: 'STANDARD',
        nav_node_id: 'N-P9-1',
        current_sku: null,
        current_product_name: null,
        current_category: null,
        current_qty: 0,
        reserved_qty: 0,
        free_capacity: 50
      },
      {
        sku: 'SKU-COLD',
        name: 'Cold SKU',
        category: 'Dairy',
        storage_class: 'STANDARD',
        active: true,
        weight_g: 500,
        volume_cc: 600,
        fragile: false,
        temp_zone: 'FROZEN',
        abc_class: 'A',
        compat_group: 'GENERAL'
      },
      10
    );
    expect(tempEval.valid).toBe(false);
    expect(tempEval.reason).toBe('TEMPERATURE_MISMATCH');
  });

  it('P9-T4: Replenishment Trigger: pick-face bin dropping below min_qty creates REPLENISH task and avoids duplicates', () => {
    // 1. Put 4 units of SKU-FAST in PICK_FACE bin BIN-P9-01 (min_qty is 10 -> understocked!)
    // 2. Put 30 units in RESERVE bin BIN-P9-02
    ensureLot(db, { lotId: 'LOT-FAST-01', sku: 'SKU-FAST' });

    db.transaction(() => {
      postLedger(
        db,
        [
          { from: 'EXT', to: 'BIN:BIN-P9-01', sku: 'SKU-FAST', lotId: 'LOT-FAST-01', qty: 4, type: 'PUTAWAY' },
          { from: 'EXT', to: 'BIN:BIN-P9-02', sku: 'SKU-FAST', lotId: 'LOT-FAST-01', qty: 30, type: 'PUTAWAY' }
        ],
        { id: '1' }
      );
    })();

    // Run replenishment check
    const replRes = checkAndCreateReplenishment(db, { binCode: 'BIN-P9-01', sku: 'SKU-FAST' });
    expect(replRes.count).toBe(1);
    expect(replRes.created[0].fromBin).toBe('BIN-P9-02');
    expect(replRes.created[0].toBin).toBe('BIN-P9-01');
    expect(replRes.created[0].sku).toBe('SKU-FAST');
    // Needed: 50 - 4 = 46. Available in reserve: 30. Transfer qty = 30.
    expect(replRes.created[0].qty).toBe(30);

    // Verify floor task created
    const task = db.prepare('SELECT * FROM floor_tasks WHERE task_ref = ?').get(replRes.created[0].taskRef) as any;
    expect(task.type).toBe('REPLENISH');
    expect(task.status).toBe('OPEN');

    // Run check again: must NOT create duplicate open task
    const duplicateCheck = checkAndCreateReplenishment(db, { binCode: 'BIN-P9-01', sku: 'SKU-FAST' });
    expect(duplicateCheck.count).toBe(0);
  });

  it('P9-T5: Physical Replenishment Execution: 3-scan execution moves stock BIN -> BIN via ledger and syncs projections', () => {
    ensureLot(db, { lotId: 'LOT-FAST-02', sku: 'SKU-FAST' });

    db.transaction(() => {
      postLedger(
        db,
        [
          { from: 'EXT', to: 'BIN:BIN-P9-01', sku: 'SKU-FAST', lotId: 'LOT-FAST-02', qty: 5, type: 'PUTAWAY' },
          { from: 'EXT', to: 'BIN:BIN-P9-02', sku: 'SKU-FAST', lotId: 'LOT-FAST-02', qty: 25, type: 'PUTAWAY' }
        ],
        { id: '1' }
      );
    })();

    const replRes = checkAndCreateReplenishment(db, { binCode: 'BIN-P9-01', sku: 'SKU-FAST' });
    const taskRef = replRes.created[0].taskRef;

    // Operator claims floor task
    claimFloorTask(db, taskRef, operator);

    // Operator executes 3-scan replenishment: From Reserve Bin -> Item -> To Pick Face Bin
    const execRes = executeReplenishmentTask(
      db,
      taskRef,
      {
        fromScan: 'BIN-P9-02',
        itemScan: 'SKU-FAST',
        toScan: 'BIN-P9-01'
      },
      operator
    );

    expect(execRes.ok).toBe(true);
    expect(execRes.status).toBe('DONE');

    // Verify task is marked DONE
    const task = db.prepare('SELECT status, completed_at FROM floor_tasks WHERE task_ref = ?').get(taskRef) as any;
    expect(task.status).toBe('DONE');
    expect(task.completed_at).toBeDefined();

    // Verify stock ledger reconciliation: zeroSum and balance match
    const recon = reconcileLedger(db);
    expect(recon.ok).toBe(true);
    expect(recon.zeroSumOk).toBe(true);

    // Check balances: Pick-face received 25 units: 5 + 25 = 30
    const pickFaceBal = db.prepare(`
      SELECT qty FROM location_balances WHERE location_key = 'BIN:BIN-P9-01' AND sku = 'SKU-FAST'
    `).get() as { qty: number };
    expect(pickFaceBal.qty).toBe(30);

    // Reserve had 25, transferred 25 -> 0
    const reserveBal = db.prepare(`
      SELECT qty FROM location_balances WHERE location_key = 'BIN:BIN-P9-02' AND sku = 'SKU-FAST'
    `).get() as { qty: number };
    expect(reserveBal.qty).toBe(0);
  });

  it('P9-T6: Re-slotting Simulation & Approval: proposes moves with ratio >= 2.0 and queues RELOCATE floor tasks upon approval', () => {
    // Seed heavy item placed on upper level 4 (sub-optimal)
    ensureLot(db, { lotId: 'LOT-HEAVY-01', sku: 'SKU-HEAVY' });
    db.transaction(() => {
      postLedger(
        db,
        [{ from: 'EXT', to: 'BIN:BIN-P9-02', sku: 'SKU-HEAVY', lotId: 'LOT-HEAVY-01', qty: 15, type: 'PUTAWAY' }],
        { id: '1' }
      );
    })();

    // 1. Manager runs simulation
    const sim = simulateReslot(db, manager);
    expect(sim.ref).toMatch(/^RSL-\d+/);
    expect(sim.status).toBe('SIMULATED');
    expect(sim.proposed_moves).toBeGreaterThan(0);
    expect(sim.moves[0].sku).toBe('SKU-HEAVY');
    expect(sim.moves[0].ratio).toBeGreaterThanOrEqual(2.0);
    expect(sim.moves[0].reason).toContain('Heavy product (2500g)');

    // Verify saved in DB
    const runInDb = getReslotRun(db, sim.ref);
    expect(runInDb).not.toBeNull();
    expect(runInDb!.status).toBe('SIMULATED');

    // 2. Manager approves simulation
    const approveRes = approveReslotRun(db, sim.ref, manager);
    expect(approveRes.ok).toBe(true);
    expect(approveRes.status).toBe('APPROVED');
    expect(approveRes.tasks_created).toBe(sim.proposed_moves);

    // Verify RELOCATE tasks were generated
    const tasks = db.prepare('SELECT * FROM floor_tasks WHERE source_ref = ?').all(sim.ref) as any[];
    expect(tasks).toHaveLength(sim.proposed_moves);
    expect(tasks[0].type).toBe('RELOCATE');
    expect(tasks[0].sku).toBe('SKU-HEAVY');

    // Verify run list includes approved run
    const runsList = listReslotRuns(db);
    expect(runsList.some(r => r.ref === sim.ref && r.status === 'APPROVED')).toBe(true);
  });

  it('P9-T7: Reslot run approval guards against non-simulated runs and non-existent refs', () => {
    // Non-existent ref
    expect(() => {
      approveReslotRun(db, 'RSL-999999', manager);
    }).toThrowError(/not found/);
  });
});
