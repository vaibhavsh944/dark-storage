-- 024_customer_requests.sql: Customer item requests, demand signals and request events

CREATE TABLE IF NOT EXISTS customer_item_requests (
  id                     INTEGER PRIMARY KEY AUTOINCREMENT,
  request_ref            TEXT NOT NULL UNIQUE,
  customer_id            INTEGER NOT NULL REFERENCES customer_accounts(id),
  sku                    TEXT REFERENCES products(sku),
  requested_name         TEXT,
  details                TEXT,
  requested_qty          INTEGER NOT NULL CHECK (requested_qty > 0),
  customer_note          TEXT,
  status                 TEXT NOT NULL CHECK (status IN ('SUBMITTED','UNDER_REVIEW','APPROVED','REPLENISHMENT_QUEUED','WAITING_FOR_SUPPLY','RESTOCKED','REJECTED','CLOSED')) DEFAULT 'SUBMITTED',
  reviewed_by            INTEGER REFERENCES users(id),
  reviewed_at            TEXT,
  decision_note          TEXT,
  linked_po_ref          TEXT REFERENCES purchase_orders(ref),
  linked_floor_task_ref  TEXT REFERENCES floor_tasks(task_ref),
  created_at             TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at             TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE INDEX IF NOT EXISTS idx_customer_requests_cust ON customer_item_requests(customer_id);
CREATE INDEX IF NOT EXISTS idx_customer_requests_sku ON customer_item_requests(sku);
CREATE INDEX IF NOT EXISTS idx_customer_requests_status ON customer_item_requests(status);

CREATE TABLE IF NOT EXISTS customer_item_request_events (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  request_ref  TEXT NOT NULL REFERENCES customer_item_requests(request_ref),
  from_status  TEXT,
  to_status    TEXT NOT NULL,
  actor_type   TEXT NOT NULL CHECK (actor_type IN ('CUSTOMER','STAFF','SYSTEM')),
  actor_id     INTEGER NOT NULL,
  note         TEXT,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE INDEX IF NOT EXISTS idx_customer_request_events_ref ON customer_item_request_events(request_ref);

-- Ensure id sequence for item requests (e.g. REQ-0001)
INSERT OR IGNORE INTO id_sequences (name, prefix, next_value)
VALUES ('item_request', 'REQ', 1);
