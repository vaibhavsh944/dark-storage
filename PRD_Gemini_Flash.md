# Dark Store WMS – Implementation PRD for Gemini Flash

**Purpose:** Upgrade the existing Dark Store Warehouse Management System (WMS) safely. This is an incremental upgrade, not a rewrite.

**Project folder:** `D:\mini project final`  
**Workspace:** pnpm monorepo with `services/gateway`, `services/engine1-scheduler`, `services/engine2-optimizer`, `services/engine3-inventory`, `apps/web`, and `packages/shared`.

> This document is the simplified, authoritative implementation plan. Use the **4-role model only**: `MANAGER`, `OPERATOR`, `PICKER`, `STAFF`. Ignore any older draft or instruction that adds `ADMIN`, `DISPATCH`, or `AUDITOR` roles.

---

# 1. Instructions for the coding agent

You are working inside an existing repository. First understand the code. Then change only what is needed for the current phase.

## 1.1 Work in small steps

1. Inspect the repository before editing anything.
2. Read `PROGRESS.md` and `RECON.md` at the start of every session.
3. Find the first incomplete task in `PROGRESS.md`.
4. Give each numbered item in Phase N its stable ID `PN-T1`, `PN-T2`, etc., in the order shown.
5. Read only that task's phase in this file and the reference sections it names. Do not load this entire PRD into context.
6. Complete one task at a time. Run its tests and typecheck before marking it complete.
7. Update `PROGRESS.md` after each completed task. Record problems in `BLOCKERS.md` instead of repeatedly attempting random fixes.
8. Stop after the current phase is complete. Do not automatically start the next phase.

For a new session, use IDE search or PowerShell to locate headings, then read only the required section. Do not repeatedly open large source files; search for the relevant function and inspect only the necessary lines.

## 1.2 Safety rules – do not break the existing project

- Do not create a new application or replace the existing architecture.
- Do not rewrite working pages, services, APIs, or database structures without a clear phase requirement.
- Preserve the current visual theme, navigation, existing warehouse layout, and existing Manager 2D/3D warehouse views. Keep the 3D view lazy-loaded and Manager-only.
- Do not rename existing files or refactor unrelated code.
- Do not add packages unless a phase explicitly requires one. Reuse the current stack.
- Before database changes, back up `data/warehouse.db` and `data/scheduler.db`.
- Never edit an already-applied migration. Add a new numbered migration after the existing migrations.
- Follow the actual migration runner and SQLite transaction behaviour discovered in Phase 0. Do not assume the runner works a particular way.
- Do not delete existing user data. Preserve existing records when adding columns or rebuilding a table.
- Do not change environment files or secrets unnecessarily. Never put passwords, tokens, or secret keys in frontend source code.
- Do not report a feature as complete unless it works from the UI through the API and database.
- Do not create fake buttons or UI-only simulations for real operational features. Demo-only simulators must be clearly marked and environment-gated.
- If the current schema or code differs from this PRD, inspect it and adapt safely. Record the difference and your decision in `RECON.md` or `DECISIONS_NEW.md`. Do not blindly force a migration that could damage data.

## 1.3 Required quality checks

After each task, run the relevant tests. At the end of each phase:

- all four backend services must start;
- the web app must build;
- login must work;
- the existing core workflow must still work;
- the smoke test must pass;
- `pnpm -r exec tsc --noEmit` must pass, if supported by the repository.

Use the exact commands discovered in `RECON.md`. Do not invent commands if the workspace scripts differ.

For a failed test, fix the root cause. Do not silence tests, remove assertions, use `any` to bypass errors, or change expected behaviour just to get a green result.

---

# 2. Product goal and real warehouse workflow

The system must represent a real dark-store workflow, not just a set of dashboard pages.

## 2.1 Main operational workflow

1. **Inbound receiving – OPERATOR:** receive goods at the dock, record quantity and lot information, and place accepted goods in a staging location.
2. **Putaway – OPERATOR:** select or accept a recommended shelf/bin and move stock from staging into the warehouse bin.
3. **Order creation – MANAGER:** create customer orders. The system reserves stock and creates a picking mission.
4. **Mission claim – PICKER:** claim the next available mission. A picker can hold only one active mission at a time.
5. **Picking – PICKER:** for every pick stop, scan in this order: **Bin → Product → Tote**. The server validates every scan. Picked stock moves from the bin into the tote.
6. **Packing – STAFF:** scan the tote, scan each product, flag missing/damaged units when required, verify package weight, then scan a free dispatch slot.
7. **Dispatch – STAFF:** hand the parcel to the rider only after validating the dispatch slot and the rider's 4-digit OTP. Stock becomes shipped only after successful handover.
8. **Exception recovery:** a picker can report missing/damaged/blocked stock. The system freezes the bin for picking, reroutes the mission when possible, creates an operator count task, and lets the Manager review and resolve the exception.

Every important action must update the backend and database, create an audit record, and publish an outbox/order event where applicable.

## 2.2 Four roles – strict separation of duties

| Role | Main responsibilities | Must NOT do |
|---|---|---|
| **MANAGER** | Control Tower, create/cancel orders, view inventory and warehouse, manage missions, review/resolve exceptions, request counts/relocations, approve adjustments, manage config, view/verify/export audit, view dispatch queue, regenerate OTP | Receive, put away, relocate physically, count stock, pick, pack, dispatch handover, or request stock adjustments |
| **OPERATOR** | Receive stock, putaway, replenish, physically relocate, blind cycle count, flag damaged stock, request adjustments, handle inbound tasks | Create/view customer orders, pick, pack, or approve adjustments |
| **PICKER** | Claim missions, scan bins/products/totes, pick items, execute put-back/repick tasks, raise exceptions | View total bin stock, reserved/available quantities, customer details, prices, or other orders |
| **STAFF** | Packing bench, tote activation, item scans, weight check, flag missing/damaged items, repick trigger, dispatch slot and rider OTP handover | Receive, putaway, relocate, count, pick, or approve adjustments |

