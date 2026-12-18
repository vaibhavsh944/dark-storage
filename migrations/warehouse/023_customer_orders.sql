-- 023_customer_orders.sql: Customer order links, snapshots and channel tagging

-- 1. Add channel column to orders if not present
ALTER TABLE orders ADD COLUMN channel TEXT DEFAULT 'INTERNAL';

-- 2. Customer order links and immutable checkout snapshot
CREATE TABLE IF NOT EXISTS customer_order_links (
  id                      INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_order_ref      TEXT NOT NULL UNIQUE,
  customer_id             INTEGER NOT NULL REFERENCES customer_accounts(id),
  order_ref               TEXT NOT NULL UNIQUE REFERENCES orders(ref),
  channel                 TEXT NOT NULL DEFAULT 'CUSTOMER_PORTAL',
  delivery_recipient_name TEXT NOT NULL,
  delivery_phone          TEXT NOT NULL,
  delivery_address_line1  TEXT NOT NULL,
  delivery_address_line2  TEXT,
  delivery_city           TEXT NOT NULL,
  delivery_state          TEXT NOT NULL,
  delivery_postal_code    TEXT NOT NULL,
  delivery_instructions   TEXT,
  total_price_paise       INTEGER NOT NULL,
  lines_snapshot_json     TEXT NOT NULL,
  created_at              TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE INDEX IF NOT EXISTS idx_customer_order_links_cust ON customer_order_links(customer_id);
CREATE INDEX IF NOT EXISTS idx_customer_order_links_order ON customer_order_links(order_ref);

-- 3. Id sequence for customer orders (e.g. CUST-0001)
INSERT OR IGNORE INTO id_sequences (name, prefix, next_value)
VALUES ('cust_order', 'CUST', 1);
