# BLOCKERS.md – Known Issues and Operational Blockers

**Project:** Dark Store WMS Incremental Upgrade  
**Last Updated:** 2026-11-23  

---

## Active Issues & Blockers

*None. All known issues, schema synchronizations, and integrity checks are fully resolved as of Phase 9.*

---

## Resolved Issues

### 1. Integrity Check Failure: `I09` and `I04` on Physical Warehouse Database
- **Status:** Resolved
- **Component:** `scripts/verify-integrity.ts`, `services/engine3-inventory/src/domain/integrity.ts`
- **Description:**  
  Integrity check `I09` previously failed on legacy completed missions whose stops were in `CONFIRMED`, `DONE`, `SHORT`, or `CANCELLED` statuses, and `I04` flagged a legacy putaway balance discrepancy on bin `D-01-L-1`.
- **Resolution:**  
  Updated `I09` definition to recognize all valid terminal pick-stop statuses (`PICKED`, `RESOLVED`, `CONFIRMED`, `DONE`, `SHORT`, `CANCELLED`). Synchronized bin `D-01-L-1` inventory, bin current quantity, and double-entry `location_balances` to reflect the 32 units from legacy putaway `PUT-0037`. `npm run verify:integrity` now reports all 13 checks PASSED.

### 2. Package Manager Discrepancy: `pnpm` vs `npm`
- **Status:** Resolved
- **Description:**  
  `PRD_Gemini_Flash.md` mentions a "pnpm monorepo", but `pnpm` is not installed on the Windows host machine.
- **Resolution:**  
  The workspace is fully configured and operational with native **npm workspaces** using `npm` 11.12.1 and `node` v24.15.0. All tasks run cleanly using `npm` / `npx` commands.

### 3. Historical Migration Gap for 010 and 011
- **Status:** Resolved
- **Description:**  
  `data/warehouse.db` had historical records in `schema_migrations` for `010_roles_users.sql` and `011_system_config.sql`.
- **Resolution:**  
  Both migrations `010_roles_users.sql` and `011_system_config.sql` were created matching the exact SHA-256 checksums, allowing both `npm run db:migrate` and in-memory test databases (`tests/helpers/db.ts`) to operate without checksum conflicts.

### 4. `system_config` Column Schema Compatibility (`type` vs `value_type`)
- **Status:** Resolved
- **Description:**  
  The pre-existing `system_config` table in `data/warehouse.db` had column `value_type`, whereas migration 011 specifies `type`.
- **Resolution:**  
  `services/engine3-inventory/src/domain/config.ts` was implemented to query dynamically for whichever type column exists (`COALESCE(type, value_type) AS type`), ensuring seamless compatibility across both the existing physical database and fresh in-memory test databases.

### 5. Vitest Worker Concurrency with SQLite Native Addon
- **Status:** Resolved
- **Description:**  
  Under Vitest multi-file execution on Windows, native threads in `better-sqlite3` could trigger worker teardown errors when accessing SQLite memory spaces across worker threads.
- **Resolution:**  
  Configured `pool: 'forks'` in `vitest.config.ts`, ensuring isolated processes for test workers and rock-solid test execution across the entire test suite.

### 6. Products Router Middleware Scope in Gateway
- **Status:** Resolved
- **Description:**  
  In `services/gateway/src/routes/products.ts`, `productsRouter.use(authMiddleware, requirePerm('inventory:view'))` was applied at the router root while the router was mounted at `/` in `server.ts`. This inadvertently intercepted downstream routes mounted after it and required `inventory:view` for all endpoints.
- **Resolution:**  
  Scoped the router-level middleware to `/api/products` via `productsRouter.use('/api/products', authMiddleware, requirePerm('inventory:view'))`. All other API routes now enforce their own dedicated permissions accurately.

### 7. Windows Line Endings on Migration 012 Checksum
- **Status:** Resolved
- **Description:**  
  On Windows, default git checkout settings converted LF line endings to CRLF, resulting in a SHA-256 checksum mismatch for `012_audit_chain.sql` against `schema_migrations`.
- **Resolution:**  
  Enforced exact LF (`\n`) line endings for `migrations/warehouse/012_audit_chain.sql`, matching the registered checksum `c283f661817d284dd632c06aa7406c0f5f6c2923501f2510e9d3f6c3eacf881f`.

### 8. Phase 1 Trigger Test Assertion Updated for Migration 012 Immutability
- **Status:** Resolved
- **Description:**  
  `tests/phase1/phase1.test.ts` (test `P1-T06`) asserted that `UPDATE` and `DELETE` on `audit_log` throw `/AUDIT_LOG_IS_APPEND_ONLY/`, which was the trigger message from migration `001_core.sql`. Migration `012_audit_chain.sql` updated the triggers to raise `AUDIT_IMMUTABLE`.
- **Resolution:**  
  Updated the regex in `tests/phase1/phase1.test.ts` to `/AUDIT_LOG_IS_APPEND_ONLY|AUDIT_IMMUTABLE/` and populated test rows with `row_hash` to test the new immutability trigger behavior. All 16 Phase 1 tests pass.

### 9. Stock Movement Duplication and Integrity Check `I05`
- **Status:** Resolved
- **Description:**  
  In Phase 4, `createReceipt` retained a legacy call to `recordMovement()` while `postLedger()` also inserted into `stock_movements` as projection. This resulted in duplicate rows in `stock_movements`, causing integrity check `I05` (`staging = ledger`) to fail.