Enforce permissions on the **server** and in the **web UI**. Hiding a button is not security. Do not write route guards like `role === 'MANAGER'`; use permission checks.

---

# 3. Technical rules shared by all phases

## 3.1 Existing architecture

Use Phase 0 to verify the actual implementation. The expected architecture is:

- `apps/web`: React, Vite, React Router, TanStack Query, Zustand.
- `services/gateway`: login/JWT, API gateway, permission checks, WebSocket hub.
- `services/engine1-scheduler`: task scheduling and locks.
- `services/engine2-optimizer`: placement recommendations and picker routing.
- `services/engine3-inventory`: warehouse database, inventory, orders, receipts, ledger, audit, and floor workflows.
- `packages/shared`: shared types, permissions, enums, state machines, DTOs, and barcode helpers.
- SQLite databases: `data/warehouse.db` and `data/scheduler.db`.

Do not assume every route is in the Gateway. Phase 0 must identify whether the Gateway proxies to Engine 3 or accesses the database directly. New domain logic must follow the existing single database path and use the correct SQLite connection.

## 3.2 Database and transaction rules

- Existing migrations `001..009` and scheduler migration `s001` are authoritative.
- Add new warehouse migrations starting at `010`. Do not edit old migrations.
- Use the existing migration runner and preserve all data, indexes, foreign keys, triggers, and views.
- For table rebuilds, disable foreign keys outside the transaction, copy all existing data, rebuild indexes/triggers/views, run `PRAGMA foreign_key_check`, commit, then re-enable foreign keys. Follow the actual migration runner's transaction design.
- All new write operations must use one transaction with `BEGIN IMMEDIATE` / `db.transaction(fn).immediate()`.
- Set `busy_timeout = 5000` where supported.
- For operations touching multiple bins or locations, process their keys in sorted order.
- Use optimistic locking (`version`) on missions, floor tasks, orders, and adjustments. A stale update must return `409 VERSION_CONFLICT`.
- Use ISO UTC timestamps.

## 3.3 API rules

Every mutating request must follow this order:

`authentication → permission check → idempotency check → handler → one database transaction`

Within the transaction, save all related changes together:

- domain table changes;
- ledger entries if stock moves;
- audit record;
- outbox event;
- order event if an order is affected.

Every mutating client request must send the idempotency header already used by this repository. Discover its exact name in Phase 0; do not guess it.

Use this error response shape:

```json
{
  "error": "Human-readable message",
  "code": "UPPER_SNAKE_CODE",
  "details": {}
}
```

Use the error codes in Section 8. Keep existing compatible error responses working while migrating routes.

## 3.4 Stock is controlled by the ledger

From Phase 4 onward, the append-only stock ledger is the source of truth. Only `postLedger()` may update `inventory` and `bins.current_qty` projections. No other service or route may directly insert/update/delete stock quantities.

Stock location names:

- `EXT` – outside supplier/customer;
- `STAGED:<receiptRef>` – receiving dock staging;
- `BIN:<binCode>` – warehouse bin;
- `TOTE:<toteCode>` – picking tote;
- `BENCH:<benchCode>` – packing bench;
- `DISP:<slotCode>` – dispatch slot;
- `SHIPPED` – handed to rider;
- `QUAR` – quarantined stock;
- `LOST` – approved write-off.

Normal movements:

| Action | From | To |
|---|---|---|
| Receive good stock | EXT | STAGED |
| Receive damaged stock | EXT | QUAR |
| Putaway | STAGED | BIN |
| Pick | BIN | TOTE |
| Pack scan | TOTE | BENCH |
| Stage completed pack | BENCH | DISP |
| Rider handover | DISP | SHIPPED |
| Put-back | TOTE | BIN |
| Relocation/replenishment | BIN | BIN |
| Damage flag | BIN or TOTE | QUAR |
| Approved write-off | QUAR or BIN | LOST |
| Return to vendor | QUAR | EXT |

Only `EXT` may have a negative balance. A bin may contain only one SKU and one lot. A failed ledger operation must roll back fully.

## 3.5 Barcode rules

The client sends the raw scanned string. The server normalizes it with `trim().toUpperCase()` and validates it.

Accepted forms include:

- Bin: `A-01-01` or `BIN:A-01-01`.
- Product: product barcode or SKU, optionally `SKU:<sku>`.
- Tote: `TOTE-001` or `TOTE:TOTE-001`.
- Bench: `BENCH-1` or `BENCH:BENCH-1`.
- Dispatch slot: `D-1` or `DISP:D-1`.
- Receipt/ASN: existing `RCV-...` or `ASN:...` reference.

Create shared helpers: `normalizeScan`, `matchesBin`, `matchesSku`, `matchesTote`, and `matchesSlot`. Never decide a scan is valid in React.

## 3.6 Floor data privacy

Use one server-side DTO mapper for floor responses. Picker responses must not include total bin quantity, reserved quantity, available quantity, customer details, address, phone, price, or other orders. Count task responses must not include `system_qty` or variance. Do not rely on hiding fields in the frontend.

## 3.7 UI rules

- Preserve the existing design system and Manager pages.
- Floor pages must be fast, simple, high-contrast, keyboard/scanner friendly, and usable on a low-end PC.
- Do not put the 3D warehouse view on Picker, Operator, or Staff screens.
- Every visible action must call a real API and show success/failure feedback.
- Show clear loading, empty, validation, and error states. Do not leave buttons inactive or screens blank.

---

# 4. Four-role permission map

Create one shared permission map in `packages/shared/src/permissions.ts`. Use this map in the Gateway, Engine 3, and frontend.

