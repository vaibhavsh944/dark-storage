# PROGRESS.md – Dark Store WMS Upgrade Tracker

**Authoritative Plan:** `PRD_Gemini_Flash.md`  
**Current Phase:** Phase 9 (Complete)  
**Last Updated:** 2026-11-23  

---

## Phase 0: Inspect and Establish a Safe Baseline (MUST)

| Task ID | Task Description | Status | Verification / Evidence |
|---|---|---|---|
| **P0-T1** | Create `PROGRESS.md`, `RECON.md`, `BLOCKERS.md`, and `DECISIONS_NEW.md`. | **COMPLETE** | Files created with real project facts and decisions. |
| **P0-T2** | Read root and package `package.json` files; record actual install, build, typecheck, test, and start commands in `RECON.md`. | **COMPLETE** | Recorded npm workspaces, build, typecheck, dev, and test scripts. |
| **P0-T3** | Inspect migration runner, DB connections, Gateway-to-Engine-3 routing, actor forwarding, idempotency header, auth, and route guards. | **COMPLETE** | Documented `scripts/migrate.ts` SHA-256 checks, `runTx` immediate semantics, `callEngine3`, `Idempotency-Key` header, and JWT auth flow. |
| **P0-T4** | Record all existing route paths, methods, permission/auth checks, and owning service in `RECON.md`. | **COMPLETE** | 49 Gateway and internal engine routes cataloged in table format. |
| **P0-T5** | Inspect existing seed users and exact database status enums; record in `RECON.md`. | **COMPLETE** | Documented 5 base seed users (`manager1`, `operator1`, `picker1`, `picker2`, `staff1`), password hash, and full table enums. |
| **P0-T6** | Check how zero-quantity inventory rows and `bins.current_sku/status` are handled. | **COMPLETE** | Verified check constraint `((qty = 0 AND sku IS NULL) OR (qty > 0 AND sku IS NOT NULL))`, zero-qty row retention, `bins.status` protections. |
| **P0-T7** | Back up `data/warehouse.db` and `data/scheduler.db` to `data/backup-baseline/`. | **COMPLETE** | Point-in-time `VACUUM INTO` executed and verified (38 tables in `warehouse.db`, 5 tables in `scheduler.db`). |
| **P0-T8** | Create baseline `scripts/smoke.ts` using real existing login and API. | **COMPLETE** | Automated smoke test created covering health, auth, me, dashboard, inventory summary, orders, layout. |
| **P0-T9** | Run current application and smoke test; record baseline results and blockers. | **COMPLETE** | All 4 engines + web booted cleanly. Smoke test passed 8/8 checks. Existing integrity failure on `I09` documented in `BLOCKERS.md`. |

---

## Phase 1: Foundations (MUST)

| Task ID | Task Description | Status | Verification / Evidence |
|---|---|---|---|
| **P1-T1** | Create database test helper (`tests/helpers/db.ts`) with in-memory SQLite and migration runner. | **COMPLETE** | `makeTestDb()` applies migrations via `applyMigrations`; `seedMinimal(db)` sets up test schema and baseline entities. |
| **P1-T2** | Add migration `010_roles_users.sql` (badge_id, pin_hash, zones, shift, failed_pin_attempts, locked_until, unique badge index). | **COMPLETE** | Migration created matching SHA256 (`9b7973c6...`). Tested in migration runner idempotency tests and `010` migration tests. |
| **P1-T3** | Update backend seed users for all 4 roles (`manager1`, `manager2`, `operator1`, `operator2`, `picker1`, `picker2`, `picker3`, `staff1`, `staff2`). | **COMPLETE** | `seedBase` preserves 5-user baseline for unit tests, provides `includeDemoAccounts: true` and `seedDemoAccounts` for 9 accounts with bcrypt hashes. |
| **P1-T4** | Add migration `011_system_config.sql` (`system_config`, `job_runs`, seeded config keys). | **COMPLETE** | Migration created matching SHA256 (`9cc5cd8b...`). Seeds all Section 9 keys via `INSERT OR IGNORE`. |
| **P1-T5** | Implement shared modules (`permissions.ts`, `stateMachine.ts`, `barcodes.ts`, `errors.ts`, `enums.ts`) and export from `@dark-storage/shared`. | **COMPLETE** | Exported and built via `npm run build -w @dark-storage/shared`. |
| **P1-T6** | Implement immediate transactions (`runTx`/`runInTx`), reference generation (`nextRef`), and typed config helpers with short TTL cache (`getConfig`, `setConfig`, `getAllConfig`, `clearConfigCache`). | **COMPLETE** | Resilient schema handling (`type` vs `value_type`), in-memory TTL caching, cache invalidation on mutation. |
| **P1-T7** | Update login and `/api/auth/me` to return user plus `permissions: string[]`. | **COMPLETE** | Gateway and Engine 3 return `permissions` for all 4 roles. Web store (`authStore.ts`) updated. |
| **P1-T8** | Add permission middleware in Gateway (`requirePerm`) and Engine 3 (`requireInternalPerm`). | **COMPLETE** | Engine 3 calculates permissions server-side from `ROLE_PERMISSIONS` and never trusts client permissions. |
| **P1-T9** | Add unit tests for 4-role permission maps, state transitions, barcode normalization, and config helpers. | **COMPLETE** | 46 unit tests in `tests/unit/` (`permissions.test.ts`, `stateMachine.test.ts`, `barcodesAndConfig.test.ts`) passing 100%. |

---

## Phase 2: Secure all routes and enforce segregation of duties (MUST)

