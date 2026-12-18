import Database from 'better-sqlite3';
import {
  DomainError,
  WMS_TO_CUSTOMER_STATUS_MAP,
  CustomerOrderSummaryDto,
  CustomerOrderDetailDto
} from '@dark-storage/shared';
import { nextRef } from './ids.js';
import { executeReserveOrder, cancelOrder } from './ordersRepo.js';
import { createQueuedMission } from './missionsRepo.js';
import { runIdempotent } from './idempotency.js';
import { runInTx } from '../db/tx.js';
import { audit, appendOrderEvent } from './audit.js';

export interface CreateCustomerOrderParams {
  customerId: number;
  addressId: number;
  items: Array<{ sku: string; qty: number }>;
  deliveryInstructions?: string | null;
  idempotencyKey?: string | null;
}

export function createCustomerOrder(
  db: Database.Database,
  params: CreateCustomerOrderParams
): CustomerOrderDetailDto {
  // 1. Authenticate customer account
  const cust = db
    .prepare('SELECT id, status, display_name, email_normalized FROM customer_accounts WHERE id = ?')
    .get(params.customerId) as { id: number; status: string; display_name: string; email_normalized: string } | undefined;

  if (!cust) {
    throw new DomainError('CUSTOMER_AUTH_REQUIRED', 'Customer account not found');
  }
  if (cust.status !== 'ACTIVE') {
    throw new DomainError('CUSTOMER_ACCOUNT_DISABLED', `Customer account is ${cust.status}`);
  }

  // 2. Validate delivery address ownership
  const addr = db
    .prepare('SELECT * FROM customer_addresses WHERE id = ?')
    .get(params.addressId) as any;

  if (!addr) {
    throw new DomainError('NOT_FOUND', 'Delivery address not found');
  }
  if (addr.customer_id !== params.customerId) {
    throw new DomainError('CUSTOMER_OWNERSHIP_FORBIDDEN', 'Access to address forbidden');
  }

  // 3. Validate items
  if (!params.items || params.items.length === 0) {
    throw new DomainError('VALIDATION_FAILED', 'Cart cannot be empty');
  }
  if (params.items.length > 50) {
    throw new DomainError('VALIDATION_FAILED', 'At most 50 distinct items allowed');
  }

  // Deduplicate and validate quantities
  const itemMap = new Map<string, number>();
  for (const item of params.items) {
    const skuNorm = item.sku.trim().toUpperCase();
    if (itemMap.has(skuNorm)) {
      throw new DomainError('DUPLICATE_LINE_SKU', `Duplicate SKU in cart: ${item.sku}`);
    }
    if (!Number.isInteger(item.qty) || item.qty <= 0) {
      throw new DomainError('QUANTITY_INVALID', `Quantity must be positive integer for ${item.sku}`);
    }
    itemMap.set(skuNorm, item.qty);
  }

  // 4. Load retail prices from storefront_product_details and verify sellability
  const lineSnapshots: Array<{
    sku: string;
    name: string;
    qty: number;
    unitPricePaise: number;
    lineTotalPaise: number;
  }> = [];

  for (const [skuNorm, qty] of itemMap.entries()) {
    const sf = db
      .prepare('SELECT sku, public_name, retail_price_paise, is_published FROM storefront_product_details WHERE sku = ? COLLATE NOCASE')
      .get(skuNorm) as { sku: string; public_name: string; retail_price_paise: number; is_published: number } | undefined;

    if (!sf || !sf.is_published) {
      throw new DomainError('PRODUCT_NOT_SELLABLE', `Product ${skuNorm} is not available for online purchase`, {
        sku: skuNorm
      });
    }

    const unitPrice = sf.retail_price_paise;
    lineSnapshots.push({
      sku: sf.sku,
      name: sf.public_name,
      qty,
      unitPricePaise: unitPrice,
      lineTotalPaise: unitPrice * qty
    });
  }

  const totalPaise = lineSnapshots.reduce((acc, l) => acc + l.lineTotalPaise, 0);

  const addressSnapshot = {
    recipientName: addr.recipient_name,
    phone: addr.phone,
    addressLine1: addr.address_line1,
    addressLine2: addr.address_line2 || null,
    city: addr.city,
    state: addr.state,
    postalCode: addr.postal_code,
    deliveryInstructions: params.deliveryInstructions || addr.delivery_instructions || null
  };

  const executeOrderCreation = (txDb: Database.Database) => {
    // 5. Reserve stock via core executeReserveOrder
    const orderLines = Array.from(itemMap.entries()).map(([sku, qty]) => ({ sku, qty }));

    const wmsOrder = executeReserveOrder(txDb, {
      order_type: 'CUSTOMER',
      priority: 'NORMAL',
      customer_ref: `CUST-${params.customerId}`,
      notes: params.deliveryInstructions || undefined,
      lines: orderLines,
      actor: { id: params.customerId, role: 'CUSTOMER', display_name: cust.display_name },
      requested_by_user_id: 1
    });

    // 6. Tag channel as CUSTOMER_PORTAL on orders table
    txDb.prepare("UPDATE orders SET channel = 'CUSTOMER_PORTAL' WHERE ref = ?").run(wmsOrder.ref);

    // 7. Generate customerOrderRef (e.g. CUST-0001)
    const customerOrderRef = nextRef(txDb, 'cust_order');
    const nowIso = new Date().toISOString();

    // 8. Insert immutable checkout snapshots into customer_order_links
    txDb
      .prepare(
        `
      INSERT INTO customer_order_links (
        customer_order_ref, customer_id, order_ref, channel,
        delivery_recipient_name, delivery_phone,
        delivery_address_line1, delivery_address_line2,
        delivery_city, delivery_state, delivery_postal_code,
        delivery_instructions, total_price_paise, lines_snapshot_json, created_at
      )
      VALUES (?, ?, ?, 'CUSTOMER_PORTAL', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `
      )
      .run(
        customerOrderRef,
        params.customerId,
        wmsOrder.ref,
        addressSnapshot.recipientName,
        addressSnapshot.phone,
        addressSnapshot.addressLine1,
        addressSnapshot.addressLine2,
        addressSnapshot.city,
        addressSnapshot.state,
        addressSnapshot.postalCode,
        addressSnapshot.deliveryInstructions,
        totalPaise,
        JSON.stringify(lineSnapshots),
        nowIso
      );

    // 9. Append order event & audit record
    appendOrderEvent(txDb, {
      orderRef: wmsOrder.ref,
      event: 'customer.order_placed',
      actorId: params.customerId,
      actorRole: 'CUSTOMER',
      payload: {
        customerOrderRef,
        totalPaise,
        itemsCount: lineSnapshots.length
      }
    });

    audit(txDb, {
      actor: { id: params.customerId, role: 'CUSTOMER' },
      action: 'CUSTOMER_ORDER_PLACED',
      entity_type: 'ORDER',
      entity_id: wmsOrder.ref,
      details: {
        customerOrderRef,
        totalPaise
      }
    });

    // 10. Automatically create queued picking mission for warehouse pickers
    createQueuedMission(txDb, wmsOrder.ref, {
      id: params.customerId,
      role: 'CUSTOMER',
      display_name: cust.display_name
    });

    const resultBody: CustomerOrderDetailDto = {
      customerOrderRef,
      orderRef: wmsOrder.ref,
      status: wmsOrder.status,
      statusLabel: WMS_TO_CUSTOMER_STATUS_MAP[wmsOrder.status] || wmsOrder.status,
      createdAt: nowIso,
      items: lineSnapshots,
      totalPaise,
      deliveryAddress: addressSnapshot,
      timeline: [
        {
          step: 'ORDER_PLACED',
          label: 'Order Placed',
          completed: true,
          current: true,
          timestamp: nowIso
        },
        {
          step: 'BEING_PREPARED',
          label: 'Being Prepared',
          completed: false,
          current: false
        },
        {
          step: 'ITEMS_PICKED',
          label: 'Items Picked',
          completed: false,
          current: false
        },
        {
          step: 'PACKING',
          label: 'Packing',
          completed: false,
          current: false
        },
        {
          step: 'READY_FOR_DISPATCH',
          label: 'Ready for Dispatch',
          completed: false,
          current: false
        },
        {
          step: 'DISPATCHED',
          label: 'Handed to Delivery Rider',
          completed: false,
          current: false
        }
      ],
      canCancel: true
    };

    return { status: 201, body: resultBody };
  };

  if (params.idempotencyKey) {
    const res = runIdempotent(
      db,
      {
        key: params.idempotencyKey,
        scope: `cust-order:${params.customerId}`,
        body: {
          addressId: params.addressId,
          items: params.items,
          instructions: params.deliveryInstructions
        },
        actor: { id: params.customerId, role: 'CUSTOMER' }
      },
      (txDb) => executeOrderCreation(txDb)
    );
    return res.body;
  }

  let finalDto!: CustomerOrderDetailDto;
  runInTx(db, () => {
    finalDto = executeOrderCreation(db).body;
  });
  return finalDto;
}