```ts
export const ROLES = ['MANAGER', 'OPERATOR', 'PICKER', 'STAFF'] as const;
export type Role = typeof ROLES[number];

export const ROLE_PERMISSIONS: Record<Role, readonly string[]> = {
  MANAGER: [
    'control:view', 'kpi:view', 'order:view', 'inventory:view', 'po:view',
    'dispatch:view', 'trace:view', 'rtv:view', 'floor:view_all', 'shift:note',
    'order:create', 'order:cancel', 'mission:reassign',
    'exception:view', 'exception:resolve', 'exception:escalated',
    'count:request', 'relocate:request', 'adjust:approve', 'adjust:approve_high',
    'po:create', 'reslot:simulate', 'reslot:approve', 'dispatch:regen_otp',
    'audit:view', 'audit:verify', 'audit:export',
    'config:view', 'config:weights', 'config:thresholds',
    'user:manage', 'device:manage', 'lock:release', 'tote:manage', 'sim:run'
  ],
  OPERATOR: [
    'inbound:receive', 'putaway:execute', 'relocate:execute', 'count:execute',
    'adjust:request', 'damage:flag', 'exception:raise', 'floortask:claim',
    'inventory:view', 'po:view', 'rtv:view', 'rtv:execute'
  ],
  PICKER: [
    'mission:claim', 'pick:execute', 'putback:execute',
    'exception:raise', 'floortask:claim_pick'
  ],
  STAFF: [
    'pack:execute', 'repick:request', 'exception:raise',
    'dispatch:view', 'dispatch:handover', 'rto:process'
  ]
};

export function can(user, perm) {
  if (!user) return false;
  const permissions = user.permissions ?? (user.role ? ROLE_PERMISSIONS[user.role] : []);
  return permissions.includes(perm);
}
```

Important restrictions:

- MANAGER must never receive physical execution permission for receiving, putaway, relocation, counting, picking, packing, or dispatch handover.
- OPERATOR cannot access customer orders or approve adjustments.
- PICKER sees only their assigned mission and privacy-safe DTOs.
- STAFF can pack and hand over parcels, but cannot pick or change warehouse stock directly.
- The order creator cannot pick or pack their own order. Enforce this in the server with `SOD_VIOLATION`.

---

# 5. Shared state machines

Create `packages/shared/src/stateMachine.ts`. All status changes must use `transition()` rather than scattered string assignments. Add tests for valid and invalid transitions.

| Entity | Allowed workflow |
|---|---|
| Order | `DRAFT/RESERVED → ASSIGNED → PICKING → PICKED → PACKING → PACKED → DISPATCHED`; cancellation allowed before dispatch with the required checks |
| Mission | `CREATED → ASSIGNED → IN_PROGRESS → COMPLETED`; release/lease expiry returns it to `CREATED`; Manager force-unassign also returns it to `CREATED` |
| Pick stop | `PENDING → BIN_OK → ITEM_OK → DONE`; exceptions may make it `SHORT` or `CANCELLED` |
| Exception | `OPEN → COUNT_REQUESTED → COUNT_SUBMITTED → RESOLVED` |
| Adjustment | `PENDING_MANAGER → APPLIED` for low value; high value is `PENDING_MANAGER → PENDING_SECOND_MANAGER → APPLIED`; rejection is allowed |
| Floor task | `OPEN → CLAIMED → IN_PROGRESS → DONE`; release/lease expiry returns it to `OPEN` |

Keep legacy status values where existing data or queries require them. Map old values carefully during migrations and document the mapping.

---

# 6. Implementation phases

Complete phases in order. Each phase is a separate Antigravity task/session. Do not implement all phases in one prompt.

## PHASE 0 – Inspect and establish a safe baseline (MUST)

**Do not change application source code in this phase.**

Tasks:

1. Create `PROGRESS.md`, `RECON.md`, `BLOCKERS.md`, and `DECISIONS_NEW.md`.
2. Read the root and package `package.json` files. Record actual install, build, typecheck, test, start-all, and per-service start commands in `RECON.md`.
3. Inspect the real migration runner, both database connections, Gateway-to-Engine-3 routing, actor/user forwarding, idempotency middleware/header, existing auth, and current route guards.
4. Record all existing route paths, methods, permission/auth checks, and owning service in `RECON.md`.
5. Inspect the existing seed users and exact database status enums. Record them in `RECON.md`.
6. Check how zero-quantity inventory rows and `bins.current_sku/status` are handled.
7. Back up `data/warehouse.db` and `data/scheduler.db` to `data/backup-baseline/`.
8. Create/update `scripts/smoke.ts` using the real existing login and API. It should check health, dashboard, orders, and inventory summary. Use actual paths discovered in the repository.
9. Run the current application and smoke test. Record any existing failures without attempting unrelated repairs.

**Done when:** RECON contains the real architecture, commands, routes, migration behaviour, auth/idempotency details, and seed accounts; both databases are backed up; baseline results are recorded; smoke test passes or the exact existing blocker is documented.

## PHASE 1 – Foundations (MUST)

Read only: Sections 4, 5, 8, and the configuration list below.

Tasks:

1. Add Vitest only if no test runner already exists. Create `tests/helpers/db.ts` to create an in-memory SQLite database and apply migrations in the same way as the real migration runner.
2. Add migration `010_roles_users.sql`: add `badge_id`, `pin_hash`, `zones`, `shift`, `failed_pin_attempts`, and `locked_until` to users. Do not rebuild the users table because the existing schema already supports the four required roles. Add a unique badge index.
3. Update the server-side seed logic with demo accounts for the four roles: `manager1`, `manager2`, `operator1`, `operator2`, `picker1`, `picker2`, `picker3`, `staff1`, `staff2`. Hash passwords and PINs with the existing bcrypt package. Never put credentials in web source. Give pickers zones based on the real warehouse zones.
4. Add migration `011_system_config.sql` with `system_config` and `job_runs`. Seed all configuration keys in Section 9 using `INSERT OR IGNORE`.
5. Add shared modules: `permissions.ts`, `stateMachine.ts`, `barcodes.ts`, and `errors.ts`. Export them from `packages/shared`.
6. Add shared helpers for immediate transactions, reference generation using the existing `id_sequences`, and typed config read/write with a short cache.
7. Ensure login and `/api/auth/me` return the user plus `permissions: string[]`.
8. Add Gateway and Engine 3 permission middleware using the shared permission map. Keep actor identity consistent across services. Engine 3 must not trust permissions supplied by the browser.
9. Add unit tests for all four role maps, state transitions, barcode normalization, and config helpers.