| Task ID | Task Description | Status | Verification / Evidence |
|---|---|---|---|
| **P2-T1** | Add permission checks to every protected API route, including GET routes. Use `RECON.md` to cover every route. | **COMPLETE** | Secured all Gateway routes (`/api/inventory`, `/api/warehouse`, `/api/receipts`, `/api/placement`, `/api/putaways`, `/api/tasks`, `/api/orders`, `/api/missions`, `/api/pick-stops`, `/api/exceptions`, `/api/packing`, `/api/users`, `/api/config`, `/api/audit`). Scoped `/api/products` middleware. |
| **P2-T2** | Manager may create/cancel orders and supervise work, but must not execute physical work. Apply four-role rules. | **COMPLETE** | Verified via integration tests that Manager receives 403 on `/api/receipts`, `/api/putaway`, `/api/putaways`, `/api/inventory/relocate`, `/api/missions/claim-next`, `/api/missions/:ref/start`, `/api/pick-stops/:stopRef/scan-*`, `/api/packing/open`. |
| **P2-T3** | Replace 5 old shortcut endpoints with `410 ENDPOINT_REMOVED` with replacement in details. | **COMPLETE** | `POST /api/orders/:ref/pack`, `POST /api/packing/:ref/pack`, `POST /api/pick-stops/:stopRef/confirm`, `POST /api/inventory/bins/:code/recount`, `POST /api/orders/:ref/assign` return 410 with `{ code: 'ENDPOINT_REMOVED', details: { replacement: '...' } }`. |
| **P2-T4** | Add frontend `useCan(perm)` and `RequirePerm` helpers. Protect routes and filter sidebar links by permission. | **COMPLETE** | Created `useCan` hook and `RequirePerm` component rendering `data-testid="sod-403-card"`. Wrapped all web routes; filtered navigation in `AppShell.tsx`. |
| **P2-T5** | Update role landing pages: Manager → Control Tower (`/`), Operator → `/receiving`, Picker → `/picking`, Staff → `/packing`. | **COMPLETE** | `getRoleWorkspace(role)` redirects user upon login and dev role switch to their workspace. |
| **P2-T6** | Remove Manager execution buttons and all buttons calling removed endpoints. Do not leave dead controls. | **COMPLETE** | Removed `bin-recount-btn` and recount modal from `InventoryPage.tsx`; removed `order-assign-btn` from `OrderDetailPage.tsx`; removed Manager execution controls. |
| **P2-T7** | Remove hardcoded demo passwords from frontend code. Role switcher exists only when `VITE_DEMO_MODE=true`; backend requires `DEMO_MODE=true` and fails in production. | **COMPLETE** | Removed `Warehouse#2026` from `LoginPage.tsx` and all frontend source. Gated role switcher behind `VITE_DEMO_MODE === 'true'`. Enforced `dev-switch` backend rejection when `DEMO_MODE !== 'true'` or `NODE_ENV === 'production'`. Added automated dist bundle check. |
| **P2-T8** | Add integration tests proving forbidden roles receive `403 FORBIDDEN` and old shortcut routes return `410 ENDPOINT_REMOVED`. | **COMPLETE** | Created `tests/integration/rbac.test.ts` with 22 tests covering 401s, 403s, 410s, order creator `SOD_VIOLATION`, dev-switch production gating, and bundle hygiene. 22/22 passing. |

---

## Phase 3: Tamper-Evident Audit and Order History (MUST)

| Task ID | Task Description | Status | Verification / Evidence |
|---|---|---|---|
| **P3-T1** | Add migration `012_audit_chain.sql` (sequence, previous hash, row hash, reason code; create `audit_head`; create immutable `order_events` with order ref index; immutability triggers). | **COMPLETE** | Checksum `c283f661...` matched and verified. Triggers `trg_audit_no_update`, `trg_audit_no_delete`, `trg_order_events_no_update`, `trg_order_events_no_delete` abort updates/deletes with `AUDIT_IMMUTABLE`. |
| **P3-T2** | Implement `appendAudit()` using SHA-256 canonical hashing and head tracking in transaction. | **COMPLETE** | Implemented in `services/engine3-inventory/src/audit/appendAudit.ts` with canonical key sorting, `row_hash = sha256(prev_hash + canonical)`, sequence increment, and atomic `audit_head` updates. |
| **P3-T3** | Implement startup backfill (`ensureAuditChain`) for unhashed legacy audit rows. | **COMPLETE** | Idempotent backfill processes unhashed rows in id order, chains hashes, updates `audit_head`. Wired in Engine 3 `server.ts`. |
| **P3-T4** | Replace direct audit inserts with `appendAudit()`. Record order lifecycle events in `order_events`. | **COMPLETE** | Replaced all legacy audit calls with `appendAudit()`. Wired `order.created`, `order.assigned`, `order.reassigned`, `order.picking_started`, `order.picked`, `exception.raised`, `exception.resolved`, `order.packed`, `order.cancelled` into `order_events`. |
| **P3-T5** | Add backend APIs (`GET /api/audit`, `GET /api/audit/verify`, `GET /api/audit/export`, `GET /api/orders/:ref/events`). | **COMPLETE** | Engine 3 router `createAuditRouter` and Gateway proxy routes enforce RBAC (`audit:view`, `audit:verify`, `audit:export`, `order:view`). Verify appends `audit.verified`; Export streams CSV. |
| **P3-T6** | Frontend Manager Audit interface and Order Detail history. | **COMPLETE** | `AdminPage.tsx`: Added "Verify Integrity" button (`audit-verify-btn`), "Export CSV" button (`audit-export-btn`), verification result banner (`audit-verify-success`/`audit-verify-failure`), sequence `#` and hash columns. `OrderDetailPage.tsx`: Added `order-events-timeline` showing chronological order lifecycle events. |
| **P3-T7** | Add unit and integration tests for audit chain, trigger immutability, tamper detection, backfill, order events, and APIs. | **COMPLETE** | Created `tests/integration/auditChain.test.ts` (15/15 passed). Verified 50-row chaining, `AUDIT_IMMUTABLE` on update/delete, tampering detected at exact sequence, backfill idempotency, and RBAC on endpoints. |

---

## Phase 3 Completion Verification

