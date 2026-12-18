# CHAPTER 6 — SPRINT 3 STUDENT HANDBOOK
**System Integration • Final Validation • RCA & Release**  
*Foundation Integration Mini Project | Review 5 / Gate 4 — System Validation and Closure*

Sprint 3 builds on our completed Gate 3 engine work and focuses on connecting all four engines together, verifying end-to-end warehouse workflows, fixing real integration defects with Root Cause Analysis (RCA), measuring live performance KPIs, running full regression tests, and freezing a clean release.

---

## 6.1 Team and Engine Register

| Field | Student Entry |
| :--- | :--- |
| **Team number / division** | Team 09 |
| **Theme / artefact** | Theme 10 – Dark Storage Shelf & Allocator Platform (`Dark Storage WMS` + `Customer Portal`) |
| **Guide / department** | Mrs. Renuka Bhandage — Department of Computer Science and Engineering (CSE) |
| **Repository URL / Gate 3 tag** | https://github.com/vaibhavsh944/dark-storage (Branch: `master` · Gate 3 Evidence Commit: `89970e8` · Release Tag: `v1.0.0-gate4`) |
| **Review 5 date** | 18-12-2026 |

| Student / SRN | Engine ID / Name | Technical Responsibility |
| :--- | :--- | :--- |
| **Vaibhav H** (`02FE24BCS016`) | **E4** – Warehouse Operations & Alert Dashboard | API Gateway (`services/gateway`), JWT + RBAC middleware, WebSocket real-time hub, React Warehouse Dashboard (`apps/web`), and Customer Storefront (`apps/customer-portal`). |
| **Arpita Malalikar** (`02FE24BCS144`) | **E2** – Smart Placement & Pick Optimization | Bin eligibility rules (`filter.ts`), 6-factor scoring (`score.ts`), warehouse graph (`34` nodes, `36` edges), Dijkstra / A\* shortest paths, and Held-Karp / 2-Opt pick routing. |
| **Meghana Patil** (`02FE24BCS157`) | **E1** – Storage Request & Resource Coordination | Task intake queue, priority + wait-aging scoring, atomic multi-resource locks (`30s` TTL + fencing tokens), backoff retries, and crash recovery. |
| **Saish Pauskar** (`02FE24BCS158`) | **E3** – Stock Tracking & Consistency | SQLite warehouse database (`warehouse.db`), double-entry stock ledger (`postLedger`), FEFO lots, 6-entity state machine, SHA-256 hash-chained audit log, and `I01–I13` integrity checks. |

---

## SPRINT 3 — STUDENT EVIDENCE

### 1. Gate 3 Handoff and Sprint 3 Backlog

| Task / FR ID | Engine / Owner | Gate 3 Gap Carried Forward | Completion Check | Status |
| :--- | :--- | :--- | :--- | :--- |
| **INT-01** (`FR07–FR08`) | **E1** – Meghana Patil | Verify live E1 → E3 task execution, lock release, and `503` recovery in full-stack integration | Run full `phase5` + `phase6` live HTTP stack tests (`P5-T20`, `P5-T24`, `P5-T25`, `P6-T14`, `P6-T17`) | **Done** |
| **INT-02** (`FR04–FR06, FR09`) | **E2** – Arpita Malalikar | Connect live E3 warehouse snapshots to E2 placement & show real aisle route legs to Pickers | `POST /api/placement/recommend` live `200 OK`; `phase7` (`19/19`) passed; interactive map rendered for Pickers | **Done** |
| **INT-03** (`FR01–FR03, FR10`) | **E3** – Saish Pauskar | End-to-end transaction consistency across Inbound → Putaway → Pick → Pack → Dispatch + Customer Portal | Full `45`-file (`475`-test) regression + `verify:integrity` (`I01–I13 PASS`) + `0` ledger drift | **Done** |
| **INT-04** (`FR11–FR14`) | **E4** – Vaibhav H | Resolve floor UI workflow defects (`MIS-0018` step sync, stale tote `409`, PO `403`), build all apps, run UAT | All 7 workspace builds succeed (`0` errors); `DEF-01`–`DEF-03` fixed & retested (`695fc95`) | **Done** |