**Done when:** tests and typecheck pass, all services start, login returns permissions, config API works, and Phase 0 smoke test still passes.

## PHASE 2 – Secure all routes and enforce segregation of duties (MUST)

Tasks:

1. Add permission checks to every protected API route, including GET routes. Use `RECON.md` to cover every route; do not secure only the routes listed in this PRD.
2. Manager may create/cancel orders and supervise work, but must not execute physical work. Apply the four-role rules in Sections 2 and 4.
3. Replace these old shortcut endpoints with `410 ENDPOINT_REMOVED` and include the replacement route in `details`:
   - `POST /api/orders/:ref/pack` → `/api/packing/open`
   - `POST /api/packing/:ref/pack` → `/api/packing/open`
   - `POST /api/pick-stops/:stopRef/confirm` → `/api/pick-stops/:stopRef/scan-bin`
   - `POST /api/inventory/bins/:code/recount` → `/api/floor-tasks/:ref/count`
   - `POST /api/orders/:ref/assign` → `/api/missions/claim-next`
4. Add frontend `useCan(perm)` and `RequirePerm` helpers. Protect routes and filter sidebar links by permission, not role name.
5. Update role landing pages: Manager → Control Tower; Operator → Operator workspace; Picker → Picking workspace; Staff → Packing/Dispatch workspace. Until a phase creates a page, route to the existing compatible page.
6. Remove Manager execution buttons and all buttons that call removed endpoints. Do not leave dead controls.
7. Remove hardcoded demo passwords from frontend code. A role switcher may exist only when `VITE_DEMO_MODE=true`; its backend endpoint must be disabled in production and require `DEMO_MODE=true`.
8. Add integration tests proving forbidden roles receive `403 FORBIDDEN` and old shortcut routes return `410 ENDPOINT_REMOVED`.

**Done when:** every route is protected, Manager cannot execute physical work through API or UI, demo credentials are absent from the built frontend, tests/build/smoke pass.

## PHASE 3 – Tamper-evident audit and order history (MUST)

Tasks:

1. Add migration `012_audit_chain.sql`: add sequence, previous hash, row hash, and reason code fields to `audit_log`; create `audit_head`; add triggers preventing audit update/delete; create immutable `order_events` with an order reference and index.
2. Implement `appendAudit()` using SHA-256. Each row hash must include the previous row hash and canonicalized row data. Update `audit_head` in the same transaction.
3. Implement startup backfill for old audit rows that do not yet have hashes. It must be safe to run more than once.
4. Replace direct audit inserts with `appendAudit()`. Record order creation, assignment, picking, packing, dispatch, cancellation, and exception events in `order_events`.
5. Add APIs:
   - `GET /api/audit` – paginated audit list;
   - `GET /api/audit/verify` – verify the full chain and return `{ ok, checked, brokenAtSeq, headHash }`;
   - `GET /api/audit/export` – CSV export;
   - `GET /api/orders/:ref/events` – chronological order history.
6. Add Manager Audit UI with filters, Verify button, integrity result, and Export CSV. Show order events on order detail.
7. Test normal verification, blocked UPDATE/DELETE, and detection of a tampered row.

**Done when:** a fresh audit chain verifies, tampering is detected, direct edits are blocked, and tests/build/smoke pass.

## PHASE 4 – Append-only stock ledger (MUST)

Back up the warehouse database again before starting.

Tasks:

1. Add migration `013_products_ext.sql` with product barcode, weight, volume, fragile, temperature zone, ABC class, shelf life, paise price, and compatibility group. Default barcode to SKU and add a unique index.
2. Add migration `014_ledger.sql` with `lots`, `ledger_entries`, and `location_balances`; add `inventory.lot_id`; add database triggers for balance updates, non-negative balances outside `EXT`, and immutable ledger rows.
3. Implement `postLedger(db, lines, actor, options)`. It must run inside the caller's transaction, validate positive integer quantities, sort touched locations, insert immutable entries, and update `inventory`, `bins.current_qty`, `bins.current_sku/status`, and existing `stock_movements` as projections.
4. Backfill existing inventory into opening ledger entries without double-counting or changing existing projections.
5. Rewire receiving, putaway, and relocation to call `postLedger()`. Remove direct stock quantity writes from those flows.
6. Add:
   - `GET /api/ledger` for filtered ledger history;
   - `GET /api/ledger/reconcile` to compare ledger balances with inventory/bin projections and check zero-sum stock across locations.
7. Add tests for normal stock movement, insufficient balance rollback, lot mixing rejection, immutable entries, projection reconciliation, and a code-level guard against direct stock writes outside ledger code.

**Done when:** receive → putaway → relocate works end-to-end; `GET /api/ledger/reconcile` returns `ok: true`, `zeroSumOk: true`, and no mismatches; tests/build/smoke pass.

## PHASE 5 – Tote tracking, mission claim, leases, and 3-step picking (MUST)

Tasks:

1. Add migration `015_totes_missions.sql`: seed `TOTE-001` to `TOTE-030`; add mission claim/lease/tote/priority/version/zone fields; add pick-stop scan-step fields; create `floor_tasks`.
2. Add privacy-safe floor DTO mappers and tests proving forbidden stock/customer/price fields never appear in Picker or Count DTOs.
3. Add `POST /api/missions/claim-next`. A Picker can claim one queued mission only, limited to their zones when zones are configured. Use optimistic locking. Prevent a picker from claiming their own created order.
4. Add mission heartbeat, release, and Manager force-unassign endpoints. Add a periodic lease-sweep job that releases expired claims and records job runs.
5. Add `GET /api/picker/mission` and these server-validated scan APIs:
   - `POST /api/pick-stops/:stopRef/scan-bin { scan }`
   - `POST /api/pick-stops/:stopRef/scan-item { scan, qty }`
   - `POST /api/pick-stops/:stopRef/scan-tote { scan }`