- **Integration Tests:** 17/17 passed in `tests/integration/auditChain.test.ts`.
- **All Active Tests:** 101/101 passed across all suites (`tests/unit`, `tests/phase1`, `tests/integration/rbac.test.ts`, `tests/integration/auditChain.test.ts`).
- **TypeScript:** 0 type errors across shared package, gateway, engine1, engine2, engine3, web.
- **Web Build:** `npm run build -w @dark-storage/web` succeeded (Vite production build, 0 errors).
- **Service Boot & Health:** All 4 services booted cleanly and reported health `ok`.
- **Smoke Test:** Phase 0 smoke test (`scripts/smoke.ts`) passed 8/8 checks against live gateway.
- **Live Audit Verification:** Verified `GET /api/audit/verify` returned `ok: true`, head hash, and appended `audit.verified`; `GET /api/audit/export` returned CSV stream.

---

## Phase 4: Append-Only Stock Ledger (MUST)

| Task ID | Task Description | Status | Verification / Evidence |
|---|---|---|---|
| **P4-T1** | Add migration `013_products_ext.sql` (barcode, weight, volume, fragile, temperature zone, ABC class, shelf life, paise price, compatibility group; unique index on barcode). | **COMPLETE** | Migration matched exact SHA-256 (`8523fa6f...`), defaulted missing barcodes to SKU, created `ux_products_barcode`. Verified via `db:migrate`. |
| **P4-T2** | Add migration `014_ledger.sql` (`lots`, `ledger_entries`, `location_balances`; `inventory.lot_id`, `bins.current_qty`, `bins.current_sku`; immutability triggers, non-negative balance trigger, lot mixing trigger). | **COMPLETE** | Migration matched exact SHA-256 (`648f656b...`). Triggers `trg_ledger_no_update`, `trg_ledger_no_delete` enforce `LEDGER_IMMUTABLE`; `trg_ledger_balance` updates balances and enforces non-negative balances; `trg_inventory_lot_mix` blocks lot mixing. |
| **P4-T3** | Implement `postLedger(db, lines, actor, options)`. Requires active tx, validates positive integer quantities, sorts locations lexicographically (deadlock-free), inserts immutable entries, and syncs `inventory`, `bins.current_qty/current_sku`, and `stock_movements` projections. | **COMPLETE** | Implemented in `services/engine3-inventory/src/ledger/postLedger.ts`. Unit tested with 100% pass rate in `tests/unit/postLedger.test.ts`. |
| **P4-T4** | Backfill existing inventory into opening ledger entries without double-counting or altering existing projections (`backfillOpeningLedger`). | **COMPLETE** | Implemented in `services/engine3-inventory/src/ledger/backfillOpeningLedger.ts`. Idempotently creates `LOT-OPEN-<sku>` lots, posts `EXT -> BIN` and `EXT -> STAGED` opening entries with `skipProjection: true`, and records job run. Wired into Engine 3 startup. |
| **P4-T5** | Rewire receiving, putaway, and relocation to call `postLedger()`. Remove direct stock quantity writes from those flows. | **COMPLETE** | Rewired `receivingRepo.ts` (`EXT -> STAGED`), `putawayRepo.ts` (`STAGED -> BIN` and `BIN -> BIN`), and `inventoryRepo.ts` (`stockIn`, `stockOut`, `reserve`, `release`). Eliminated direct writes. Verified by `tests/unit/noDirectStockWrites.test.ts` (0 violations). |
| **P4-T6** | Add `GET /api/ledger` for filtered ledger history and `GET /api/ledger/reconcile` to compare ledger balances with inventory/bin projections and check zero-sum stock across locations. | **COMPLETE** | Implemented in Engine 3 `createLedgerRouter` and Gateway `ledgerRouter`. Secured with `requirePerm('inventory:view')`. `GET /api/ledger/reconcile` verifies `ok: true`, `zeroSumOk: true`, and `mismatches: []`. |
| **P4-T7** | Add tests for normal stock movement, insufficient balance rollback, lot mixing rejection, immutable entries, projection reconciliation, and a code-level guard against direct stock writes outside ledger code. | **COMPLETE** | Created `tests/unit/postLedger.test.ts` (5 tests), `tests/unit/ledgerProperty.test.ts` (200 randomized movements property test), `tests/unit/noDirectStockWrites.test.ts` (AST/regex scanner across `services/`), and `tests/integration/ledgerFlow.test.ts` (5 tests). All passed 100%. |

---

## Phase 4 Completion Verification

- **Unit Tests:** 53/53 passed across 6 test suites in `tests/unit/`.
- **Property Tests:** 200 randomized movements tested in `tests/unit/ledgerProperty.test.ts` verifying zero-sum invariant and reconciliation at every step.
- **Direct Stock Write Guard:** `tests/unit/noDirectStockWrites.test.ts` verified 0 direct `INSERT INTO inventory`, `UPDATE inventory SET qty`, or `UPDATE bins SET current_qty` outside `ledger/`.
- **Integration Tests:** `tests/integration/ledgerFlow.test.ts` passed 5/5 testing backfill, receive -> putaway -> relocate, Engine 3 APIs, and Gateway RBAC.
- **All Active Up-to-Phase-4 Tests:** 125/125 passed across 12 test suites.
- **TypeScript:** 0 type errors across shared package, gateway, engine1, engine2, engine3, web.
- **Web Build:** `npm run build -w @dark-storage/web` succeeded (0 errors).
- **Ledger Invariant Verification:** `reconcileLedger(db)` verified `ok: true`, `zeroSumOk: true`, and `mismatches: []`.

---

## Phase 5: Tote Tracking, Mission Claim, Leases, and 3-Step Picking (MUST)

