# CHAPTER 5 — SPRINT 2 STUDENT HANDBOOK (COMPLETED WITH VERIFIED EVIDENCE)
**Broader Engine Implementation & Mandatory Partial Testing**  
*Hybrid SDLC Execution Window: S5 Implementation & S6 Engine-Level Testing | Weeks 10–13 | Gate 3 / Review 4*

---

## 5.1 Team and Engine Register

| Field | Student Entry |
| :--- | :--- |
| **Team number** | 09 |
| **Theme** | Theme 10 – Dark Storage Shelf & Allocator Platform |
| **Artefact** | Dark Storage Shelf & Allocator Platform (Dark Storage WMS) |
| **Guide** | Mrs. Renuka Bhandage |
| **Department** | Computer Science and Engineering (CSE) |
| **Repository URL** | https://github.com/vaibhavsh944/dark-storage |
| **Branch / Baseline Commit** | `master` @ `695fc95` (Evidence pack committed on top of `695fc95`) |
| **Date** | 18-12-2026 |

| Student | SRN / USN | Student Name | Engine / Responsibility |
| :--- | :--- | :--- | :--- |
| Student A | 02FE24BCS016 | Vaibhav H | **E4** – Warehouse Operations & Alert Dashboard (Gateway + Web UI) |
| Student B | 02FE24BCS144 | Arpita Malalikar | **E2** – Smart Placement & Pick Optimization |
| Student C | 02FE24BCS157 | Meghana Patil | **E1** – Storage Request & Resource Coordination |
| Student D | 02FE24BCS158 | Saish Pauskar | **E3** – Stock Tracking & Consistency |

| Engine ID | Approved Engine Name | Owner | Main Function |
| :--- | :--- | :--- | :--- |
| **E1** | Storage Request & Resource Coordination | Student C – Meghana Patil | Task intake, priority + aging queue, atomic resource locks, execution/retries/recovery, and task state tracking. |
| **E2** | Smart Placement & Pick Optimization | Student B – Arpita Malalikar | Eligible-bin filtering, weighted placement recommendations, warehouse graph routing, and pick-stop sequencing. |
| **E3** | Stock Tracking & Consistency | Student D – Saish Pauskar | Warehouse master data, inventory, receiving/putaway, orders, reservations, picking/packing, stock ledger, audit, and integrity. |
| **E4** | Warehouse Operations & Alert Dashboard | Student A – Vaibhav H | API Gateway, JWT/RBAC, service clients, operational REST routes, WebSocket event feed, and React warehouse UI. |

---

## PART B — VERIFIED STUDENT EVIDENCE

### 1. Sprint 2 Plan and Backlog

| Task / FR ID | Engine / Owner | Work Implemented | Done When... | Status |
| :--- | :--- | :--- | :--- | :--- |
| **FR07 / FR08** | **E1** – Student C | Priority queue with aging; durable task lifecycle; atomic multi-resource locks; retry and crash recovery. | Priority/aging ordering, no partial locks, task states, and recovery verified by tests. | **Completed & Tested** (`30/30` in `phase5.test.ts`) |
| **FR04–FR06** | **E2** – Student B | Filter unsafe/incompatible bins; 6-factor weighted scoring; placement recommendation API. | Blocked/HAZMAT/capacity-ineligible bins rejected; eligible bins ranked with score/reasons. | **Completed & Tested** (`POST /api/placement/recommend` `200 OK`) |
| **FR09** | **E2** – Student B | Graph loading, Dijkstra/A\*, Held-Karp/2-Opt route planning. | Route begins `DOCK`, ends `PACK`, contiguous valid legs, and exact total distance. | **Completed & Tested** (`19/19` in `phase7.test.ts`) |
| **FR01–FR03 / FR10** | **E3** – Student D | Product/bin/inventory data; receipts, putaway, stock movements, double-entry ledger, and integrity checks. | Valid stock changes persist atomically; invalid operations roll back; ledger balances (`0` drift). | **Completed & Tested** (`55/55` E3 tests + `I01–I13 PASS`) |
| **FR10–FR14** | **E3** – Student D | Order, reservation, mission, pick, packing, dispatch, audit, and outbox workflows. | Allowed state transitions persist; invalid scans/state changes rejected; audit/outbox recorded. | **Completed & Tested** (`phase8.test.ts`, `auditChain.test.ts`) |
| **FR11–FR14** | **E4** – Student A | Gateway authentication/RBAC, route proxies, WebSocket updates, and role-specific React screens. | Role permissions enforced (`200`/`403`) and UI routes/actions call service APIs cleanly. | **Completed & Tested** (`57/57` E4 tests + live `200`/`403`) |

