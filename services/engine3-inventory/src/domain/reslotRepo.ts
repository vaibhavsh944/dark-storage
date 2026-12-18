import Database from 'better-sqlite3';
import { AppError } from '@dark-storage/shared';
import { runInTx } from '../db/tx.js';
import { nextRef } from './ids.js';
import { getConfig } from './config.js';
import { createFloorTask } from './floorTasksRepo.js';
import { appendAudit } from '../audit/appendAudit.js';

export interface ProposedReslotMove {
  sku: string;
  from_bin: string;
  to_bin: string;
  qty: number;
  reason: string;
  effort_cost_sec: number;
  estimated_saving_sec: number;
  ratio: number;
}

export interface ReslotRunRecord {
  id: number;
  ref: string;
  status: 'SIMULATED' | 'APPROVED' | 'REJECTED' | 'APPLIED' | 'COMPLETED';
  strategy: string;
  proposed_moves: number;
  estimated_time_saving_sec: number;
  moves: ProposedReslotMove[];
  simulated_by?: number;
  simulated_at: string;
  approved_by?: number;
  approved_at?: string;
  notes?: string;
}

/**
 * Simulates intelligent re-slotting of products based on velocity (ABC class),
 * weight-level ergonomics, and walking distance savings.
 */
export function simulateReslot(
  db: Database.Database,
  actor: { id: number | string; role: string; username?: string; name?: string },
  options?: { maxMoves?: number }
): ReslotRunRecord {
  return runInTx(db, () => {
    const minRatio = getConfig<number>(db, 'reslot.benefit_effort_ratio') || 2.0;
    const maxMoves = options?.maxMoves ?? 10;

    // 1. Find candidate products with current inventory locations
    const candidates = db.prepare(`
      SELECT
        i.sku,
        p.name as product_name,
        p.category,
        COALESCE(p.weight_g, 250) as weight_g,
        COALESCE(p.abc_class, 'B') as abc_class,
        b.code as from_bin,
        b.shelf_code,
        b.level as from_level,
        b.zone_role as from_zone_role,
        s.nav_node_id,
        s.x, s.y,
        i.qty
      FROM inventory i
      JOIN products p ON p.sku = i.sku
      JOIN bins b ON b.code = i.bin_code
      JOIN shelves s ON s.code = b.shelf_code
      WHERE i.qty > 0
        AND COALESCE(i.reserved_qty, 0) = 0
        AND b.status = 'ACTIVE'
        AND COALESCE(b.pick_frozen, 0) = 0
      ORDER BY p.sku ASC
    `).all() as any[];

    // 2. Query empty or compatible destination bins
    const potentialBins = db.prepare(`
      SELECT
        b.code as bin_code,
        b.shelf_code,
        b.level,
        b.capacity,
        b.zone_role,
        s.nav_node_id,
        s.x, s.y,
        COALESCE(b.current_qty, 0) as current_qty,
        b.current_sku
      FROM bins b
      JOIN shelves s ON s.code = b.shelf_code
      WHERE b.status = 'ACTIVE'
        AND COALESCE(b.pick_frozen, 0) = 0
        AND s.status = 'ACTIVE'
        AND (b.current_qty = 0 OR b.current_sku IS NULL)
      ORDER BY b.level ASC, s.x ASC
    `).all() as any[];

    const proposedMoves: ProposedReslotMove[] = [];
    const usedDestBins = new Set<string>();
    let totalSavingsSec = 0;

    for (const item of candidates) {
      if (proposedMoves.length >= maxMoves) break;

      // Condition 1: Heavy product on high shelf level (level >= 3)
      if (item.weight_g >= 1000 && item.from_level >= 3) {
        const dest = potentialBins.find(
          b => b.level <= 2 && !usedDestBins.has(b.bin_code) && b.capacity >= item.qty
        );
        if (dest) {
          const effortSec = 45;
          const savingSec = 120; // ergonomic & picking time saved
          const ratio = Math.round((savingSec / effortSec) * 10) / 10;
          if (ratio >= minRatio) {
            usedDestBins.add(dest.bin_code);
            totalSavingsSec += savingSec;
            proposedMoves.push({
              sku: item.sku,
              from_bin: item.from_bin,
              to_bin: dest.bin_code,
              qty: item.qty,
              reason: `Heavy product (${item.weight_g}g) moved from Level ${item.from_level} to Level ${dest.level} for ergonomic picking`,
              effort_cost_sec: effortSec,
              estimated_saving_sec: savingSec,
              ratio
            });
            continue;
          }
        }
      }

      // Condition 2: Fast-moving Class A product in reserve zone or high distance
      if (item.abc_class === 'A' && (item.from_zone_role === 'RESERVE' || item.x > 30)) {
        const dest = potentialBins.find(
          b => b.zone_role === 'PICK_FACE' && b.x <= 20 && !usedDestBins.has(b.bin_code) && b.capacity >= item.qty
        );
        if (dest) {
          const effortSec = 40;
          const savingSec = 150; // travel distance reduction across high-volume orders
          const ratio = Math.round((savingSec / effortSec) * 10) / 10;
          if (ratio >= minRatio) {
            usedDestBins.add(dest.bin_code);
            totalSavingsSec += savingSec;
            proposedMoves.push({
              sku: item.sku,
              from_bin: item.from_bin,
              to_bin: dest.bin_code,
              qty: item.qty,
              reason: `High-velocity Class A SKU relocated to accessible PICK_FACE near packing area`,
              effort_cost_sec: effortSec,
              estimated_saving_sec: savingSec,
              ratio
            });
            continue;
          }
        }
      }

      // Condition 3: Slow-moving Class C product occupying prime pick-face bin
      if (item.abc_class === 'C' && item.from_zone_role === 'PICK_FACE' && item.x <= 15) {
        const dest = potentialBins.find(
          b => b.zone_role === 'RESERVE' && !usedDestBins.has(b.bin_code) && b.capacity >= item.qty
        );
        if (dest) {
          const effortSec = 35;
          const savingSec = 80;
          const ratio = Math.round((savingSec / effortSec) * 10) / 10;
          if (ratio >= minRatio) {
            usedDestBins.add(dest.bin_code);
            totalSavingsSec += savingSec;
            proposedMoves.push({
              sku: item.sku,
              from_bin: item.from_bin,
              to_bin: dest.bin_code,
              qty: item.qty,
              reason: `Slow-moving Class C SKU moved to reserve bin to free prime pick-face capacity`,
              effort_cost_sec: effortSec,
              estimated_saving_sec: savingSec,
              ratio
            });
            continue;
          }
        }
      }
    }

    const ref = nextRef(db, 'reslot');
    const nowIso = new Date().toISOString();
    const actorId = typeof actor.id === 'number' ? actor.id : (Number(actor.id) || 1);

    db.prepare(`
      INSERT INTO reslot_runs (
        ref, status, strategy, proposed_moves, estimated_time_saving_sec,
        moves_json, simulated_by, simulated_at
      ) VALUES (
        ?, 'SIMULATED', 'EFFORT_BENEFIT', ?, ?, ?, ?, ?
      )
    `).run(
      ref,
      proposedMoves.length,
      totalSavingsSec,
      JSON.stringify(proposedMoves),
      actorId,
      nowIso
    );

    appendAudit(db, {
      actor: { id: actor.id, role: actor.role },
      action: 'RESLOT_SIMULATED',
      entity_type: 'RESLOT_RUN',
      entity_id: ref,
      details: { proposed_moves: proposedMoves.length, estimated_saving_sec: totalSavingsSec }
    });

    return {
      id: 0,
      ref,
      status: 'SIMULATED',
      strategy: 'EFFORT_BENEFIT',
      proposed_moves: proposedMoves.length,
      estimated_time_saving_sec: totalSavingsSec,
      moves: proposedMoves,
      simulated_by: actorId,
      simulated_at: nowIso
    };
  });
}