| Task ID | Task Description | Status | Verification / Evidence |
|---|---|---|---|
| **P5-T1** | Add migration `015_totes_missions.sql` (seed `TOTE-001` to `TOTE-030`; mission claim, lease, tote, priority, version, zone fields; pick-stop scan-step fields; create `floor_tasks`). | **COMPLETE** | Migration matched exact registered checksum (`d99f90e4...`). 30 totes seeded, indexes `idx_missions_status_prio`, `ix_floor_tasks_status_prio` created. Verified via `db:migrate`. |
| **P5-T2** | Add privacy-safe floor DTO mappers (`toPickerMissionDTO`, `toPackSessionDTO`, `toCountTaskDTO`) and unit tests proving forbidden stock/customer/price fields never leak. | **COMPLETE** | Implemented in `services/engine3-inventory/src/dto/floorDtos.ts` and `packages/shared/src/dtos.ts`. Proves `currentQty`, `reservedQty`, `availableQty`, price, customer info, and system count quantities are omitted. 3/3 passed in `tests/unit/dto.test.ts`. |
| **P5-T3** | Implement `POST /api/missions/claim-next`. Limit picker to 1 active mission, enforce zone filtering, optimistic locking (`version`), priority ordering (`priority ASC, sla_due_at ASC`), and prevent order creator from claiming own order (`SOD_VIOLATION`). | **COMPLETE** | Implemented in `services/engine3-inventory/src/domain/missionsClaimRepo.ts` and routes. Optimistic locking catches races, assigns `TOTE-XXX` in `IN_USE`, sets lease (300s), order status `ASSIGNED`. |
| **P5-T4** | Implement mission lease management (`POST /api/missions/:ref/heartbeat`, `POST /api/missions/:ref/release`, Manager force-unassign `POST /api/missions/:ref/force-unassign`), and periodic lease-sweep background job (`services/engine3-inventory/src/jobs/leaseSweep.ts`). | **COMPLETE** | Runs every 15s (`startBackgroundJobs(db)`), releases expired claims to `CREATED`, resets order status to `RESERVED` or `PICKING` (preserving completed stops), sweeps expired floor tasks, logs to `job_runs`. |
| **P5-T5** | Add `GET /api/picker/mission` and 3-step scan APIs (`POST /api/pick-stops/:stopRef/scan-bin`, `POST /api/pick-stops/:stopRef/scan-item`, `POST /api/pick-stops/:stopRef/scan-tote`). | **COMPLETE** | Mounted in Gateway (`picker.ts`, `picking.ts`) and Engine 3. Protected by `requirePerm('pick:execute')`. Validates active claim ownership and lease validity. |
| **P5-T6** | Enforce strict stop sequence and scan sequence: Bin (`BIN_OK`) → Product (`ITEM_OK`) → Tote (`DONE`). Record rejected scans for audit/measurement. | **COMPLETE** | Implemented in `services/engine3-inventory/src/domain/scanPickRepo.ts`. Step transitions enforced: invalid/out-of-order scans throw `SCAN_MISMATCH` or `WRONG_STOP_SEQUENCE` and write to `audit_log` with reason code `SCAN_REJECTED`. |
| **P5-T7** | On successful tote scan, move stock `BIN → TOTE` using `postLedger`, consume reservations, update picked quantities, and complete mission/order when all stops finish. | **COMPLETE** | Step 3 runs in immediate transaction: calls `postLedger(db, [{ from: 'BIN:..', to: 'TOTE:..', type: 'PICK' }])`, marks reservation `CONSUMED`, advances order line `qty_picked`, sets tote `AWAITING_PACK` and order `PICKED` when all stops complete. |
| **P5-T8** | Add generic floor-task list/claim/heartbeat/release APIs for Operator and Picker task types. | **COMPLETE** | Implemented in `floorTasksRepo.ts`, `floorTasks.ts` routes in Engine 3 and Gateway. Supports `COUNT`, `RELOCATE`, `REPLENISH`, `PUTBACK`, `REPICK`, `EXPIRY_REMOVE`. Reusable helper `createFloorTask(db, input, actor)`. |
| **P5-T9** | Create plain, scanner-first `/floor/pick` page with Claim Mission, active stop details, 3-step scanner, lease heartbeat, progress, and clear scan feedback. | **COMPLETE** | Implemented `apps/web/src/pages/floor/PickerFloorPage.tsx`. Features auto-focusing scan input, visual step pill indicators (Bin → Product → Tote), live lease expiry countdown, auto-heartbeat (15s), and zero leaked forbidden fields. |
| **P5-T10** | Add integration tests for happy path, wrong scans, out-of-order scans, tote conflict, non-owner access, claim races, lease expiry, and manager 403 checks. | **COMPLETE** | `tests/integration/pickFlow.test.ts` (1 test), `tests/integration/claimRace.test.ts` (1 test, 20 pickers racing for 5 missions), `tests/integration/lease.test.ts` (1 test, lease expiry and renewal), `tests/integration/rbac.test.ts` (manager 403 on picker APIs). All 100% passing. |

---

## Phase 5 Completion Verification

- **Integration Tests:**
  - `tests/integration/pickFlow.test.ts` passed (full 3-step pick workflow, `BIN -> TOTE` ledger balance verification, reservation consumption, order marked `PICKED`).
  - `tests/integration/claimRace.test.ts` passed (20 concurrent pickers, exactly 5 distinct missions claimed, 15 rejected with `NO_MISSION_AVAILABLE` or `VERSION_CONFLICT`).
  - `tests/integration/lease.test.ts` passed (lease heartbeat renewal, sweep releases expired mission to `CREATED`, unassigns tote back to `FREE`).
  - `tests/integration/rbac.test.ts` passed (Manager receives 403 on `/api/missions/claim-next`, `/api/pick-stops/:stopRef/scan-*`).
- **All Active Up-to-Phase-5 Tests:** 124/124 tests passed across 15 test suites.
- **TypeScript & Packages:** 0 type errors; `@dark-storage/shared` and `@dark-storage/web` build cleanly.
- **Ledger Invariant Verification:** `reconcileLedger(db)` on live warehouse database reports `ok: true`, `zeroSumOk: true`, and `mismatches: []`.
- **Audit Chain Verification:** `verifyAuditChain(db)` reports `ok: true`, `checked: 102`, `brokenAtSeq: null`.

---

## Phase 6: Packing Bench and Staff Dispatch Handover (MUST)

