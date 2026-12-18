-- 019_inbound.sql: Purchase orders, PO lines, RTV records, receipt line inbound extensions, and FEFO stock view

-- 1. Create purchase_orders
CREATE TABLE IF NOT EXISTS purchase_orders (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  ref         TEXT NOT NULL UNIQUE,
  supplier    TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'PARTIAL', 'CLOSED', 'CANCELLED')),
  notes       TEXT,
  created_by  INTEGER REFERENCES users(id),
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_po_status ON purchase_orders(status);
CREATE INDEX IF NOT EXISTS idx_po_supplier ON purchase_orders(supplier);

-- 2. Create po_lines
CREATE TABLE IF NOT EXISTS po_lines (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  po_id             INTEGER NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
  line_no           INTEGER NOT NULL,
  sku               TEXT NOT NULL REFERENCES products(sku),
  expected_qty      INTEGER NOT NULL CHECK (expected_qty > 0),
  received_qty      INTEGER NOT NULL DEFAULT 0 CHECK (received_qty >= 0),
  damaged_qty       INTEGER NOT NULL DEFAULT 0 CHECK (damaged_qty >= 0),
  unit_price_paise  INTEGER,
  status            TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'PARTIAL', 'CLOSED', 'CANCELLED')),
  UNIQUE(po_id, line_no),
  UNIQUE(po_id, sku)
);
CREATE INDEX IF NOT EXISTS idx_po_lines_po ON po_lines(po_id);
CREATE INDEX IF NOT EXISTS idx_po_lines_sku ON po_lines(sku);

-- 3. Create rtv_records
CREATE TABLE IF NOT EXISTS rtv_records (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  ref           TEXT NOT NULL UNIQUE,
  supplier      TEXT NOT NULL,
  sku           TEXT NOT NULL REFERENCES products(sku),
  lot_id        TEXT NOT NULL REFERENCES lots(lot_id),
  qty           INTEGER NOT NULL CHECK (qty > 0),
  reason        TEXT NOT NULL,
  reason_code   TEXT,
  movement_ref  TEXT,
  created_by    INTEGER REFERENCES users(id),
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_rtv_sku ON rtv_records(sku);
CREATE INDEX IF NOT EXISTS idx_rtv_supplier ON rtv_records(supplier);

-- 4. Extend receipts
ALTER TABLE receipts ADD COLUMN po_ref TEXT;
ALTER TABLE receipts ADD COLUMN asn_ref TEXT;

-- 5. Extend receipt_lines
ALTER TABLE receipt_lines ADD COLUMN lot_code TEXT;
ALTER TABLE receipt_lines ADD COLUMN mfg_date TEXT;
ALTER TABLE receipt_lines ADD COLUMN expiry_date TEXT;
ALTER TABLE receipt_lines ADD COLUMN qc_status TEXT NOT NULL DEFAULT 'PASSED' CHECK (qc_status IN ('PASSED', 'REJECTED', 'PENDING_INSPECTION'));
ALTER TABLE receipt_lines ADD COLUMN damaged_qty INTEGER NOT NULL DEFAULT 0;
ALTER TABLE receipt_lines ADD COLUMN discrepancy_reason TEXT;

-- 6. Seed sequence counters for PO and RTV
INSERT OR IGNORE INTO id_sequences (name, prefix, next_value) VALUES ('po', 'PO', 1);
INSERT OR IGNORE INTO id_sequences (name, prefix, next_value) VALUES ('rtv', 'RTV', 1);

-- 7. Update view v_available_stock to join lots and provide expiry_date and lot_id for FEFO allocation
DROP VIEW IF EXISTS v_available_stock;
CREATE VIEW v_available_stock AS
SELECT
  i.bin_code,
  i.sku,
  i.qty,
  i.reserved_qty,
  i.lot_id,
  l.expiry_date,
  l.mfg_date,
  CASE
    WHEN b.pick_frozen = 0 AND b.recount_required = 0 AND b.status = 'ACTIVE' AND s.status = 'ACTIVE'
    THEN MAX(0, i.qty - i.reserved_qty)
    ELSE 0
  END AS atp_pickable,
  (i.qty - i.reserved_qty) AS available_qty,
  b.shelf_code,
  b.level,
  b.capacity,
  b.pick_frozen,
  s.nav_node_id
FROM inventory i
JOIN bins b    ON b.code = i.bin_code
JOIN shelves s ON s.code = b.shelf_code
LEFT JOIN lots l ON l.lot_id = i.lot_id
WHERE i.sku IS NOT NULL AND (i.qty - i.reserved_qty) > 0;
