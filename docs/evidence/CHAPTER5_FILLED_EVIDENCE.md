# CHAPTER 5 — SPRINT 2 STUDENT HANDBOOK
**Broader Engine Implementation & Mandatory Partial Testing**  
*Separate student evidence workbook | Hybrid SDLC execution window: S5 implementation & S6 engine-level testing | Weeks 10–13 | Gate 3 / Review 4*

---

## 5.1 Team and Engine Register

| Field | Student Entry |
| :--- | :--- |
| **Team number** | 09 |
| **Theme** | Theme 10 – Dark Storage Shelf & Allocator Platform |
| **Artefact** | Dark Storage Shelf & Allocator Platform (`Dark Storage WMS` + `Customer Portal`) |
| **Guide** | Mrs. Renuka Bhandage |
| **Department** | Computer Science and Engineering (CSE) |
| **Repository URL** | https://github.com/vaibhavsh944/dark-storage |
| **Date** | 18-12-2026 |

| Student | SRN / USN | Student Name | Engine / Responsibility |
| :--- | :--- | :--- | :--- |
| Student A | `02FE24BCS016` | Vaibhav H | **E4** – Warehouse Operations & Alert Dashboard (API Gateway + Web UI) |
| Student B | `02FE24BCS144` | Arpita Malalikar | **E2** – Smart Placement & Pick Optimization |
| Student C | `02FE24BCS157` | Meghana Patil | **E1** – Storage Request & Resource Coordination |
| Student D | `02FE24BCS158` | Saish Pauskar | **E3** – Stock Tracking & Consistency |

| Engine ID | Approved Engine Name | Owner A–E | Main Function |
| :--- | :--- | :--- | :--- |
| **E1** | Storage Request & Resource Coordination | Student C – Meghana Patil | Receives storage/retrieval tasks, schedules them by priority and waiting time, locks shared resources so two tasks never clash, and retries temporary failures safely. |
| **E2** | Smart Placement & Pick Optimization | Student B – Arpita Malalikar | Filters out unsafe or blocked shelves (like HAZMAT mismatches), scores eligible bins using 6 clear factors, and plans the shortest walking route across aisles for pickers. |
| **E3** | Stock Tracking & Consistency | Student D – Saish Pauskar | Manages products, shelves, bins, receiving, putaway, orders, reservations, picking, packing, double-entry stock ledger, SHA-256 audit log, and integrity checks. |
| **E4** | Warehouse Operations & Alert Dashboard | Student A – Vaibhav H | Provides the API Gateway (JWT login, role permission checks, service routing, live WebSocket alerts) and role-specific React screens (2D map, 3D view, floor PDA screens). |

---

## PART B — STUDENT EVIDENCE TEMPLATES

### 1. Sprint 2 Plan and Backlog

| Task / FR ID | Engine / Owner | Work to Implement | Done When... | Status |
| :--- | :--- | :--- | :--- | :--- |
| **FR07 / FR08** | **E1** – Student C | Priority queue with wait aging, durable task states, atomic multi-resource locks, retry backoff, and crash recovery. | Priority/aging ordering, zero partial locks, task lifecycle, and restart recovery pass automated tests. | **Completed & Verified** (`30/30` in `phase5.test.ts`) |
| **FR04–FR06** | **E2** – Student B | Filter unsafe/incompatible bins (`BLOCKED`, `DAMAGED`, `HAZMAT`, full), 6-factor weighted scoring, and placement API. | Ineligible bins excluded with rejection counts; eligible bins ranked with score breakdown and plain reasons. | **Completed & Verified** (`POST /api/placement/recommend` `200 OK`) |
| **FR09** | **E2** – Student B | Warehouse graph loader (`34` nodes, `36` edges), Dijkstra / A\*, Held-Karp (`≤ 10` stops), and 2-Opt (`> 10` stops). | Route starts at `DOCK`, ends at `PACK`, uses valid contiguous aisle legs, and reports accurate distance. | **Completed & Verified** (`19/19` in `phase7.test.ts`) |
| **FR01–FR03 / FR10** | **E3** – Student D | Master product/bin tables, inbound receipts, putaway, double-entry stock ledger (`postLedger`), and integrity checker (`I01–I13`). | Valid stock updates commit atomically; faults roll back cleanly; ledger has zero drift (`zeroSumOk: true`). | **Completed & Verified** (`55/55` E3 tests + `verify:integrity PASS`) |
| **FR10–FR14** | **E3** – Student D | Order reservations, picking missions (3-step scan), packing bench, dispatch OTP handover, and SHA-256 audit log. | Valid state transitions persist; invalid scans/states rejected (`409`/`422`); audit chain remains unbroken. | **Completed & Verified** (`phase8`, `auditChain`, `pickFlow` passed) |
| **FR11–FR14** | **E4** – Student A | API Gateway auth/RBAC, engine HTTP clients, WebSocket event hub, and role-based React dashboards. | Role permissions enforced (`200`/`403`); UI screens call live gateway APIs cleanly without errors. | **Completed & Verified** (`57/57` E4 tests + all UI builds pass) |