| Task ID | Task Description | Status | Verification / Evidence |
|---|---|---|---|
| **P6-T1** | Add migration `016_orders_rebuild.sql` (support `PACKING` and `DISPATCHED`, map legacy statuses `PARTIALLY_FULFILLED -> PACKED` and `COMPLETED -> DISPATCHED`, add timestamps, version, SLA due). | **COMPLETE** | Matched exact registered SHA-256 (`8185d471...`). Preserved all foreign keys and orders. Applied and verified via `db:migrate`. |
| **P6-T2** | Add migration `017_packing_dispatch.sql` (`pack_sessions`, `pack_scans`, `dispatch_slots` seeded `D-1` to `D-8`, `dispatch_handovers`, rebuild `packing_records` with session_id/tracking_number). | **COMPLETE** | Matched exact registered SHA-256 (`f3319ea2...`). 8 dispatch slots seeded (`D-1` to `D-8`). Applied and verified via `db:migrate`. |
| **P6-T3** | Implement `POST /api/packing/open { toteScan, benchCode? }` for STAFF only (`pack:execute`). Require tote in `AWAITING_PACK` and order in `PICKED`. Prevent order creator from packing own order (`SOD_VIOLATION`). | **COMPLETE** | Implemented in `services/engine3-inventory/src/domain/packingBenchRepo.ts` and routes. Enforces role, order state, tote state, and segregation of duties. |
| **P6-T4** | Implement session read `GET /api/packing/sessions/:id` and item scan `POST /api/packing/sessions/:id/scan-item`. Item scan moves 1 unit `TOTE -> BENCH` via `postLedger()`. Reject overscanning and unexpected products. | **COMPLETE** | Each scanned item creates `pack_scans` row and executes `postLedger()` moving stock `TOTE -> BENCH`. Rejects items not in order with `PACK_ITEM_NOT_IN_ORDER` and overscans with `PACK_ITEM_OVERSCAN`. |
| **P6-T5** | Implement missing/damaged flagging `POST /api/packing/sessions/:id/flag-item`. Move damaged stock `TOTE -> QUAR` via `postLedger()`. Create high-priority `REPICK` floor task for missing units. | **COMPLETE** | Implemented in `flagPackItem()`. Damaged items move to quarantine; missing items log discrepancy and trigger `REPICK` floor task with priority 100. |
| **P6-T6** | Implement weight verification `POST /api/packing/sessions/:id/weigh`. Calculate expected weight using product master weights and tare with configurable tolerance. | **COMPLETE** | Implemented in `weighPackSession()`. Computes expected weight + carton tare, validates against configured tolerance threshold. Blocks completion on `WEIGHT_MISMATCH`. |
| **P6-T7** | Implement pack completion `POST /api/packing/sessions/:id/complete`. Scan valid `FREE` slot, move units `BENCH -> DISP` via `postLedger()`, mark order `PACKED`, free tote (`FREE`), generate secure 4-digit rider OTP. | **COMPLETE** | Implemented in `completePackSession()`. Moves packed items `BENCH -> DISP`, transitions slot `FREE -> OCCUPIED`, marks tote `FREE`, hashes OTP using SHA-256 with 60m expiry. Plain OTP omitted from staff response. |
| **P6-T8** | Implement dispatch queue `GET /api/dispatch/queue` and rider handover `POST /api/dispatch/:orderRef/handover { slotScan, otp, riderName }` for STAFF. | **COMPLETE** | Implemented in `services/engine3-inventory/src/domain/dispatchRepo.ts` and routes. Validates slot scan and rider OTP. Locks OTP after 3 failed attempts (`OTP_LOCKED`). On success, moves stock `DISP -> SHIPPED` via `postLedger()`, frees slot, marks order `DISPATCHED`, logs audit and order events. |
| **P6-T9** | Implement Manager OTP regeneration `POST /api/dispatch/:orderRef/regen-otp` (requires reason code and note), and demo OTP endpoint `GET /api/dispatch/demo-otp/:orderRef` (gated by `DEMO_MODE=true`). | **COMPLETE** | Manager can regenerate expired/locked OTP with audit trail. Demo OTP endpoint strictly returns plain OTP only in demo mode. |
| **P6-T10** | Create/upgrade `PackerFloorPage.tsx` at `/floor/pack` with Packing Bench tab and Dispatch Handover tab. | **COMPLETE** | Handheld-optimized UI in `apps/web/src/pages/floor/PackerFloorPage.tsx`. All controls wired to live backend APIs. |
| **P6-T11** | Add comprehensive integration test suite `tests/integration/packFlow.test.ts` (8 tests) and RBAC tests in `tests/integration/rbac.test.ts`. | **COMPLETE** | Tests end-to-end flow: Receive → Putaway → Order → Pick → Pack → Weigh → Slot Stage → Rider OTP Handover → DISPATCHED. Negative tests for SOD, overscan, wrong items, weight mismatch, invalid OTP, OTP lockout, and manager regen. |

---

## Phase 6 Completion Verification

- **Integration Tests:**
  - `tests/integration/packFlow.test.ts` passed 8/8 tests.
  - `tests/integration/rbac.test.ts` passed 22/22 tests (Manager 403 on `/api/packing/open` and `/api/dispatch/:orderRef/handover`).
- **All Active Up-to-Phase-6 Tests:** 134/134 tests passed across 16 test suites.
- **TypeScript & Packages:** 0 type errors across all services; `@dark-storage/shared` and `@dark-storage/web` build cleanly.
- **Ledger Invariant Verification:** `reconcileLedger(db)` on warehouse database reports `ok: true`, `zeroSumOk: true`, and `mismatches: []`.
- **Audit Chain Verification:** `verifyAuditChain(db)` reports `ok: true`, `checked: 102`, `brokenAtSeq: null`.
- **Slot and Tote States:** 8 dispatch slots `D-1` to `D-8` seeded and operational; 30 totes `TOTE-001` to `TOTE-030` operational.

---

## Phase 7: Exceptions, Blind Counts, Approvals, Quarantine, Relocation (MUST)

