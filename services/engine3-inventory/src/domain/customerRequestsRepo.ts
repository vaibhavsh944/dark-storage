import Database from 'better-sqlite3';
import {
  DomainError,
  CustomerItemRequestDto,
  CustomerItemRequestEventDto
} from '@dark-storage/shared';
import { nextRef } from './ids.js';
import { audit } from './audit.js';
import { getEligibleStock } from './ordersRepo.js';

export function createCustomerItemRequest(
  db: Database.Database,
  params: { customerId: number; sku: string; requestedQty: number; customerNote?: string | null }
): CustomerItemRequestDto {
  // 1. Verify customer exists and is active
  const cust = db
    .prepare('SELECT id, status FROM customer_accounts WHERE id = ?')
    .get(params.customerId) as { id: number; status: string } | undefined;

  if (!cust || cust.status !== 'ACTIVE') {
    throw new DomainError('CUSTOMER_ACCOUNT_DISABLED', 'Active customer account required');
  }

  // 2. Verify product exists
  const prod = db
    .prepare('SELECT sku, name FROM products WHERE sku = ? COLLATE NOCASE')
    .get(params.sku) as { sku: string; name: string } | undefined;

  if (!prod) {
    throw new DomainError('NOT_FOUND', `Product ${params.sku} not found`);
  }

  // 3. Check duplicate active request
  const existing = db
    .prepare(
      `
    SELECT request_ref FROM customer_item_requests
    WHERE customer_id = ? AND sku = ? AND status IN ('SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REPLENISHMENT_QUEUED', 'WAITING_FOR_SUPPLY')
  `
    )
    .get(params.customerId, prod.sku) as { request_ref: string } | undefined;

  if (existing) {
    throw new DomainError('ITEM_REQUEST_DUPLICATE', 'You already have an active restock request for this item', {
      existingRef: existing.request_ref
    });
  }

  const requestRef = nextRef(db, 'item_request');
  const nowIso = new Date().toISOString();

  db.prepare(
    `
    INSERT INTO customer_item_requests (
      request_ref, customer_id, sku, requested_name, details,
      requested_qty, customer_note, status, created_at, updated_at
    )
    VALUES (?, ?, ?, ?, NULL, ?, ?, 'SUBMITTED', ?, ?)
  `
  ).run(
    requestRef,
    params.customerId,
    prod.sku,
    prod.name,
    params.requestedQty,
    params.customerNote || null,
    nowIso,
    nowIso
  );

  db.prepare(
    `
    INSERT INTO customer_item_request_events (
      request_ref, from_status, to_status, actor_type, actor_id, note, created_at
    )
    VALUES (?, NULL, 'SUBMITTED', 'CUSTOMER', ?, ?, ?)
  `
  ).run(requestRef, params.customerId, params.customerNote || 'Restock request submitted', nowIso);

  audit(db, {
    actor: { id: params.customerId, role: 'CUSTOMER' },
    action: 'CUSTOMER_ITEM_REQUEST_SUBMITTED',
    entity_type: 'ITEM_REQUEST',
    entity_id: requestRef,
    details: { sku: prod.sku, requestedQty: params.requestedQty }
  });

  return getCustomerItemRequest(db, params.customerId, requestRef);
}

