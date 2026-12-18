import Database from 'better-sqlite3';
import { AppError } from '@dark-storage/shared';
import { runInTx } from '../db/tx.js';
import { postLedger, ensureLot } from '../ledger/postLedger.js';
import { createFloorTask } from './floorTasksRepo.js';
import { assertBinFree } from './exceptionsRepo.js';
import { appendAudit } from '../audit/appendAudit.js';

export interface ReplenishmentCheckOptions {
  binCode?: string;
  sku?: string;
}

export interface ReplenishmentTaskResult {
  taskRef: string;
  fromBin: string;
  toBin: string;
  sku: string;
  qty: number;
}

/**
 * Checks pick-face bins that dropped below min_qty threshold.
 * If eligible reserve stock exists and no open replenishment task is pending,
 * automatically generates a REPLENISH floor task.
 */
export function checkAndCreateReplenishment(
  db: Database.Database,
  options?: ReplenishmentCheckOptions
): { created: ReplenishmentTaskResult[]; count: number } {
  return runInTx(db, () => {
    let pickFaceQuery = `
      SELECT
        b.code as bin_code,
        b.current_sku as sku,
        b.current_qty,
        b.min_qty,
        b.max_qty,
        b.capacity
      FROM bins b
      WHERE b.zone_role = 'PICK_FACE'
        AND b.status = 'ACTIVE'
        AND COALESCE(b.pick_frozen, 0) = 0
        AND b.current_sku IS NOT NULL
        AND b.current_qty < b.min_qty
    `;

    const params: any[] = [];
    if (options?.binCode) {
      pickFaceQuery += ' AND b.code = ?';
      params.push(options.binCode);
    }
    if (options?.sku) {
      pickFaceQuery += ' AND b.current_sku = ?';
      params.push(options.sku);
    }

    const understockedBins = db.prepare(pickFaceQuery).all(...params) as Array<{
      bin_code: string;
      sku: string;
      current_qty: number;
      min_qty: number;
      max_qty: number;
      capacity: number;
    }>;

    const created: ReplenishmentTaskResult[] = [];

    for (const bin of understockedBins) {
      // 1. Guard against duplicate open/claimed tasks for this destination bin & SKU
      const existingTask = db.prepare(`
        SELECT task_ref FROM floor_tasks
        WHERE type = 'REPLENISH'
          AND dest_bin_code = ?
          AND sku = ?
          AND status IN ('OPEN', 'CLAIMED')
      `).get(bin.bin_code, bin.sku) as { task_ref: string } | undefined;

      if (existingTask) {
        continue; // Task already in progress
      }

      // 2. Search for available reserve stock in other bins
      const reserveRow = db.prepare(`
        SELECT
          b.code as bin_code,
          b.zone_role,
          COALESCE(i.qty, 0) as qty,
          COALESCE(i.reserved_qty, 0) as reserved_qty,
          (COALESCE(i.qty, 0) - COALESCE(i.reserved_qty, 0)) as available_qty
        FROM bins b
        JOIN inventory i ON i.bin_code = b.code
        WHERE i.sku = ?
          AND b.code != ?
          AND b.status = 'ACTIVE'
          AND COALESCE(b.pick_frozen, 0) = 0
          AND (COALESCE(i.qty, 0) - COALESCE(i.reserved_qty, 0)) > 0
        ORDER BY
          (CASE WHEN b.zone_role = 'RESERVE' THEN 0 ELSE 1 END) ASC,
          (COALESCE(i.qty, 0) - COALESCE(i.reserved_qty, 0)) DESC
        LIMIT 1
      `).get(bin.sku, bin.bin_code) as {
        bin_code: string;
        zone_role: string;
        qty: number;
        reserved_qty: number;
        available_qty: number;
      } | undefined;

      if (!reserveRow || reserveRow.available_qty <= 0) {
        continue; // No reserve stock available to replenish
      }

      // 3. Compute transfer quantity up to target max_qty
      const targetCapacity = bin.max_qty > 0 ? bin.max_qty : bin.capacity;
      const neededQty = targetCapacity - bin.current_qty;
      const transferQty = Math.min(neededQty, reserveRow.available_qty);

      if (transferQty <= 0) {
        continue;
      }

      // 4. Create REPLENISH floor task
      const taskRef = createFloorTask(db, {
        type: 'REPLENISH',
        binCode: reserveRow.bin_code,
        destBinCode: bin.bin_code,
        sku: bin.sku,
        qty: transferQty,
        priority: 150,
        createdBy: 'SYSTEM',
        payload: {
          min_qty: bin.min_qty,
          max_qty: targetCapacity,
          current_qty: bin.current_qty,
          reason: `Pick-face stock (${bin.current_qty}) fell below minimum (${bin.min_qty})`
        }
      });

      created.push({
        taskRef,
        fromBin: reserveRow.bin_code,
        toBin: bin.bin_code,
        sku: bin.sku,
        qty: transferQty
      });
    }

    return { created, count: created.length };
  });
}

