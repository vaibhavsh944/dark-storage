import Database from 'better-sqlite3';
import { AppError, transition, PickerMissionDTO } from '@dark-storage/shared';
import { nextRef } from './ids.js';
import { appendAudit, appendOrderEvent } from '../audit/appendAudit.js';
import { emit } from './outbox.js';
import { createFloorTask } from './floorTasksRepo.js';
import { toPickerMissionDTO } from '../dto/floorDtos.js';

export function assertBinFree(db: Database.Database, binCode: string): void {
  const bin = db.prepare('SELECT pick_frozen, status FROM bins WHERE code = ?').get(binCode) as
    | { pick_frozen: number; status: string }
    | undefined;

  if (!bin) {
    throw new AppError('NOT_FOUND', 404, `Bin ${binCode} not found`);
  }

  if (bin.pick_frozen === 1) {
    throw new AppError('BIN_FROZEN', 409, `Bin ${binCode} is frozen for picking and movements`, { binCode });
  }

  // Active pick check
  const activePick = db.prepare(`
    SELECT ps.stop_ref
    FROM pick_stops ps
    JOIN missions m ON ps.mission_id = m.id
    WHERE ps.bin_code = ?
      AND m.status IN ('ASSIGNED', 'IN_PROGRESS')
      AND ps.step NOT IN ('DONE', 'CANCELLED', 'SHORT')
    LIMIT 1
  `).get(binCode);

  if (activePick) {
    throw new AppError('BIN_LOCKED', 409, `Bin ${binCode} has an active pick in progress`, { binCode });
  }
}