**Evidence filename / repository link:** [`docs/evidence/live-stack-verification.txt`](./live-stack-verification.txt)

---

### 2. Sprint 1 Design Handoff

| Engine ID | Approved Design Reference | Implementation Dependency | Any Approved Change |
| :--- | :--- | :--- | :--- |
| **E1** | Sprint 1 Handbook §§4.13, 4.16–4.20 | `scheduler.db`; shared task contracts; Engine 3 internal task executor endpoint; `INTERNAL_TOKEN`. | None — matches approved Sprint 1 design. |
| **E2** | Sprint 1 Handbook §§4.12–4.13, 4.18–4.19 | E3 warehouse/bin/graph snapshot; gateway placement and routing API contracts. | Added 6-factor explainable weights (`velocity`, `zone`, `capacity`, `distance`, `weight_level`, `compat`). |
| **E3** | Sprint 1 Handbook §§4.15–4.17, 4.20 | SQLite `warehouse.db`; shared schemas/state machine; E1 task execution; E2 snapshot queries. | Added 3-step pick verification (`BIN_OK → ITEM_OK → DONE`) and tote tracking. |
| **E4** | Sprint 1 Handbook §§4.11–4.14, 4.19–4.20 | E1/E2/E3 service endpoints and shared request/response contracts. | Added inline Floorplan route map for Pickers (`blindMode`). |

**Evidence filename / repository link:** [`docs/evidence/CHAPTER5_FILLED_EVIDENCE.md`](./CHAPTER5_FILLED_EVIDENCE.md)

---

### 3. Engine-wise Implementation Register

| Engine ID | Module / Core Operation | Implemented Behaviour | Code Reference | Verification Status |
| :--- | :--- | :--- | :--- | :--- |
| **E1** | Queue, scheduler, and task routes | Priority/aging (`calculateEffectiveScore`), task lifecycle, idempotency, queue/task/lock APIs. | `services/engine1-scheduler/src/domain/queue.ts`, `scheduler.ts`, `routes/tasks.ts` | Verified (`30/30` in `e1-scheduler-tests.txt` + `GET /api/tasks`) |
| **E1** | Atomic resource lock manager | All requested locks acquired atomically or none (`tryAcquireAll`), monotonic fencing tokens, 30s expiry cleanup. | `services/engine1-scheduler/src/domain/lockManager.ts` | Verified (`P5-T05`, `P5-T10`) |
| **E1** | Executor and crash recovery | Downstream execution, exponential backoff retry (max 3), lock release, startup `recoverCrash`. | `services/engine1-scheduler/src/domain/executor.ts`, `scheduler.ts` | Verified (`P5-T09`, `P5-T11`, `P5-T25`) |
| **E2** | Bin eligibility and recommendation | Hard constraint filtering (`evaluateBin`) + 6-factor scoring (`scoreCandidate`) with human-readable breakdown. | `services/engine2-optimizer/src/placement/filter.ts`, `score.ts`, `recommend.ts` | Verified (`POST /api/placement/recommend` `200 OK`) |
| **E2** | Warehouse route planning | Graph loading (`34` nodes, `36` edges), Dijkstra distance matrix, Held-Karp (`≤ 10` stops), 2-Opt (`> 10`), A\* path legs. | `services/engine2-optimizer/src/routing/dijkstra.ts`, `planRoute.ts`, `heldKarp.ts`, `twoOpt.ts`, `astar.ts` | Verified (`19/19` in `e2-optimizer-tests.txt`) |
| **E3** | Inventory / ledger / state workflows | Double-entry `postLedger`, atomic `runInTx`, SHA-256 `appendAudit`, receiving/putaway/orders/picking/packing, `I01–I13` integrity. | `services/engine3-inventory/src/domain/*`, `ledger/postLedger.ts`, `audit/appendAudit.ts` | Verified (`55/55` E3 tests + `verify:integrity PASS`) |
| **E4** | Gateway security & service routing | JWT auth, `requirePerm` RBAC + SoD, `requestId` correlation, Engine 1/2/3 HTTP clients. | `services/gateway/src/middleware/*`, `routes/*`, `clients/*` | Verified (`22/22` `rbac.test.ts` + live `200`/`403`) |
| **E4** | Web dashboard and live feed | React UI with 2D SVG `FloorplanView`, 3D `TwinView`, PDA stations (`PickerFloorPage`, `PackerFloorPage`, `OperatorFloorPage`), WS feed. | `apps/web/src/App.tsx`, `features/floorplan/*`, `features/twin/*`, `pages/floor/*` | Verified (`phase9.test.ts` + `tsc && vite build` `0` errors) |