export function suggestCustomerItem(
  db: Database.Database,
  params: {
    customerId: number;
    name: string;
    description?: string | null;
    requestedQty: number;
    customerNote?: string | null;
  }
): CustomerItemRequestDto {
  const cust = db
    .prepare('SELECT id, status FROM customer_accounts WHERE id = ?')
    .get(params.customerId) as { id: number; status: string } | undefined;

  if (!cust || cust.status !== 'ACTIVE') {
    throw new DomainError('CUSTOMER_ACCOUNT_DISABLED', 'Active customer account required');
  }

  const requestRef = nextRef(db, 'item_request');
  const nowIso = new Date().toISOString();

  db.prepare(
    `
    INSERT INTO customer_item_requests (
      request_ref, customer_id, sku, requested_name, details,
      requested_qty, customer_note, status, created_at, updated_at
    )
    VALUES (?, ?, NULL, ?, ?, ?, ?, 'SUBMITTED', ?, ?)
  `
  ).run(
    requestRef,
    params.customerId,
    params.name.trim(),
    params.description || null,
    params.requestedQty,
    params.customerNote || null,
    nowIso,
    nowIso
  );

  db.prepare(
    `
    INSERT INTO customer_item_request_events (
      request_ref, from_status, to_status, actor_type, actor_id, note, created_at
    )
    VALUES (?, NULL, 'SUBMITTED', 'CUSTOMER', ?, ?, ?)
  `
  ).run(requestRef, params.customerId, params.customerNote || 'New product suggestion submitted', nowIso);

  audit(db, {
    actor: { id: params.customerId, role: 'CUSTOMER' },
    action: 'CUSTOMER_ITEM_SUGGESTION_SUBMITTED',
    entity_type: 'ITEM_REQUEST',
    entity_id: requestRef,
    details: { name: params.name, requestedQty: params.requestedQty }
  });

  return getCustomerItemRequest(db, params.customerId, requestRef);
}

export function listCustomerItemRequests(
  db: Database.Database,
  customerId: number
): CustomerItemRequestDto[] {
  const rows = db
    .prepare(
      `
    SELECT
      cir.*,
      p.name AS product_name
    FROM customer_item_requests cir
    LEFT JOIN products p ON p.sku = cir.sku
    WHERE cir.customer_id = ?
    ORDER BY cir.id DESC
  `
    )
    .all(customerId) as any[];

  return rows.map((r) => mapRequestRow(r));
}

export function getCustomerItemRequest(
  db: Database.Database,
  customerId: number,
  requestRef: string
): CustomerItemRequestDto {
  const row = db
    .prepare(
      `
    SELECT
      cir.*,
      p.name AS product_name
    FROM customer_item_requests cir
    LEFT JOIN products p ON p.sku = cir.sku
    WHERE cir.request_ref = ?
  `
    )
    .get(requestRef) as any;

  if (!row) {
    throw new DomainError('NOT_FOUND', `Request ${requestRef} not found`);
  }

  if (row.customer_id !== customerId) {
    throw new DomainError('CUSTOMER_OWNERSHIP_FORBIDDEN', 'Access to customer request forbidden');
  }

  const events = db
    .prepare(
      `
    SELECT * FROM customer_item_request_events
    WHERE request_ref = ?
    ORDER BY id ASC
  `
    )
    .all(requestRef) as any[];

  const dto = mapRequestRow(row);
  dto.events = events.map((e) => ({
    id: e.id,
    fromStatus: e.from_status,
    toStatus: e.to_status,
    actorType: e.actor_type,
    actorId: e.actor_id,
    note: e.note,
    createdAt: e.created_at
  }));

  return dto;
}

export function listInternalItemRequests(
  db: Database.Database,
  filter: { status?: string; sku?: string }
): CustomerItemRequestDto[] {
  let where = 'WHERE 1=1';
  const params: any[] = [];

  if (filter.status) {
    where += ' AND cir.status = ?';
    params.push(filter.status);
  }
  if (filter.sku) {
    where += ' AND cir.sku = ?';
    params.push(filter.sku);
  }

  const rows = db
    .prepare(
      `
    SELECT
      cir.*,
      p.name AS product_name,
      ca.display_name AS customer_name,
      u.display_name AS reviewer_name
    FROM customer_item_requests cir
    LEFT JOIN products p ON p.sku = cir.sku
    LEFT JOIN customer_accounts ca ON ca.id = cir.customer_id
    LEFT JOIN users u ON u.id = cir.reviewed_by
    ${where}
    ORDER BY cir.id DESC
  `
    )
    .all(...params) as any[];

  return rows.map((r) => mapRequestRow(r));
}

