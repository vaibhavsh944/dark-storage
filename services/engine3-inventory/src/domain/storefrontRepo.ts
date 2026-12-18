import Database from 'better-sqlite3';
import {
  AppError,
  StorefrontProductDto,
  StorefrontProductQuery,
  UpdateStorefrontProductRequest,
  CustomerAddressDto,
  CustomerAddressRequest
} from '@dark-storage/shared';
import { getEligibleStock } from './ordersRepo.js';

export function listSellableStorefrontProducts(
  db: Database.Database,
  query: StorefrontProductQuery = { limit: 50 }
): StorefrontProductDto[] {
  let sql = `
    SELECT
      sp.sku,
      sp.slug,
      sp.public_name as name,
      sp.description,
      sp.category,
      sp.image_url,
      sp.retail_price_paise,
      sp.sort_order
    FROM storefront_product_details sp
    JOIN products p ON p.sku = sp.sku
    WHERE sp.is_published = 1
      AND p.active = 1
  `;
  const params: any[] = [];

  if (query.category && query.category.trim()) {
    sql += ` AND sp.category = ? COLLATE NOCASE`;
    params.push(query.category.trim());
  }

  if (query.q && query.q.trim()) {
    sql += ` AND (sp.public_name LIKE ? OR sp.description LIKE ? OR sp.sku LIKE ?)`;
    const searchPattern = `%${query.q.trim()}%`;
    params.push(searchPattern, searchPattern, searchPattern);
  }

  sql += ` ORDER BY sp.sort_order ASC, sp.public_name ASC`;

  const rows = db.prepare(sql).all(...params) as Array<{
    sku: string;
    slug: string;
    name: string;
    description: string | null;
    category: string;
    image_url: string | null;
    retail_price_paise: number;
    sort_order: number;
  }>;

  // Filter only products that have authoritative sellable ATP > 0
  const results: StorefrontProductDto[] = [];
  const limit = query.limit || 50;

  for (const r of rows) {
    if (results.length >= limit) break;

    const eligible = getEligibleStock(db, r.sku);
    const atp = eligible.reduce((sum, e) => sum + e.available_qty, 0);

    if (atp > 0) {
      results.push({
        sku: r.sku,
        slug: r.slug,
        name: r.name,
        description: r.description,
        category: r.category,
        image_url: r.image_url || '/placeholder.svg',
        retail_price_paise: r.retail_price_paise,
        availability_status: atp <= 5 ? 'LOW_STOCK' : 'IN_STOCK',
        in_stock: true
      });
    }
  }

  return results;
}

export function getStorefrontProductBySlug(
  db: Database.Database,
  slug: string
): StorefrontProductDto {
  const row = db
    .prepare(
      `
    SELECT
      sp.sku,
      sp.slug,
      sp.public_name as name,
      sp.description,
      sp.category,
      sp.image_url,
      sp.retail_price_paise,
      sp.is_published,
      p.active
    FROM storefront_product_details sp
    JOIN products p ON p.sku = sp.sku
    WHERE sp.slug = ?
  `
    )
    .get(slug) as any;

  if (!row || row.is_published !== 1 || row.active !== 1) {
    throw new AppError('NOT_FOUND', 404, `Product '${slug}' not found or unavailable`);
  }

  const eligible = getEligibleStock(db, row.sku);
  const atp = eligible.reduce((sum, e) => sum + e.available_qty, 0);

  return {
    sku: row.sku,
    slug: row.slug,
    name: row.name,
    description: row.description,
    category: row.category,
    image_url: row.image_url || '/placeholder.svg',
    retail_price_paise: row.retail_price_paise,
    availability_status: atp > 5 ? 'IN_STOCK' : atp > 0 ? 'LOW_STOCK' : 'OUT_OF_STOCK',
    in_stock: atp > 0
  };
}

export function searchRequestableItems(
  db: Database.Database,
  query: string
): Array<{ sku: string; name: string; category: string; status: 'UNAVAILABLE' }> {
  let sql = `
    SELECT sp.sku, sp.public_name as name, sp.category
    FROM storefront_product_details sp
    JOIN products p ON p.sku = sp.sku
    WHERE p.active = 1
  `;
  const params: any[] = [];

  if (query && query.trim()) {
    sql += ` AND (sp.public_name LIKE ? OR sp.description LIKE ? OR sp.sku LIKE ?)`;
    const pattern = `%${query.trim()}%`;
    params.push(pattern, pattern, pattern);
  }

  sql += ` LIMIT 20`;

  const rows = db.prepare(sql).all(...params) as Array<{ sku: string; name: string; category: string }>;

  // Filter to items currently out of stock or unavailable
  return rows.map((r) => ({
    sku: r.sku,
    name: r.name,
    category: r.category,
    status: 'UNAVAILABLE' as const
  }));
}