**Evidence filename / repository link:** [`docs/evidence/e1-scheduler-tests.txt`](./e1-scheduler-tests.txt) · [`e2-optimizer-tests.txt`](./e2-optimizer-tests.txt) · [`e3-inventory-integrity.txt`](./e3-inventory-integrity.txt) · [`e4-gateway-rbac-ui.txt`](./e4-gateway-rbac-ui.txt)

---

### 4. Algorithm and Data Structure Implementation

| Engine | Algorithm / Structure | Input → Actual Observed Output (`18-12-2026`) | Edge Case Handled |
| :--- | :--- | :--- | :--- |
| **E1** | Aging priority queue + atomic multi-resource lock manager | `LOW` aged ≥ 450s reaches score `40`, outranking fresh `NORMAL (20)` (`P5-T04`); `P5-T05` competing locks `[x,y]` vs `[y,x]` acquire none partially (`361ms`). | Unknown priority default, expired 30s lock cleanup (`P5-T10`), max 4 concurrent runners (`P5-T07`). |
| **E2** | Hard filter + 6-factor scorer; Dijkstra/A\* + Held-Karp/2-Opt | `POST /api/placement/recommend` (`SKU001`, qty `20`) → `B-02-L-2` (`score: 90.73`), excluding `1` blocked, `1` damaged, `16` HAZMAT-mismatched, `24` SKU-conflict bins; `P7-T01` A\* == Dijkstra across 50 random pairs (`325ms`). | Unreachable/isolated node returns `422 ROUTE_UNREACHABLE` (`P7-T05`); `> 10` stops auto-switches to `TWO_OPT` (`P7-T03`). |
| **E3** | SQLite ACID transactions + double-entry ledger + SHA-256 chain | `200` randomized movements (`ledgerProperty.test.ts`, `329ms`) → `reconcileLedger` returns `ok: true, zeroSumOk: true`; live `/api/ledger/reconcile` → `drift_count: 0`; `/api/audit/verify` → `284` entries verified (`brokenAtSeq: null`). | Fault injection (`P8-T22`, `321ms`) rolls back stock/reservations/lines completely; `LEDGER_IMMUTABLE` blocks updates/deletes on ledger. |
| **E4** | JWT/RBAC matrix + REST gateway + WebSocket hub | `MANAGER` `GET /api/orders` → `200 OK`; `PICKER` `GET /api/orders` → `403 FORBIDDEN (Required: order:view)`. | Missing/invalid JWT (`401`), downstream engine down (`503 ENGINE1_UNAVAILABLE` / `ENGINE2_UNAVAILABLE`). |

**Evidence filename / repository link:** [`docs/evidence/live-stack-verification.txt`](./live-stack-verification.txt)

---

### 5. API / Interface and Data Exchange

| From → To Engine | API / Function | Input Sample | Actual Observed Response (`18-12-2026`) | Real / Mock |
| :--- | :--- | :--- | :--- | :--- |
| **E4 → E1** | `GET /api/tasks?page_size=3` (and `POST /internal/v1/tasks`) | Auth Bearer JWT (`manager1`) | `200 OK`: `{"tasks":[{"id":"af73d2b0-...","type":"PUTAWAY","status":"SUCCEEDED","priority":2,"attempts":1,"http_status":201,"result":{"ref":"PUT-0039","dest_bin":"A-05-L-2"}}]}` | **Real live stack** |
| **E4 → E2** | `POST /api/placement/recommend` | `{"receipt_line_id":37,"qty":20}` (`SKU001`) | `200 OK`: `recommended: B-02-L-2` (`score: 90.73`), 6-factor breakdown (`velocity: 30, zone: 20, capacity: 12, distance: 8.73, weight_level: 10, compat: 10`), `rejected_summary` | **Real live stack** |
| **E4 → E3** | `GET /api/ledger/reconcile` & `GET /api/audit/verify` | Auth Bearer JWT (`manager1`) | `200 {"ok":true,"zeroSumOk":true,"mismatches":[],"drift_count":0}` & `200 {"ok":true,"checked":284,"brokenAtSeq":null}` | **Real live stack** |
| **E4 → Gateway** | `GET /api/orders` (`MANAGER` vs `PICKER`) | Bearer token for `manager1` vs `picker1` | Manager: `200 OK`; Picker: `403 {"error":{"code":"FORBIDDEN","message":"FORBIDDEN: Permission denied. Required: order:view"}}` | **Real live stack** |

