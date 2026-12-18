import Database from 'better-sqlite3';
import { AppError } from '@dark-storage/shared';
import { nextRef } from './ids.js';
import { postLedger } from '../ledger/postLedger.js';
import { recordAudit } from './audit.js';
import { insertOutboxEvent } from './outbox.js';

export interface RtvInput {
  supplier: string;
  sku: string;
  lot_id: string;
  qty: number;
  reason: string;
  reason_code?: string | null;
}

export interface RtvRecord {
  id: number;
  ref: string;
  supplier: string;
  sku: string;
  product_name?: string;
  lot_id: string;
  qty: number;
  reason: string;
  reason_code: string | null;
  movement_ref: string | null;
  created_by: number | null;
  created_by_name?: string | null;
  created_at: string;
}

export interface QuarantineStockItem {
  sku: string;
  product_name: string;
  lot_id: string;
  lot_code: string | null;
  expiry_date: string | null;
  supplier: string | null;
  qty: number;
}

export function executeRtv(
  db: Database.Database,
  input: RtvInput,
  actor: { id: number | string; role: string; username?: string; name?: string }
): { ok: boolean; ref: string; status: string; rtv: RtvRecord } {
  if (!input.supplier || !input.supplier.trim()) {
    throw new AppError('VALIDATION_FAILED', 400, 'Supplier is required for Return to Vendor');
  }
  if (!input.sku || !input.sku.trim()) {
    throw new AppError('VALIDATION_FAILED', 400, 'SKU is required');
  }
  if (!input.lot_id || !input.lot_id.trim()) {
    throw new AppError('VALIDATION_FAILED', 400, 'Lot ID is required');
  }
  if (!Number.isInteger(input.qty) || input.qty <= 0) {
    throw new AppError('VALIDATION_FAILED', 400, 'Quantity must be a positive integer');
  }
  if (!input.reason || !input.reason.trim()) {
    throw new AppError('VALIDATION_FAILED', 400, 'Reason is required');
  }

  const execute = () => {
    // 1. Verify quarantine balance
    const balRow = db.prepare(`
      SELECT qty
      FROM location_balances
      WHERE location_key = 'QUAR' AND sku = ? AND lot_id = ?
    `).get(input.sku.trim(), input.lot_id.trim()) as { qty: number } | undefined;

    const availableInQuar = balRow ? balRow.qty : 0;
    if (availableInQuar < input.qty) {
      throw new AppError('NEGATIVE_BALANCE', 422, `Insufficient quantity in quarantine for SKU ${input.sku} and lot ${input.lot_id}. Available: ${availableInQuar}, requested: ${input.qty}`, {
        available: availableInQuar,
        requested: input.qty,
        sku: input.sku,
        lot_id: input.lot_id
      });
    }

    const rtvRef = nextRef(db, 'RTV');
    const nowIso = new Date().toISOString();
    const actorId = Number(actor.id) || 1;

    // 2. Post ledger: QUAR -> EXT (type: RTV)
    const ledgerEntries = postLedger(
      db,
      [{
        sku: input.sku.trim(),
        lotId: input.lot_id.trim(),
        qty: input.qty,
        from: 'QUAR',
        to: 'EXT',
        type: 'RTV',
        refType: 'RTV',
        refId: rtvRef,
        reasonCode: input.reason_code || 'DAMAGED',
        note: input.reason.trim()
      }],
      { id: actorId }
    );

    const movRef = ledgerEntries[0]?.movementRef || ledgerEntries[0]?.entryRef || null;

    // 3. Insert rtv_records
    const insertRes = db.prepare(`
      INSERT INTO rtv_records (ref, supplier, sku, lot_id, qty, reason, reason_code, movement_ref, created_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      rtvRef,
      input.supplier.trim(),
      input.sku.trim(),
      input.lot_id.trim(),
      input.qty,
      input.reason.trim(),
      input.reason_code || 'DAMAGED',
      movRef,
      actorId,
      nowIso
    );

    const rtvRecord: RtvRecord = {
      id: Number(insertRes.lastInsertRowid),
      ref: rtvRef,
      supplier: input.supplier.trim(),
      sku: input.sku.trim(),
      lot_id: input.lot_id.trim(),
      qty: input.qty,
      reason: input.reason.trim(),
      reason_code: input.reason_code || 'DAMAGED',
      movement_ref: movRef,
      created_by: actorId,
      created_at: nowIso
    };

    // 4. Audit & Outbox
    recordAudit(db, {
      actor_id: actorId,
      action: 'RTV_EXECUTED',
      entity_type: 'RTV',
      entity_id: rtvRef,
      after: rtvRecord as unknown as Record<string, unknown>
    });

    insertOutboxEvent(db, {
      event_type: 'rtv.completed',
      entity_type: 'RTV',
      entity_id: rtvRef,
      data: rtvRecord as unknown as Record<string, unknown>
    });

    return {
      ok: true,
      ref: rtvRef,
      status: 'RETURNED',
      rtv: rtvRecord
    };
  };

  return db.inTransaction ? execute() : db.transaction(execute)();
}

export function listRtvRecords(db: Database.Database): RtvRecord[] {
  return db.prepare(`
    SELECT
      r.id, r.ref, r.supplier, r.sku, p.name AS product_name,
      r.lot_id, r.qty, r.reason, r.reason_code, r.movement_ref,
      r.created_by, u.display_name AS created_by_name, r.created_at
    FROM rtv_records r
    LEFT JOIN products p ON p.sku = r.sku
    LEFT JOIN users u ON u.id = r.created_by
    ORDER BY r.id DESC
  `).all() as RtvRecord[];
}

export function getQuarantineInventory(db: Database.Database): QuarantineStockItem[] {
  return db.prepare(`
    SELECT
      lb.sku,
      p.name AS product_name,
      lb.lot_id,
      l.lot_code,
      l.expiry_date,
      l.supplier,
      lb.qty
    FROM location_balances lb
    JOIN products p ON p.sku = lb.sku
    LEFT JOIN lots l ON l.lot_id = lb.lot_id
    WHERE lb.location_key = 'QUAR' AND lb.qty > 0
    ORDER BY lb.qty DESC, lb.sku ASC
  `).all() as QuarantineStockItem[];
}