**Evidence filename / repository link:** [`docs/evidence/live-stack-verification.txt`](https://github.com/vaibhavsh944/dark-storage/blob/master/docs/evidence/live-stack-verification.txt)

---

### 2. Sprint 1 Design Handoff

| Engine ID | Approved Design Reference | Implementation Dependency | Any Approved Change |
| :--- | :--- | :--- | :--- |
| **E1** | Sprint 1 Handbook §§4.13, 4.16–4.20 (queue, state machine, aging, locking) | `scheduler.db`, shared task Zod schemas (`packages/shared`), E3 internal endpoint, `INTERNAL_TOKEN` | No design change; implemented as designed. |
| **E2** | Sprint 1 Handbook §§4.12–4.13, 4.18–4.19 (filter, scorer, routing) | Read-only warehouse bin/graph snapshot from E3; gateway placement & routing contracts | Added 6 explainable scoring weights (`velocity`, `zone`, `capacity`, `distance`, `weight_level`, `compat`). |
| **E3** | Sprint 1 Handbook §§4.15–4.17, 4.20 (ER schema, ledger, state machine) | SQLite `warehouse.db`, shared state transitions, E1 task calls, E2 snapshot reads | Added 3-step pick scan verification (`BIN_OK → ITEM_OK → DONE`) and carrier tote tracking. |
| **E4** | Sprint 1 Handbook §§4.11–4.14, 4.19–4.20 (Gateway, RBAC, React UI) | Live E1/E2/E3 REST services and shared DTO types (`packages/shared`) | Added blind-mode Floorplan route map (`STATIC_SHELVES`) so Pickers see aisles without seeing stock counts. |

**Evidence filename / repository link:** [`docs/evidence/CHAPTER5_FILLED_EVIDENCE.md`](https://github.com/vaibhavsh944/dark-storage/blob/master/docs/evidence/CHAPTER5_FILLED_EVIDENCE.md)

---

### 3. Engine-wise Implementation Register

| Engine ID | Module / Core Operation | Implemented Behaviour | Code / Commit Reference | Pending |
| :--- | :--- | :--- | :--- | :--- |
| **E1** | Queue, scheduler, and task routes | Priority + wait-aging (`calculateEffectiveScore`), task lifecycle, idempotency check, queue/task/lock APIs. | `services/engine1-scheduler/src/domain/queue.ts`, `scheduler.ts`, `routes/tasks.ts` (`695fc95`) | None for Sprint 2; full soak tested in Sprint 3 (`full-system-tests.txt`). |
| **E1** | Atomic resource lock manager | Acquires all needed locks in one SQLite transaction or none (`tryAcquireAll`), issues fencing tokens, cleans expired 30s locks. | `services/engine1-scheduler/src/domain/lockManager.ts` (`695fc95`) | None — verified by `P5-T05` & `P5-T10`. |
| **E1** | Executor and crash recovery | Calls downstream E3 endpoints, retries temporary 5xx up to 3 times with backoff, recovers stale locks on startup. | `services/engine1-scheduler/src/domain/executor.ts`, `scheduler.ts` (`695fc95`) | None — verified by `P5-T09`, `P5-T11`, `P5-T25`. |
| **E2** | Bin eligibility and recommendation | Filters out blocked/damaged/HAZMAT/over-capacity bins (`evaluateBin`), ranks valid bins with 6-factor score & reasons. | `services/engine2-optimizer/src/placement/filter.ts`, `score.ts`, `recommend.ts` (`695fc95`) | None — live `POST /api/placement/recommend` verified (`8.41ms` avg). |
| **E2** | Warehouse route planning | Loads 34-node / 36-edge aisle graph, computes Dijkstra distance matrix, Held-Karp (`≤ 10` stops) or 2-Opt (`> 10`), and A\* path legs. | `services/engine2-optimizer/src/graph/dijkstra.ts`, `routing/planRoute.ts`, `heldKarp.ts`, `twoOpt.ts`, `astar.ts` (`695fc95`) | None — `19/19` tests in `phase7.test.ts` pass. |
| **E3** | Inventory / ledger / state workflows | Manages master SKUs, bins, FEFO lots, receipts, putaway, orders, picking, packing, double-entry `postLedger`, SHA-256 audit, and `I01–I13`. | `services/engine3-inventory/src/domain/*`, `ledger/postLedger.ts`, `audit/appendAudit.ts` (`695fc95`) | None — `55/55` E3 tests + `verify:integrity PASS`. |
| **E4** | Gateway security & service routing | JWT Bearer login, `requirePerm` RBAC + Segregation of Duties, `X-Request-Id` logging, HTTP clients for E1/E2/E3. | `services/gateway/src/middleware/*`, `routes/*`, `clients/*` (`695fc95`) | None — `34/34` permission/RBAC tests pass. |
| **E4** | Web dashboard and live feed | React operational UI with 2D SVG Floorplan, 3D Digital Twin, live feed, and Manager/Operator/Picker/Staff pages. | `apps/web/src/App.tsx`, `features/floorplan/*`, `features/twin/*`, `pages/floor/*` (`695fc95`) | None — `tsc && vite build` compiles with `0` errors. |

**Evidence filename / repository link:** [`docs/evidence/e1-scheduler-tests.txt`](https://github.com/vaibhavsh944/dark-storage/blob/master/docs/evidence/e1-scheduler-tests.txt) · [`e2-optimizer-tests.txt`](https://github.com/vaibhavsh944/dark-storage/blob/master/docs/evidence/e2-optimizer-tests.txt) · [`e3-inventory-integrity.txt`](https://github.com/vaibhavsh944/dark-storage/blob/master/docs/evidence/e3-inventory-integrity.txt) · [`e4-gateway-rbac-ui.txt`](https://github.com/vaibhavsh944/dark-storage/blob/master/docs/evidence/e4-gateway-rbac-ui.txt)

---

### 4. Algorithm and Data Structure Implementation

| Engine | Algorithm / Structure | Input → Observed Output (`18-12-2026`) | Edge Case Handled |
| :--- | :--- | :--- | :--- |
| **E1** | Aging priority queue + atomic multi-resource lock manager | `LOW (10)` waiting `450s+` reaches effective score `40`, tying and beating a fresh `NORMAL (20)` via FIFO tie-break (`P5-T04`); conflicting `[x,y]` vs `[y,x]` locks never hold partial locks (`P5-T05`, `361ms`). | Unknown priority defaults cleanly; expired 30s locks auto-cleaned (`P5-T10`); max `4` workers enforced (`P5-T07`). |
| **E2** | Constraint filter + 6-factor weighted scorer; Dijkstra / A\*; Held-Karp / 2-Opt | `SKU001` (`20` units) → recommends `B-02-L-2` (`score: 90.73`), excluding `1` blocked, `1` damaged, `16` HAZMAT, `24` SKU-conflict bins; A\* == Dijkstra on `50` random node pairs (`P7-T01`, `325ms`). | Disconnected/isolated graph node returns `422 ROUTE_UNREACHABLE` (`P7-T05`); `> 10` stops switches from Held-Karp to `2-Opt` (`P7-T03`). |
| **E3** | SQLite ACID transactions + double-entry ledger + SHA-256 hash chain | `200` randomized movements (`ledgerProperty.test.ts`, `329ms`) → `zeroSumOk: true`; live `/api/ledger/reconcile` → `drift_count: 0`; `/api/audit/verify` → `284` entries verified (`brokenAtSeq: null`). | Fault mid-transaction (`P8-T22`, `321ms`) rolls back bin stock, reservation, and order lines atomically; ledger blocks `UPDATE`/`DELETE`. |
| **E4** | JWT / RBAC permission matrix + REST gateway + WebSocket hub | `MANAGER` calling `GET /api/orders` → `200 OK`; `PICKER` calling `GET /api/orders` → `403 FORBIDDEN (Required: order:view)`. | Missing/expired token (`401`); duplicate `Idempotency-Key` returns cached replay; stopped E1/E2 returns `503`. |

**Algorithm trace / live response snippet:**
```text
POST /api/placement/recommend {"receipt_line_id":37,"qty":20} -> 200 OK
Recommended Bin: B-02-L-2 | Score: 90.73 (avg latency: 8.41ms)
Breakdown: velocity=30, zone=20, capacity=12, distance=8.73, weight_level=10, compat=10
Excluded safely: SKU_CONFLICT=24, STORAGE_CLASS_MISMATCH=16, BIN_BLOCKED=1, BIN_DAMAGED=1
```

**Evidence filename / repository link:** [`docs/evidence/live-stack-verification.txt`](https://github.com/vaibhavsh944/dark-storage/blob/master/docs/evidence/live-stack-verification.txt)

---

### 5. API / Interface and Data Exchange

| From → To Engine | API / Function | Input Sample | Actual Observed Response (`18-12-2026`) | Real / Mock |
| :--- | :--- | :--- | :--- | :--- |
| **E4 → E1** | `GET /api/tasks?page_size=3` (and `POST /internal/v1/tasks`) | Bearer JWT (`manager1`) / `{ type, priority, idempotency_key, resources, payload }` | `200 OK`: `{"tasks":[{"id":"af73d2b0-...","type":"PUTAWAY","status":"SUCCEEDED","priority":2,"attempts":1,"http_status":201,"result":{"ref":"PUT-0039","dest_bin":"A-05-L-2"}}]}` | **Real live service** |
| **E4 → E2** | `POST /api/placement/recommend` | `{"receipt_line_id":37,"qty":20}` | `200 OK`: `recommended: "B-02-L-2"`, `score: 90.73`, 6-factor breakdown + `rejected_summary` | **Real live service** |
| **E4 → E3** | `GET /api/ledger/reconcile` & `GET /api/audit/verify` | Bearer JWT (`manager1`) | `200 {"ok":true,"zeroSumOk":true,"mismatches":[],"drift_count":0}` & `200 {"ok":true,"checked":284,"brokenAtSeq":null}` | **Real live service** |
| **E3 → E4** | Gateway WebSocket `/ws` + outbox events | Persisted order/mission/putaway state changes | Real-time `LIVE` badge & React Query invalidation on dashboards | **Real live service** |

**Evidence filename / repository link:** [`docs/evidence/live-stack-verification.txt`](https://github.com/vaibhavsh944/dark-storage/blob/master/docs/evidence/live-stack-verification.txt)

---

### 6. Database, State and Transaction Implementation

| Engine | Operation / State | Expected Change | Actual Observed Change (`18-12-2026`) | Proof |
| :--- | :--- | :--- | :--- | :--- |
| **E1** | Task create / queue | Create row in `tasks` (`QUEUED`) and `ENQUEUED` row in `task_events`. | `scheduler.db` holds `PUTAWAY: 15 SUCCEEDED`, `RESERVE_ORDER: 13 SUCCEEDED`, `PICK_CONFIRM: 7 SUCCEEDED`, `EXCEPTION_RESOLVE: 2 SUCCEEDED`, `1 FAILED`. | `live-stack-verification.txt` |
| **E1** | Lock acquisition / completion | Acquire `locks` rows + `fencing_token`, run task, release locks (`LOCKS_RELEASED`). | Sample task `af73d2b0-...` progressed `created 07:03:03.330Z → started .335Z → SUCCEEDED .375Z → LOCKS_RELEASED .376Z`. | `e1-scheduler-tests.txt` |
| **E2** | Placement recommendation | Read bin/product snapshot; compute score; mutate zero DB stock rows. | Returned `B-02-L-2` (`90.73`) without changing `inventory` or `ledger_entries`. | `live-stack-verification.txt` |
| **E2** | Route planning / mission assignment | Compute optimal route; verify `plan_token` freshness (`PLAN_STALE`). | `19/19` tests in `phase7.test.ts` pass; `MIS-0018` route (`HELD_KARP`, `46` units) preserved across restarts. | `e2-optimizer-tests.txt` |
| **E3** | Stock movement / ledger & rollback | Update `inventory` + append balanced `ledger_entries` inside SQLite transaction; roll back on error. | `155` ledger entries, `284` audit records (`ok: true`), `0` drifts, `I01–I13 PASS`, rollback verified in `P8-T22`. | `e3-inventory-integrity.txt` |
| **E4** | Auth & RBAC guard | JWT validated; permitted roles allowed (`200`), forbidden roles denied (`403`). | Manager `GET /api/orders` → `200 OK`; Picker `GET /api/orders` → `403 FORBIDDEN`. | `e4-gateway-rbac-ui.txt` |

**Evidence filename / repository link:** [`docs/evidence/e3-inventory-integrity.txt`](https://github.com/vaibhavsh944/dark-storage/blob/master/docs/evidence/e3-inventory-integrity.txt)

---

### 7. Concurrency, Security and Data Movement

| Check | Engine | Implementation / Decision | Verified Test / Proof |
| :--- | :--- | :--- | :--- |
| **E1 concurrency & deadlocks** | **E1** | Atomic all-or-nothing `tryAcquireAll` + sorted locks + max `4` workers + `30s` lock TTL cleanup. | `P5-T05` (`361ms`), `P5-T07` (`352ms`), `P5-T10` — **Pass** |
| **E2 placement & routing safety** | **E2** | `evaluateBin` blocks unsafe/HAZMAT/full bins; `planRoute` rejects disconnected nodes (`422 ROUTE_UNREACHABLE`). | `P7-T01`–`P7-T06`, live `rejected_summary` — **Pass** |
| **E3 transaction & data integrity** | **E3** | `runInTx` rolls back on error; immutable double-entry ledger; SHA-256 `audit_log`; `I01–I13` checks. | `P4-T6` (`zeroSumOk: true`), `P8-T22` (`321ms`), `auditChain` (`17/17`), `I01–I13 PASS` |
| **E4 access security & idempotency** | **E4** | JWT Bearer auth, `requirePerm` RBAC + SoD (`SOD_VIOLATION`), Zod input validation, `Idempotency-Key` replay cache. | `rbac.test.ts` (`22/22`), `permissions.test.ts` (`12/12`), `P5-T20`, live `200`/`403` |
| **Data movement / zero-copy** | **E1–E4** | Not applicable — services communicate across process boundaries using standard JSON over HTTP REST and WebSocket event payloads rather than shared-memory zero-copy. | Verified live on ports `4000–4003` (`< 10ms` avg JSON serialization) |

**Evidence filename / repository link:** [`docs/evidence/e4-gateway-rbac-ui.txt`](https://github.com/vaibhavsh944/dark-storage/blob/master/docs/evidence/e4-gateway-rbac-ui.txt)

---

### 8. Build, Run and Git Evidence

| Engine | Run Steps / Command | Observed Output (`18-12-2026`) | Commit / Branch / Tag |
| :--- | :--- | :--- | :--- |
| **E1 Scheduler** | `npm install && npm run db:migrate && npm run dev -w @dark-storage/engine1-scheduler` | Listening on `http://127.0.0.1:4001`; `/health` → `200 {"status":"ok","service":"engine1-scheduler"}`; `tsc` exits `0` | `master` @ `695fc95` / `89970e8` / tag `v1.0.0-gate4` |
| **E2 Optimizer** | `npm run dev -w @dark-storage/engine2-optimizer` (or root `npm run dev`) | Listening on `http://127.0.0.1:4002`; `/health` → `200 {"status":"ok","service":"engine2-optimizer"}`; `tsc` exits `0` | `master` @ `695fc95` / `89970e8` / tag `v1.0.0-gate4` |
| **E3 Inventory** | `npm run db:migrate && npm run db:seed && npm run verify:integrity && npm run dev -w @dark-storage/engine3-inventory` | Listening on `http://127.0.0.1:4003`; `/health` → `200 {"status":"ok","service":"engine3-inventory"}`; `I01–I13 PASS` | `master` @ `695fc95` / `89970e8` / tag `v1.0.0-gate4` |
| **E4 Gateway + Web** | Root `npm run dev` (starts E1–E3 + Gateway + Web + Customer Portal) | Gateway `4000` (`200 ok`); Web UI `http://localhost:5173/` (`200`); Customer Portal `http://localhost:5174/` (`200`); `tsc && vite build` exits `0` | `master` @ `695fc95` / `89970e8` / tag `v1.0.0-gate4` |

**Evidence filename / repository link:** [`docs/evidence/live-stack-verification.txt`](https://github.com/vaibhavsh944/dark-storage/blob/master/docs/evidence/live-stack-verification.txt)

---

### 9. Testing — Mandatory Test Case Register

| Test ID / Engine | FR ID / Test Type | Input / Precondition | Expected Result | Actual Result (`18-12-2026`) | Pass / Fail |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **TC-E1-01 / E1** | FR07 normal (`P5-T01`) | Create valid task with free resources | `QUEUED → RUNNING → SUCCEEDED`; locks released | Passed in `tests/phase5/phase5.test.ts`; live `scheduler.db` has `15` PUTAWAY & `13` RESERVE_ORDER `SUCCEEDED` | **Pass** |
| **TC-E1-03 / E1** | FR07 priority (`P5-T03/T04`) | Hold resource, enqueue `LOW` then `URGENT`; age `LOW` | `URGENT` runs first; aged `LOW` outranks fresh `NORMAL` | `P5-T03` & `P5-T04` passed in `phase5.test.ts` (`30/30` passed) | **Pass** |
| **TC-E1-05 / E1** | FR08 concurrency (`P5-T05/T07/T09`) | Competing `[x,y]` vs `[y,x]`; 6 tasks; 5xx executor | No deadlock or partial locks; max 4 `RUNNING`; retry 3x | `P5-T05` (`361ms`), `P5-T07` (`352ms`), `P5-T09` (`595ms`) passed | **Pass** |
| **TC-E2-01 / E2** | FR04–FR06 placement | `POST /api/placement/recommend` (`SKU001`, qty `20`) | Unsafe/incompatible bins rejected; eligible bins ranked | `200 OK`: `B-02-L-2` (`score: 90.73`), `42` bins excluded by safety rules | **Pass** |
| **TC-E2-02 / E2** | FR09 routing (`P7-T01/T06`) | 50 random pairs (A\* vs Dijkstra); multi-stop order | Exact distance match; contiguous `DOCK → stops → PACK` legs | `P7-T01` (`325ms`) & `P7-T06` passed (`19/19` in `phase7.test.ts`) | **Pass** |
| **TC-E2-03 / E2** | FR09 failure (`P7-T05/T16`) | Isolated graph node; Engine 2 stopped | `422 ROUTE_UNREACHABLE`; `503 ENGINE2_UNAVAILABLE` | `P7-T05` & `P7-T16` (`1695ms`) passed cleanly | **Pass** |
| **TC-E3-01 / E3** | FR01–FR03 / FR10 stock | 200 random movements (`P4-T6`) + `verify:integrity` | Balanced zero-sum ledger; `I01–I13` pass | `ledgerProperty.test.ts` (`329ms`), `postLedger.test.ts` (`5/5`), `I01–I13 PASS` | **Pass** |
| **TC-E3-02 / E3** | FR10 rollback (`P8-T22`) | Over capacity/staged stock; fault mid-transaction | Structured error; atomic rollback; zero drift | `phase8.test.ts` (`26/26`), `auditChain.test.ts` (`17/17`), `P8-T22` (`321ms`) passed | **Pass** |
| **TC-E4-01 / E4** | FR11–FR14 security | `GET /api/orders` as `MANAGER` vs `PICKER` | Manager `200 OK`; Picker `403 FORBIDDEN` | `rbac.test.ts` (`22/22`), `permissions.test.ts` (`12/12`), live `200`/`403` passed | **Pass** |
| **TC-E4-02 / E4** | FR11 API failure (`P5-T20/T24`) | Repeat same `Idempotency-Key`; stop Engine 1 | Cached replay on retry; `503 ENGINE1_UNAVAILABLE` | `P5-T20` & `P5-T24` (`1772ms`) passed cleanly | **Pass** |

**Evidence filename / repository link:** [`docs/evidence/e1-scheduler-tests.txt`](https://github.com/vaibhavsh944/dark-storage/blob/master/docs/evidence/e1-scheduler-tests.txt) · [`e2-optimizer-tests.txt`](https://github.com/vaibhavsh944/dark-storage/blob/master/docs/evidence/e2-optimizer-tests.txt) · [`e3-inventory-integrity.txt`](https://github.com/vaibhavsh944/dark-storage/blob/master/docs/evidence/e3-inventory-integrity.txt) · [`e4-gateway-rbac-ui.txt`](https://github.com/vaibhavsh944/dark-storage/blob/master/docs/evidence/e4-gateway-rbac-ui.txt)

---

### 10. Testing — Test Execution Evidence

| Test ID | How Test Was Run | Evidence File / Link | Date / Commit |
| :--- | :--- | :--- | :--- |
| **TC-E1-01/03/05** | `npx vitest run tests/phase5/phase5.test.ts --reporter=verbose` | `docs/evidence/e1-scheduler-tests.txt` (`30/30 passed`, `21.52s`) | `18-12-2026` @ `89970e8` |
| **TC-E2-01/02/03** | `npx vitest run tests/phase7/phase7.test.ts --reporter=verbose` | `docs/evidence/e2-optimizer-tests.txt` (`19/19 passed`, `20.87s`) | `18-12-2026` @ `89970e8` |
| **TC-E3-01/02** | `npx vitest run tests/unit/postLedger.test.ts tests/unit/ledgerProperty.test.ts tests/integration/ledgerFlow.test.ts tests/integration/auditChain.test.ts tests/phase8/phase8.test.ts tests/integration/pickFlow.test.ts` + `npm run verify:integrity` | `docs/evidence/e3-inventory-integrity.txt` (`55/55 passed`) & `live-stack-verification.txt` (`I01–I13 PASS`) | `18-12-2026` @ `89970e8` |
| **TC-E4-01/02** | `npx vitest run tests/integration/rbac.test.ts tests/unit/permissions.test.ts tests/phase9/phase9.test.ts tests/integration/packFlow.test.ts` | `docs/evidence/e4-gateway-rbac-ui.txt` (`57/57 passed`, `13.81s`) | `18-12-2026` @ `89970e8` |
| **Full Stack** | `npx vitest run` | `docs/evidence/full-system-tests.txt` (**45/45 files, 475/475 tests passed**, `116.34s`) | `18-12-2026` @ `ca13323` |

**Test Log Summary (Observed `18-12-2026`):**
```text
> npx vitest run
 ✓ tests/phase5/phase5.test.ts (30 tests)        [E1 Scheduler & Locks]
 ✓ tests/phase7/phase7.test.ts (19 tests)        [E2 Placement & Routing]
 ✓ tests/phase8/phase8.test.ts (26 tests)        [E3 Picking & Atomic Rollback]
 ✓ tests/phase9/phase9.test.ts (15 tests)        [E3/E4 Packing & Dashboard]
 ✓ tests/integration/auditChain.test.ts (17)     [E3 SHA-256 Audit Chain]
 ✓ tests/integration/rbac.test.ts (22)           [E4 Gateway RBAC]
 ✓ tests/unit/ledgerProperty.test.ts (1)         [E3 200-Movement Zero-Sum]
 ... (38 additional unit & integration files)
 Test Files  45 passed (45) | Tests  475 passed (475) | Duration 116.34s

> npm run verify:integrity
 [PASS] I01..I13 — Integrity checks PASSED on ./data/warehouse.db
```

**Evidence filename / repository link:** [`docs/evidence/full-system-tests.txt`](https://github.com/vaibhavsh944/dark-storage/blob/master/docs/evidence/full-system-tests.txt)

---

### 11. Defect, Correction and Retest Register

| Defect ID / Failed Test | Observed Problem | Cause / Correction | Fix Commit | Retest ID / Result |
| :--- | :--- | :--- | :--- | :--- |
| **DEF-01** (`MIS-0018` / `MissionDetailPage`) | Picker stop showed `12/12` units picked (`IN_PROGRESS`), did not move to Staff Packing Queue; confirming failed with `422 SCAN_INVALID_STEP`. | `MissionDetailPage.tsx` filtered only `status === 'PENDING'` and re-called `/scan-bin` on stops at `step === 'ITEM_OK'`. Made `confirmMutation` step-aware with `Idempotency-Key`, added Step 3 tote banner, and exposed `step` in `missionsRepo.ts`. | `695fc95` | **Pass** — `pickFlow.test.ts` passed (`180ms`); `MIS-0018` completed (`ORD-0018` entered `/api/packing/queue`). |
| **DEF-02** (`PackerFloorPage` Tote `409`) | Opening pack bench threw `409 ORDER_NOT_PICKED: Order ORD-0002 is in status DISPATCHED`. | `totes` kept stale `TOTE-001 → ORD-0002` link and `/api/packing/queue` omitted `tote_code`. Returned `tote_code` in queue DTO (`packingRepo.ts`) and added auto-release for terminal orders in `packingBenchRepo.ts`. | `695fc95` | **Pass** — `packFlow.test.ts` (`8/8`) & `phase9.test.ts` (`15/15`) passed cleanly. |
| **DEF-03** (`ReceivingPage` PO `403`) | Operator clicking `+ Create Purchase Order` failed with `403 FORBIDDEN: Required: po:create`. | SoD separates PO creation (`MANAGER`) from dock receiving (`OPERATOR`). Enabled `/receiving` Purchase Orders view for `po:view` Managers and gated `+ Create Purchase Order` on `useCan('po:create')`. | `695fc95` | **Pass** — `rbac.test.ts` (`22/22`) & `permissions.test.ts` (`12/12`) passed cleanly. |

**Evidence filename / repository link:** [`docs/evidence/CHAPTER5_FILLED_EVIDENCE.md`](https://github.com/vaibhavsh944/dark-storage/blob/master/docs/evidence/CHAPTER5_FILLED_EVIDENCE.md)

---

### 12. Engine Readiness and Remaining Work

| Engine ID | Works Now | Mocked / Isolated | Not Yet Tested (Gate 3 vs Sprint 3) | Sprint 3 Dependency |
| :--- | :--- | :--- | :--- | :--- |
| **E1** | Task intake, priority + aging queue, idempotency, atomic locks, fencing tokens, executor retries, and crash recovery. | Unit tests isolate E1 using a fake executor; live mode calls E3 HTTP endpoints. | Completed in Sprint 3 (`phase5` live HTTP stack + `full-system-tests.txt`). | Final release tag (`v1.0.0-gate4`). |
| **E2** | Hard-constraint bin filter, 6-factor scoring, graph loader, Dijkstra / A\*, Held-Karp, and 2-Opt route planner. | Read-only against E3 bin/graph snapshot; never writes stock directly. | Completed in Sprint 3 (`phase7` `19/19` + live `POST /api/placement/recommend`). | Final release tag (`v1.0.0-gate4`). |
| **E3** | Master SKUs/bins, receiving, putaway, orders, picking, packing, dispatch OTP, double-entry ledger, audit chain, and `I01–I13`. | Receives queued tasks from E1 and serves snapshots to E2. | Completed in Sprint 3 (`475/475` full suite + `verify:integrity PASS`). | Final release tag (`v1.0.0-gate4`). |
| **E4** | JWT/RBAC Gateway, WebSocket hub, Manager/Operator/Picker/Staff UI (2D Floorplan + 3D Twin), and Customer Portal. | Uses live E1/E2/E3 REST APIs via Gateway proxies. | Completed in Sprint 3 (all 7 workspace builds + UAT-01/02/03). | Final release tag (`v1.0.0-gate4`). |

**Evidence filename / repository link:** [`docs/evidence/kpi-and-integration-verification.txt`](https://github.com/vaibhavsh944/dark-storage/blob/master/docs/evidence/kpi-and-integration-verification.txt)

---

### 13. Requirements → Code → Partial Test Mapping

| FR ID | Engine / Code Reference | Test ID | Result | Evidence / Link |
| :--- | :--- | :--- | :--- | :--- |
| **FR07–FR08** | **E1**: `queue.ts`, `scheduler.ts`, `lockManager.ts`, `executor.ts` | `TC-E1-01`, `TC-E1-03`, `TC-E1-05` (`P5-T01..T30`) | **Pass (`30/30`)** | `docs/evidence/e1-scheduler-tests.txt` |
| **FR04–FR06** | **E2**: `placement/filter.ts`, `score.ts`, `recommend.ts` | `TC-E2-01` (live `POST /api/placement/recommend`) | **Pass (`200 OK`, `8.41ms` avg)** | `docs/evidence/live-stack-verification.txt` |
| **FR09** | **E2**: `graph/dijkstra.ts`, `routing/planRoute.ts`, `heldKarp.ts`, `twoOpt.ts`, `astar.ts` | `TC-E2-02`, `TC-E2-03` (`P7-T01..T19`) | **Pass (`19/19`)** | `docs/evidence/e2-optimizer-tests.txt` |
| **FR01–FR03 / FR10** | **E3**: `domain/*`, `db/tx.ts`, `ledger/postLedger.ts`, `audit/appendAudit.ts`, `integrity.ts` | `TC-E3-01`, `TC-E3-02`, `I01–I13` | **Pass (`55/55` + `I01–I13`)** | `docs/evidence/e3-inventory-integrity.txt` |
| **FR11–FR14** | **E4**: `services/gateway/src/middleware/*`, `routes/*`, `apps/web/src/*` | `TC-E4-01`, `TC-E4-02` (`rbac`, `permissions`, `phase9`, `packFlow`) | **Pass (`57/57`)** | `docs/evidence/e4-gateway-rbac-ui.txt` |

**Evidence filename / repository link:** [`docs/evidence/full-system-tests.txt`](https://github.com/vaibhavsh944/dark-storage/blob/master/docs/evidence/full-system-tests.txt)

---

### 14. Weekly Progress Record — Weeks 10–13

| Academic Week | Expected Output | Student Completed Evidence / Status |
| :--- | :--- | :--- |
| **Week 10** | Sprint 1 handoff, Sprint 2 backlog, first engine code | Mapped `FR01–FR14` to `E1–E4` modules and shared contracts (`packages/shared`). |
| **Week 11** | Core engine increments and first partial tests | Built E1 queue/locks, E2 filter/scorer/router, E3 ledger/repos, and E4 gateway/UI (`2cc39a4`, `77c69e0`). |
| **Week 12** | Expanded modules, applicable checks, defects and retests | Executed concurrency, routing, ledger/rollback, and RBAC checks; fixed `DEF-01`–`DEF-03` (`695fc95`). |
| **Week 13** | Gate 3 evidence pack and individual engine demonstration | Captured engine test logs (`e1`–`e4`, `live-stack-verification.txt`) and pushed `89970e8` to GitHub. |

---

### 15. Gate 3 / Review 4 Checklist

| Review Check | Yes / No / N/A |
| :--- | :--- |
| Approved Sprint 1 design is referenced and changes documented | **Yes** — Referenced in Section 2 & `chapter4_sprint1_student_handbook.md` |
| Working core engine increment covering mandatory responsibility is runnable and tested per student | **Yes** — `E1 (30/30)`, `E2 (19/19)`, `E3 (55/55)`, `E4 (57/57)` |
| Engine run steps and actual outputs provided | **Yes** — Section 8 + `docs/evidence/live-stack-verification.txt` |
| Normal, boundary and failure partial tests executed | **Yes** — All 10 test cases in Section 9 marked **Pass** with actual output |
| Additional state/concurrency/security/API tests completed where applicable | **Yes** — `P5-T05`, `P4-T6`, `P8-T22`, `auditChain`, `rbac.test.ts` all pass |
| Actual results, failures, corrections and retests recorded | **Yes** — `DEF-01`, `DEF-02`, `DEF-03` documented in Section 11 (`695fc95`) |
| Git history and requirement-to-test mapping available | **Yes** — `https://github.com/vaibhavsh944/dark-storage` (`master`, tag `v1.0.0-gate4`) |
| Mocks, deferred work and Sprint 3 dependencies clearly listed | **Yes** — Listed in Section 12 & verified in Chapter 6 (`CHAPTER6_FILLED_EVIDENCE.md`) |
| Each student can explain and demonstrate their own engine | **Yes** — Each owner assigned clear modules, commands, and live proofs |

**Gate 3 team outcome:** **Pass**  
**Evidence filename / repository link:** [`docs/evidence/CHAPTER5_FILLED_EVIDENCE.md`](https://github.com/vaibhavsh944/dark-storage/blob/master/docs/evidence/CHAPTER5_FILLED_EVIDENCE.md)

---

### 16. One-Page Summary — Dark Storage Shelf & Allocator Platform (`E1–E4`)

| Evidence | Actual Project Entry |
| :--- | :--- |
| **FR** | `FR01–FR06` (Inbound, smart bin placement), `FR07–FR08` (Priority + lock coordination), `FR09` (Pick route optimization), `FR10` (Ledger & audit consistency), `FR11–FR14` (RBAC dashboards & alerts). |
| **Implementation** | `E1` aging queue + atomic locks; `E2` constraint filter + 6-factor scorer + Dijkstra/Held-Karp/2-Opt/A\*; `E3` double-entry ledger + SQLite transactions + SHA-256 audit; `E4` JWT/RBAC Gateway + 2D/3D/PDA React UI. |
| **Partial Test – Normal** | `P5-T01` task success (`E1`), `POST /api/placement/recommend` `200` (`E2`), `P4-T6` 200-movement ledger reconcile (`E3`), Manager `200 OK` (`E4`). |
| **Partial Test – Boundary** | `P5-T04` priority aging (`E1`), `P7-T05` unreachable node `422` (`E2`), `P2-T04/T05` capacity/blocked bin rejection (`E3`), Picker `403 FORBIDDEN` (`E4`). |
| **Partial Test – Concurrency** | `P5-T05` overlapping locks `[x,y]`/`[y,x]`, `claimRace.test.ts`, `P5-T20` duplicate idempotent request replay (`1987ms`). |
| **Defect / Retest** | Fixed `DEF-01` (`MIS-0018` step sync), `DEF-02` (stale tote `409`), `DEF-03` (PO `403`) in commit `695fc95`; full `475/475` regression passed (`ca13323`). |
| **Repository & Tag** | `https://github.com/vaibhavsh944/dark-storage` · Branch `master` · Release tag `v1.0.0-gate4` |
