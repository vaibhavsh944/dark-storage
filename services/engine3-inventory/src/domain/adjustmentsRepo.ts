import Database from 'better-sqlite3';
import { AppError, transition } from '@dark-storage/shared';
import { nextRef } from './ids.js';
import { appendAudit } from '../audit/appendAudit.js';
import { emit } from './outbox.js';
import { postLedger, ensureLot } from '../ledger/postLedger.js';
import { createFloorTask } from './floorTasksRepo.js';
import { assertBinFree } from './exceptionsRepo.js';

export function submitBlindCount(
  db: Database.Database,
  taskRef: string,
  params: { binScan: string; countedQty: number },
  actor: { id: number | string; role: string; username?: string; name?: string }
): { ok: boolean; taskRef: string; status: string; round: number } {
  const execute = () => {
    const task = db.prepare('SELECT * FROM floor_tasks WHERE task_ref = ?').get(taskRef) as any;
    if (!task) {
      throw new AppError('NOT_FOUND', 404, `Floor task ${taskRef} not found`);
    }

    if (task.type !== 'COUNT') {
      throw new AppError('STATE_CONFLICT', 409, `Task is of type ${task.type}, expected COUNT`);
    }

    const isOwner =
      task.assigned_to === actor.username ||
      task.assigned_to === actor.name ||
      String(task.assigned_to) === String(actor.id) ||
      (!isNaN(Number(task.assigned_to)) && Number(task.assigned_to) === Number(actor.id));

    if (!isOwner) {
      throw new AppError('MISSION_NOT_OWNED', 403, 'You do not own this count task');
    }

    const cleanScan = params.binScan.trim().toUpperCase();
    if (cleanScan !== (task.bin_code || '').toUpperCase()) {
      throw new AppError('SCAN_WRONG_BIN', 422, `Scanned bin '${cleanScan}' does not match expected bin '${task.bin_code}'`);
    }

    // Compute system_qty from location_balances (never from projection)
    const sysRow = db.prepare(`
      SELECT COALESCE(SUM(qty), 0) AS system_qty
      FROM location_balances
      WHERE location_key = ? AND (sku = ? OR ? IS NULL)
    `).get(`BIN:${task.bin_code}`, task.sku, task.sku) as { system_qty: number };

    const systemQty = sysRow.system_qty;
    const countedQty = params.countedQty;
    const variance = countedQty - systemQty;

    let round = 1;
    if (task.payload) {
      try {
        const p = typeof task.payload === 'string' ? JSON.parse(task.payload) : task.payload;
        if (p.round) round = Number(p.round);
      } catch {}
    }

    const nowIso = new Date().toISOString();

    // Insert count result
    db.prepare(`
      INSERT INTO count_results (
        task_ref, bin_code, sku, counted_qty, system_qty, variance, counted_by, counted_at, round
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(taskRef, task.bin_code, task.sku, countedQty, systemQty, variance, String(actor.id), nowIso, round);

    if (variance === 0) {
      // Perfect match: complete task, update last_counted_at
      db.prepare(`UPDATE floor_tasks SET status = 'DONE', completed_at = ? WHERE id = ?`).run(nowIso, task.id);
      db.prepare(`UPDATE bins SET last_counted_at = ? WHERE code = ?`).run(nowIso, task.bin_code);

      // Link exception status -> COUNT_SUBMITTED
      db.prepare(`
        UPDATE pick_exceptions
        SET status = 'COUNT_SUBMITTED'
        WHERE count_task_ref = ? AND status = 'COUNT_REQUESTED'
      `).run(taskRef);

      appendAudit(db, {
        actor: { id: actor.id, role: actor.role },
        action: 'COUNT_COMPLETED_ACCURATE',
        entity_type: 'FLOOR_TASK',
        entity_id: taskRef,
        details: { bin_code: task.bin_code, round }
      });
    } else {
      // Variance exists!
      const variancePct = (Math.abs(variance) / Math.max(systemQty, 1)) * 100;
      const recountThreshold = 10; // 10%

      if (round === 1 && variancePct > recountThreshold) {
        // High variance round 1: complete task and spawn round 2 for a different counter
        db.prepare(`UPDATE floor_tasks SET status = 'DONE', completed_at = ? WHERE id = ?`).run(nowIso, task.id);

        const r2Ref = createFloorTask(db, {
          type: 'COUNT',
          binCode: task.bin_code,
          sku: task.sku,
          priority: 90,
          createdBy: 'SYSTEM',
          orderRef: task.order_ref || undefined,
          payload: {
            round: 2,
            previous_counter: actor.username || actor.name || String(actor.id),
            previous_counter_id: actor.id
          }
        });

        db.prepare(`
          UPDATE pick_exceptions
          SET count_task_ref = ?
          WHERE count_task_ref = ?
        `).run(r2Ref, taskRef);

        appendAudit(db, {
          actor: { id: actor.id, role: actor.role },
          action: 'COUNT_ROUND2_TRIGGERED',
          entity_type: 'FLOOR_TASK',
          entity_id: taskRef,
          details: { bin_code: task.bin_code, variance_pct: variancePct }
        });
      } else {
        // Variance submitted as an inventory adjustment request
        db.prepare(`UPDATE floor_tasks SET status = 'DONE', completed_at = ? WHERE id = ?`).run(nowIso, task.id);

        const prod = db.prepare('SELECT price_paise FROM products WHERE sku = ?').get(task.sku) as
          | { price_paise: number }
          | undefined;
        const unitPrice = prod?.price_paise || 10000;
        const valuePaise = Math.abs(variance) * unitPrice;

        const adjRef = nextRef(db, 'ADJ');
        db.prepare(`
          INSERT INTO inventory_adjustments (
            adj_ref, kind, status, bin_code, sku, delta_qty, value_paise,
            reason_code, note, requested_by, requested_at, source_ref
          ) VALUES (
            ?, 'COUNT_VARIANCE', 'PENDING_MANAGER', ?, ?, ?, ?,
            'COUNT_VARIANCE', ?, ?, ?, ?
          )
        `).run(
          adjRef,
          task.bin_code,
          task.sku,
          variance,
          valuePaise,
          `Blind count round ${round} variance: ${variance} units`,
          String(actor.id),
          nowIso,
          taskRef
        );

        db.prepare(`
          UPDATE pick_exceptions
          SET status = 'COUNT_SUBMITTED'
          WHERE count_task_ref = ? AND status = 'COUNT_REQUESTED'
        `).run(taskRef);

        appendAudit(db, {
          actor: { id: actor.id, role: actor.role },
          action: 'ADJUSTMENT_REQUESTED_FROM_COUNT',
          entity_type: 'ADJUSTMENT',
          entity_id: adjRef,
          details: { bin_code: task.bin_code, delta: variance, value_paise: valuePaise }
        });
      }
    }

    return { ok: true, taskRef, status: 'DONE', round };
  };

  return db.inTransaction ? execute() : db.transaction(execute)();
}

export function requestAdjustment(
  db: Database.Database,
  params: { binCode: string; sku: string; deltaQty: number; reasonCode: string; note?: string },
  actor: { id: number | string; role: string; username?: string; name?: string }
): { ok: boolean; adjRef: string; status: string } {
  const execute = () => {
    if (!params.deltaQty || params.deltaQty === 0) {
      throw new AppError('VALIDATION_FAILED', 400, 'deltaQty must be a non-zero integer');
    }

    const prod = db.prepare('SELECT price_paise FROM products WHERE sku = ?').get(params.sku) as
      | { price_paise: number }
      | undefined;
    const unitPrice = prod?.price_paise || 10000;
    const valuePaise = Math.abs(params.deltaQty) * unitPrice;

    const kind = params.reasonCode === 'DAMAGED' ? 'DAMAGE_WRITE_OFF' : 'COUNT_VARIANCE';
    const adjRef = nextRef(db, 'ADJ');
    const nowIso = new Date().toISOString();

    db.prepare(`
      INSERT INTO inventory_adjustments (
        adj_ref, kind, status, bin_code, sku, delta_qty, value_paise,
        reason_code, note, requested_by, requested_at
      ) VALUES (
        ?, ?, 'PENDING_MANAGER', ?, ?, ?, ?,
        ?, ?, ?, ?
      )
    `).run(
      adjRef,
      kind,
      params.binCode,
      params.sku,
      params.deltaQty,
      valuePaise,
      params.reasonCode,
      params.note || null,
      String(actor.id),
      nowIso
    );

    appendAudit(db, {
      actor: { id: actor.id, role: actor.role },
      action: 'ADJUSTMENT_REQUESTED',
      entity_type: 'ADJUSTMENT',
      entity_id: adjRef,
      details: { bin_code: params.binCode, sku: params.sku, delta_qty: params.deltaQty, value_paise: valuePaise }
    });

    return { ok: true, adjRef, status: 'PENDING_MANAGER' };
  };

  return db.inTransaction ? execute() : db.transaction(execute)();
}

export function approveAdjustment(
  db: Database.Database,
  adjRef: string,
  params: { note?: string },
  actor: { id: number | string; role: string; username?: string; name?: string }
): { ok: boolean; status: string } {
  const execute = () => {
    const adj = db.prepare('SELECT * FROM inventory_adjustments WHERE adj_ref = ?').get(adjRef) as any;
    if (!adj) {
      throw new AppError('NOT_FOUND', 404, `Adjustment ${adjRef} not found`);
    }

    // SOD: requester cannot approve their own adjustment
    const actorIdStr = String(actor.id);
    const actorUser = actor.username || actor.name || '';
    if (String(adj.requested_by) === actorIdStr || (actorUser && adj.requested_by === actorUser)) {
      throw new AppError('SELF_APPROVAL_FORBIDDEN', 403, 'Requester cannot approve their own adjustment');
    }

    const nowIso = new Date().toISOString();
    const highValueThresholdPaise = 500000; // 5,000 INR

    if (adj.status === 'PENDING_MANAGER') {
      if (adj.value_paise >= highValueThresholdPaise) {
        // High-value: promote to PENDING_SECOND_MANAGER
        transition('ADJUSTMENT', 'PENDING_MANAGER', 'approve_high_step1');

        db.prepare(`
          UPDATE inventory_adjustments
          SET status = 'PENDING_SECOND_MANAGER',
              manager1_id = ?,
              manager1_at = ?,
              note = COALESCE(note, '') || ' ' || ?,
              version = version + 1
          WHERE id = ? AND version = ?
        `).run(String(actor.id), nowIso, params.note || '', adj.id, adj.version);

        appendAudit(db, {
          actor: { id: actor.id, role: actor.role },
          action: 'ADJUSTMENT_APPROVED_STEP1',
          entity_type: 'ADJUSTMENT',
          entity_id: adjRef,
          details: { note: params.note, next_status: 'PENDING_SECOND_MANAGER' }
        });

        return { ok: true, status: 'PENDING_SECOND_MANAGER' };
      } else {
        // Low-value: apply immediately
        transition('ADJUSTMENT', 'PENDING_MANAGER', 'approve_low');
        applyAdjustmentLedger(db, adj, actor);

        db.prepare(`
          UPDATE inventory_adjustments
          SET status = 'APPLIED',
              manager1_id = ?,
              manager1_at = ?,
              note = COALESCE(note, '') || ' ' || ?,
              version = version + 1
          WHERE id = ? AND version = ?
        `).run(String(actor.id), nowIso, params.note || '', adj.id, adj.version);

        appendAudit(db, {
          actor: { id: actor.id, role: actor.role },
          action: 'ADJUSTMENT_APPLIED',
          entity_type: 'ADJUSTMENT',
          entity_id: adjRef,
          details: { note: params.note, final_status: 'APPLIED' }
        });

        return { ok: true, status: 'APPLIED' };
      }
    } else if (adj.status === 'PENDING_SECOND_MANAGER' || adj.status === 'PENDING_ADMIN') {
      // Second approval step
      if (String(adj.manager1_id) === actorIdStr || (actorUser && adj.manager1_id === actorUser)) {
        throw new AppError('SELF_APPROVAL_FORBIDDEN', 403, 'Second manager cannot be the first manager');
      }

      transition('ADJUSTMENT', 'PENDING_SECOND_MANAGER', 'approve_high_step2');
      applyAdjustmentLedger(db, adj, actor);

      db.prepare(`
        UPDATE inventory_adjustments
        SET status = 'APPLIED',
            manager2_id = ?,
            manager2_at = ?,
            note = COALESCE(note, '') || ' ' || ?,
            version = version + 1
        WHERE id = ? AND version = ?
      `).run(String(actor.id), nowIso, params.note || '', adj.id, adj.version);

      appendAudit(db, {
        actor: { id: actor.id, role: actor.role },
        action: 'ADJUSTMENT_APPLIED_STEP2',
        entity_type: 'ADJUSTMENT',
        entity_id: adjRef,
        details: { note: params.note, final_status: 'APPLIED' }
      });

      return { ok: true, status: 'APPLIED' };
    } else {
      throw new AppError('STATE_CONFLICT', 409, `Cannot approve adjustment in status ${adj.status}`);
    }
  };

  return db.inTransaction ? execute() : db.transaction(execute)();
}

function applyAdjustmentLedger(
  db: Database.Database,
  adj: any,
  actor: { id: number | string; role: string; username?: string; name?: string }
): void {
  const lotRow = db.prepare(`
    SELECT lot_id FROM location_balances
    WHERE location_key = ? AND sku = ? AND qty > 0
    ORDER BY qty DESC LIMIT 1
  `).get(`BIN:${adj.bin_code}`, adj.sku) as { lot_id: string } | undefined;

  const lotId = adj.lot_id || lotRow?.lot_id || `LOT-LEGACY-${adj.sku}`;
  ensureLot(db, { lotId, sku: adj.sku });

  const qty = Math.abs(adj.delta_qty);

  if (adj.delta_qty < 0) {
    if (adj.kind === 'DAMAGE_WRITE_OFF') {
      // Stock is already quarantined in QUAR
      postLedger(
        db,
        [
          {
            sku: adj.sku,
            lotId,
            qty,
            from: 'QUAR',
            to: 'LOST',
            type: 'WRITE_OFF',
            refType: 'ADJUSTMENT',
            refId: adj.adj_ref
          }
        ],
        { id: String(actor.id) }
      );
    } else {
      // Stock is in BIN
      postLedger(
        db,
        [
          {
            sku: adj.sku,
            lotId,
            qty,
            from: `BIN:${adj.bin_code}`,
            to: 'LOST',
            type: 'ADJUST_OUT',
            refType: 'ADJUSTMENT',
            refId: adj.adj_ref
          }
        ],
        { id: String(actor.id) }
      );
    }
  } else {
    // Positive stock adjustment
    postLedger(
      db,
      [
        {
          sku: adj.sku,
          lotId,
          qty,
          from: 'EXT',
          to: `BIN:${adj.bin_code}`,
          type: 'ADJUST_IN',
          refType: 'ADJUSTMENT',
          refId: adj.adj_ref
        }
      ],
      { id: String(actor.id) }
    );
  }
}

export function rejectAdjustment(
  db: Database.Database,
  adjRef: string,
  params: { reasonCode?: string; note?: string },
  actor: { id: number | string; role: string; username?: string; name?: string }
): { ok: boolean; status: string } {
  const execute = () => {
    const adj = db.prepare('SELECT * FROM inventory_adjustments WHERE adj_ref = ?').get(adjRef) as any;
    if (!adj) {
      throw new AppError('NOT_FOUND', 404, `Adjustment ${adjRef} not found`);
    }

    const actorIdStr = String(actor.id);
    const actorUser = actor.username || actor.name || '';
    if (String(adj.requested_by) === actorIdStr || (actorUser && adj.requested_by === actorUser)) {
      throw new AppError('SELF_APPROVAL_FORBIDDEN', 403, 'Requester cannot reject their own adjustment');
    }

    transition('ADJUSTMENT', adj.status === 'PENDING_SECOND_MANAGER' ? 'PENDING_SECOND_MANAGER' : 'PENDING_MANAGER', 'reject');

    // If damage write-off was rejected, restore stock from QUAR back to BIN
    if (adj.kind === 'DAMAGE_WRITE_OFF') {
      const lotRow = db.prepare(`
        SELECT lot_id FROM location_balances
        WHERE location_key = 'QUAR' AND sku = ? AND qty > 0
        ORDER BY qty DESC LIMIT 1
      `).get(adj.sku) as { lot_id: string } | undefined;

      const lotId = adj.lot_id || lotRow?.lot_id || `LOT-LEGACY-${adj.sku}`;
      ensureLot(db, { lotId, sku: adj.sku });

      postLedger(
        db,
        [
          {
            sku: adj.sku,
            lotId,
            qty: Math.abs(adj.delta_qty),
            from: 'QUAR',
            to: `BIN:${adj.bin_code}`,
            type: 'QUARANTINE_RELEASE',
            refType: 'ADJUSTMENT',
            refId: adj.adj_ref
          }
        ],
        { id: String(actor.id) }
      );
    }

    const nowIso = new Date().toISOString();
    db.prepare(`
      UPDATE inventory_adjustments
      SET status = 'REJECTED',
          reject_reason = ?,
          version = version + 1
      WHERE id = ? AND version = ?
    `).run(params.reasonCode || 'REJECTED', adj.id, adj.version);

    appendAudit(db, {
      actor: { id: actor.id, role: actor.role },
      action: 'ADJUSTMENT_REJECTED',
      entity_type: 'ADJUSTMENT',
      entity_id: adjRef,
      details: { reason: params.reasonCode, note: params.note }
    });

    return { ok: true, status: 'REJECTED' };
  };

  return db.inTransaction ? execute() : db.transaction(execute)();
}

export function flagDamageStock(
  db: Database.Database,
  params: { binCode: string; qty: number; note?: string; sku?: string },
  actor: { id: number | string; role: string; username?: string; name?: string }
): { ok: boolean; quarantinedQty: number; adjRef: string } {
  const execute = () => {
    // 1. Identify SKU in bin
    let sku = params.sku;
    if (!sku) {
      const invRow = db.prepare('SELECT sku, qty FROM inventory WHERE bin_code = ?').get(params.binCode) as any;
      if (!invRow || !invRow.sku || invRow.qty < params.qty) {
        throw new AppError('NEGATIVE_BALANCE', 422, 'Insufficient quantity in bin to flag as damaged');
      }
      sku = invRow.sku;
    }
    if (!sku) {
      throw new AppError('VALIDATION_FAILED', 400, 'SKU could not be determined');
    }

    const lotRow = db.prepare(`
      SELECT lot_id FROM location_balances
      WHERE location_key = ? AND sku = ? AND qty >= ?
      ORDER BY qty DESC LIMIT 1
    `).get(`BIN:${params.binCode}`, sku, params.qty) as { lot_id: string } | undefined;

    const lotId = lotRow?.lot_id || `LOT-LEGACY-${sku}`;
    ensureLot(db, { lotId, sku });

    // 2. Move stock: BIN -> QUAR
    postLedger(
      db,
      [
        {
          sku,
          lotId,
          qty: params.qty,
          from: `BIN:${params.binCode}`,
          to: 'QUAR',
          type: 'QUARANTINE',
          note: params.note
        }
      ],
      { id: String(actor.id) }
    );

    // 3. Create DAMAGE_WRITE_OFF adjustment
    const prod = db.prepare('SELECT price_paise FROM products WHERE sku = ?').get(sku) as
      | { price_paise: number }
      | undefined;
    const unitPrice = prod?.price_paise || 10000;
    const valuePaise = params.qty * unitPrice;

    const adjRef = nextRef(db, 'ADJ');
    const nowIso = new Date().toISOString();

    db.prepare(`
      INSERT INTO inventory_adjustments (
        adj_ref, kind, status, bin_code, sku, lot_id, delta_qty, value_paise,
        reason_code, note, requested_by, requested_at
      ) VALUES (
        ?, 'DAMAGE_WRITE_OFF', 'PENDING_MANAGER', ?, ?, ?, ?, ?,
        'DAMAGED', ?, ?, ?
      )
    `).run(
      adjRef,
      params.binCode,
      sku,
      lotId,
      -params.qty,
      valuePaise,
      params.note || null,
      String(actor.id),
      nowIso
    );

    appendAudit(db, {
      actor: { id: actor.id, role: actor.role },
      action: 'STOCK_DAMAGED_FLAGGED',
      entity_type: 'INVENTORY',
      entity_id: params.binCode,
      details: { sku, qty: params.qty, adj_ref: adjRef }
    });

    return { ok: true, quarantinedQty: params.qty, adjRef };
  };

  return db.inTransaction ? execute() : db.transaction(execute)();
}

export function listAdjustments(
  db: Database.Database,
  queryStatus?: string
): { items: any[]; total: number; page: number; page_size: number } {
  const where = queryStatus ? 'WHERE status = ?' : '';
  const rows = db.prepare(`
    SELECT *
    FROM inventory_adjustments
    ${where}
    ORDER BY requested_at DESC
  `).all(...(queryStatus ? [queryStatus] : [])) as any[];

  return { items: rows, total: rows.length, page: 1, page_size: rows.length };
}

export function requestRelocation(
  db: Database.Database,
  params: { fromBin: string; toBin: string; sku: string; qty: number; reasonCode?: string },
  actor: { id: number | string; role: string; username?: string; name?: string }
): { ok: boolean; taskRef: string } {
  const execute = () => {
    assertBinFree(db, params.toBin);

    // Verify compatibility in toBin: cannot hold different SKU
    const toInv = db.prepare('SELECT sku, qty FROM inventory WHERE bin_code = ?').get(params.toBin) as any;
    if (toInv && toInv.qty > 0 && toInv.sku && toInv.sku.toUpperCase() !== params.sku.toUpperCase()) {
      throw new AppError('LOT_MIX', 422, `Destination bin ${params.toBin} already contains SKU ${toInv.sku}`);
    }

    const taskRef = createFloorTask(db, {
      type: 'RELOCATE',
      binCode: params.fromBin,
      destBinCode: params.toBin,
      sku: params.sku,
      qty: params.qty,
      priority: 200,
      createdBy: String(actor.id),
      payload: { reason_code: params.reasonCode || 'RELOCATE' }
    });

    return { ok: true, taskRef };
  };

  return db.inTransaction ? execute() : db.transaction(execute)();
}

export function executeRelocationTask(
  db: Database.Database,
  taskRef: string,
  params: { fromScan: string; itemScan: string; toScan: string },
  actor: { id: number | string; role: string; username?: string; name?: string }
): { ok: boolean; status: string } {
  const execute = () => {
    const task = db.prepare('SELECT * FROM floor_tasks WHERE task_ref = ?').get(taskRef) as any;
    if (!task || task.type !== 'RELOCATE') {
      throw new AppError('NOT_FOUND', 404, `Relocation task ${taskRef} not found`);
    }

    const isOwner =
      task.assigned_to === actor.username ||
      task.assigned_to === actor.name ||
      String(task.assigned_to) === String(actor.id) ||
      (!isNaN(Number(task.assigned_to)) && Number(task.assigned_to) === Number(actor.id));

    if (!isOwner) {
      throw new AppError('MISSION_NOT_OWNED', 403, 'You do not own this relocation task');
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

    const lotId = lotRow?.lot_id || `LOT-LEGACY-${task.sku}`;
    ensureLot(db, { lotId, sku: task.sku });

    // Ledger move: BIN -> BIN
    postLedger(
      db,
      [
        {
          sku: task.sku,
          lotId,
          qty: task.qty,
          from: `BIN:${task.bin_code}`,
          to: `BIN:${task.dest_bin_code}`,
          type: 'RELOCATE',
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
      action: 'RELOCATION_EXECUTED',
      entity_type: 'FLOOR_TASK',
      entity_id: taskRef,
      details: { from_bin: task.bin_code, to_bin: task.dest_bin_code, qty: task.qty }
    });

    return { ok: true, status: 'DONE' };
  };

  return db.inTransaction ? execute() : db.transaction(execute)();
}