/**
 * Approves a simulated re-slotting run and automatically generates RELOCATE floor tasks
 * for floor operators to perform the physical stock movements.
 */
export function approveReslotRun(
  db: Database.Database,
  runRef: string,
  actor: { id: number | string; role: string; username?: string; name?: string }
): { ok: boolean; ref: string; status: string; tasks_created: number } {
  return runInTx(db, () => {
    const run = db.prepare('SELECT * FROM reslot_runs WHERE ref = ?').get(runRef) as any;
    if (!run) {
      throw new AppError('NOT_FOUND', 404, `Re-slot run ${runRef} not found`);
    }

    if (run.status !== 'SIMULATED') {
      throw new AppError('RUN_NOT_IN_SIMULATION', 409, `Cannot approve re-slot run in status ${run.status}`);
    }

    const moves: ProposedReslotMove[] = JSON.parse(run.moves_json || '[]');
    const actorId = typeof actor.id === 'number' ? actor.id : (Number(actor.id) || 1);
    const nowIso = new Date().toISOString();

    let tasksCreated = 0;
    for (const move of moves) {
      createFloorTask(db, {
        type: 'RELOCATE',
        binCode: move.from_bin,
        destBinCode: move.to_bin,
        sku: move.sku,
        qty: move.qty,
        priority: 250,
        sourceRef: runRef,
        createdBy: String(actor.id),
        payload: {
          reslot_ref: runRef,
          reason: move.reason,
          benefit_ratio: move.ratio
        }
      });
      tasksCreated++;
    }

    db.prepare(`
      UPDATE reslot_runs
      SET status = 'APPROVED',
          approved_by = ?,
          approved_at = ?
      WHERE id = ?
    `).run(actorId, nowIso, run.id);

    appendAudit(db, {
      actor: { id: actor.id, role: actor.role },
      action: 'RESLOT_APPROVED',
      entity_type: 'RESLOT_RUN',
      entity_id: runRef,
      details: { tasks_created: tasksCreated }
    });

    return {
      ok: true,
      ref: runRef,
      status: 'APPROVED',
      tasks_created: tasksCreated
    };
  });
}

