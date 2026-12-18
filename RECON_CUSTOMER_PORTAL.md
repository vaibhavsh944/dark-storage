# RECON_CUSTOMER_PORTAL.md – Customer Portal Reconnaissance Report

**Project:** Dark Storage Customer Storefront & Order Portal  
**Date of Inspection:** 2026-11-23  
**Inspector:** Antigravity / Gemini Flash  
**Workspace:** `D:\mini project final`  

---

## 1. Migration Runner & Next Migration Number
- **Runner File:** `scripts/migrate.ts`
- **Mechanism:** Reads SQL files in `migrations/warehouse/` and `migrations/scheduler/`, computes SHA-256 checksums, checks `schema_migrations (version, name, checksum, applied_at)` table.
- **Transaction & FK Policy:** Disables foreign keys during migration execution (`PRAGMA foreign_keys = OFF`), commits in transaction, re-enables foreign keys, and verifies with `PRAGMA foreign_key_check`.
- **Existing Warehouse Migrations:** `001_core.sql` through `020_replenish_reslot.sql`.
- **Next Unused Warehouse Migration Number:** **`021`** (`021_customer_portal.sql`).
- **Next Unused Scheduler Migration Number:** `s002` (no scheduler migration needed for Customer Portal).

---

## 2. Core Database Schemas (Verified from `data/warehouse.db`)

### `users` (Internal Staff Only)
- **Columns:** `id`, `username` (UNIQUE COLLATE NOCASE), `display_name`, `password_hash`, `role` (`ADMIN`,`MANAGER`,`OPERATOR`,`PICKER`,`STAFF`,`DISPATCH`,`AUDITOR`), `badge_id`, `pin_hash`, `zones`, `shift`, `active`, `failed_pin_attempts`, `locked_until`, `created_at`.
- **Invariants:** Internal 4-role model enforced (`MANAGER`, `OPERATOR`, `PICKER`, `STAFF`). Customer users must **never** be inserted into `users`.

### `products`
- **Columns:** `sku` (PK), `name`, `category`, `storage_class` (`STANDARD`,`HAZMAT`), `unit`, `max_receive_qty`, `active`, `created_at`, `barcode`, `weight_g`, `volume_cc`, `fragile`, `temp_zone` (`AMBIENT`,`CHILLED`,`FROZEN`), `abc_class` (`A`,`B`,`C`), `shelf_life_days`, `price_paise`, `compat_group`.
- **Finding on `price_paise`:** In the warehouse schema, `price_paise` is used in purchase orders / procurement valuation (e.g. `ReceivingPage.tsx:210`). It is **not** a customer retail price. There is **no** `image_url` or `description` column on `products`.
- **Architectural Decision:** Create a separate `storefront_product_details` table with `sku REFERENCES products(sku)`, `slug UNIQUE`, `public_name`, `description`, `image_url`, `retail_price_paise`, and `is_published`.

### `orders` & `order_lines`
- **`orders` Columns:** `id`, `ref` (UNIQUE), `order_type` (`CUSTOMER`,`TRANSFER`,`PRODUCTION`), `priority` (`LOW`,`NORMAL`,`HIGH`,`URGENT`), `status` (`DRAFT`,`RESERVED`,`ASSIGNED`,`PICKING`,`PICKED`,`PACKING`,`PACKED`,`DISPATCHED`,`COMPLETED`,`CANCELLED`,`PARTIALLY_FULFILLED`,`FAILED`), `customer_ref`, `notes`, `requested_by` (REFERENCES users), `assigned_picker`, `fulfilment_type`, `cancelled_reason`, timestamps, `version`.
- **`order_lines` Columns:** `id`, `order_id` (REFERENCES orders), `line_no`, `sku` (REFERENCES products), `qty_ordered`, `qty_picked`, `qty_short`.

### `reservations`
- **Columns:** `id`, `order_id`, `order_line_id`, `bin_code`, `sku`, `qty`, `status` (`HELD`,`CONSUMED`,`RELEASED`), `created_at`, `updated_at`, `consumed_qty`, `released_qty`.

### `missions` & `pick_stops`
- **`missions` Columns:** `id`, `ref` (UNIQUE), `order_id`, `picker_id`, `status` (`CREATED`,`CLAIMED`,`ASSIGNED`,`IN_PROGRESS`,`COMPLETED`,`CANCELLED`,`EXPIRED`), `tote_code`, `priority`, `sla_due_at`, `version`, `batch_id`, `zone_code`.
- **`pick_stops` Columns:** `id`, `mission_id`, `seq`, `bin_code`, `sku`, `qty`, `status` (`PENDING`,`PICKED`,`SHORT`,`SKIPPED`,`RESOLVED`), scan audit columns, `stop_ref`, `order_ref`, `order_line_id`.