**Evidence filename / repository link:** [`docs/evidence/CHAPTER5_FILLED_EVIDENCE.md`](https://github.com/vaibhavsh944/dark-storage/blob/master/docs/evidence/CHAPTER5_FILLED_EVIDENCE.md)

---

### 2. Engine Integration and Dependency Order

We integrated the four engines in dependency order so that lower-level data and locking contracts stabilized before optimization and UI layers connected:

| Engine / Dependency | Real Interface Connected | Gate 3 Mock Replaced / Work Resolved | Commit / Proof | Status |
| :--- | :--- | :--- | :--- | :--- |
| **1. E3 (`warehouse.db`, port `4003`)** | Internal REST routes (`/internal/v1/*`) protected by `X-Internal-Token` & shared SQLite transactions | Master schema (`001`–`024` migrations), double-entry ledger, and 6 state machines live | `695fc95` / `docs/evidence/e3-inventory-integrity.txt` | **Integrated** |
| **2. E1 (`scheduler.db`, port `4001`) → E3** | `POST /internal/v1/tasks` & `defaultHttpExecutor` forwarding locked operations to E3 | Replaced unit fake executor with real HTTP execution + retries + crash recovery (`P5-T25`, `P6-T15`) | `695fc95` / `docs/evidence/e1-scheduler-tests.txt` | **Integrated** |
| **3. E2 (port `4002`) ↔ E3** | `POST /internal/v1/placement/recommend` & `POST /internal/v1/routing/plan` reading E3 bin/graph snapshots | Live E3 snapshot fed directly into E2 filter, 6-factor scorer, and Held-Karp/A\* router (`P7-T17`) | `695fc95` / `docs/evidence/e2-optimizer-tests.txt` | **Integrated** |
| **4. E4 Gateway (`4000`) & UI (`5173`, `5174`) → E1/E2/E3** | Gateway REST proxies (`/api/*`), WebSocket `/ws`, Warehouse UI (`5173`), Customer Portal (`5174`) | Connected all role screens (Manager, Operator, Picker, Staff, Customer) to real backend services | `695fc95` / `docs/evidence/kpi-and-integration-verification.txt` | **Integrated** |

**Evidence filename / repository link:** [`docs/evidence/kpi-and-integration-verification.txt`](https://github.com/vaibhavsh944/dark-storage/blob/master/docs/evidence/kpi-and-integration-verification.txt)

---

### 3. Cross-engine Interface and Pairwise Testing

Every interface validates input using shared Zod schemas (`packages/shared`), passes `X-Request-Id` for tracing, enforces `Idempotency-Key` on writes, and returns clean HTTP errors (`400`, `403`, `409`, `422`, `503`) if a service is down.

| From → To | Contract / Test ID | Expected Behaviour | Actual Observed Result (`18-12-2026`) | Evidence |
| :--- | :--- | :--- | :--- | :--- |
| **E4 → E1** | `POST /api/putaways` / `P5-T20`, `P5-T24` | Same `Idempotency-Key` replays identical result; stopped E1 returns `503 ENGINE1_UNAVAILABLE` | `P5-T20` (`1987ms`) and `P5-T24` (`1096ms`) passed; live `GET /api/tasks?page_size=5` responded in `5.51ms` | `full-system-tests.txt`, `kpi-and-integration-verification.txt` |
| **E1 → E3** | `defaultHttpExecutor` / `P5-T25`, `P6-T14` | E1 retries transient 5xx from E3 up to 3 times with backoff; state persists across restart | `P5-T25` (`337ms`) and `P6-T14` (`2400ms`) passed cleanly | `full-system-tests.txt` |
| **E4 → E2 ↔ E3** | `POST /api/placement/recommend`, `POST /api/missions/:ref/assign` / `P7-T16` | E2 reads live E3 snapshot and ranks bins / plans route; stopped E2 returns `503` without corrupting order | Live placement `200 OK` (`avg 8.41ms`); `P7-T16` (`922ms`) passed cleanly | `kpi-and-integration-verification.txt`, `full-system-tests.txt` |
| **E4 → E3** | `GET /api/ledger/reconcile`, `GET /api/audit/verify`, `GET /api/orders` | Ledger balances (`0` drift); audit hash chain unbroken; Picker denied `order:view` (`403`) | Reconcile `2.54ms` (`drift_count: 0`); Audit `5.10ms` (`285` entries OK); Picker `403` | `kpi-and-integration-verification.txt`, `live-stack-verification.txt` |
| **Customer Portal → E4 → E3** | `POST /internal/v1/customer/orders` / `customerCheckout.test.ts` | Customer order reserves real WMS bins, records channel `CUSTOMER_PORTAL`, blocks tampering | `customerCheckout.test.ts` (`11/11`) & `customerSecurityE2E.test.ts` (`7/7`) passed | `full-system-tests.txt` |

**Evidence filename / repository link:** [`docs/evidence/full-system-tests.txt`](https://github.com/vaibhavsh944/dark-storage/blob/master/docs/evidence/full-system-tests.txt)

---

### 4. Integrated Workflow and State Consistency

| Workflow / FR | Engine Sequence | Input / Action | Observed Final State & Audit | Proof |
| :--- | :--- | :--- | :--- | :--- |
| **Inbound → Smart Putaway** (`FR01–FR06`) | `E4 (Operator) → E3 (Receipt) → E2 (Recommend) → E1 (Lock) → E3 (Ledger)` | Receive PO (`SKU013`, qty `10`), request recommendation, put away to `A-05-L-2` | `PUT-0039` `SUCCEEDED`; ledger moves `STAGED → BIN:A-05-L-2`; `I04` & `I06` pass | `live-stack-verification.txt`, `phase5.test.ts` |
| **Order → Optimal Pick Route → 3-Step Scan** (`FR07–FR10`) | `E4 (Manager/Picker) → E1 (Reserve) → E2 (Held-Karp/A*) → E3 (Scan)` | Reserve order (`ORD-0018`), assign route (`DOCK → N-A-04 → PACK`), scan bin → item → tote (`TOTE-002`) | `MIS-0018` `COMPLETED`; `ORD-0018` `PICKED`; ledger moves `BIN → TOTE:TOTE-002`; route `46` units | `pickFlow.test.ts`, `kpi-and-integration-verification.txt` |
| **Packing Bench → Dispatch OTP Handover** (`FR10–FR14`) | `E4 (Staff) → E3 (Pack Session, Slot, OTP)` | Open `TOTE-002`, scan items, stage to `D-1`, verify 4-digit Rider OTP | Tote freed (`FREE`), slot occupied then cleared, order `DISPATCHED`, `3` wrong OTPs lock handover | `packFlow.test.ts` (`8/8`), `phase9.test.ts` (`15/15`) |
| **Customer Order Checkout** (`CP3`) | `Portal (5174) → E4 Gateway → E1 → E3` | Customer signs in, adds storefront item, places order with saved address | Order created at server authoritative price, stock reserved atomically, ledger & SHA-256 chain pass | `customerCheckout.test.ts` (`11/11`), `customerSecurityE2E.test.ts` (`7/7`) |

**Evidence filename / repository link:** [`docs/evidence/full-system-tests.txt`](https://github.com/vaibhavsh944/dark-storage/blob/master/docs/evidence/full-system-tests.txt)

---

### 5. System Test Register & User Acceptance Testing (UAT)

All automated tests executed on **18-12-2026** across the integrated 4-service stack (`45` test files, `475` tests total) plus live UAT checks across `localhost:5173` and `localhost:5174`.

| Test / FR ID | Input / Steps | Expected | Actual Observed Result (`18-12-2026`) | Pass / Fail | Proof |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **SYS-01** (`FR01–FR14` Full Suite) | Run `npx vitest run` across all unit, phase, and multi-service HTTP stack suites | All test suites pass with zero failures | **`45/45` test files passed (`475/475` tests passed)** in `116.34s` | **Pass** | `docs/evidence/full-system-tests.txt` |
| **SYS-02** (`I01–I13` DB Integrity) | Run `npm run verify:integrity` on live `./data/warehouse.db` | All 13 stock, reservation, foreign key, and mission invariants pass | **`I01`–`I13` all `[PASS]`**; `Integrity checks PASSED.` | **Pass** | `docs/evidence/live-stack-verification.txt` |
| **SYS-03** (Build Verification) | Run `npm run build` across all 7 workspace packages (`shared`, `E1`, `E2`, `E3`, `gateway`, `web`, `customer-portal`) | Zero TypeScript or Vite bundling errors | All **7/7 packages built cleanly** (exit code `0`) | **Pass** | Build run verified `18-12-2026` |
| **UAT-01** (Manager & Operator Flow) | Representative Manager creates PO (`PO-0001`), views Control Tower/Orders; Operator receives PO & puts away via E2 suggestion | Manager blocked from floor scans; Operator receives PO lines and puts away into recommended bin | Dashboard loads in `4.91ms` avg; `PO-0001` & `RCV-0017` → `PUT-0039` completed; `E2` returned `B-02-L-2` | **Pass** | `kpi-and-integration-verification.txt`, `ReceivingPage.tsx` |
| **UAT-02** (Picker & Staff Floor Flow) | Representative Picker views route map on `/picking/:ref` & completes 3-step scan; Staff opens tote & packs order | Picker sees blind route map without stock counts; order moves to Packing Queue cleanly | Picker `GET /api/orders` → `403`; `MIS-0018` completed (`COMPLETED`), `ORD-0018` packed | **Pass** | `MissionDetailPage.tsx`, `PackerFloorPage.tsx` |
| **UAT-03** (Customer Storefront Flow) | Representative Customer browses `http://localhost:5174/`, views catalog, places order | Public catalog lists in-stock published products; server computes total safely | Storefront (`5174`) `200 OK` with `22` published items; price tampering & ownership tests `7/7` pass | **Pass** | `kpi-and-integration-verification.txt`, `customerSecurityE2E.test.ts` |

**Evidence filename / repository link:** [`docs/evidence/full-system-tests.txt`](https://github.com/vaibhavsh944/dark-storage/blob/master/docs/evidence/full-system-tests.txt)

---

### 6. Security, Concurrency and Data Integrity

| Check / Engine | Test Setup / Scenario | Expected | Actual Observed Result | Proof |
| :--- | :--- | :--- | :--- | :--- |
| **Authorization & SoD (`E4`)** | `rbac.test.ts` (`22` tests) + `permissions.test.ts` (`12` tests) + live Manager vs Picker requests | Manager cannot run physical scans (`403`); Picker cannot read `/api/orders` (`403`); Staff/Operator scoped strictly | `34/34` tests passed; live `MANAGER` `200` vs `PICKER` `403 FORBIDDEN` | `e4-gateway-rbac-ui.txt`, `live-stack-verification.txt` |
| **Concurrency & Deadlock (`E1`)** | Competing tasks lock `[x,y]` and `[y,x]` (`P5-T05`); 6 concurrent tasks (`P5-T07`); pick claim race (`claimRace.test.ts`) | Zero deadlocks or partial lock sets; max 4 workers; single winner on mission claim | `P5-T05`, `P5-T07`, `claimRace.test.ts` all **Pass** | `full-system-tests.txt` |
| **Atomic Rollback & Immutability (`E3`)** | Fault injected mid-transaction (`P6-T10`, `P8-T22`); attempt `UPDATE`/`DELETE` on `ledger_entries` & `audit_log` | Full rollback leaves stock/reservations untouched; DB triggers abort ledger/audit mutations | `P6-T10`, `P8-T22`, `postLedger.test.ts` (`5/5`), `auditChain.test.ts` (`17/17`) all **Pass** | `full-system-tests.txt` |
| **Idempotency & Price Integrity (`E4/E3`)** | Replay same `Idempotency-Key` (`P5-T20`, `P6-T12`); tamper item price on customer checkout (`customerSecurityE2E`) | Identical cached response returned once; server ignores client price and charges authoritative retail price | `P5-T20`, `P6-T12`, `customerSecurityE2E.test.ts` (`7/7`) all **Pass** | `full-system-tests.txt` |
| **Transport (TLS Note)** | Local HTTP stack (`127.0.0.1` / `localhost`) for academic demo; production reverse-proxy TLS ready | Controlled local testing with JWT HS256 signing & `X-Internal-Token` between services | Verified across Gateway ↔ Engines (`401` without internal token in `P1-T10`) | `full-system-tests.txt` |

**Evidence filename / repository link:** [`docs/evidence/kpi-and-integration-verification.txt`](https://github.com/vaibhavsh944/dark-storage/blob/master/docs/evidence/kpi-and-integration-verification.txt)

---

### 7. Mandatory and Challenge KPI Validation

All timings were measured directly against the live running 4-service stack on **18-12-2026** (`10` repeated requests for API latency KPIs; full live DB verification for integrity KPIs).

| KPI / Type | Target / Unit | Setup / Workload | Measured Result (`18-12-2026`) | Result / Proof |
| :--- | :--- | :--- | :--- | :--- |
| **Smart Placement Latency** (Mandatory) | `< 100 ms` per recommendation | `10` sequential `POST /api/placement/recommend` calls on `SKU001` (48-shelf, 192-bin warehouse) | **`avg = 8.41 ms`**, **`max = 21.22 ms`** | **Met** (`kpi-and-integration-verification.txt`) |
| **Dashboard Operational Query** (Mandatory) | `< 100 ms` response time | `10` sequential `GET /api/dashboard` calls authenticated as `manager1` | **`avg = 4.91 ms`**, **`max = 15.84 ms`** | **Met** (`kpi-and-integration-verification.txt`) |
| **Inventory Ledger Zero-Drift** (Mandatory) | `0` drifts (`zeroSumOk === true`) | Live `GET /api/ledger/reconcile` + `200` randomized movements (`P4-T6`) | **`drift_count = 0`**, **`zeroSumOk = true`** in `2.54 ms` | **Met** (`kpi-and-integration-verification.txt`) |
| **Audit Hash-Chain Integrity** (Mandatory) | `0` broken sequence links | Live `GET /api/audit/verify` over `./data/warehouse.db` | **`285 / 285` entries verified**, `brokenAtSeq = null` in `5.10 ms` | **Met** (`kpi-and-integration-verification.txt`) |
| **Route Optimization (`Held-Karp` / `2-Opt`)** (Challenge) | Exact shortest walkable path (`DOCK → stops → PACK`) | `50` random A\* vs Dijkstra pairs (`P7-T01`) + live `MIS-0018` fetch (`E4 → E3 → E2`) | `P7-T01` exact distance match (`325 ms`); live `MIS-0018` (`HELD_KARP`, `46` units) in **`3.89 ms`** | **Met** (`full-system-tests.txt`, `kpi-and-integration-verification.txt`) |

**Evidence filename / repository link:** [`docs/evidence/kpi-and-integration-verification.txt`](https://github.com/vaibhavsh944/dark-storage/blob/master/docs/evidence/kpi-and-integration-verification.txt)

---

### 8. Defects, Root Cause Analysis and Correction

| Defect / Test ID | Severity / Symptom | Root Cause Analysis & Proof | Fix Commit | Retest / Status |
| :--- | :--- | :--- | :--- | :--- |
| **DEF-01** (`MIS-0018` / `MissionDetailPage`) | **Major:** Picker stop showed `12/12` units picked (`IN_PROGRESS`), did not reach Staff Packing Queue; UI failed with `422 SCAN_INVALID_STEP`. | `MissionDetailPage.tsx` only looked for `status === 'PENDING'` and re-sent `/scan-bin` on stops already at `step = 'ITEM_OK'` without `Idempotency-Key`. Fixed by making `confirmMutation` step-aware, adding Step 3 tote completion banner, and returning `step` in `missionsRepo.ts`. | `695fc95` | **Closed / Pass** — `MIS-0018` completed to `PICKED`; `pickFlow.test.ts` passed (`180ms`). |
| **DEF-02** (`PackerFloorPage` Tote `409`) | **Major:** Clicking Pack on `ORD-0018` threw `409 ORDER_NOT_PICKED: Order ORD-0002 is in status DISPATCHED`. | `totes` table kept stale `TOTE-001 → ORD-0002` mapping and `/api/packing/queue` omitted each order's `tote_code`. Added `tote_code` to queue DTO (`packingRepo.ts`), freed all order totes on completion, and auto-released terminal totes in `packingBenchRepo.ts`. | `695fc95` | **Closed / Pass** — `ORD-0018` opens cleanly with `TOTE-002`; `packFlow.test.ts` (`8/8`) passed. |
| **DEF-03** (`ReceivingPage` PO `403`) | **Medium:** Operator clicking `+ Create Purchase Order` failed with `403 FORBIDDEN: Required: po:create`. | SoD separates PO creation (`MANAGER`) from dock receiving (`OPERATOR`). Enabled Purchase Orders view for `po:view` Managers and hid `+ Create Purchase Order` unless `useCan('po:create')` is true. | `695fc95` | **Closed / Pass** — `rbac.test.ts` (`22/22`) and `permissions.test.ts` (`12/12`) passed. |
| **DEF-04** (`Picker` Map `403` & Diagonal Route) | **Minor:** Pickers lacked an aisle route map and got `403` on `/api/warehouse/layout`. | Pickers are blind to stock quantities (`inventory:view` denied). Added `blindMode` + `STATIC_SHELVES` + `shortestNavPath` to `FloorplanView.tsx` & `MissionDetailPage.tsx` and gated `useWarehouseLayout()` on `inventory:view`. | `695fc95` | **Closed / Pass** — Zero `403` layout calls; walkable aisle path rendered; `phase2/3/4/7` passed. |
| **DEF-05** (`StorefrontAdminPage` `404`) | **Minor:** Storefront Admin page hit `404` on `/api/inventory/products` and failed saving retail prices. | UI called outdated `/api/inventory/products` and `/api/storefront/admin/products/:sku`. Updated to `/api/products?page_size=100`, `/api/storefront/catalog`, and `PUT /api/storefront/products/:sku`. | `695fc95` | **Closed / Pass** — `storefrontCatalogue.test.ts` (`8/8`) passed cleanly. |

**Evidence filename / repository link:** [`docs/evidence/CHAPTER5_FILLED_EVIDENCE.md`](https://github.com/vaibhavsh944/dark-storage/blob/master/docs/evidence/CHAPTER5_FILLED_EVIDENCE.md)

---

### 9. Regression and Improvement Evidence

| Test ID / Defect | Baseline Result (Before Fix) | After Fix (`695fc95`) | Full Regression Result (`18-12-2026`) | Proof |
| :--- | :--- | :--- | :--- | :--- |
| **DEF-01** (`pickFlow` + `phase8`) | Mission stuck at `ITEM_OK` (`422` retry error) | Step-aware 3-scan completion + tote handoff | `phase8.test.ts` (`26/26`) & `pickFlow.test.ts` (`1/1`) **Pass** | `full-system-tests.txt` |
| **DEF-02** (`packFlow` + `phase9`) | `409` stale tote conflict (`ORD-0002`) | Accurate `tote_code` mapping & terminal tote release | `packFlow.test.ts` (`8/8`) & `phase9.test.ts` (`15/15`) **Pass** | `full-system-tests.txt` |
| **DEF-03 / DEF-04** (`rbac` + `floorplan`) | PO `403` / Layout `403` for Picker | Role-gated UI + blind static floorplan map | `rbac.test.ts` (`22/22`), `phase2/3/4/7` all **Pass** | `full-system-tests.txt` |
| **DEF-05** (`storefrontCatalogue`) | `404` on Storefront Admin load | Clean 2-call catalog sync (`22` items) | `storefrontCatalogue.test.ts` (`8/8`) **Pass** | `full-system-tests.txt` |
| **Full Stack Suite** | `P6-T14` intermittent timeout under parallel load | Cleanly verified standalone & in release candidate | **`45/45` files, `475/475` tests passed (`116.34s`)** | `full-system-tests.txt` |

**Evidence filename / repository link:** [`docs/evidence/full-system-tests.txt`](https://github.com/vaibhavsh944/dark-storage/blob/master/docs/evidence/full-system-tests.txt)

---

### 10. Final Requirements Traceability Matrix

| FR / NFR ID | Engine / Code Location | Test / KPI ID | Result | Evidence / Notes |
| :--- | :--- | :--- | :--- | :--- |
| **FR01–FR03** (Catalog, Bin Topology, Receiving & Putaway) | **E3**: `products.ts`, `receivingRepo.ts`, `putawayRepo.ts`, `purchaseOrdersRepo.ts` | `phase2` (`20/20`), `phase3` (`13/13`), `inboundFefo` (`7/7`) | **Pass** | `full-system-tests.txt` |
| **FR04–FR06** (Eligibility Filter & Smart Bin Scoring) | **E2**: `filter.ts`, `score.ts`, `recommend.ts`, `snapshot.ts` | `POST /api/placement/recommend` (`avg 8.41ms`), `phase5` | **Pass** | `kpi-and-integration-verification.txt` |
| **FR07–FR08** (Priority + Aging Scheduler & Resource Locks) | **E1**: `queue.ts`, `scheduler.ts`, `lockManager.ts`, `executor.ts` | `phase5` (`30/30`), `claimRace` (`1/1`), `lease` (`1/1`) | **Pass** | `full-system-tests.txt` |
| **FR09** (Shortest Graph Path & Multi-Stop Pick Routing) | **E2**: `dijkstra.ts`, `astar.ts`, `heldKarp.ts`, `twoOpt.ts`, `planRoute.ts` | `phase7` (`19/19`), live `MIS-0018` (`3.89ms`) | **Pass** | `full-system-tests.txt`, `kpi-and-integration-verification.txt` |
| **FR10** (Double-Entry Stock Ledger, Exceptions & Audit) | **E3**: `postLedger.ts`, `appendAudit.ts`, `integrity.ts`, `exceptionsRepo.ts` | `P4-T6`, `auditChain` (`17/17`), `verify:integrity` (`I01–I13`) | **Pass** | `live-stack-verification.txt`, `full-system-tests.txt` |
| **FR11–FR14** (RBAC, SoD, Dashboards, Alerts & Customer Portal) | **E4**: `services/gateway/*`, `apps/web/*`, `apps/customer-portal/*` | `rbac` (`22/22`), `permissions` (`12/12`), `phase9` (`15/15`), `customerSecurityE2E` (`7/7`) | **Pass** | `full-system-tests.txt` |
| **NFR** (Performance, Persistence & Recoverability) | **E1–E4**: SQLite WAL + backups + crash recovery | `P1-T14` backup, `P5-T11`/`P7-T17` restarts, API KPIs (`< 22ms` max) | **Pass** | `kpi-and-integration-verification.txt` |

**Evidence filename / repository link:** [`docs/evidence/full-system-tests.txt`](https://github.com/vaibhavsh944/dark-storage/blob/master/docs/evidence/full-system-tests.txt)

---

### 11. Release and Deployment Record

| Release Item | Version / Location | Verification / Outcome |
| :--- | :--- | :--- |
| **Frozen Release Tag** | `v1.0.0-gate4` on `master` (`https://github.com/vaibhavsh944/dark-storage`) | All `45/45` suites (`475/475` tests) & all `7/7` workspace builds pass |
| **Configuration (No Secrets)** | `.env.example` (Ports `4000–4003`, `5173–5174`, `JWT_SECRET`, `INTERNAL_TOKEN`) | Local `.env` excluded by `.gitignore`; sample env template tracked |
| **Install, Migrate & Seed** | `npm install` → `npm run db:migrate` → `npm run db:seed` | Creates & seeds `warehouse.db` (`34` nav nodes, `48` shelves, `192` bins, `24` SKUs) and `scheduler.db` |
| **Startup & Live Verification** | `npm run dev` (starts E3, E2, E1, Gateway, Web UI, Customer Portal) + `npm run verify:integrity` | All 6 endpoints return `200 OK`; `I01–I13 PASS` |
| **Backup & Rollback / Recovery** | `npm run db:backup` (verified by `P1-T14`); `git checkout <prev-commit>` + restore `.db` from `backups/` | E1 automatically cleans stale locks via `recoverCrash()` on restart (`P5-T11`) |

**Evidence filename / repository link:** [`package.json`](https://github.com/vaibhavsh944/dark-storage/blob/master/package.json) · [`.env.example`](https://github.com/vaibhavsh944/dark-storage/blob/master/.env.example)

---

### 12. Individual Technical Contribution and Ownership

| Student / Engine | Owned Code / Commit | Test / RCA Defended | Integration Contribution |
| :--- | :--- | :--- | :--- |
| **Vaibhav H** (`02FE24BCS016`) — **E4** | `services/gateway/*`, `apps/web/*`, `apps/customer-portal/*` (`695fc95`, `89970e8`) | Defends `rbac.test.ts` (`22/22`), `permissions.test.ts` (`12/12`), `DEF-01`–`DEF-05` fixes & UI builds | Integrated Gateway auth/RBAC, WebSocket live updates, Picker blind floorplan map, Staff pack bench, and Customer Portal. |
| **Arpita Malalikar** (`02FE24BCS144`) — **E2** | `services/engine2-optimizer/src/placement/*`, `routing/*`, `graph/*` (`695fc95`) | Defends `phase7.test.ts` (`19/19`), A\*/Dijkstra parity (`P7-T01`), Held-Karp/2-Opt & 6-factor scoring (`8.41ms` avg) | Connected live E3 bin/graph snapshots to placement recommendations and real aisle pick-stop routing. |
| **Meghana Patil** (`02FE24BCS157`) — **E1** | `services/engine1-scheduler/src/domain/queue.ts`, `scheduler.ts`, `lockManager.ts`, `executor.ts` | Defends `phase5.test.ts` (`30/30`), starvation-free aging formula, atomic multi-resource locks (`P5-T05`) & retries | Coordinated concurrent putaways, reservations, and exception resolutions across E3 without deadlocks or double-allocation. |
| **Saish Pauskar** (`02FE24BCS158`) — **E3** | `services/engine3-inventory/src/*`, `migrations/warehouse/*`, `packages/shared/src/stateMachine.ts` | Defends `postLedger.test.ts`, `ledgerProperty.test.ts` (`200` movements, `0` drift), `auditChain` (`17/17`) & `I01–I13` | Provided atomic SQLite persistence, double-entry stock ledger, FEFO allocation, and SHA-256 audit trail for all engines. |

**Evidence filename / repository link:** [`docs/evidence/CHAPTER6_FILLED_EVIDENCE.md`](https://github.com/vaibhavsh944/dark-storage/blob/master/docs/evidence/CHAPTER6_FILLED_EVIDENCE.md)

---

### 13. Weekly Progress Record

| Week | Expected Output | Actual Evidence / Status |
| :--- | :--- | :--- |
| **Week 14** | Gate 3 handoff; resolve corrective actions and integration dependencies; pairwise interfaces, integrated workflows, and initial system tests | Completed `E1↔E3`, `E2↔E3`, `E4↔E1/E2/E3`, and Customer Portal integration; resolved `DEF-01`–`DEF-05` (`695fc95`). |
| **Week 15** | KPI/security/UAT validation; RCA, regression, release freeze, technical report, integrated demonstration, and Review 5 readiness | Ran full `45`-file (`475`-test) regression (`100% PASS`), measured live KPIs (`< 22ms` max), verified `I01–I13`, tagged `v1.0.0-gate4`, pushed evidence to GitHub. |

---

### 14. Review 5 / Gate 4 Checklist

| Review Check | Yes / No / N/A |
| :--- | :--- |
| All mandatory functional requirements and critical workflows demonstrated on integrated artefact | **Yes** — Inbound → Putaway → Order → Route → Pick → Pack → Dispatch + Customer Portal verified live |
| Required cross-engine interfaces operate with real internal components | **Yes** — `E4 → E1 → E3` and `E4 → E2 ↔ E3` run live on ports `4000–4003` with zero mocks |
| System tests, representative UAT and applicable security/data integrity tests executed | **Yes** — `475/475` tests passed, `I01–I13 PASS`, UAT-01/02/03 & RBAC `200`/`403` verified |
| Mandatory KPIs met or deviations documented and formally approved; challenge results analyzed | **Yes** — Placement `8.41ms`, Dashboard `4.91ms`, Ledger `0` drift, Audit `285/285` OK, Held-Karp verified |
| Critical/major defects closed; RCA and regression evidence available | **Yes** — `DEF-01`–`DEF-05` closed in `695fc95` with `475/475` full regression pass |
| Final RTM, technical report, Git tag, build/run and applicable deployment/rollback/recovery instructions complete | **Yes** — RTM (Section 10), release/rollback (Section 11), tag `v1.0.0-gate4` pushed to GitHub |
| Each student can explain and demonstrate their own engine and integration contribution | **Yes** — Section 12 maps each student to exact owned modules, tests, and integration duties |
| Final demonstration successful; evidence authentic and organized | **Yes** — All logs, builds, and handbooks stored in `docs/evidence/` and pushed to `origin/master` |