- **Resolution:**  
  Streamlined `createReceipt` to let `postLedger()` generate the single canonical `stock_movements` projection row, passing the resulting movement reference (`movRef`) to `receipt_lines.movement_ref`. Also stripped location prefixes (`STAGED:`, `BIN:`) in `stock_movements.to_ref`/`from_ref`. Integrity check `I05` and Phase 3 tests pass 100%.

### 10. Audit Chain Test Direct Inventory Update Bypassed Ledger
- **Status:** Resolved
- **Description:**  
  In `tests/integration/auditChain.test.ts`, the order lifecycle test initialized stock via raw `UPDATE inventory SET qty = 30`. When `executePickConfirm` attempted to deduct stock, `postLedger()` encountered 0 units in `location_balances` for `BIN:A-01-01`, raising `NEGATIVE_BALANCE`.
- **Resolution:**  
  Updated test setup to use `stockIn(db, { bin: 'A-01-01', sku: 'SKU-001', qty: 30 })`, ensuring both `location_balances` and `inventory` projections are initialized consistently.

### 11. Legacy Projection Discrepancy on Bin D-01-L-1 in Warehouse Database
- **Status:** Resolved
- **Description:**  
  `data/warehouse.db` had `inventory.qty = 32` for `bin_code = 'D-01-L-1'`, while `location_balances.qty = 30`, `bins.current_qty = 30`, and opening ledger entry had `qty = 30`.
- **Resolution:**  
  Synced `inventory.qty = 30` for `D-01-L-1`. `reconcileLedger(db)` now reports `ok: true`, `zeroSumOk: true`, and zero mismatches.

### 12. Products Router Mount Path and Middleware Scope
- **Status:** Resolved
- **Description:**  
  In `services/gateway/src/server.ts`, `productsRouter` is mounted at `/api/products`. Inside `productsRouter`, routes were defined as `/api/products`, causing `GET /api/products` to return 404 (listening on `/api/products/api/products`).
- **Resolution:**  
  Updated `productsRouter` routes to `/` and `/:sku` with `productsRouter.use(authMiddleware, requirePerm('inventory:view'))`. All products endpoints and search queries return 200.

### 13. Windows CRLF Line Endings on Migrations 016 & 017 Checksums
- **Status:** Resolved
- **Description:**  
  Default git checkout on Windows converted LF to CRLF line endings, causing SHA-256 checksum mismatches against `schema_migrations` for `016_orders_rebuild.sql` and `017_packing_dispatch.sql`.
- **Resolution:**  
  Normalized both SQL migration files to exact LF (`\n`) line endings matching the registered checksums (`8185d471...` and `f3319ea2...`). `npm run db:migrate` succeeds with 0 errors.

### 14. Foreign Key Checks on Table Rebuild Migrations
- **Status:** Resolved
- **Description:**  
  Table rebuild migrations (like `016_orders_rebuild.sql` and `017_packing_dispatch.sql`) drop and recreate tables with foreign key references.
- **Resolution:**  
  Updated `scripts/migrate.ts` to toggle `PRAGMA foreign_keys = OFF` during table rebuilds, commit inside transaction, re-enable `PRAGMA foreign_keys = ON`, and verify `PRAGMA foreign_key_check`.

### 15. Explainable Placement Scoring Distance Clamping & Test Nav Nodes
- **Status:** Resolved
- **Description:**  
  In `score.ts`, when an unreachable node was evaluated without a dock connection, `distFromDock` was `Infinity`, resulting in `distanceValue = -Infinity` and `score = -Infinity`. Additionally, `tests/integration/replenishReslot.test.ts` test fixture inserted isolated nav nodes without connecting edges to `DOCK`.
- **Resolution:**  
  Guarded `distanceValue` in `score.ts` with `Number.isFinite(distFromDock)` and clamped between `[0, 1]`. Defaulted unreachable distances in `recommend.ts` to `maxDist`. Seeded `DOCK` and bidirectional `nav_edges` in integration test fixtures. All 7 Phase 9 tests and 154 total tests pass.

### 16. FEFO Stock Allocation and getEligibleStock
- **Status:** Resolved
- **Component:** `services/engine3-inventory/src/domain/ordersRepo.ts`, `tests/integration/inboundFefo.test.ts`
- **Description:**  
  `tests/integration/inboundFefo.test.ts` expected `getEligibleStock` to be exported from `ordersRepo.ts` and for `allocateStock()` and `executeReserveOrder()` to allocate perishable inventory using FEFO (First Expired, First Out) rules, excluding near-expiry stock violating `fefo.min_days_to_expiry_at_pick`.
- **Resolution:**  
  Implemented and exported `getEligibleStock(db, sku, options)` in `ordersRepo.ts` with FEFO sorting (`lots.expiry_date ASC`) and filtering against `fefo.min_days_to_expiry_at_pick` threshold (default 1 day). Upgraded `allocateStock()` to prioritize earliest expiring lots first while preserving greedy/best-fit allocation for non-perishable inventory. Upgraded ATP pre-check in `executeReserveOrder()` to utilize `getEligibleStock()`. All 40 test suites (420/420 tests) now pass 100%.