export function reportPickException(
  db: Database.Database,
  stopRef: string,
  params: { kind: 'MISSING' | 'DAMAGED' | 'BIN_BLOCKED'; note?: string },
  actor: { id: number | string; role: string; username?: string; name?: string }
): PickerMissionDTO {
  const execute = () => {
    // 1. Find stop by stop_ref, id, or missionRef-Sseq
    let stop = db.prepare(`
      SELECT ps.*, m.id AS mission_id, m.ref AS mission_ref, m.picker_id, m.order_id, m.status AS mission_status,
             m.lease_expires_at, m.tote_code AS mission_tote_code, m.version AS mission_version
      FROM pick_stops ps
      JOIN missions m ON m.id = ps.mission_id
      WHERE ps.stop_ref = ? OR ps.id = ?
    `).get(stopRef, Number(stopRef) || -1) as any;

    if (!stop && stopRef.includes('-S')) {
      const parts = stopRef.split('-S');
      const mRef = parts[0];
      const seq = parseInt(parts[1], 10);
      stop = db.prepare(`
        SELECT ps.*, m.id AS mission_id, m.ref AS mission_ref, m.picker_id, m.order_id, m.status AS mission_status,
               m.lease_expires_at, m.tote_code AS mission_tote_code, m.version AS mission_version
        FROM pick_stops ps
        JOIN missions m ON m.id = ps.mission_id
        WHERE m.ref = ? AND ps.seq = ?
      `).get(mRef, seq) as any;
    }

    if (!stop) {
      throw new AppError('NOT_FOUND', 404, `Pick stop "${stopRef}" not found`);
    }

    // 2. Ownership check
    if (String(stop.picker_id) !== String(actor.id)) {
      throw new AppError('MISSION_NOT_OWNED', 403, 'You do not own this mission');
    }

    const mission = db.prepare('SELECT * FROM missions WHERE id = ?').get(stop.mission_id) as any;
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(mission.order_id) as any;
    const nowIso = new Date().toISOString();
    const excRef = nextRef(db, 'EXC');
    const actorName = actor.username || actor.name || String(actor.id);

    // 3. Insert exception record into pick_exceptions
    db.prepare(`
      INSERT INTO pick_exceptions (
        ref, mission_id, order_id, stop_id, order_ref, bin_code, sku,
        exception_type, expected_qty, actual_qty, notes, reported_by, reported_at,
        status, escalated
      ) VALUES (
        ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?,
        'OPEN', 0
      )
    `).run(
      excRef,
      mission.id,
      mission.order_id,
      stop.id,
      order?.ref || null,
      stop.bin_code,
      stop.sku,
      params.kind,
      stop.qty_required,
      stop.qty_picked || 0,
      params.note || null,
      actor.id,
      nowIso
    );

    // 4. Freeze the bin
    db.prepare(`
      UPDATE bins
      SET pick_frozen = 1, frozen_reason = ?, frozen_at = ?, frozen_exception_ref = ?
      WHERE code = ?
    `).run(params.kind, nowIso, excRef, stop.bin_code);

    emit(db, {
      event_type: 'bin.frozen',
      entity_type: 'BIN',
      entity_id: stop.bin_code,
      data: { bin_code: stop.bin_code, reason: params.kind, exception_ref: excRef }
    });

    // 5. Reroute attempt: query v_available_stock
    const requiredQty = stop.qty_required - (stop.qty_picked || 0);

    const candidate = db.prepare(`
      SELECT bin_code, available_qty, shelf_code, level
      FROM v_available_stock
      WHERE sku = ? COLLATE NOCASE
        AND bin_code != ?
        AND available_qty >= ?
        AND bin_code NOT IN (
          SELECT ps.bin_code
          FROM pick_stops ps
          JOIN missions m ON ps.mission_id = m.id
          WHERE m.status IN ('ASSIGNED', 'IN_PROGRESS')
            AND ps.step NOT IN ('DONE', 'CANCELLED', 'SHORT')
        )
      ORDER BY level ASC, bin_code ASC
      LIMIT 1
    `).get(stop.sku, stop.bin_code, requiredQty) as { bin_code: string; available_qty: number; shelf_code: string } | undefined;

    if (candidate) {
      // Re-route possible: cancel old stop and insert replacement stop
      transition('PICK_STOP', stop.step, 'reroute');
      db.prepare(`UPDATE pick_stops SET step = 'CANCELLED', status = 'RESOLVED' WHERE id = ?`).run(stop.id);

      // Renumber subsequent stops: seq = seq + 1
      db.prepare(`
        UPDATE pick_stops
        SET seq = seq + 1
        WHERE mission_id = ? AND seq > ?
      `).run(mission.id, stop.seq);

      let newReservationId = stop.reservation_id;
      if (stop.reservation_id) {
        const oldRes = db.prepare('SELECT * FROM reservations WHERE id = ?').get(stop.reservation_id) as any;
        db.prepare(`
          UPDATE reservations
          SET status = 'RELEASED', released_qty = qty - consumed_qty, updated_at = ?
          WHERE id = ?
        `).run(nowIso, stop.reservation_id);

        const insRes = db.prepare(`
          INSERT INTO reservations (
            order_id, order_line_id, sku, bin_code, qty, consumed_qty, released_qty, status, created_at, updated_at
          ) VALUES (
            ?, ?, ?, ?, ?, 0, 0, 'HELD', ?, ?
          )
        `).run(
          mission.order_id,
          oldRes?.order_line_id || null,
          stop.sku,
          candidate.bin_code,
          requiredQty,
          nowIso,
          nowIso
        );
        newReservationId = Number(insRes.lastInsertRowid);
      }

      const newStopRef = `${mission.ref}-S${stop.seq + 1}`;
      db.prepare(`
        INSERT INTO pick_stops (
          mission_id, stop_no, stop_ref, seq, reservation_id,
          bin_code, sku, qty_required, qty_picked, status, step
        ) VALUES (
          ?, ?, ?, ?, ?,
          ?, ?, ?, 0, 'PENDING', 'PENDING'
        )
      `).run(
        mission.id,
        stop.stop_no + 1,
        newStopRef,
        stop.seq + 1,
        newReservationId,
        candidate.bin_code,
        stop.sku,
        requiredQty
      );

      emit(db, {
        event_type: 'pick.rerouted',
        entity_type: 'PICK_STOP',
        entity_id: stop.stop_ref,
        data: {
          old_bin: stop.bin_code,
          new_bin: candidate.bin_code,
          sku: stop.sku,
          mission_ref: mission.ref
        }
      });
    } else {
      // No alternate bin available: mark stop SHORT
      transition('PICK_STOP', stop.step, 'short');
      db.prepare(`UPDATE pick_stops SET step = 'SHORT', status = 'RESOLVED' WHERE id = ?`).run(stop.id);

      // Record order line shortfall
      db.prepare(`
        UPDATE order_lines
        SET qty_short = COALESCE(qty_short, 0) + ?
        WHERE order_id = ? AND sku = ? COLLATE NOCASE
      `).run(requiredQty, mission.order_id, stop.sku);

      // Release unpicked reservation
      if (stop.reservation_id) {
        db.prepare(`
          UPDATE reservations
          SET released_qty = qty - consumed_qty, status = 'RELEASED', updated_at = ?
          WHERE id = ?
        `).run(nowIso, stop.reservation_id);
      }

      emit(db, {
        event_type: 'pick.short',
        entity_type: 'PICK_STOP',
        entity_id: stop.stop_ref,
        data: {
          bin_code: stop.bin_code,
          sku: stop.sku,
          short_qty: requiredQty,
          order_id: mission.order_id
        }
      });
    }

    // 6. Create COUNT floor task for frozen bin
    const taskRef = createFloorTask(db, {
      type: 'COUNT',
      binCode: stop.bin_code,
      sku: stop.sku,
      priority: 90,
      dueAt: new Date(Date.now() + 30 * 60000).toISOString(),
      orderRef: order?.ref,
      createdBy: String(actor.id)
    });

    db.prepare(`
      UPDATE pick_exceptions
      SET count_task_ref = ?, status = 'COUNT_REQUESTED'
      WHERE ref = ?
    `).run(taskRef, excRef);

    // Audit and order event
    appendAudit(db, {
      actor: { id: actor.id, role: actor.role },
      action: 'EXCEPTION_REPORTED',
      entity_type: 'EXCEPTION',
      entity_id: excRef,
      details: { kind: params.kind, bin_code: stop.bin_code, sku: stop.sku }
    });

    if (order?.ref) {
      appendOrderEvent(db, {
        orderRef: order.ref,
        event: 'exception.raised',
        actor: { id: actor.id, role: actor.role },
        payload: { exception_ref: excRef, kind: params.kind, bin_code: stop.bin_code }
      });
    }

    const updatedMission = db.prepare('SELECT * FROM missions WHERE id = ?').get(mission.id);
    return toPickerMissionDTO(db, updatedMission);
  };

  return db.inTransaction ? execute() : db.transaction(execute)();
}

