import Database from 'better-sqlite3';

export interface BinSnapshot {
  bin_code: string;
  shelf_code: string;
  level: number;
  capacity: number;
  bin_status: string;
  recount_required: boolean;
  pick_frozen: boolean;
  zone_role: string;
  min_qty: number;
  max_qty: number;
  temp_zone: string;
  shelf_status: string;
  shelf_storage_class: string;
  nav_node_id: string;
  current_sku: string | null;
  current_product_name: string | null;
  current_category: string | null;
  current_qty: number;
  reserved_qty: number;
  free_capacity: number;
}

export interface ProductSnapshot {
  sku: string;
  name: string;
  category: string;
  storage_class: string;
  active: boolean;
  weight_g: number;
  volume_cc: number;
  fragile: boolean;
  temp_zone: string;
  abc_class: string;
  compat_group: string;
}

export interface PickHistory {
  sku: string;
  picked_units: number;
}

export interface PlacementSnapshot {
  bins: BinSnapshot[];
  product: ProductSnapshot;
  binsByNode: Map<string, BinSnapshot[]>;
  pickHistory: Map<string, number>;
}

export function loadPlacementSnapshot(db: Database.Database, sku: string): PlacementSnapshot {
  const prodCols = (db.prepare('PRAGMA table_info(products)').all() as { name: string }[]).map(c => c.name);
  const hasWeight = prodCols.includes('weight_g');

  let prodRow: any;
  if (hasWeight) {
    prodRow = db.prepare(`
      SELECT sku, name, category, storage_class, active,
             COALESCE(weight_g, 250) as weight_g,
             COALESCE(volume_cc, 500) as volume_cc,
             COALESCE(fragile, 0) as fragile,
             COALESCE(temp_zone, 'AMBIENT') as temp_zone,
             COALESCE(abc_class, 'B') as abc_class,
             COALESCE(compat_group, 'GENERAL') as compat_group
      FROM products
      WHERE UPPER(sku) = UPPER(?)
    `).get(sku);
  } else {
    prodRow = db.prepare(`
      SELECT sku, name, category, storage_class, active,
             250 as weight_g, 500 as volume_cc, 0 as fragile,
             'AMBIENT' as temp_zone, 'B' as abc_class, 'GENERAL' as compat_group
      FROM products
      WHERE UPPER(sku) = UPPER(?)
    `).get(sku);
  }

  if (!prodRow) {
    throw new Error(`UNKNOWN_SKU: ${sku}`);
  }

  const product: ProductSnapshot = {
    sku: prodRow.sku,
    name: prodRow.name,
    category: prodRow.category,
    storage_class: prodRow.storage_class,
    active: Boolean(prodRow.active),
    weight_g: Number(prodRow.weight_g) || 250,
    volume_cc: Number(prodRow.volume_cc) || 500,
    fragile: Boolean(prodRow.fragile),
    temp_zone: prodRow.temp_zone || 'AMBIENT',
    abc_class: prodRow.abc_class || 'B',
    compat_group: prodRow.compat_group || 'GENERAL'
  };

  const binCols = (db.prepare('PRAGMA table_info(bins)').all() as { name: string }[]).map(c => c.name);
  const hasZoneRole = binCols.includes('zone_role');

  const rows = db.prepare(`
    SELECT
      b.code as bin_code,
      b.shelf_code,
      b.level,
      b.capacity,
      b.status as bin_status,
      b.recount_required,
      ${hasZoneRole ? "COALESCE(b.zone_role, 'PICK_FACE') as zone_role," : "'PICK_FACE' as zone_role,"}
      ${hasZoneRole ? "COALESCE(b.min_qty, 0) as min_qty," : "0 as min_qty,"}
      ${hasZoneRole ? "COALESCE(b.max_qty, b.capacity) as max_qty," : "b.capacity as max_qty,"}
      ${hasZoneRole ? "COALESCE(b.temp_zone, 'AMBIENT') as temp_zone," : "'AMBIENT' as temp_zone,"}
      COALESCE(b.pick_frozen, 0) as pick_frozen,
      s.status as shelf_status,
      s.storage_class as shelf_storage_class,
      s.nav_node_id,
      i.sku as current_sku,
      p.name as current_product_name,
      p.category as current_category,
      COALESCE(i.qty, 0) as current_qty,
      COALESCE(i.reserved_qty, 0) as reserved_qty
    FROM bins b
    JOIN shelves s ON s.code = b.shelf_code
    LEFT JOIN inventory i ON i.bin_code = b.code
    LEFT JOIN products p ON p.sku = i.sku
    ORDER BY b.code ASC
  `).all() as any[];

  const bins: BinSnapshot[] = rows.map((r) => ({
    bin_code: r.bin_code,
    shelf_code: r.shelf_code,
    level: r.level,
    capacity: r.capacity,
    bin_status: r.bin_status,
    recount_required: Boolean(r.recount_required),
    pick_frozen: Boolean(r.pick_frozen),
    zone_role: r.zone_role || 'PICK_FACE',
    min_qty: Number(r.min_qty) || 0,
    max_qty: Number(r.max_qty) || r.capacity,
    temp_zone: r.temp_zone || 'AMBIENT',
    shelf_status: r.shelf_status,
    shelf_storage_class: r.shelf_storage_class,
    nav_node_id: r.nav_node_id,
    current_sku: r.current_sku,
    current_product_name: r.current_product_name,
    current_category: r.current_category,
    current_qty: r.current_qty,
    reserved_qty: r.reserved_qty,
    free_capacity: Math.max(0, r.capacity - r.current_qty)
  }));

  const binsByNode = new Map<string, BinSnapshot[]>();
  for (const b of bins) {
    if (!binsByNode.has(b.nav_node_id)) {
      binsByNode.set(b.nav_node_id, []);
    }
    binsByNode.get(b.nav_node_id)!.push(b);
  }

  // Load 30-day pick movements
  const pickRows = db.prepare(`
    SELECT sku, SUM(qty) as picked_units
    FROM stock_movements
    WHERE movement_type = 'PICK'
      AND created_at >= datetime('now', '-30 days')
    GROUP BY sku
  `).all() as Array<{ sku: string; picked_units: number }>;

  const pickHistory = new Map<string, number>();
  for (const pr of pickRows) {
    pickHistory.set(pr.sku.toUpperCase(), pr.picked_units);
  }

  return { bins, product, binsByNode, pickHistory };
}