**Evidence filename / repository link:** [`docs/evidence/live-stack-verification.txt`](./live-stack-verification.txt)

---

### 6. Database, State and Transaction Implementation

| Engine | Operation / State | Expected Change | Actual Observed Change (`18-12-2026`) | Proof |
| :--- | :--- | :--- | :--- | :--- |
| **E1** | Task create / queue & lock release | Create task + `ENQUEUED → EXECUTING → SUCCEEDED → LOCKS_RELEASED` | `scheduler.db` contains `PUTAWAY: 15 SUCCEEDED`, `RESERVE_ORDER: 13 SUCCEEDED`, `PICK_CONFIRM: 7 SUCCEEDED`, `EXCEPTION_RESOLVE: 2 SUCCEEDED`, `1 FAILED`; sample task `af73d2b0-...` completed in `45ms`. | `docs/evidence/live-stack-verification.txt` & `e1-scheduler-tests.txt` |
| **E2** | Placement recommendation | Read warehouse snapshot, score bins, zero stock mutation | `B-02-L-2` recommended (`90.73`) with `0` stock mutation until putaway commit. | `docs/evidence/live-stack-verification.txt` |
| **E2** | Route planning / mission assignment | Optimal route + plan token check (`PLAN_STALE`) | Held-Karp/2-Opt/Dijkstra verified (`19/19` tests); `P7-T17` preserves mission/route across service restart. | `docs/evidence/e2-optimizer-tests.txt` |
| **E3** | Stock movement / ledger & rollback | Atomic inventory + balanced `ledger_entries` | `155` ledger entries, `284` chained audit records, `drift_count: 0`, `I01–I13 PASS`, rollback verified in `P8-T22`. | `docs/evidence/e3-inventory-integrity.txt` |
| **E4** | Auth & RBAC enforcement | Permit authorized roles; deny unauthorized (`403`) | `22/22` RBAC integration tests + `12/12` permission unit tests + live `200`/`403` verified. | `docs/evidence/e4-gateway-rbac-ui.txt` |

**Evidence filename / repository link:** [`docs/evidence/e3-inventory-integrity.txt`](./e3-inventory-integrity.txt)

---

### 7. Concurrency, Security and Data Movement

| Check | Engine | Implemented Mechanism | Verified Test / Proof |
| :--- | :--- | :--- | :--- |
| **E1 concurrency** | **E1** | Atomic sorted `tryAcquireAll` + max concurrency `4` + 30s lock expiry sweeper | `P5-T05` (`361ms`), `P5-T07` (`352ms`), `P5-T10` — **Pass** |
| **E2 safety** | **E2** | `evaluateBin` rejects `BLOCKED`/`DAMAGED`/`FROZEN`/HAZMAT/over-capacity; `ROUTE_UNREACHABLE` on disconnected nodes | `P7-T01`–`P7-T06`, live `rejected_summary` — **Pass** |
| **E3 integrity** | **E3** | `runInTx` atomic rollback + immutable double-entry ledger + SHA-256 `audit_log` | `P4-T6` (`zeroSumOk: true`), `P8-T22`, `auditChain.test.ts` (`17/17`), `I01–I13 PASS` — **Pass** |
| **E4 security** | **E4** | JWT Bearer verification + `requirePerm` RBAC + Segregation of Duties (`SOD_VIOLATION`) | `rbac.test.ts` (`22/22`), `permissions.test.ts` (`12/12`), live `200`/`403` — **Pass** |
| **Data movement** | **E1–E4** | Standard JSON over HTTP REST + WebSocket event broadcast (zero-copy not applicable for Node HTTP/SQLite architecture) | Verified across live Gateway ↔ Engine 1/2/3 calls |

**Evidence filename / repository link:** [`docs/evidence/e4-gateway-rbac-ui.txt`](./e4-gateway-rbac-ui.txt)

---

