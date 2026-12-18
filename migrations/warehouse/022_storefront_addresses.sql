-- Migration 022: Storefront Product Details and Customer Addresses

CREATE TABLE IF NOT EXISTS storefront_product_details (
  sku                 TEXT PRIMARY KEY REFERENCES products(sku) ON DELETE CASCADE,
  slug                TEXT NOT NULL UNIQUE,
  public_name         TEXT NOT NULL,
  description         TEXT,
  category            TEXT NOT NULL DEFAULT 'General',
  image_url           TEXT,
  retail_price_paise  INTEGER NOT NULL CHECK (retail_price_paise >= 0),
  is_published        INTEGER NOT NULL DEFAULT 0 CHECK (is_published IN (0, 1)),
  sort_order          INTEGER NOT NULL DEFAULT 0,
  created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE INDEX IF NOT EXISTS idx_storefront_published ON storefront_product_details(is_published, category);
CREATE INDEX IF NOT EXISTS idx_storefront_slug ON storefront_product_details(slug);

CREATE TABLE IF NOT EXISTS customer_addresses (
  id                    INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id           INTEGER NOT NULL REFERENCES customer_accounts(id) ON DELETE CASCADE,
  label                 TEXT NOT NULL DEFAULT 'Home',
  recipient_name        TEXT NOT NULL,
  phone                 TEXT NOT NULL,
  address_line1         TEXT NOT NULL,
  address_line2         TEXT,
  city                  TEXT NOT NULL,
  state                 TEXT NOT NULL,
  postal_code           TEXT NOT NULL,
  country               TEXT NOT NULL DEFAULT 'India',
  delivery_instructions TEXT,
  is_default            INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
  created_at            TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at            TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE INDEX IF NOT EXISTS idx_cust_addr_cust ON customer_addresses(customer_id);

-- Seed initial storefront details for existing baseline products
INSERT OR IGNORE INTO storefront_product_details (sku, slug, public_name, description, category, image_url, retail_price_paise, is_published, sort_order)
SELECT
  p.sku,
  lower(replace(replace(p.sku, ' ', '-'), '_', '-')) as slug,
  p.name as public_name,
  'High quality ' || p.name || ' stored in optimal warehouse conditions.' as description,
  p.category,
  '/placeholder.svg' as image_url,
  CASE WHEN p.price_paise > 0 THEN CAST(p.price_paise * 1.25 AS INTEGER) ELSE 9900 END as retail_price_paise,
  CASE WHEN p.active = 1 AND p.storage_class = 'STANDARD' THEN 1 ELSE 0 END as is_published,
  10 as sort_order
FROM products p;
