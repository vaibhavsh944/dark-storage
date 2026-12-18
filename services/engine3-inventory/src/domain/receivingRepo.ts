import Database from 'better-sqlite3';
import { DomainError, AppError } from '@dark-storage/shared';
import { nextRef } from './ids.js';
import { recordMovement } from './inventoryRepo.js';
import { ensureLot, postLedger, LedgerLine } from '../ledger/postLedger.js';
import { recordAudit } from './audit.js';
import { insertOutboxEvent } from './outbox.js';

export interface CreateReceiptLineArg {
  sku: string;
  qty: number;
  damaged_qty?: number;
  lot_code?: string | null;
  mfg_date?: string | null;
  expiry_date?: string | null;
  qc_status?: 'PASSED' | 'REJECTED' | 'PENDING_INSPECTION' | null;
  discrepancy_reason?: string | null;
}

export interface CreateReceiptArgs {
  po_ref?: string | null;
  asn_ref?: string | null;
  supplier?: string | null;
  reference_no?: string | null;
  notes?: string | null;
  received_at?: string | null;
  lines: CreateReceiptLineArg[];
  actor: { id: number; name: string; role: string };
  hooks?: {
    afterStep?: (stepName: string) => void;
  };
}

export interface ReceiptLineDetail {
  line_id: number;
  line_no: number;
  sku: string;
  product_name: string;
  qty_received: number;
  qty_put_away: number;
  qty_staged: number;
  movement_ref: string;
  lot_code?: string | null;
  mfg_date?: string | null;
  expiry_date?: string | null;
  qc_status?: string | null;
  damaged_qty?: number;
  discrepancy_reason?: string | null;
}

export interface ReceiptDetail {
  ref: string;
  status: string;
  received_at: string;
  received_by: { id: number; name: string };
  supplier: string | null;
  reference_no: string | null;
  po_ref?: string | null;
  asn_ref?: string | null;
  notes: string | null;
  lines: ReceiptLineDetail[];
}