6. Enforce stop sequence and scan sequence: Bin → Product → Tote. Wrong scans must not advance the workflow. Record rejected scans for audit/measurement.
7. On successful tote scan, move stock `BIN → TOTE` using `postLedger`, consume reservations, update picked quantities, and complete the mission/order when all stops finish.
8. Add generic floor-task list/claim/heartbeat/release APIs for Operator and Picker task types.
9. Create a plain, scanner-first `/floor/pick` page with Claim Mission, active stop details, 3-step scanner, lease heartbeat, progress, and clear scan feedback. Show only the quantity required for this order, never total bin stock.
10. Test happy path, wrong scans, out-of-order scans, tote conflict, non-owner access, claim races, and lease expiry.

**Done when:** a Picker can claim a mission and complete it using the three server-validated scans; tote and ledger balances are correct; Manager receives 403 on picker execution APIs; tests/build/smoke pass.

## PHASE 6 – Packing bench and rider dispatch (MUST)

Tasks:

1. Add migration `016_orders_rebuild.sql` to support `PACKING` and `DISPATCHED` while preserving all existing orders and foreign keys. Map old partial/complete states carefully and document the mapping.
2. Add migration `017_packing_dispatch.sql` with `pack_sessions`, `pack_scans`, `dispatch_slots` (`D-1` to `D-8`), and `dispatch_handovers`.
3. Add `POST /api/packing/open { toteScan, benchCode? }` for STAFF. Only a PICKED order and an AWAITING_PACK tote can be opened. Prevent the order creator from packing their own order.
4. Add session read and item-scan APIs. A valid item scan moves one unit from `TOTE → BENCH` through `postLedger`. Reject items not in the order and overscans.
5. Add a missing/damaged item action. Damaged stock moves to quarantine; missing stock does not create a fake movement. Create a high-priority REPICK floor task when required.
6. Add weight verification using product weights, bag tare, and configured tolerance. Do not allow completion when required scans or weight checks fail.
7. Complete pack by scanning a free slot. Move scanned items `BENCH → DISP`, set order `PACKED`, free the tote, and generate a 4-digit OTP with a secure hash and 60-minute expiry. The OTP must not be exposed to the Staff packing response.
8. Add dispatch queue and `POST /api/dispatch/:orderRef/handover { slotScan, otp, riderName }` for STAFF. After three failed OTP attempts, lock the OTP. Successful handover moves stock `DISP → SHIPPED` and changes the order to `DISPATCHED`.
9. Add Manager-only OTP regeneration with a reason code. Demo OTP display is allowed only in demo mode.
10. Create `/floor/pack` with Packing Bench and Dispatch Handover tabs.
11. Test full pick → pack → weigh → slot → OTP handover and negative cases.

**Done when:** picker → staff packer → staff dispatch works end-to-end; ledger and tote/slot states reconcile; Manager cannot pack or hand over; tests/build/smoke pass.

## PHASE 7 – Exceptions, blind counts, approvals, quarantine, relocation (MUST)

Tasks:

1. Add migration `018_exceptions_adjustments.sql`: add pick-freeze fields to bins; add exception status/SLA/escalation fields; create `inventory_adjustments` and `count_results`; update available-stock view to exclude frozen bins.
2. When a Picker reports a missing/damaged/empty/blocked bin:
   - create an exception;
   - freeze the bin for picking only;
   - create a high-priority blind COUNT task with an SLA;
   - automatically reroute the current pick stop to a valid alternate bin when possible;
   - otherwise mark the stop short and continue the mission safely.
3. Add Operator blind count API `POST /api/floor-tasks/:ref/count { binScan, countedQty }`. Do not send system quantity or variance to the Operator. The server compares the count with ledger balance.
4. If first count variance exceeds configured percentage, create a second count task. A different Operator must perform round 2. Create an adjustment request from the verified result.
5. Implement adjustment approval:
   - Operator requests adjustment;
   - a different Manager approves low-value adjustment;
   - high-value adjustment (default ₹5,000) requires two different Managers;
   - requester cannot approve their own request;
   - apply ledger movement only when all approvals are complete;
   - rejection restores quarantined stock when appropriate.
6. Add Manager exception request-count and resolve endpoints. An exception can be resolved only after related adjustments are settled. Resolving unfreezes the bin and clears freeze metadata.
7. Add escalation job and exception-rate endpoint.
8. Add Manager relocation request and Operator 3-scan relocation: Source Bin → Product → Destination Bin. Check frozen/blocked/damaged/active-pick locks before movement.
9. Build `/floor/operator` with task queue, blind count, relocation, inbound/putaway access, and damage flagging. Update Manager Exceptions UI with SLA, escalations, count status, approvals, and unfreeze action.
10. Test the complete exception workflow, two-round count, different counters, dual-manager approval, rejection/release, and ledger reconciliation.

**Done when:** Flow B works: Picker exception → bin freeze/reroute → Operator blind count(s) → Manager approval(s) → Manager resolution/unfreeze; tests/build/smoke pass.

## PHASE 8 – Purchase orders, QC, lots, FEFO, and returns (SHOULD)

Tasks:

1. Add migration `019_inbound.sql` for purchase orders, PO lines, return-to-vendor records, and receipt lot/expiry/QC/discrepancy fields.
2. Manager can create/view purchase orders. Operator receives against a PO/ASN and records lot code, manufacturing date, expiry date, good quantity, and damaged quantity.
3. Enforce PO quantity matching and minimum remaining shelf-life. Reject invalid lots with a clear error; do not silently accept over-receipt.
4. Use FEFO when reserving stock for customer orders: prefer earliest valid expiry date, while excluding lots that expire too soon.
5. Add Operator return-to-vendor action from quarantine using `QUAR → EXT` ledger movement.
6. Allow Operator to override the suggested putaway bin only with a valid reason code and note. Log the override. Create a count task for a reported full/blocked recommended bin when required.
7. Add Purchase Orders and RTV tabs to Receiving UI.
8. Test PO match, shelf-life rejection, FEFO selection, damaged goods, and RTV.

