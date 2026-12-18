import Database from 'better-sqlite3';
import { AppError } from '@dark-storage/shared';
import { nextRef } from './ids.js';
import { recordAudit } from './audit.js';

export interface PoLineItem {
  id?: number;
  line_no?: number;
  sku: string;
  expected_qty: number;
  received_qty?: number;
  damaged_qty?: number;
  unit_price_paise?: number | null;
  status?: string;
  product_name?: string;
}

export interface PurchaseOrderRecord {
  id: number;
  ref: string;
  supplier: string;
  status: string;
  notes: string | null;
  created_by: number | null;
  created_at: string;
  updated_at: string;
  lines?: PoLineItem[];
  line_count?: number;
  total_expected_qty?: number;
  total_received_qty?: number;
  total_damaged_qty?: number;
}

export function createPurchaseOrder(
  db: Database.Database,
  input: {
    supplier: string;
    notes?: string | null;
    lines: Array<{ sku: string; expected_qty: number; unit_price_paise?: number | null }>;
  },
  actor: { id: number | string; role: string; username?: string; name?: string }
): PurchaseOrderRecord {
  if (!input.supplier || !input.supplier.trim()) {
    throw new AppError('VALIDATION_FAILED', 400, 'Supplier is required');
  }
  if (!input.lines || input.lines.length === 0) {
    throw new AppError('VALIDATION_FAILED', 400, 'At least one PO line is required');
  }

  // Validate SKUs and duplicate checks
  const seenSkus = new Set<string>();
  const productInfoMap = new Map<string, { sku: string; name: string }>();

  for (const line of input.lines) {
    const norm = line.sku.trim().toUpperCase();
    if (seenSkus.has(norm)) {
      throw new AppError('VALIDATION_FAILED', 400, `Duplicate SKU in lines: ${line.sku}`);
    }
    seenSkus.add(norm);

    if (!Number.isInteger(line.expected_qty) || line.expected_qty <= 0) {
      throw new AppError('VALIDATION_FAILED', 400, `Expected quantity must be a positive integer for SKU ${line.sku}`);
    }

    const prod = db.prepare('SELECT sku, name, active FROM products WHERE UPPER(sku) = UPPER(?)').get(line.sku) as
      | { sku: string; name: string; active: number }
      | undefined;
    if (!prod || prod.active !== 1) {
      throw new AppError('NOT_FOUND', 404, `Product SKU ${line.sku} not found or inactive`);
    }
    productInfoMap.set(norm, { sku: prod.sku, name: prod.name });
  }

  const execute = () => {
    const poRef = nextRef(db, 'PO');
    const nowIso = new Date().toISOString();
    const actorId = Number(actor.id) || 1;

    const insertPo = db.prepare(`
      INSERT INTO purchase_orders (ref, supplier, status, notes, created_by, created_at, updated_at)
      VALUES (?, ?, 'OPEN', ?, ?, ?, ?)
    `).run(poRef, input.supplier.trim(), input.notes || null, actorId, nowIso, nowIso);

    const poId = Number(insertPo.lastInsertRowid);
    const resultLines: PoLineItem[] = [];

    const insertLine = db.prepare(`
      INSERT INTO po_lines (po_id, line_no, sku, expected_qty, received_qty, damaged_qty, unit_price_paise, status)
      VALUES (?, ?, ?, ?, 0, 0, ?, 'OPEN')
    `);

    let lineNo = 1;
    for (const line of input.lines) {
      const pInfo = productInfoMap.get(line.sku.trim().toUpperCase())!;
      const lineRes = insertLine.run(
        poId,
        lineNo,
        pInfo.sku,
        line.expected_qty,
        line.unit_price_paise || null
      );

      resultLines.push({
        id: Number(lineRes.lastInsertRowid),
        line_no: lineNo,
        sku: pInfo.sku,
        product_name: pInfo.name,
        expected_qty: line.expected_qty,
        received_qty: 0,
        damaged_qty: 0,
        unit_price_paise: line.unit_price_paise || null,
        status: 'OPEN'
      });
      lineNo++;
    }

    recordAudit(db, {
      actor_id: actorId,
      action: 'PO_CREATED',
      entity_type: 'PURCHASE_ORDER',
      entity_id: poRef,
      after: { ref: poRef, supplier: input.supplier, lines: resultLines }
    });

    return {
      id: poId,
      ref: poRef,
      supplier: input.supplier.trim(),
      status: 'OPEN',
      notes: input.notes || null,
      created_by: actorId,
      created_at: nowIso,
      updated_at: nowIso,
      lines: resultLines
    };
  };

  return db.inTransaction ? execute() : db.transaction(execute)();
}