export function createReceipt(db: Database.Database, args: CreateReceiptArgs): ReceiptDetail {
  const execute = () => {
    const { lines, actor, hooks } = args;

    if (!lines || lines.length === 0) {
      throw new DomainError('VALIDATION_ERROR', 'At least one line is required');
    }

    // 1. Check for duplicates in SKUs (case-insensitive)
    const seenSkus = new Set<string>();
    for (const line of lines) {
      const norm = line.sku.toUpperCase();
      if (seenSkus.has(norm)) {
        throw new DomainError('DUPLICATE_LINE_SKU', `Duplicate SKU in lines: ${line.sku}`, { sku: line.sku });
      }
      seenSkus.add(norm);
    }

    // Validate each product exists and qty in [1, max_receive_qty]
    const productInfoMap = new Map<string, { sku: string; name: string; max_receive_qty: number; shelf_life_days: number }>();
    for (const line of lines) {
      const prod = db.prepare(`
        SELECT sku, name, max_receive_qty, active, COALESCE(shelf_life_days, 180) AS shelf_life_days
        FROM products
        WHERE UPPER(sku) = UPPER(?)
      `).get(line.sku) as {
        sku: string;
        name: string;
        max_receive_qty: number;
        active: number;
        shelf_life_days: number;
      } | undefined;

      if (!prod || prod.active !== 1) {
        throw new DomainError('UNKNOWN_SKU', `SKU ${line.sku} not found or inactive`, { sku: line.sku });
      }

      const goodQty = line.qty;
      const damagedQty = line.damaged_qty || 0;

      if (!Number.isInteger(goodQty) || goodQty < 0) {
        throw new DomainError('QUANTITY_INVALID', `Good quantity must be a non-negative integer`, { sku: line.sku });
      }
      if (!Number.isInteger(damagedQty) || damagedQty < 0) {
        throw new DomainError('QUANTITY_INVALID', `Damaged quantity must be a non-negative integer`, { sku: line.sku });
      }
      if (goodQty + damagedQty <= 0) {
        throw new DomainError('QUANTITY_INVALID', `Total quantity (good + damaged) must be greater than zero`, { sku: line.sku });
      }
      if (goodQty + damagedQty > prod.max_receive_qty) {
        throw new DomainError('QUANTITY_INVALID', `Total quantity exceeds limit of ${prod.max_receive_qty}`, {
          sku: line.sku,
          max: prod.max_receive_qty
        });
      }

      productInfoMap.set(line.sku.toUpperCase(), {
        sku: prod.sku,
        name: prod.name,
        max_receive_qty: prod.max_receive_qty,
        shelf_life_days: prod.shelf_life_days
      });
    }

    // 2. Validate against PO if po_ref provided
    let poRow: { id: number; ref: string; status: string; supplier: string } | undefined;
    if (args.po_ref && args.po_ref.trim()) {
      poRow = db.prepare(`
        SELECT id, ref, status, supplier
        FROM purchase_orders
        WHERE ref = ?
      `).get(args.po_ref.trim()) as { id: number; ref: string; status: string; supplier: string } | undefined;

      if (!poRow) {
        throw new AppError('PO_MISMATCH', 422, `Purchase order ${args.po_ref} does not exist`);
      }
      if (poRow.status === 'CLOSED' || poRow.status === 'CANCELLED') {
        throw new AppError('PO_MISMATCH', 422, `Cannot receive against purchase order in ${poRow.status} status`);
      }

      // Check each line against PO lines
      for (const line of lines) {
        const poLine = db.prepare(`
          SELECT id, expected_qty, received_qty, damaged_qty, status
          FROM po_lines
          WHERE po_id = ? AND UPPER(sku) = UPPER(?)
        `).get(poRow.id, line.sku) as {
          id: number;
          expected_qty: number;
          received_qty: number;
          damaged_qty: number;
          status: string;
        } | undefined;

        if (!poLine) {
          throw new AppError('PO_MISMATCH', 422, `SKU ${line.sku} is not part of purchase order ${args.po_ref}`);
        }

        const currentlyAttempting = line.qty + (line.damaged_qty || 0);
        const alreadyReceived = poLine.received_qty + poLine.damaged_qty;
        if (alreadyReceived + currentlyAttempting > poLine.expected_qty) {
          throw new AppError('PO_MISMATCH', 422, `Receiving ${currentlyAttempting} units for SKU ${line.sku} exceeds PO remaining quantity (${poLine.expected_qty - alreadyReceived} remaining of ${poLine.expected_qty} expected)`, {
            sku: line.sku,
            expected: poLine.expected_qty,
            alreadyReceived,
            attempting: currentlyAttempting
          });
        }
      }
    }

    // 3. Enforce minimum remaining shelf life
    const minShelfLifeRow = db.prepare("SELECT value FROM system_config WHERE key = 'inbound.min_shelf_life_pct'").get() as { value: string } | undefined;
    const minShelfLifePct = minShelfLifeRow ? Number(minShelfLifeRow.value) : 50;

    const receiptRef = nextRef(db, 'receipt');
    const receivedAt = args.received_at || new Date().toISOString();
    const receivedMs = new Date(receivedAt).getTime();

    for (const line of lines) {
      if (line.expiry_date && line.expiry_date.trim()) {
        const expiryMs = new Date(line.expiry_date).getTime();
        const remainingMs = expiryMs - receivedMs;
        const remainingDays = remainingMs / (1000 * 60 * 60 * 24);

        if (remainingDays <= 0) {
          throw new AppError('SHELF_LIFE_TOO_SHORT', 422, `Product SKU ${line.sku} is already expired (expiry: ${line.expiry_date})`);
        }

        let totalDays: number;
        if (line.mfg_date && line.mfg_date.trim()) {
          const mfgMs = new Date(line.mfg_date).getTime();
          totalDays = (expiryMs - mfgMs) / (1000 * 60 * 60 * 24);
        } else {
          const pInfo = productInfoMap.get(line.sku.toUpperCase())!;
          totalDays = pInfo.shelf_life_days;
        }

        if (totalDays <= 0) {
          totalDays = remainingDays;
        }

        const remainingPct = (remainingDays / totalDays) * 100;
        if (remainingPct < minShelfLifePct) {
          throw new AppError('SHELF_LIFE_TOO_SHORT', 422, `SKU ${line.sku} has ${Math.round(remainingPct)}% remaining shelf life, which is below the minimum required ${minShelfLifePct}%`, {
            sku: line.sku,
            remainingDays: Math.round(remainingDays),
            totalDays: Math.round(totalDays),
            remainingPct: Math.round(remainingPct),
            minShelfLifePct
          });
        }
      }
    }

    // 4. Insert receipt
    const supplier = args.supplier || poRow?.supplier || null;
    const insertReceiptStmt = db.prepare(`
      INSERT INTO receipts (ref, supplier, reference_no, po_ref, asn_ref, notes, received_at, received_by, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'STAGED')
    `);

    const receiptRes = insertReceiptStmt.run(
      receiptRef,
      supplier,
      args.reference_no || null,
      args.po_ref || null,
      args.asn_ref || null,
      args.notes || null,
      receivedAt,
      actor.id
    );

    const receiptId = Number(receiptRes.lastInsertRowid);
    const resultLines: ReceiptLineDetail[] = [];

    const insertLineStmt = db.prepare(`
      INSERT INTO receipt_lines (
        receipt_id, line_no, sku, qty_received, qty_put_away, movement_ref,
        lot_code, mfg_date, expiry_date, qc_status, damaged_qty, discrepancy_reason
      )
      VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)
    `);

    // 5. Prepare ledger lines and lots
    const ledgerLines: LedgerLine[] = [];
    const lineLotMap = new Map<number, string>();

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const pInfo = productInfoMap.get(line.sku.toUpperCase())!;
      const goodQty = line.qty;
      const damagedQty = line.damaged_qty || 0;

      const lotCode = line.lot_code?.trim() || receiptRef;
      const lotId = `LOT-${pInfo.sku}-${lotCode}`;
      lineLotMap.set(i, lotId);

      ensureLot(db, {
        lotId,
        sku: pInfo.sku,
        lotCode,
        mfgDate: line.mfg_date || null,
        expiryDate: line.expiry_date || null,
        poRef: args.po_ref || args.reference_no || null,
        supplier
      });

      // Good stock -> EXT to STAGED
      if (goodQty > 0) {
        ledgerLines.push({
          sku: pInfo.sku,
          lotId,
          qty: goodQty,
          from: 'EXT',
          to: `STAGED:${receiptRef}`,
          type: 'RECEIVE',
          refType: 'RECEIPT',
          refId: receiptRef
        });
      }

      // Damaged stock -> EXT to QUAR
      if (damagedQty > 0) {
        ledgerLines.push({
          sku: pInfo.sku,
          lotId,
          qty: damagedQty,
          from: 'EXT',
          to: 'QUAR',
          type: 'RECEIVE_REJECT',
          refType: 'RECEIPT',
          refId: receiptRef,
          reasonCode: 'DAMAGED',
          note: line.discrepancy_reason || 'Damaged at dock receiving'
        });
      }
    }

    // Post to ledger
    let ledgerEntries: any[] = [];
    if (ledgerLines.length > 0) {
      ledgerEntries = postLedger(db, ledgerLines, { id: actor.id });
    }

    // 6. Insert lines and update PO if attached
    let lineNo = 1;
    let entryIdx = 0;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const pInfo = productInfoMap.get(line.sku.toUpperCase())!;
      const goodQty = line.qty;
      const damagedQty = line.damaged_qty || 0;
      const lotId = lineLotMap.get(i)!;

      const movRef = ledgerEntries[entryIdx]?.movementRef || ledgerEntries[entryIdx]?.entryRef || nextRef(db, 'MOV');
      if (goodQty > 0) entryIdx++;
      if (damagedQty > 0) entryIdx++;

      const qcStatus = line.qc_status || (damagedQty > 0 && goodQty === 0 ? 'REJECTED' : 'PASSED');

      const lineRes = insertLineStmt.run(
        receiptId,
        lineNo,
        pInfo.sku,
        goodQty,
        movRef,
        line.lot_code || null,
        line.mfg_date || null,
        line.expiry_date || null,
        qcStatus,
        damagedQty,
        line.discrepancy_reason || null
      );

      resultLines.push({
        line_id: Number(lineRes.lastInsertRowid),
        line_no: lineNo,
        sku: pInfo.sku,
        product_name: pInfo.name,
        qty_received: goodQty,
        qty_put_away: 0,
        qty_staged: goodQty,
        movement_ref: movRef,
        lot_code: line.lot_code || null,
        mfg_date: line.mfg_date || null,
        expiry_date: line.expiry_date || null,
        qc_status: qcStatus,
        damaged_qty: damagedQty,
        discrepancy_reason: line.discrepancy_reason || null
      });

      // Update PO line
      if (poRow) {
        db.prepare(`
          UPDATE po_lines
          SET
            received_qty = received_qty + ?,
            damaged_qty = damaged_qty + ?,
            status = CASE
              WHEN (received_qty + ?) >= expected_qty THEN 'CLOSED'
              ELSE 'PARTIAL'
            END
          WHERE po_id = ? AND UPPER(sku) = UPPER(?)
        `).run(goodQty, damagedQty, goodQty, poRow.id, line.sku);
      }

      hooks?.afterStep?.('line:' + lineNo);
      lineNo++;
    }

    // Update overall PO status if attached
    if (poRow) {
      const allPoLines = db.prepare('SELECT expected_qty, received_qty, damaged_qty, status FROM po_lines WHERE po_id = ?').all(poRow.id) as Array<{
        expected_qty: number;
        received_qty: number;
        damaged_qty: number;
        status: string;
      }>;

      const allClosed = allPoLines.every((pl) => pl.status === 'CLOSED');
      const anyReceived = allPoLines.some((pl) => pl.received_qty > 0 || pl.damaged_qty > 0);

      const nextPoStatus = allClosed ? 'CLOSED' : anyReceived ? 'PARTIAL' : 'OPEN';
      const nowIso = new Date().toISOString();
      db.prepare('UPDATE purchase_orders SET status = ?, updated_at = ? WHERE id = ?').run(nextPoStatus, nowIso, poRow.id);
    }

    // 7. Audit & Outbox
    recordAudit(db, {
      actor_id: actor.id,
      action: 'RECEIPT_CREATED',
      entity_type: 'RECEIPT',
      entity_id: receiptRef,
      after: {
        po_ref: args.po_ref || null,
        lines: resultLines
      }
    });

    insertOutboxEvent(db, {
      event_type: 'receipt.created',
      entity_type: 'RECEIPT',
      entity_id: receiptRef,
      data: {
        ref: receiptRef,
        po_ref: args.po_ref || null,
        lines: resultLines.map((l) => ({ sku: l.sku, qty: l.qty_received, damaged_qty: l.damaged_qty }))
      }
    });

    return {
      ref: receiptRef,
      status: 'STAGED',
      received_at: receivedAt,
      received_by: { id: actor.id, name: actor.name },
      supplier,
      reference_no: args.reference_no || null,
      po_ref: args.po_ref || null,
      asn_ref: args.asn_ref || null,
      notes: args.notes || null,
      lines: resultLines
    };
  };

  return db.inTransaction ? execute() : db.transaction(execute)();
}