**Done when:** PO receiving and FEFO work from UI to ledger; tests/build/smoke pass.

## PHASE 9 – Explainable allocation, replenishment, and re-slotting (SHOULD)

Tasks:

1. Add migration `020_replenish_reslot.sql` with bin zone role, min/max quantities, temperature zone, and re-slot run records.
2. Improve Engine 2 placement scoring. Reject blocked/frozen/damaged/full/incompatible bins and enforce storage/temperature/lot rules.
3. Return a score breakdown for velocity, zone, capacity, distance, weight level, and compatibility. Explain in plain language why the recommended bin is best.
4. Heavy products should prefer lower shelf levels. Fast-moving products should prefer accessible pick-face bins near packing.
5. When a pick-face bin drops below minimum and reserve stock exists, create one replenishment floor task. Avoid duplicate open tasks.
6. Manager can simulate re-slotting and approve the resulting relocation tasks. Operator performs the physical moves.
7. Update Allocation UI with scores/explanations and Warehouse UI with a re-slot what-if panel.
8. Test scoring, incompatibility, replenishment, simulation, and approval.

**Done when:** recommendation explanations are visible and match actual constraints; replenishment and approved relocation tasks work; tests/build/smoke pass.

## PHASE 10 – SLA scheduling, cancellation put-back, and batch picking (SHOULD)

Tasks:

1. Set order promised time and mission due time using configuration.
2. Prioritize urgent orders based on remaining SLA slack. Recalculate priority periodically.
3. If a Manager cancels an order before picking, release reservations and mission cleanly.
4. If cancellation happens after stock enters a tote or packing bench, create PUTBACK tasks. Return the physical stock to a safe bin only after the Picker scans tote, item, and destination bin. Do not strand stock in totes.
5. Add optional SINGLE/BATCH strategy. In BATCH mode, group a limited number of missions in the same zone, calculate one efficient route through Engine 2, and keep a separate tote/order identity for each order.
6. Test SLA priority, cancellation before pick, cancellation mid-pick, put-back, and batch mode if enabled.

**Done when:** no cancelled order leaves stock stranded in a tote/bench; tests/build/smoke pass.

## PHASE 11 – Manager Control Tower, KPIs, recurring counts, expiry, shift notes (SHOULD)

Tasks:

1. Add migration `022_reports.sql` for shift handover notes.
2. Add `GET /api/control-tower` and `GET /api/kpis` for Manager.
3. Control Tower should show active order SLA status, zone congestion, worker active/idle status, open/aged exceptions, and escalation state.
4. KPIs should include units per picker per hour, order cycle time, dock-to-stock time, inventory accuracy, perfect-order rate, bin utilization, SLA breach rate, and shrinkage/write-off details.
5. Add ABC cycle-count scheduling using configurable intervals and limit each run to a manageable number of tasks.
6. Add expiry sweep: create urgent removal tasks for expired stock and alerts for stock expiring soon. Operator removes expired stock to quarantine; Manager approves write-off.
7. Add Manager shift notes and display them on the Control Tower.
8. Test the jobs and calculations against known seed data.

**Done when:** Control Tower metrics are based on database records and scheduled jobs create the right tasks; tests/build/smoke pass.

## PHASE 12 – Floor usability, PIN login, simulator, and offline queue (SHOULD)

Tasks:

1. Add migration `021_floor_ux.sql` for registered floor devices and any missing device metadata.
2. Add badge + 4-digit PIN login. Hash PINs, rate-limit failures, lock after five incorrect attempts for five minutes, and check device-role binding when configured.
3. Create a reusable scanner input that remains focused and gives clear positive/negative audio/visual feedback. Do not make sound mandatory for browser functionality.
4. Add a demo scan drawer only when `VITE_DEMO_MODE=true`. It should offer context-aware valid and invalid sample scans for Picker, Operator, and Staff screens.
5. Add a small offline queue for floor mutations. Preserve each request's idempotency key and replay FIFO when connectivity returns. Show queued/offline status. Never replay a request with a new key if it may already have succeeded.
6. Add tests for PIN login, lockout, device restrictions, and offline queue behaviour.

**Done when:** floor users can log in and complete demo flows with minimal typing; offline mutations are safe and idempotent; tests/build/smoke pass.

## PHASE 13 – Advanced demos: recall trace, replay, stress simulation, tamper demo (WOW)

Tasks:

1. Add lot recall trace API showing supplier/PO/receipt origin, current location balances, and orders that received stock from the lot. Allow Manager to quarantine remaining stock through the ledger.
2. Add order replay API that combines order events, ledger entries, and audit records in chronological order. Add a UI timeline/replay slider that highlights the related location on the existing floorplan where practical.
3. Add Manager-only order wave simulator presets and a concurrency proof for multiple virtual pickers claiming missions. Report actual results; never hardcode a successful result.
4. Add a demo-only audit tamper simulation that deliberately changes a test/demo audit record and proves verification detects it. It must be impossible in production. Provide a safe restore action.
5. Add a Manager Stress Lab/Recall Trace UI.
6. Test lot trace, order replay, concurrency uniqueness, ledger reconciliation, tamper detection, and restoration.

**Done when:** all advanced demo functions work from the UI, show real calculated results, and are disabled in production; tests/build/smoke pass.

## PHASE 14 – Final integration, seed data, documentation (MUST)

Do this after the required core phases. If an optional phase was deliberately skipped, do not write tests that pretend it exists; record it as deferred.

Tasks:

1. Make fresh demo seed data realistic: all four roles with multiple users for dual approvals; at least 15 SKUs across storage/temperature classes; lots with different expiry dates; 30 totes; 8 dispatch slots; open PO examples; queued missions; one order ready for packing; one order ready for dispatch; and one open exception.
2. Ensure startup audit backfill and ledger backfill run safely and repeatedly without duplicate stock or audit data.
3. Add end-to-end tests for:
   - complete inbound → putaway → order → picking → packing → dispatch;
   - exception → freeze/reroute → blind recount → dual approval → resolve/unfreeze;
   - cancellation and put-back if Phase 10 is implemented;
   - ledger reconciliation and audit verification;
   - permissions for all four roles.