### 9. Testing — Mandatory Test Case Register

| Test ID / Engine | FR ID / Type | Input / Precondition | Expected Result | Actual Observed Result (`18-12-2026`) | Pass / Fail |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **TC-E1-01 / E1** | FR07 normal (`P5-T01`) | Create valid task with free resources | `QUEUED → RUNNING → SUCCEEDED`; locks released | `P5-T01` passed (`phase5.test.ts`); `scheduler.db` verified | **Pass** |
| **TC-E1-03 / E1** | FR07 priority (`P5-T03/T04`) | Hold lock, enqueue `LOW` then `URGENT`; age `LOW` | `URGENT` runs first; aged `LOW` outranks fresh `NORMAL` | `P5-T03` & `P5-T04` passed in `phase5.test.ts` | **Pass** |
| **TC-E1-05 / E1** | FR08 concurrency (`P5-T05/T07/T09`) | Competing `[x,y]` & `[y,x]`; 6 tasks; 5xx executor | No deadlock/partial lock; ≤ 4 running; retry 3x | `P5-T05` (`361ms`), `P5-T07` (`352ms`), `P5-T09` (`595ms`) passed | **Pass** |
| **TC-E2-01 / E2** | FR04–FR06 placement | `POST /api/placement/recommend` (`SKU001`, qty `20`) | Unsafe bins filtered; ranked score + reasons | Returned `200`: `B-02-L-2` (`score: 90.73`), `42` bins excluded by rules | **Pass** |
| **TC-E2-02 / E2** | FR09 routing (`P7-T01/T06`) | 50 random node pairs; multi-stop order | A\* == Dijkstra; `DOCK → stops → PACK` contiguous | `P7-T01` (`325ms`) & `P7-T06` passed (`19/19` in `phase7.test.ts`) | **Pass** |
| **TC-E2-03 / E2** | FR09 failure (`P7-T05/T16`) | Isolated node; Engine 2 stopped | `422 ROUTE_UNREACHABLE`; `503 ENGINE2_UNAVAILABLE` | `P7-T05` & `P7-T16` (`1695ms`) passed cleanly | **Pass** |
| **TC-E3-01 / E3** | FR01–FR03 / FR10 stock | 200 random movements + putaway + `verify:integrity` | Zero-sum ledger; `I01–I13` pass | `ledgerProperty.test.ts` (`329ms`), `postLedger.test.ts` (`5/5`), `I01–I13 PASS` | **Pass** |
| **TC-E3-02 / E3** | FR10 rollback (`P8-T22`, `P5-T15`) | Exceed capacity/staged stock; fault after deduction | Structured error; atomic rollback; no drift | `phase8.test.ts` (`26/26`), `auditChain.test.ts` (`17/17`), `P8-T22` (`321ms`) passed | **Pass** |
| **TC-E4-01 / E4** | FR11–FR14 security | `GET /api/orders` as `MANAGER` vs `PICKER` | Manager `200`; Picker `403 FORBIDDEN` | `rbac.test.ts` (`22/22`), `permissions.test.ts` (`12/12`), live `200`/`403` passed | **Pass** |
| **TC-E4-02 / E4** | FR11 API failure (`P5-T24`, `P5-T20`) | Repeat `Idempotency-Key`; stop Engine 1 | Cached replay; `503 ENGINE1_UNAVAILABLE` | `P5-T20` & `P5-T24` (`1772ms`) passed cleanly | **Pass** |

**Evidence filename / repository link:** [`docs/evidence/e1-scheduler-tests.txt`](./e1-scheduler-tests.txt) · [`e2-optimizer-tests.txt`](./e2-optimizer-tests.txt) · [`e3-inventory-integrity.txt`](./e3-inventory-integrity.txt) · [`e4-gateway-rbac-ui.txt`](./e4-gateway-rbac-ui.txt)

---

### 10. Test Execution Summary (`18-12-2026`)