/**
 * Executes a 3-scan physical replenishment task (fromScan, itemScan, toScan).
 * Moves stock from reserve bin to pick-face bin via postLedger with type 'REPLENISH'.
 */
export function executeReplenishmentTask(
  db: Database.Database,
  taskRef: string,
  params: { fromScan: string; itemScan: string; toScan: string },
  actor: { id: number | string; role: string; username?: string; name?: string }
): { ok: boolean; status: string; taskRef: string; fromBin: string; toBin: string; qty: number } {
  return runInTx(db, () => {
    const task = db.prepare('SELECT * FROM floor_tasks WHERE task_ref = ?').get(taskRef) as any;
    if (!task || task.type !== 'REPLENISH') {
      throw new AppError('NOT_FOUND', 404, `Replenishment task ${taskRef} not found`);
    }

    const isOwner =
      task.assigned_to === actor.username ||
      task.assigned_to === actor.name ||
      String(task.assigned_to) === String(actor.id) ||
      (!isNaN(Number(task.assigned_to)) && Number(task.assigned_to) === Number(actor.id));

    if (!isOwner) {
      throw new AppError('MISSION_NOT_OWNED', 403, 'You do not own this replenishment task');
    }

    if (params.fromScan.trim().toUpperCase() !== (task.bin_code || '').toUpperCase()) {
      throw new AppError('SCAN_WRONG_BIN', 422, `From bin scan '${params.fromScan}' does not match expected '${task.bin_code}'`);
    }

    if (params.itemScan.trim().toUpperCase() !== (task.sku || '').toUpperCase()) {
      throw new AppError('SCAN_WRONG_ITEM', 422, `Item scan '${params.itemScan}' does not match expected '${task.sku}'`);
    }

    if (params.toScan.trim().toUpperCase() !== (task.dest_bin_code || '').toUpperCase()) {
      throw new AppError('SCAN_WRONG_BIN', 422, `To bin scan '${params.toScan}' does not match expected '${task.dest_bin_code}'`);
    }

    assertBinFree(db, task.dest_bin_code);

    const lotRow = db.prepare(`
      SELECT lot_id FROM location_balances
      WHERE location_key = ? AND sku = ? AND qty > 0
      ORDER BY qty DESC LIMIT 1
    `).get(`BIN:${task.bin_code}`, task.sku) as { lot_id: string } | undefined;

    const lotId = lotRow?.lot_id || task.lot_id || `LOT-REPLENISH-${task.sku}`;
    ensureLot(db, { lotId, sku: task.sku });

    // Ledger movement: BIN -> BIN with type REPLENISH
    postLedger(
      db,
      [
        {
          sku: task.sku,
          lotId,
          qty: task.qty,
          from: `BIN:${task.bin_code}`,
          to: `BIN:${task.dest_bin_code}`,
          type: 'REPLENISH',
          refType: 'FLOOR_TASK',
          refId: taskRef
        }
      ],
      { id: String(actor.id) }
    );

    const nowIso = new Date().toISOString();
    db.prepare(`UPDATE floor_tasks SET status = 'DONE', completed_at = ? WHERE id = ?`).run(nowIso, task.id);

    appendAudit(db, {
      actor: { id: actor.id, role: actor.role },
      action: 'REPLENISHMENT_EXECUTED',
      entity_type: 'FLOOR_TASK',
      entity_id: taskRef,
      details: { from_bin: task.bin_code, to_bin: task.dest_bin_code, qty: task.qty, sku: task.sku }
    });

    return {
      ok: true,
      status: 'DONE',
      taskRef,
      fromBin: task.bin_code,
      toBin: task.dest_bin_code,
      qty: task.qty
    };
  });
}