export function reviewItemRequest(
  db: Database.Database,
  ref: string,
  actorId: number,
  params: { action: 'APPROVE' | 'REJECT'; decisionNote?: string | null; path?: string }
): CustomerItemRequestDto {
  const req = db.prepare('SELECT * FROM customer_item_requests WHERE request_ref = ?').get(ref) as any;
  if (!req) {
    throw new DomainError('NOT_FOUND', `Request ${ref} not found`);
  }

  let newStatus: string;
  if (params.action === 'APPROVE') {
    if (params.path === 'RESERVE_REPLENISHMENT') {
      newStatus = 'REPLENISHMENT_QUEUED';
    } else if (params.path === 'PURCHASE_ORDER') {
      newStatus = 'WAITING_FOR_SUPPLY';
    } else {
      newStatus = 'APPROVED';
    }
  } else {
    newStatus = 'REJECTED';
  }

  const nowIso = new Date().toISOString();

  db.prepare(
    `
    UPDATE customer_item_requests
    SET status = ?, reviewed_by = ?, reviewed_at = ?, decision_note = ?, updated_at = ?
    WHERE request_ref = ?
  `
  ).run(newStatus, actorId, nowIso, params.decisionNote || null, nowIso, ref);

  db.prepare(
    `
    INSERT INTO customer_item_request_events (
      request_ref, from_status, to_status, actor_type, actor_id, note, created_at
    )
    VALUES (?, ?, ?, 'STAFF', ?, ?, ?)
  `
  ).run(ref, req.status, newStatus, actorId, params.decisionNote || `Manager ${params.action}ED request`, nowIso);

  return getCustomerItemRequest(db, req.customer_id, ref);
}

export function linkReplenishmentTask(
  db: Database.Database,
  ref: string,
  actorId: number,
  floorTaskRef: string,
  note?: string | null
): CustomerItemRequestDto {
  const req = db.prepare('SELECT * FROM customer_item_requests WHERE request_ref = ?').get(ref) as any;
  if (!req) {
    throw new DomainError('NOT_FOUND', `Request ${ref} not found`);
  }

  const task = db.prepare('SELECT task_ref FROM floor_tasks WHERE task_ref = ?').get(floorTaskRef);
  if (!task) {
    throw new DomainError('NOT_FOUND', `Floor task ${floorTaskRef} not found`);
  }

  const nowIso = new Date().toISOString();

  db.prepare(
    `
    UPDATE customer_item_requests
    SET linked_floor_task_ref = ?, status = 'REPLENISHMENT_QUEUED', updated_at = ?
    WHERE request_ref = ?
  `
  ).run(floorTaskRef, nowIso, ref);

  db.prepare(
    `
    INSERT INTO customer_item_request_events (
      request_ref, from_status, to_status, actor_type, actor_id, note, created_at
    )
    VALUES (?, ?, 'REPLENISHMENT_QUEUED', 'STAFF', ?, ?, ?)
  `
  ).run(ref, req.status, actorId, note || `Linked to replenishment task ${floorTaskRef}`, nowIso);

  return getCustomerItemRequest(db, req.customer_id, ref);
}

export function linkPurchaseOrder(
  db: Database.Database,
  ref: string,
  actorId: number,
  poRef: string,
  note?: string | null
): CustomerItemRequestDto {
  const req = db.prepare('SELECT * FROM customer_item_requests WHERE request_ref = ?').get(ref) as any;
  if (!req) {
    throw new DomainError('NOT_FOUND', `Request ${ref} not found`);
  }

  const po = db.prepare('SELECT ref FROM purchase_orders WHERE ref = ?').get(poRef);
  if (!po) {
    throw new DomainError('NOT_FOUND', `Purchase order ${poRef} not found`);
  }

  const nowIso = new Date().toISOString();

  db.prepare(
    `
    UPDATE customer_item_requests
    SET linked_po_ref = ?, status = 'WAITING_FOR_SUPPLY', updated_at = ?
    WHERE request_ref = ?
  `
  ).run(poRef, nowIso, ref);

  db.prepare(
    `
    INSERT INTO customer_item_request_events (
      request_ref, from_status, to_status, actor_type, actor_id, note, created_at
    )
    VALUES (?, ?, 'WAITING_FOR_SUPPLY', 'STAFF', ?, ?, ?)
  `
  ).run(ref, req.status, actorId, note || `Linked to purchase order ${poRef}`, nowIso);

  return getCustomerItemRequest(db, req.customer_id, ref);
}