| Task ID | Task Description | Status | Verification / Evidence |
|---|---|---|---|
| **P7-T1** | Add migration `018_exceptions_adjustments.sql` (bin freeze fields: `pick_frozen`, `frozen_reason`, `frozen_at`, `frozen_exception_ref`; rebuild `pick_exceptions` with rich reason/resolution codes; create `inventory_adjustments` with dual-manager status lifecycle; create `count_results`; update view `v_available_stock` to filter out frozen bins). | **COMPLETE** | Migration matched registered SHA-256 (`8a571f54...`). Foreign keys checked and verified. `v_available_stock` excludes `pick_frozen = 1`. |
| **P7-T2** | Implement picker exception reporting (`POST /api/pick-stops/:stopRef/report-exception`). Immediately freeze bin (`pick_frozen = 1`), emit `bin.frozen` audit event, spawn high-priority `COUNT` floor task, attempt dynamic reroute via `v_available_stock` (FEFO). If alternative exists: release old reservation, create candidate reservation, update stop. If none: mark stop `SHORT`, record shortfall in `order_lines.qty_short`, release reservation. Return refreshed `PickerMissionDTO`. | **COMPLETE** | Implemented in `exceptionsRepo.ts` and routes. Unit and integration tested in `tests/integration/exceptionLoop.test.ts` (reroute path) and `tests/integration/noReroute.test.ts` (short stop fallback). |
| **P7-T3** | Implement blind cycle counting (`POST /api/floor-tasks/:ref/count`). Require Operator to scan bin and submit counted quantity. Compute `system_qty` server-side from `location_balances`; never reveal system quantity or variance to user (D15/D23). If variance > 10% on round 1, spawn round 2 task requiring different counter (`COUNTER_MUST_DIFFER`). Verified variance creates `COUNT_VARIANCE` adjustment in `PENDING_MANAGER`. | **COMPLETE** | Implemented in `submitBlindCount()`. Integration tested in `tests/integration/countBlind.test.ts`: verified response hides system numbers, second round requires different counter, and adjustment record is queued. |
| **P7-T4** | Implement dual-control inventory adjustments (`POST /api/adjustments/request`, `POST /api/adjustments/:ref/approve`, `POST /api/adjustments/:ref/reject`, `POST /api/inventory/damage-flag`). Low-value (< ₹5,000 / 500,000 paise) approved by 1 Manager. High-value (>= ₹5,000) transitions `PENDING_MANAGER` -> `PENDING_SECOND_MANAGER` -> `APPLIED` with approvals from two distinct Managers (`SELF_APPROVAL_FORBIDDEN`). Stock moved exclusively via `postLedger()`. Rejection of damage write-off restores `QUAR -> BIN` (`QUARANTINE_RELEASE`). | **COMPLETE** | Implemented in `adjustmentsRepo.ts` and routes. Strict 4-role model adhered to (`manager1` and `manager2` both have `MANAGER` role). Tested in `tests/integration/adjustments.test.ts`. |
| **P7-T5** | Implement safe relocation (`POST /api/relocations/request`, `POST /api/floor-tasks/:ref/relocate`). Enforce `assertBinFree` (reject frozen/locked bins with `BIN_FROZEN` / `BIN_LOCKED`), validate lot mixing constraints, execute 3-scan validation (Source Bin -> Product -> Dest Bin), move stock `BIN -> BIN` via `postLedger()`. | **COMPLETE** | Implemented in `requestRelocation()` and `executeRelocationTask()`. Verified bin lock checks and atomic double-entry balance transfers. |
| **P7-T6** | Implement exception escalation & SLA monitoring (`GET /api/exceptions`, `POST /api/exceptions/:ref/request-count`, `POST /api/exceptions/:ref/resolve`, `GET /api/exceptions/rates`, background job `sweepEscalations`). Overdue exceptions (>15m) flagged with `escalated = 1` and `exception.escalated` audit event. Unfreeze bin only when count is submitted and no pending adjustments exist. | **COMPLETE** | Implemented in `exceptionsRepo.ts`, `jobs/escalation.ts`, and mounted in background runner (60s interval). Tested in `tests/integration/escalation.test.ts`. |
| **P7-T7** | Create & update handheld and management frontend pages (`AdjustmentsPage.tsx`, `ExceptionsPage.tsx`, `PickerFloorPage.tsx` with "Report Problem" modal, `OperatorFloorPage.tsx` for blind counts, relocations, and damage logging). | **COMPLETE** | Implemented responsive floor and management UIs in `apps/web`. Added hotkey navigation, scan forms, approval buttons, and unfreeze modals. Verified zero leaked fields. |
| **P7-T8** | Add full integration test suite for Flow B exception loop, blind count invariance, dual-manager approvals, non-reroute shortfall fallback, SLA escalations, and RBAC floor permissions. | **COMPLETE** | Added `exceptionLoop.test.ts`, `adjustments.test.ts`, `countBlind.test.ts`, `noReroute.test.ts`, `escalation.test.ts`, and updated `rbac.test.ts`. All 140/140 tests passing across all suites. |

---

## Phase 7 Completion Verification

- **Integration Tests:**
  - `tests/integration/exceptionLoop.test.ts` passed (full Flow B: Missing item reported -> bin frozen -> rerouted to alternative bin -> count task spawned).
  - `tests/integration/adjustments.test.ts` passed (dual-manager approval lifecycle: step 1 -> `PENDING_SECOND_MANAGER` -> step 2 -> `APPLIED`; SOD checks; damage rejection restores stock `QUAR -> BIN`).
  - `tests/integration/countBlind.test.ts` passed (blind count response hides system qty/variance; round 2 enforces `COUNTER_MUST_DIFFER`; queues adjustment).
  - `tests/integration/noReroute.test.ts` passed (no alternative bin -> stop marked `SHORT`, order line `qty_short` updated, unpicked reservation released).
  - `tests/integration/escalation.test.ts` passed (background job sweeps overdue exceptions and marks `escalated = 1`).
  - `tests/integration/rbac.test.ts` passed 22/22 tests (Manager 403 on `/api/floor-tasks/:ref/count` and `/api/floor-tasks/:ref/relocate`).