export function getExceptions(
  db: Database.Database,
  queryStatus?: string
): { items: any[]; total: number; page: number; page_size: number } {
  const where = queryStatus ? 'WHERE status = ?' : '';
  const rows = db.prepare(`
    SELECT id, ref, mission_id, order_id, order_ref, bin_code, sku,
           exception_type, exception_type AS kind, status, expected_qty, actual_qty,
           notes, reported_by, reported_at, escalated, due_at, resolved_by,
           resolution, resolution_reason, resolution_notes, resolved_at, count_task_ref
    FROM pick_exceptions
    ${where}
    ORDER BY escalated DESC, reported_at ASC
  `).all(...(queryStatus ? [queryStatus] : [])) as any[];

  const now = Date.now();
  const items = rows.map((r) => {
    const ageMinutes = r.reported_at ? Math.round((now - new Date(r.reported_at).getTime()) / 60000) : 0;
    return {
      ...r,
      kind: r.exception_type,
      age_minutes: ageMinutes,
      escalated: r.escalated === 1
    };
  });

  return { items, total: items.length, page: 1, page_size: items.length };
}

export function requestCountForException(
  db: Database.Database,
  excRef: string,
  note: string | undefined,
  actor: { id: number | string; role: string; username?: string; name?: string }
): { ok: boolean; taskRef: string } {
  const execute = () => {
    const exc = db.prepare('SELECT * FROM pick_exceptions WHERE ref = ?').get(excRef) as any;
    if (!exc) {
      throw new AppError('NOT_FOUND', 404, `Exception ${excRef} not found`);
    }

    const taskRef = createFloorTask(db, {
      type: 'COUNT',
      binCode: exc.bin_code,
      sku: exc.sku,
      priority: 90,
      createdBy: String(actor.id),
      orderRef: exc.order_ref || undefined,
      payload: { note }
    });

    db.prepare(`
      UPDATE pick_exceptions
      SET count_task_ref = ?, status = 'COUNT_REQUESTED', notes = COALESCE(notes, '') || ' ' || ?
      WHERE ref = ?
    `).run(taskRef, note || '', excRef);

    appendAudit(db, {
      actor: { id: actor.id, role: actor.role },
      action: 'COUNT_REQUESTED',
      entity_type: 'EXCEPTION',
      entity_id: excRef,
      details: { task_ref: taskRef, note }
    });

    return { ok: true, taskRef };
  };

  return db.inTransaction ? execute() : db.transaction(execute)();
}