/**
 * Retrieves a single re-slot run by reference.
 */
export function getReslotRun(db: Database.Database, runRef: string): ReslotRunRecord | null {
  const row = db.prepare('SELECT * FROM reslot_runs WHERE ref = ?').get(runRef) as any;
  if (!row) return null;

  return {
    id: row.id,
    ref: row.ref,
    status: row.status,
    strategy: row.strategy,
    proposed_moves: row.proposed_moves,
    estimated_time_saving_sec: row.estimated_time_saving_sec,
    moves: JSON.parse(row.moves_json || '[]'),
    simulated_by: row.simulated_by,
    simulated_at: row.simulated_at,
    approved_by: row.approved_by,
    approved_at: row.approved_at,
    notes: row.notes
  };
}

/**
 * Lists historical and active re-slot runs.
 */
export function listReslotRuns(db: Database.Database, status?: string): ReslotRunRecord[] {
  let sql = 'SELECT * FROM reslot_runs';
  const params: any[] = [];
  if (status) {
    sql += ' WHERE status = ?';
    params.push(status);
  }
  sql += ' ORDER BY id DESC';

  const rows = db.prepare(sql).all(...params) as any[];
  return rows.map(r => ({
    id: r.id,
    ref: r.ref,
    status: r.status,
    strategy: r.strategy,
    proposed_moves: r.proposed_moves,
    estimated_time_saving_sec: r.estimated_time_saving_sec,
    moves: JSON.parse(r.moves_json || '[]'),
    simulated_by: r.simulated_by,
    simulated_at: r.simulated_at,
    approved_by: r.approved_by,
    approved_at: r.approved_at,
    notes: r.notes
  }));
}