export function listCustomerOrders(
  db: Database.Database,
  customerId: number
): CustomerOrderSummaryDto[] {
  const rows = db
    .prepare(
      `
    SELECT
      col.customer_order_ref,
      col.order_ref,
      col.total_price_paise,
      col.lines_snapshot_json,
      col.created_at,
      o.status
    FROM customer_order_links col
    JOIN orders o ON o.ref = col.order_ref
    WHERE col.customer_id = ?
    ORDER BY col.id DESC
  `
    )
    .all(customerId) as Array<{
    customer_order_ref: string;
    order_ref: string;
    total_price_paise: number;
    lines_snapshot_json: string;
    created_at: string;
    status: string;
  }>;

  return rows.map((r) => {
    let count = 0;
    try {
      const items = JSON.parse(r.lines_snapshot_json);
      count = items.reduce((s: number, i: any) => s + (i.qty || 1), 0);
    } catch {
      count = 1;
    }

    return {
      customerOrderRef: r.customer_order_ref,
      orderRef: r.order_ref,
      totalPaise: r.total_price_paise,
      itemCount: count,
      status: r.status,
      statusLabel: WMS_TO_CUSTOMER_STATUS_MAP[r.status] || r.status,
      createdAt: r.created_at
    };
  });
}

export function getCustomerOrder(
  db: Database.Database,
  customerId: number,
  refOrCustomerRef: string
): CustomerOrderDetailDto {
  const row = db
    .prepare(
      `
    SELECT
      col.*,
      o.status AS wms_status,
      o.created_at AS order_created_at,
      o.picked_at,
      o.packed_at,
      o.dispatched_at
    FROM customer_order_links col
    JOIN orders o ON o.ref = col.order_ref
    WHERE (col.customer_order_ref = ? OR col.order_ref = ?)
  `
    )
    .get(refOrCustomerRef, refOrCustomerRef) as any;

  if (!row) {
    throw new DomainError('NOT_FOUND', `Customer order ${refOrCustomerRef} not found`);
  }

  // Strict customer ownership isolation
  if (row.customer_id !== customerId) {
    throw new DomainError('CUSTOMER_OWNERSHIP_FORBIDDEN', 'Access to customer order forbidden');
  }

  let items: any[] = [];
  try {
    items = JSON.parse(row.lines_snapshot_json);
  } catch {
    items = [];
  }

  const s = row.wms_status;
  const isCancelled = s === 'CANCELLED';

  const timeline = [
    {
      step: 'ORDER_PLACED',
      label: 'Order Placed',
      completed: true,
      current: s === 'RESERVED' || s === 'ASSIGNED',
      timestamp: row.order_created_at
    },
    {
      step: 'BEING_PREPARED',
      label: 'Being Prepared',
      completed: ['PICKING', 'PICKED', 'PACKING', 'PACKED', 'DISPATCHED', 'COMPLETED'].includes(s),
      current: s === 'PICKING'
    },
    {
      step: 'ITEMS_PICKED',
      label: 'Items Picked',
      completed: ['PICKED', 'PACKING', 'PACKED', 'DISPATCHED', 'COMPLETED'].includes(s),
      current: s === 'PICKED',
      timestamp: row.picked_at
    },
    {
      step: 'PACKING',
      label: 'Packing',
      completed: ['PACKED', 'DISPATCHED', 'COMPLETED'].includes(s),
      current: s === 'PACKING'
    },
    {
      step: 'READY_FOR_DISPATCH',
      label: 'Ready for Dispatch',
      completed: ['DISPATCHED', 'COMPLETED'].includes(s),
      current: s === 'PACKED',
      timestamp: row.packed_at
    },
    {
      step: 'DISPATCHED',
      label: 'Handed to Delivery Rider',
      completed: ['DISPATCHED', 'COMPLETED'].includes(s),
      current: s === 'DISPATCHED',
      timestamp: row.dispatched_at
    }
  ];

  if (isCancelled) {
    timeline.push({
      step: 'CANCELLED',
      label: 'Cancelled',
      completed: true,
      current: true,
      timestamp: row.created_at
    });
  }

  const canCancel = ['RESERVED', 'ASSIGNED'].includes(s);

  return {
    customerOrderRef: row.customer_order_ref,
    orderRef: row.order_ref,
    status: s,
    statusLabel: WMS_TO_CUSTOMER_STATUS_MAP[s] || s,
    createdAt: row.created_at,
    items,
    totalPaise: row.total_price_paise,
    deliveryAddress: {
      recipientName: row.delivery_recipient_name,
      phone: row.delivery_phone,
      addressLine1: row.delivery_address_line1,
      addressLine2: row.delivery_address_line2 || null,
      city: row.delivery_city,
      state: row.delivery_state,
      postalCode: row.delivery_postal_code,
      deliveryInstructions: row.delivery_instructions || null
    },
    timeline,
    canCancel
  };
}

