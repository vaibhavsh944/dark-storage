-- Migration 021: Customer Portal Authentication & Identity Schema

CREATE TABLE IF NOT EXISTS customer_accounts (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  display_name        TEXT NOT NULL CHECK(length(trim(display_name)) > 0),
  email_normalized    TEXT NOT NULL UNIQUE COLLATE NOCASE,
  phone               TEXT,
  status              TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('PENDING_VERIFICATION','ACTIVE','LOCKED','DISABLED')),
  email_verified_at   TEXT,
  created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_login_at       TEXT
);

CREATE INDEX IF NOT EXISTS idx_cust_email ON customer_accounts(email_normalized);

CREATE TABLE IF NOT EXISTS customer_auth_identities (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id         INTEGER NOT NULL REFERENCES customer_accounts(id) ON DELETE CASCADE,
  provider            TEXT NOT NULL CHECK (provider IN ('LOCAL', 'GOOGLE')),
  provider_subject    TEXT NOT NULL,
  password_hash       TEXT,
  created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_used_at        TEXT,
  UNIQUE(provider, provider_subject)
);

CREATE INDEX IF NOT EXISTS idx_cust_auth_cust ON customer_auth_identities(customer_id);

CREATE TABLE IF NOT EXISTS customer_sessions (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  session_token_hash  TEXT NOT NULL UNIQUE,
  customer_id         INTEGER NOT NULL REFERENCES customer_accounts(id) ON DELETE CASCADE,
  created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  expires_at          TEXT NOT NULL,
  revoked_at          TEXT,
  last_seen_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ip_address          TEXT,
  user_agent          TEXT
);

CREATE INDEX IF NOT EXISTS idx_cust_sessions_token ON customer_sessions(session_token_hash);
CREATE INDEX IF NOT EXISTS idx_cust_sessions_cust ON customer_sessions(customer_id);

CREATE TABLE IF NOT EXISTS customer_email_verifications (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id         INTEGER NOT NULL REFERENCES customer_accounts(id) ON DELETE CASCADE,
  token_hash          TEXT NOT NULL UNIQUE,
  expires_at          TEXT NOT NULL,
  used_at             TEXT,
  created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS customer_password_resets (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id         INTEGER NOT NULL REFERENCES customer_accounts(id) ON DELETE CASCADE,
  token_hash          TEXT NOT NULL UNIQUE,
  expires_at          TEXT NOT NULL,
  used_at             TEXT,
  created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