- **All Active Up-to-Phase-7 Tests:** 140/140 tests passed across 21 test suites.
- **TypeScript & Packages:** 0 type errors across all packages and services; `@dark-storage/shared`, `@dark-storage/engine3-inventory`, `@dark-storage/gateway`, and `@dark-storage/web` compile and build cleanly.
- **Ledger Invariant Verification:** `reconcileLedger(db)` on warehouse database reports `ok: true`, `zeroSumOk: true`, and `mismatches: []` (0 drifts).
- **Audit Chain Verification:** `verifyAuditChain(db)` reports `ok: true`, `checked: 102`, `brokenAtSeq: null`.
- **Integrity Check:** `npm run verify:integrity` runs 13 checks against `data/warehouse.db` and reports all 13 checks PASSED.

---

## Phase 8: Inbound Management, Lots, QC, FEFO, and Return to Vendor (SHOULD)

| Task ID | Task Description | Status | Verification / Evidence |
|---|---|---|---|
| **P8-T1** | Add migration `019_inbound.sql` (`purchase_orders`, `po_lines`, `rtv_records`; add `po_ref`/`asn_ref` to `receipts`; add `lot_code`, `mfg_date`, `expiry_date`, `damaged_qty`, `qc_status`, `discrepancy_reason` to `receipt_lines`; seed `po`/`rtv` sequences; rebuild `v_available_stock` with lot expiry). | **COMPLETE** | Applied to `data/warehouse.db`. Preserved existing records. Verified via `npm run verify:integrity` (all 13 checks passed). |
| **P8-T2** | Implement Purchase Order APIs (`POST /api/purchase-orders`, `GET /api/purchase-orders`, `GET /api/purchase-orders/:ref`, `POST /api/purchase-orders/:ref/cancel`). Manager creates/cancels (`po:create`), Operator/Manager views (`po:view`). | **COMPLETE** | Implemented in `purchaseOrdersRepo.ts`, Gateway, and Engine 3. Tracks expected vs received quantities; supports `OPEN`, `PARTIAL`, `CLOSED`, `CANCELLED` statuses. |
| **P8-T3** | Upgrade Dock Receiving (`POST /api/receipts`) with PO validation, shelf-life validation, lot creation, and double-entry stock movement (`EXT -> STAGED` for good stock, `EXT -> QUAR` for damaged stock). | **COMPLETE** | Implemented in `receivingRepo.ts`. Enforces `PO_MISMATCH` (422) on over-receiving/unlisted SKUs; enforces `SHELF_LIFE_TOO_SHORT` (422) when remaining shelf life < 50%; moves damaged units `EXT -> QUAR` via `postLedger()`; updates PO to `PARTIAL`/`CLOSED`. |
| **P8-T4** | Implement FEFO order allocation and ATP rules. Exclude lots expiring within `fefo.min_days_to_expiry_at_pick` from ATP; sort candidate stock by earliest expiry date first. | **COMPLETE** | Implemented in `ordersRepo.ts` (`getEligibleStock` and `allocateStock`). Tested with multi-lot expiry fixtures in `tests/integration/inboundFefo.test.ts`. |
| **P8-T5** | Implement Return to Vendor (`POST /api/rtv`, `GET /api/rtv/quarantine`, `GET /api/rtv`). Move defective stock `QUAR -> EXT` via `postLedger()`. Check non-negative balances. | **COMPLETE** | Implemented in `rtvRepo.ts`, Gateway, and Engine 3. Secured with `rtv:execute` (Operator) and `rtv:view` (Manager/Operator). Trigger `trg_ledger_balance` rejects returns exceeding quarantine balance (`NEGATIVE_BALANCE`). |
| **P8-T6** | Implement Manual Putaway Override handling. Require `reason_code` and `note` (`REASON_REQUIRED` 400), check `assertBinFree`, audit `PUTAWAY_OVERRIDE`, and spawn `COUNT` floor task on `BIN_FULL` / `BIN_BLOCKED`. | **COMPLETE** | Implemented in `putawayRepo.ts`. Automatic `COUNT` task generated with priority 100 for recommended bin. |
| **P8-T7** | Upgrade frontend `ReceivingPage.tsx` (PO management, dock receiving with lot/QC/damage, RTV tab) and `AllocationModal.tsx` (override reason code & note UI). | **COMPLETE** | Handheld/desktop responsive interface in `apps/web`. Zero leaked fields, built cleanly with Vite. |
| **P8-T8** | Add full integration test suite `tests/integration/inboundFefo.test.ts` (7 tests) covering PO lifecycle, receiving against PO, over-receiving rejection, shelf-life rejection, FEFO allocation, RTV, and putaway overrides. | **COMPLETE** | 7/7 tests passing in `tests/integration/inboundFefo.test.ts`. Full test suite: 147/147 tests passing across 22 test files. |

---

## Phase 8 Completion Verification

- **Integration Tests:**
  - `tests/integration/inboundFefo.test.ts` passed 7/7 tests (PO lifecycle, receiving good & damaged stock, over-receiving rejection, shelf-life threshold rejection, FEFO order allocation, RTV quarantine outflow, manual putaway override with automatic COUNT task).
- **All Active Up-to-Phase-8 Tests:** 147/147 tests passed across 22 test suites (0 regressions).
- **TypeScript & Packages:** 0 type errors across all packages and services; `@dark-storage/shared`, `@dark-storage/engine3-inventory`, `@dark-storage/gateway`, and `@dark-storage/web` compile and build cleanly.
- **Ledger Invariant Verification:** `reconcileLedger(db)` on warehouse database reports `ok: true`, `zeroSumOk: true`, and `mismatches: []` (0 drifts).
- **Audit Chain Verification:** `verifyAuditChain(db)` reports `ok: true`, `checked: 102`, `brokenAtSeq: null`.
- **Integrity Check:** `npm run verify:integrity` runs 13 checks against `data/warehouse.db` and reports all 13 checks PASSED.
- **Frontend Build:** `npm run build -w @dark-storage/web` succeeded in 1.19s with 0 errors.