export function updateStorefrontProduct(
  db: Database.Database,
  sku: string,
  data: UpdateStorefrontProductRequest
): StorefrontProductDto {
  const existing = db
    .prepare('SELECT sku, slug FROM storefront_product_details WHERE sku = ?')
    .get(sku) as { sku: string; slug: string } | undefined;

  if (!existing) {
    throw new AppError('NOT_FOUND', 404, `Storefront product details for SKU ${sku} not found`);
  }

  const sets: string[] = ["updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')"];
  const params: any[] = [];

  if (data.public_name !== undefined) {
    sets.push('public_name = ?');
    params.push(data.public_name);
  }
  if (data.description !== undefined) {
    sets.push('description = ?');
    params.push(data.description);
  }
  if (data.category !== undefined) {
    sets.push('category = ?');
    params.push(data.category);
  }
  if (data.image_url !== undefined) {
    sets.push('image_url = ?');
    params.push(data.image_url);
  }
  if (data.retail_price_paise !== undefined) {
    sets.push('retail_price_paise = ?');
    params.push(data.retail_price_paise);
  }
  if (data.is_published !== undefined) {
    sets.push('is_published = ?');
    params.push(data.is_published);
  }
  if (data.sort_order !== undefined) {
    sets.push('sort_order = ?');
    params.push(data.sort_order);
  }

  params.push(sku);
  db.prepare(`UPDATE storefront_product_details SET ${sets.join(', ')} WHERE sku = ?`).run(...params);

  return getStorefrontProductBySlug(db, existing.slug);
}

// Customer Address Management
export function listCustomerAddresses(
  db: Database.Database,
  customerId: number
): CustomerAddressDto[] {
  const rows = db
    .prepare(
      `
    SELECT
      id, customer_id, label, recipient_name, phone,
      address_line1, address_line2, city, state, postal_code, country,
      delivery_instructions, is_default, created_at
    FROM customer_addresses
    WHERE customer_id = ?
    ORDER BY is_default DESC, id DESC
  `
    )
    .all(customerId) as any[];

  return rows.map((r) => ({
    id: r.id,
    customer_id: r.customer_id,
    label: r.label,
    recipient_name: r.recipient_name,
    phone: r.phone,
    address_line1: r.address_line1,
    address_line2: r.address_line2 || null,
    city: r.city,
    state: r.state,
    postal_code: r.postal_code,
    country: r.country,
    delivery_instructions: r.delivery_instructions || null,
    is_default: Boolean(r.is_default),
    created_at: r.created_at
  }));
}

export function createCustomerAddress(
  db: Database.Database,
  customerId: number,
  data: CustomerAddressRequest
): CustomerAddressDto {
  const nowIso = new Date().toISOString();

  // If new address is default, unmark other defaults
  if (data.is_default) {
    db.prepare('UPDATE customer_addresses SET is_default = 0 WHERE customer_id = ?').run(customerId);
  }

  const res = db
    .prepare(
      `
    INSERT INTO customer_addresses (
      customer_id, label, recipient_name, phone,
      address_line1, address_line2, city, state, postal_code, country,
      delivery_instructions, is_default, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `
    )
    .run(
      customerId,
      data.label || 'Home',
      data.recipient_name,
      data.phone,
      data.address_line1,
      data.address_line2 || null,
      data.city,
      data.state,
      data.postal_code,
      data.country || 'India',
      data.delivery_instructions || null,
      data.is_default ? 1 : 0,
      nowIso,
      nowIso
    );

  const addressId = Number(res.lastInsertRowid);
  return listCustomerAddresses(db, customerId).find((a) => a.id === addressId)!;
}

export function updateCustomerAddress(
  db: Database.Database,
  customerId: number,
  addressId: number,
  data: CustomerAddressRequest
): CustomerAddressDto {
  const existing = db
    .prepare('SELECT id, customer_id FROM customer_addresses WHERE id = ?')
    .get(addressId) as { id: number; customer_id: number } | undefined;

  if (!existing || existing.customer_id !== customerId) {
    throw new AppError('CUSTOMER_OWNERSHIP_FORBIDDEN', 403, 'Address not found or unauthorized');
  }

  if (data.is_default) {
    db.prepare('UPDATE customer_addresses SET is_default = 0 WHERE customer_id = ?').run(customerId);
  }

  const nowIso = new Date().toISOString();
  db.prepare(
    `
    UPDATE customer_addresses SET
      label = ?,
      recipient_name = ?,
      phone = ?,
      address_line1 = ?,
      address_line2 = ?,
      city = ?,
      state = ?,
      postal_code = ?,
      country = ?,
      delivery_instructions = ?,
      is_default = ?,
      updated_at = ?
    WHERE id = ? AND customer_id = ?
  `
  ).run(
    data.label || 'Home',
    data.recipient_name,
    data.phone,
    data.address_line1,
    data.address_line2 || null,
    data.city,
    data.state,
    data.postal_code,
    data.country || 'India',
    data.delivery_instructions || null,
    data.is_default ? 1 : 0,
    nowIso,
    addressId,
    customerId
  );

  return listCustomerAddresses(db, customerId).find((a) => a.id === addressId)!;
}

export function deleteCustomerAddress(
  db: Database.Database,
  customerId: number,
  addressId: number
): { ok: true } {
  const existing = db
    .prepare('SELECT id, customer_id FROM customer_addresses WHERE id = ?')
    .get(addressId) as { id: number; customer_id: number } | undefined;

  if (!existing || existing.customer_id !== customerId) {
    throw new AppError('CUSTOMER_OWNERSHIP_FORBIDDEN', 403, 'Address not found or unauthorized');
  }

  db.prepare('DELETE FROM customer_addresses WHERE id = ? AND customer_id = ?').run(addressId, customerId);
  return { ok: true };
}