export function closeItemRequest(
  db: Database.Database,
  ref: string,
  actorId: number,
  note?: string | null
): CustomerItemRequestDto {
  const req = db.prepare('SELECT * FROM customer_item_requests WHERE request_ref = ?').get(ref) as any;
  if (!req) {
    throw new DomainError('NOT_FOUND', `Request ${ref} not found`);
  }

  const nowIso = new Date().toISOString();

  db.prepare(
    `
    UPDATE customer_item_requests
    SET status = 'CLOSED', updated_at = ?
    WHERE request_ref = ?
  `
  ).run(nowIso, ref);

  db.prepare(
    `
    INSERT INTO customer_item_request_events (
      request_ref, from_status, to_status, actor_type, actor_id, note, created_at
    )
    VALUES (?, ?, 'CLOSED', 'STAFF', ?, ?, ?)
  `
  ).run(ref, req.status, actorId, note || 'Item request closed', nowIso);

  return getCustomerItemRequest(db, req.customer_id, ref);
}

export function checkAndRestockRequests(db: Database.Database, sku: string): number {
  const eligible = getEligibleStock(db, sku);
  const atp = eligible.reduce((acc, r) => acc + r.available_qty, 0);

  if (atp <= 0) {
    return 0;
  }

  const pending = db
    .prepare(
      `
    SELECT request_ref, customer_id, status
    FROM customer_item_requests
    WHERE sku = ? AND status IN ('APPROVED', 'REPLENISHMENT_QUEUED', 'WAITING_FOR_SUPPLY')
  `
    )
    .all(sku) as Array<{ request_ref: string; customer_id: number; status: string }>;

  if (pending.length === 0) return 0;

  const nowIso = new Date().toISOString();
  let updatedCount = 0;

  for (const item of pending) {
    db.prepare(
      `
      UPDATE customer_item_requests
      SET status = 'RESTOCKED', updated_at = ?
      WHERE request_ref = ?
    `
    ).run(nowIso, item.request_ref);

    db.prepare(
      `
      INSERT INTO customer_item_request_events (
        request_ref, from_status, to_status, actor_type, actor_id, note, created_at
      )
      VALUES (?, ?, 'RESTOCKED', 'SYSTEM', 1, ?, ?)
    `
    ).run(item.request_ref, item.status, `Stock replenishment verified; ATP = ${atp}`, nowIso);

    updatedCount++;
  }

  return updatedCount;
}

function mapRequestRow(r: any): CustomerItemRequestDto {
  return {
    requestRef: r.request_ref,
    customerId: r.customer_id,
    customerName: r.customer_name || undefined,
    sku: r.sku || null,
    productName: r.product_name || null,
    requestedName: r.requested_name || null,
    details: r.details || null,
    requestedQty: r.requested_qty,
    customerNote: r.customer_note || null,
    status: r.status,
    reviewedBy: r.reviewed_by || null,
    reviewerName: r.reviewer_name || null,
    reviewedAt: r.reviewed_at || null,
    decisionNote: r.decision_note || null,
    linkedPoRef: r.linked_po_ref || null,
    linkedFloorTaskRef: r.linked_floor_task_ref || null,
    createdAt: r.created_at,
    updatedAt: r.updated_at
  };
}