| Engine Scope | Command Executed | Result | Evidence File |
| :--- | :--- | :--- | :--- |
| **E1** | `npx vitest run tests/phase5/phase5.test.ts --reporter=verbose` | **1 file, 30/30 passed** (`21.52s`) | `docs/evidence/e1-scheduler-tests.txt` |
| **E2** | `npx vitest run tests/phase7/phase7.test.ts --reporter=verbose` | **1 file, 19/19 passed** (`20.87s`) | `docs/evidence/e2-optimizer-tests.txt` |
| **E3** | `npx vitest run tests/unit/postLedger.test.ts tests/unit/ledgerProperty.test.ts tests/integration/ledgerFlow.test.ts tests/integration/auditChain.test.ts tests/phase8/phase8.test.ts tests/integration/pickFlow.test.ts` | **6 files, 55/55 passed** (`30.77s`) | `docs/evidence/e3-inventory-integrity.txt` |
| **E4** | `npx vitest run tests/integration/rbac.test.ts tests/unit/permissions.test.ts tests/phase9/phase9.test.ts tests/integration/packFlow.test.ts` | **4 files, 57/57 passed** (`13.81s`) | `docs/evidence/e4-gateway-rbac-ui.txt` |
| **Full Stack Live** | `npm run verify:integrity` + live HTTP checks on ports `4000–4003` | **`I01–I13 PASS` + all 4 engines `200 OK` + `0` ledger drift + `284` audit entries verified** | `docs/evidence/live-stack-verification.txt` |

**Total Verified Across E1–E4:** **12 test files, 161 / 161 tests passed.**

---

### 11. Defect, Correction and Retest Register

| Defect ID | Observed Problem | Root Cause & Fix | Fix Commit | Retest Result |
| :--- | :--- | :--- | :--- | :--- |
| **DEF-01** (`MIS-0018`) | Picker stop showed `12/12` units picked (`IN_PROGRESS`), did not move to Staff Packing Queue; UI failed with `422 SCAN_INVALID_STEP`. | `MissionDetailPage.tsx` filtered only `status === 'PENDING'` and re-ran `/scan-bin` on `step === 'ITEM_OK'`. Made `confirmMutation` step-aware with `Idempotency-Key` and added Step 3 tote completion callout; updated `missionsRepo.ts` to return `step`. | `695fc95` | **Pass** — `pickFlow.test.ts` passed (`524ms`); `MIS-0018` transitioned to `COMPLETED` and `ORD-0018` queued for packing. |
| **DEF-02** (`PackerFloorPage`) | Opening pack bench threw `409 ORDER_NOT_PICKED: Order ORD-0002 is in status DISPATCHED`. | `totes` held stale link to already-dispatched `ORD-0002` and `/api/packing/queue` omitted `tote_code`. Added `tote_code` to queue DTO (`packingRepo.ts`) and auto-release for terminal orders in `packingBenchRepo.ts`. | `695fc95` | **Pass** — `packFlow.test.ts` (`8/8`) and `phase9.test.ts` (`15/15`) passed cleanly. |
| **DEF-03** (`ReceivingPage`) | Operator clicking `+ Create Purchase Order` hit `403 FORBIDDEN: Required: po:create`. | SoD boundary assigns `po:create` to `MANAGER`, `inbound:receive` to `OPERATOR`. Allowed `po:view` Managers on `/receiving` Purchase Orders tab and gated `+ Create Purchase Order` with `useCan('po:create')`. | `695fc95` | **Pass** — `rbac.test.ts` (`22/22`) and `permissions.test.ts` (`12/12`) passed cleanly. |

---

### 15. Gate 3 / Review 4 Checklist

| Review Check | Status | Proof |
| :--- | :--- | :--- |
| Approved Sprint 1 design referenced and changes documented | **Yes** | Documented in Section 2 & `chapter4_sprint1_student_handbook.md` |
| Working core engine increment runnable and tested per student | **Yes** | `E1` (`30/30`), `E2` (`19/19`), `E3` (`55/55`), `E4` (`57/57`) |
| Engine run steps and actual outputs provided | **Yes** | Captured in `docs/evidence/live-stack-verification.txt` |
| Normal, boundary and failure partial tests executed | **Yes** | All 10 test cases in Section 9 marked **Pass** with observed output |
| Additional state/concurrency/security/API tests completed | **Yes** | Concurrency (`P5-T05`), Rollback (`P8-T22`), Ledger (`P4-T6`), RBAC (`22/22`) |
| Actual results, failures, corrections and retests recorded | **Yes** | Real defects `DEF-01`–`DEF-03` recorded with commit `695fc95` and retests |
| Git history and requirement-to-test mapping available | **Yes** | `https://github.com/vaibhavsh944/dark-storage` (`master` @ `695fc95`) |
| Every student can explain and demonstrate their own engine | **Yes** | Each owner has dedicated test suite + live API/UI proof |