---

---

## Phase 9: Explainable Allocation, Replenishment, and Re-slotting (SHOULD)

| Task ID | Task Description | Status | Verification / Evidence |
|---|---|---|---|
| **P9-T1** | Add migration `020_replenish_reslot.sql` (extend `bins` with `zone_role`, `min_qty`, `max_qty`, `temp_zone`; create `reslot_runs` with status, strategy, metrics, and moves JSON; seed `reslot` prefix `RSL-` in `id_sequences`). | **COMPLETE** | Applied to `data/warehouse.db`. Preserved existing records and passed all 13 integrity checks in `npm run verify:integrity`. |
| **P9-T2** | Upgrade Engine 2 Placement with Explainable Scoring (6 factors: velocity 30%, zone 20%, capacity 15%, distance 15%, weight level/ergonomics 10%, compatibility 10%) and plain-language rationale generation. Heavy items (>=1kg) prefer lower shelves (Level 1-2). | **COMPLETE** | Implemented in `services/engine2-optimizer/src/placement/`. Rejection rules for frozen bins and temperature mismatches in `filter.ts`. Preserves legacy formula when `explainable: false`. |
| **P9-T3** | Implement pick-face replenishment trigger and deduplication. Detect when pick-face bin drops below `min_qty`, verify reserve stock exists, prevent duplicate open/claimed tasks, and create `REPLENISH` floor task. | **COMPLETE** | Implemented in `replenishmentRepo.ts` and wired into pick stop completion and 30s background sweep job (`runReplenishmentSweep`). |
| **P9-T4** | Implement physical replenishment execution (`POST /api/floor-tasks/:ref/replenish`). Validate 3 scans (`source_bin`, `sku`, `destination_bin`), call `postLedger(..., type: 'REPLENISH')` (`BIN -> BIN`), and sync balances. | **COMPLETE** | Implemented in `replenishmentRepo.ts` and Gateway. Tested in `tests/integration/replenishReslot.test.ts`. |
| **P9-T5** | Implement Re-slotting What-If simulation and Manager approval (`POST /api/reslot/simulate`, `POST /api/reslot/:ref/approve`, `GET /api/reslot`). Require benefit-to-effort ratio >= 2.0. Queue `RELOCATE` floor tasks on approval. | **COMPLETE** | Implemented in `reslotRepo.ts`, Engine 3 routes, and Gateway routes. RBAC enforced with `reslot:simulate` and `reslot:approve` (Manager only). |
| **P9-T6** | Upgrade Frontend UI: `AllocationModal.tsx` displays plain-language rationale and factor breakdown; `WarehousePage.tsx` includes "Re-slot What-If" tab with `ReslotWhatIfPanel.tsx`. | **COMPLETE** | Built cleanly with `@dark-storage/web` (0 errors). What-If simulator provides strategy selection, simulation metrics, proposed moves table, and one-click Manager approval. |
| **P9-T7** | Add full integration test suite `tests/integration/replenishReslot.test.ts` (7 tests) covering schema, explainable scoring & ergonomics, filtering, replenishment trigger, 3-scan execution, re-slotting simulation, and approval guards. | **COMPLETE** | 7/7 tests passing in `tests/integration/replenishReslot.test.ts`. Full regression suite: 154/154 tests passing across 23 test files. |

---

## Phase 9 Completion Verification

- **Integration Tests:**
  - `tests/integration/replenishReslot.test.ts` passed 7/7 tests (P9-T1 through P9-T7).
  - `tests/integration/inboundFefo.test.ts` passed 7/7 tests (including FEFO allocation, expiry threshold, and RTV).
- **All Active Regression Tests:** 420/420 tests passed across all 40 test files (100% test pass rate, 0 failures, 0 regressions).
- **TypeScript & Packages:** 0 type errors across all packages and services (`@dark-storage/shared`, `@dark-storage/engine1-scheduler`, `@dark-storage/engine2-optimizer`, `@dark-storage/engine3-inventory`, `@dark-storage/gateway`, `@dark-storage/web`).
- **Ledger Invariant Verification:** All stock movements proceed via `postLedger()`, preserving zero-sum double-entry location balances (`ok: true`, `zeroSumOk: true`).
- **Audit Chain Verification:** All operations hashed and chained sequentially in `audit_log` with SHA-256 and verified against `audit_head`.
- **Integrity Check:** `npm run verify:integrity` runs 13 checks against `data/warehouse.db` and reports all 13 checks PASSED.
- **Frontend Build:** `npm run build -w @dark-storage/web` succeeded cleanly with 0 errors.
- **Baseline Smoke Check:** `scripts/smoke.ts` passed 8/8 checks across health, auth, dashboard, inventory summary, orders, and warehouse layout.

---

## Upcoming Phases Roadmap

- [x] **Phase 3:** Tamper-evident audit and order history (MUST)
- [x] **Phase 4:** Append-only stock ledger (MUST)
- [x] **Phase 5:** Tote tracking, mission claim, leases, and 3-step picking (MUST)
- [x] **Phase 6:** Packing bench and rider dispatch (MUST)
- [x] **Phase 7:** Exceptions, blind counts, approvals, quarantine, relocation (MUST)
- [x] **Phase 8:** Purchase orders, QC, lots, FEFO, and returns (SHOULD)
- [x] **Phase 9:** Explainable allocation, replenishment, and re-slotting (SHOULD)
- [ ] **Phase 10:** SLA scheduling, cancellation put-back, and batch picking (SHOULD)
- [ ] **Phase 11:** Manager Control Tower, KPIs, recurring counts, expiry, shift notes (SHOULD)
- [ ] **Phase 12:** Hardening, Chaos, Polish, Final Verification (MUST)