export function cancelCustomerOrder(
  db: Database.Database,
  customerId: number,
  refOrCustomerRef: string,
  reason?: string
): CustomerOrderDetailDto {
  const row = db
    .prepare(
      `
    SELECT col.customer_id, col.order_ref, o.status AS wms_status
    FROM customer_order_links col
    JOIN orders o ON o.ref = col.order_ref
    WHERE (col.customer_order_ref = ? OR col.order_ref = ?)
  `
    )
    .get(refOrCustomerRef, refOrCustomerRef) as { customer_id: number; order_ref: string; wms_status: string } | undefined;

  if (!row) {
    throw new DomainError('NOT_FOUND', `Customer order ${refOrCustomerRef} not found`);
  }

  if (row.customer_id !== customerId) {
    throw new DomainError('CUSTOMER_OWNERSHIP_FORBIDDEN', 'Access to customer order forbidden');
  }

  if (!['RESERVED', 'ASSIGNED'].includes(row.wms_status)) {
    throw new DomainError(
      'ORDER_NOT_CANCELLABLE',
      `Order is in status ${row.wms_status} and cannot be cancelled online`
    );
  }

  // Cancel order in authoritative WMS
  cancelOrder(db, row.order_ref, reason || 'Customer requested online cancellation', {
    id: 1,
    role: 'MANAGER'
  });

  return getCustomerOrder(db, customerId, refOrCustomerRef);
}