4. Extend `scripts/smoke.ts` to log in as each role, verify key endpoints, confirm Manager is blocked from physical execution, and confirm audit/ledger health when those phases are implemented.
5. Create `DEMO_SCRIPT.md` with a clear 5-minute project/viva walkthrough: role separation, happy path, exception flow, allocator explanation, audit integrity, and optional advanced demos.
6. Update `README.md` with setup, environment variables, migrations, seed users, service ports, run commands, tests, and demo instructions. Do not document real secrets.

**Final acceptance:**

- `pnpm -r exec tsc --noEmit` passes, or the verified workspace typecheck command passes.
- `pnpm test` passes.
- `pnpm build` passes, or verified workspace build command passes.
- `npx tsx scripts/smoke.ts` passes, or the verified smoke command passes.
- All four services and the web app start.
- Core inbound-to-dispatch flow works end-to-end.
- Exception recovery and dual approval work end-to-end.
- Ledger reconcile returns no mismatches and zero-sum is true.
- Audit verify returns `ok: true`.
- No Manager physical execution endpoint is accessible.

---

# 7. Important migration and implementation order

Use these migration numbers unless the repository already uses one. If a number is taken, use the next free number and update `RECON.md` and this phase's progress note.

| Migration | Purpose | Phase |
|---|---|---|
| `010_roles_users.sql` | badge, PIN, zones, shift, lock fields | P1 |
| `011_system_config.sql` | config values and job runs | P1 |
| `012_audit_chain.sql` | hash audit and order events | P3 |
| `013_products_ext.sql` | product barcode/weight/storage metadata | P4 |
| `014_ledger.sql` | lots, ledger entries, location balances | P4 |
| `015_totes_missions.sql` | totes, mission leases, pick scan steps, floor tasks | P5 |
| `016_orders_rebuild.sql` | order PACKING/DISPATCHED states and timestamps | P6 |
| `017_packing_dispatch.sql` | packing sessions, dispatch slots, OTP handover | P6 |
| `018_exceptions_adjustments.sql` | freeze, counts, exceptions, adjustments | P7 |
| `019_inbound.sql` | purchase orders, QC, expiry, RTV | P8 |
| `020_replenish_reslot.sql` | min/max stock and re-slotting | P9 |
| `021_floor_ux.sql` | devices and floor UX fields | P12 |
| `022_reports.sql` | shift notes | P11 |

Do not run a migration directly against the production/demo DB without a backup. Test migrations against an in-memory DB and a copy of the current DB first.

---

# 8. Standard application error codes

Use these codes consistently. Add a new code only when essential and record it in `DECISIONS_NEW.md`.

| Code | HTTP | Meaning |
|---|---:|---|
| `AUTH_REQUIRED`, `TOKEN_EXPIRED` | 401 | Missing/expired login |
| `FORBIDDEN` | 403 | Permission denied |
| `SOD_VIOLATION` | 403 | Order creator attempting to pick/pack own order |
| `ENDPOINT_REMOVED` | 410 | Old shortcut API removed |
| `VALIDATION_FAILED` | 400 | Invalid request |
| `IDEMPOTENCY_KEY_REQUIRED` | 400 | Missing idempotency header |
| `REASON_REQUIRED` | 400 | Missing/invalid reason code or note |
| `NOT_FOUND` | 404 | Record not found |
| `NO_MISSION_AVAILABLE` | 404 | No mission in queue |
| `STATE_CONFLICT`, `VERSION_CONFLICT`, `DUPLICATE` | 409 | Invalid state, stale update, or duplicate |
| `MISSION_NOT_OWNED` | 403 | Picker does not own mission |
| `MISSION_LEASE_EXPIRED`, `ACTIVE_MISSION_EXISTS`, `TOTE_IN_USE` | 409 | Lease/claim/tote conflict |
| `SCAN_OUT_OF_SEQUENCE`, `SCAN_WRONG_BIN`, `SCAN_WRONG_ITEM`, `SCAN_WRONG_TOTE`, `SCAN_QTY_EXCEEDS` | 422 | Scan validation failure |
| `ORDER_NOT_PICKED` | 409 | Pack started before pick completion |
| `PACK_ITEM_NOT_IN_ORDER`, `PACK_ITEM_OVERSCAN`, `PACK_INCOMPLETE`, `WEIGHT_MISMATCH`, `SLOT_MISMATCH` | 422 | Packing validation failure |
| `OTP_INVALID` | 422 | Wrong or expired OTP |
| `OTP_LOCKED` | 409 | Too many OTP failures |
| `SELF_APPROVAL_FORBIDDEN`, `ADJ_NEEDS_SECOND_MANAGER` | 403 | Approval separation rule failed |
| `NEGATIVE_BALANCE`, `LOT_MIX`, `SHELF_LIFE_TOO_SHORT`, `PO_MISMATCH` | 422 | Inventory/inbound business rule failed |
| `BIN_LOCKED`, `BIN_FROZEN`, `COUNTER_MUST_DIFFER`, `ORDER_CANCEL_NEEDS_PUTBACK` | 409 | Warehouse workflow conflict |
| `DEVICE_NOT_ALLOWED` | 403 | Device-role mismatch |
| `RATE_LIMITED` | 429 | Too many PIN failures |
| `LEDGER_IMMUTABLE`, `AUDIT_IMMUTABLE`, `INTERNAL_ERROR` | 500 | Integrity/internal error |

Reason codes:

`DAMAGED`, `EXPIRED`, `MISSING`, `FOUND`, `COUNT_VARIANCE`, `THEFT_SUSPECTED`, `MISPLACED`, `SUPPLIER_SHORT`, `CUSTOMER_CANCEL`, `STUCK_PICKER`, `OUT_OF_STOCK`, `BIN_FULL`, `BIN_BLOCKED`, `OTHER`.