export function getPurchaseOrders(db: Database.Database, statusFilter?: string): PurchaseOrderRecord[] {
  let query = `
    SELECT
      po.id, po.ref, po.supplier, po.status, po.notes, po.created_by, po.created_at, po.updated_at,
      COUNT(pl.id) AS line_count,
      COALESCE(SUM(pl.expected_qty), 0) AS total_expected_qty,
      COALESCE(SUM(pl.received_qty), 0) AS total_received_qty,
      COALESCE(SUM(pl.damaged_qty), 0) AS total_damaged_qty
    FROM purchase_orders po
    LEFT JOIN po_lines pl ON pl.po_id = po.id
  `;
  const params: any[] = [];

  if (statusFilter && statusFilter.trim()) {
    const statuses = statusFilter.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
    if (statuses.length > 0) {
      query += ` WHERE po.status IN (${statuses.map(() => '?').join(',')})`;
      params.push(...statuses);
    }
  }

  query += ` GROUP BY po.id ORDER BY po.id DESC`;

  return db.prepare(query).all(...params) as PurchaseOrderRecord[];
}

export function getPurchaseOrder(db: Database.Database, refOrId: string | number): PurchaseOrderRecord | null {
  const isNumeric = typeof refOrId === 'number' || /^\d+$/.test(String(refOrId));
  const po = db.prepare(`
    SELECT id, ref, supplier, status, notes, created_by, created_at, updated_at
    FROM purchase_orders
    WHERE ${isNumeric ? 'id = ?' : 'ref = ?'}
  `).get(refOrId) as PurchaseOrderRecord | undefined;

  if (!po) return null;

  const lines = db.prepare(`
    SELECT
      pl.id, pl.line_no, pl.sku, pl.expected_qty, pl.received_qty, pl.damaged_qty,
      pl.unit_price_paise, pl.status,
      p.name AS product_name
    FROM po_lines pl
    JOIN products p ON pl.sku = p.sku
    WHERE pl.po_id = ?
    ORDER BY pl.line_no ASC
  `).all(po.id) as PoLineItem[];

  po.lines = lines;
  po.line_count = lines.length;
  po.total_expected_qty = lines.reduce((acc, l) => acc + l.expected_qty, 0);
  po.total_received_qty = lines.reduce((acc, l) => acc + (l.received_qty || 0), 0);
  po.total_damaged_qty = lines.reduce((acc, l) => acc + (l.damaged_qty || 0), 0);

  return po;
}

export function cancelPurchaseOrder(
  db: Database.Database,
  ref: string,
  actor: { id: number | string; role: string }
): { ok: boolean; status: string } {
  const po = db.prepare('SELECT id, ref, status FROM purchase_orders WHERE ref = ?').get(ref) as
    | { id: number; ref: string; status: string }
    | undefined;

  if (!po) {
    throw new AppError('NOT_FOUND', 404, `Purchase order ${ref} not found`);
  }
  if (po.status === 'CANCELLED') {
    return { ok: true, status: 'CANCELLED' };
  }
  if (po.status === 'CLOSED') {
    throw new AppError('STATE_CONFLICT', 409, 'Cannot cancel a closed purchase order');
  }

  const recSum = db.prepare('SELECT COALESCE(SUM(received_qty), 0) AS total FROM po_lines WHERE po_id = ?').get(po.id) as { total: number };
  if (recSum.total > 0) {
    throw new AppError('STATE_CONFLICT', 409, 'Cannot cancel a partially received purchase order');
  }

  const execute = () => {
    const nowIso = new Date().toISOString();
    db.prepare("UPDATE purchase_orders SET status = 'CANCELLED', updated_at = ? WHERE id = ?").run(nowIso, po.id);
    db.prepare("UPDATE po_lines SET status = 'CANCELLED' WHERE po_id = ?").run(po.id);

    recordAudit(db, {
      actor_id: Number(actor.id) || 1,
      action: 'PO_CANCELLED',
      entity_type: 'PURCHASE_ORDER',
      entity_id: ref,
      after: { status: 'CANCELLED' }
    });

    return { ok: true, status: 'CANCELLED' };
  };

  return db.inTransaction ? execute() : db.transaction(execute)();
}
