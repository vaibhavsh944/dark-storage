-- Migration 020: Replenishment, Zone Roles, Min/Max Stock, and Re-slotting Runs

-- 1. Extend bins table with zone role, min/max thresholds, and temperature zone
ALTER TABLE bins ADD COLUMN zone_role TEXT NOT NULL DEFAULT 'PICK_FACE' CHECK(zone_role IN ('PICK_FACE', 'RESERVE', 'BUFFER'));
ALTER TABLE bins ADD COLUMN min_qty INTEGER NOT NULL DEFAULT 0 CHECK(min_qty >= 0);
ALTER TABLE bins ADD COLUMN max_qty INTEGER NOT NULL DEFAULT 50 CHECK(max_qty >= 0);
ALTER TABLE bins ADD COLUMN temp_zone TEXT NOT NULL DEFAULT 'AMBIENT' CHECK(temp_zone IN ('AMBIENT', 'CHILLED', 'FROZEN'));

-- Configure upper shelf levels (level >= 3) as reserve storage by default
UPDATE bins SET zone_role = 'RESERVE', min_qty = 0, max_qty = capacity WHERE level >= 3;
-- Pick face bins have min_qty threshold and max_qty equal to bin capacity
UPDATE bins SET zone_role = 'PICK_FACE', min_qty = 5, max_qty = capacity WHERE level < 3;

-- 2. Create re-slotting runs table
CREATE TABLE IF NOT EXISTS reslot_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ref TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'SIMULATED' CHECK(status IN ('SIMULATED', 'APPROVED', 'REJECTED', 'APPLIED', 'COMPLETED')),
  strategy TEXT NOT NULL DEFAULT 'EFFORT_BENEFIT',
  proposed_moves INTEGER NOT NULL DEFAULT 0,
  estimated_time_saving_sec REAL NOT NULL DEFAULT 0,
  moves_json TEXT NOT NULL DEFAULT '[]',
  simulated_by INTEGER REFERENCES users(id),
  simulated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  approved_by INTEGER REFERENCES users(id),
  approved_at TEXT,
  notes TEXT
);

CREATE INDEX IF NOT EXISTS idx_reslot_runs_status ON reslot_runs(status);

-- 3. Register sequence for re-slot run references
INSERT OR IGNORE INTO id_sequences (name, prefix, next_value) VALUES ('reslot', 'RSL', 1);

-- 4. Rebuild v_available_stock to exclude frozen, recount-required, and inactive bins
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
  (i.qty - i.reserved_qty) AS available_qty,
  b.shelf_code,
  b.level,
  b.capacity,
  b.zone_role,
  b.temp_zone,
  b.pick_frozen,
  s.nav_node_id
FROM inventory i
JOIN bins b    ON b.code = i.bin_code
JOIN shelves s ON s.code = b.shelf_code
LEFT JOIN lots l ON l.lot_id = i.lot_id
WHERE i.sku IS NOT NULL
  AND b.status = 'ACTIVE'
  AND s.status = 'ACTIVE'
  AND b.recount_required = 0
  AND b.pick_frozen = 0
  AND (i.qty - i.reserved_qty) > 0;