`OTHER` requires a note with at least 10 characters. Reason codes are mandatory for exception resolution, adjustment request/approval/rejection, order cancellation, forced mission unassignment, and manual putaway override.

---

# 9. Default system configuration

Seed these values in `011_system_config.sql` using `INSERT OR IGNORE`. Values must remain editable by Manager through permission-guarded APIs.

| Key | Default | Group |
|---|---:|---|
| `lease.mission_seconds` | 60 | THRESHOLD |
| `lease.floor_task_seconds` | 120 | THRESHOLD |
| `exception.recount_sla_min` | 15 | THRESHOLD |
| `exception.escalate_min` | 15 | THRESHOLD |
| `exception.rate_flag_per_100_picks` | 5 | THRESHOLD |
| `adjust.high_threshold_inr` | 5000 | THRESHOLD |
| `count.recount_variance_pct` | 10 | THRESHOLD |
| `count.require_second_counter` | true | THRESHOLD |
| `cycle.days.A / B / C` | 7 / 30 / 90 | THRESHOLD |
| `pack.weight_tolerance_pct` | 8 | THRESHOLD |
| `pack.bag_tare_g` | 40 | THRESHOLD |
| `dispatch.otp_max_attempts` | 3 | THRESHOLD |
| `inbound.min_shelf_life_pct` | 50 | THRESHOLD |
| `fefo.min_days_to_expiry_at_pick` | 1 | THRESHOLD |
| `expiry.markdown_days` | 7 | THRESHOLD |
| `pick.strategy` | SINGLE | THRESHOLD |
| `pick.batch_size` | 3 | THRESHOLD |
| `sla.promise_minutes` | 10 | THRESHOLD |
| `sla.pick_seconds_per_line` | 45 | THRESHOLD |
| `reslot.benefit_effort_ratio` | 2.0 | THRESHOLD |
| `device.binding_required` | false | THRESHOLD |
| `session.idle_minutes` | 10 | THRESHOLD |
| `alloc.w.velocity / zone / capacity / distance / weight_level / compat` | 30 / 20 / 15 / 15 / 10 / 10 | WEIGHT |

`WEIGHT` settings require `config:weights`; `THRESHOLD` settings require `config:thresholds`. Money is stored in integer paise; convert INR thresholds to paise before comparing.

---

# 10. Tracking files format

`PROGRESS.md` must contain one checkbox for every numbered task, grouped by phase. Assign IDs in order (`P0-T1`, `P0-T2`, ...; `P1-T1`, `P1-T2`, ...). The first numbered item in a phase is `T1`. Mark a task complete only after its checks pass.

`RECON.md` must record:

- real package scripts and commands;
- service ports and database ownership;
- migration runner and migration transaction behaviour;
- Gateway/Engine 3 route ownership and actor forwarding;
- idempotency header name and middleware path;
- existing routes and current guards;
- seed accounts and existing status enums;
- stock-zero behaviour and stop identifier format;
- baseline run and smoke-test result.

`BLOCKERS.md` must record the task ID, exact error, relevant file, what was tried, and why progress is blocked.

`DECISIONS_NEW.md` must record only decisions not already defined here, in this format:

`ID | Decision | Reason`

---

# 11. Copy/paste prompts for Antigravity

## First prompt – start Phase 0 only

```text
Work in the existing project at D:\mini project final. Follow PRD_Gemini_Flash.md.

This is an incremental upgrade. Do not rewrite the project and do not modify application source code in Phase 0.

1. Read Sections 1–3 of PRD_Gemini_Flash.md and only PHASE 0 in Section 6.
2. Inspect the repository and record the real architecture, commands, migrations, routes, auth, idempotency header, database ownership, and seed users in RECON.md.
3. Back up both existing SQLite databases.
4. Create PROGRESS.md, RECON.md, BLOCKERS.md, DECISIONS_NEW.md, and the baseline scripts/smoke.ts.
5. Run the existing app and baseline smoke test. Do not make unrelated repairs.
6. Mark only verified Phase 0 tasks complete. Stop after Phase 0 and report changed files, commands run, test results, and blockers.

Do not start Phase 1.
```

## Next prompt – run the next incomplete phase

```text
Continue the existing Dark Store WMS upgrade using PRD_Gemini_Flash.md.

1. Read PROGRESS.md and RECON.md.
2. Find the first incomplete task and identify its phase.
3. Read Sections 1–3 only as needed, then read only that phase in Section 6 and the reference sections it requires.
4. Implement one task at a time. Inspect existing code before editing. Preserve existing working features and data.
5. After each task, run its tests and typecheck, then update PROGRESS.md. Record unresolved issues in BLOCKERS.md.
6. Do not skip dependencies, do not implement future phases, and do not rewrite unrelated files.
7. At the end of the phase, run the phase checks, verify services/web/smoke, summarize changed files and results, then STOP.

Do not mark anything complete unless it has been tested.
```

## Resume prompt – if a session stops midway

```text
Resume the Dark Store WMS work from disk. Read PROGRESS.md and RECON.md first. Find the first incomplete task. Read only that task and its current phase in PRD_Gemini_Flash.md. Continue with the smallest safe change, run the relevant tests and typecheck, update progress, and stop at the end of the current phase. Do not repeat completed work or read the entire PRD.
```

## Bug-fix prompt – if the agent starts looping

```text
Stop making speculative changes. Read the exact error and inspect only the relevant function, migration, and stack-trace lines. Compare them with RECON.md and the current phase requirements in PRD_Gemini_Flash.md. Identify the root cause, make the smallest safe fix, rerun the failing test and typecheck, and record any remaining blocker. Do not delete tests, bypass types, rewrite unrelated files, or change the expected business rule to hide the error.
```

---

# 12. Final instruction

The priority is a reliable, working warehouse workflow with correct permissions, accurate stock, auditable actions, and no broken existing functionality. Build the backend and database behaviour first, connect the UI to it, and verify the complete flow. Visual polish comes after the operations work correctly.