export function resolveException(
  db: Database.Database,
  excRef: string,
  params: { reasonCode: string; note?: string; unfreeze?: boolean },
  actor: { id: number | string; role: string; username?: string; name?: string }
): { ok: boolean; status: string; unfreeze: boolean } {
  const execute = () => {
    const exc = db.prepare('SELECT * FROM pick_exceptions WHERE ref = ?').get(excRef) as any;
    if (!exc) {
      throw new AppError('NOT_FOUND', 404, `Exception ${excRef} not found`);
    }

    const kind = exc.exception_type || exc.kind;
    if (exc.status !== 'COUNT_SUBMITTED' && !(exc.status === 'OPEN' && kind === 'BIN_BLOCKED')) {
      throw new AppError('STATE_CONFLICT', 409, `Exception is in status ${exc.status}, expected COUNT_SUBMITTED`);
    }

    // Require no pending adjustments on the same bin
    const pendingAdj = db.prepare(`
      SELECT id FROM inventory_adjustments
      WHERE bin_code = ? AND status IN ('PENDING_MANAGER', 'PENDING_SECOND_MANAGER')
      LIMIT 1
    `).get(exc.bin_code);

    if (pendingAdj) {
      throw new AppError('STATE_CONFLICT', 409, 'Approve or reject pending adjustments for this bin before resolving exception');
    }

    const nowIso = new Date().toISOString();
    transition('EXCEPTION', exc.status, 'resolve');

    db.prepare(`
      UPDATE pick_exceptions
      SET status = 'RESOLVED',
          resolution = ?,
          resolution_reason = ?,
          resolution_notes = ?,
          resolved_by = ?,
          resolved_at = ?
      WHERE ref = ?
    `).run(params.reasonCode, params.reasonCode, params.note || null, actor.id, nowIso, excRef);

    const shouldUnfreeze = params.unfreeze !== false;
    if (shouldUnfreeze) {
      db.prepare(`
        UPDATE bins
        SET pick_frozen = 0, frozen_reason = NULL, frozen_at = NULL, frozen_exception_ref = NULL
        WHERE code = ?
      `).run(exc.bin_code);

      emit(db, {
        event_type: 'bin.unfrozen',
        entity_type: 'BIN',
        entity_id: exc.bin_code,
        data: { bin_code: exc.bin_code, exception_ref: excRef }
      });
    }

    appendAudit(db, {
      actor: { id: actor.id, role: actor.role },
      action: 'EXCEPTION_RESOLVED',
      entity_type: 'EXCEPTION',
      entity_id: excRef,
      details: { resolution: params.reasonCode, unfreeze: shouldUnfreeze }
    });

    return { ok: true, status: 'RESOLVED', unfreeze: shouldUnfreeze };
  };

  return db.inTransaction ? execute() : db.transaction(execute)();
}

export function getExceptionRates(db: Database.Database): { rates: any[] } {
  const rows = db.prepare(`
    SELECT pe.reported_by AS picker,
           COUNT(*) AS exception_count
    FROM pick_exceptions pe
    GROUP BY pe.reported_by
    ORDER BY exception_count DESC
  `).all() as any[];

  return { rates: rows };
}