### `v_available_stock` (Authoritative Inventory View)
```sql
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
    AND (i.qty - i.reserved_qty) > 0
```
- **Guarantees:** Excludes inactive bins/shelves, recount-required bins, frozen bins, and already-reserved quantities. Quarantined stock (held at `QUAR` in `location_balances`) is excluded since it has no bin in `inventory`.

---

## 3. Order Creation & Inventory Reservation Flow
- **Gateway Endpoint:** `POST /api/orders` in `services/gateway/src/routes/orders.ts`.
- **Coordination:** Gateway acquires locks on requested SKU resources via Engine 1 scheduler (`runViaEngine1({ type: 'RESERVE_ORDER', ... })`).
- **Engine 1 Execution:** Routes command to Engine 3 at `POST /internal/v1/commands/reserve-order` with fencing tokens and `Idempotency-Key`.
- **Engine 3 Execution:** Executed within `runIdempotent` calling `executeReserveOrder(txDb, params)` in `services/engine3-inventory/src/domain/ordersRepo.ts`.
- **Reservation Logic:**
  1. Validates SKUs and active status.
  2. Pre-checks ATP via `getEligibleStock()` (excluding expired/near-expiry stock).
  3. Inserts `orders` with status `'RESERVED'`.
  4. Allocates stock per line using `allocateStock()` (prioritizes FEFO for lots with expiry dates).
  5. Updates `inventory.reserved_qty` via `reserve()` and inserts `reservations` in status `'HELD'`.
  6. Emits outbox events and logs audit chain record via `appendAudit()`.
- **Shared Service Reuse:** Customer checkout in CP3 will directly call this proven transaction pipeline.

---

## 4. Authentication, Sessions & Password Hashing
- **Staff Auth:** Gateway uses JWT with `config.JWT_SECRET` (`Bearer <token>`). Engine 3 authenticates staff credentials via `bcrypt.compareSync` in `services/engine3-inventory/src/routes/auth.ts`.
- **Customer Auth Architecture:**
  - **Account Domain Separation:** Customer accounts live in new tables (`customer_accounts`, `customer_auth_identities`, `customer_sessions`).
  - **Principal Scoping:** Gateway middleware will verify customer sessions independently of staff JWT. Customer principals have `principalType: 'customer'`.
  - **Local Auth:** Passwords hashed with `bcryptjs` (cost factor 10).
  - **Google Auth:** Uses Google Identity Services (`google-auth-library` or verified Google token validation endpoint), validating audience, issuer, expiry, and `sub` claim.
  - **Rate Limiting:** Sliding-window rate limiter on `/api/customer/auth/*` by client IP.

---

## 5. WebSockets & Notifications
- **Current Hub:** `services/gateway/src/ws/hub.ts` connects via `/ws?token=<staff_jwt>`.
- **Broadcast Behavior:** Polls `outbox_events` and broadcasts internal warehouse events (`order.created`, `inventory.changed`, `stop.completed`) to all connected staff.
- **Customer Isolation Rule:** Customers **must never** connect to the internal staff WebSocket `/ws`. Customer status updates will use authenticated polling (`GET /api/customer/orders/:ref`) or a scoped `/ws/customer` connection strictly filtered by `customer_id`.

---

## 6. Email / SMS Infrastructure
- **Finding:** `UNKNOWN` / None present. No external email/SMS packages (`nodemailer`, `sendgrid`, `twilio`) exist in `package.json`.
- **Policy:** In accordance with PRD Section A4 and CP1 task 7, email verification and password reset will have a safe configuration boundary (`EMAIL_ENABLED=false` default) without breaking local or Google authentication.

---

## 7. Commands & Workspace Verification
- **Package Manager:** `npm` workspaces (node v24.15.0, npm 11.12.1).
- **Build All:** `npm run build -w @dark-storage/shared && npm run build -w @dark-storage/gateway && npm run build -w @dark-storage/web`.
- **Run Tests:** `npx vitest run` (40 files, 420/420 passing).
- **Integrity Verification:** `npm run verify:integrity` (13/13 passing on physical database).
- **Ledger Invariant:** `reconcileLedger()` reports zero drift, `zeroSumOk: true`.
- **Smoke Test:** `npx tsx scripts/smoke.ts` (8/8 checks passing).

---

## 8. Backup Verification
- **Timestamped Backup Directory:** `data/backup-cp0-20261123/`
- **Files Created:**
  - `data/backup-cp0-20261123/warehouse.db`
  - `data/backup-cp0-20261123/scheduler.db`
- **Verification:** Row counts across all 38 tables verified identical to physical source databases.
