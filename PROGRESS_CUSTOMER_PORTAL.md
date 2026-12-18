# PROGRESS_CUSTOMER_PORTAL.md – Customer Portal Implementation Tracker

**Project:** Dark Storage Customer Storefront & Order Portal  
**Current Phase:** CP6 – Complete (All Customer Portal Phases 100% Implemented & Verified)  
**Last Updated:** 2026-11-23  

---

## Customer Portal Phase Checklist

### Phase CP0: Recon and Safe Plan (MUST)
- [x] **CP0-T1** Repository and schema recon (documented in `RECON_CUSTOMER_PORTAL.md`)
- [x] **CP0-T2** Baseline verification and backups (`data/backup-cp0-20261123/`, smoke test 8/8 PASS, integrity I01–I13 PASS, 420/420 vitest PASS)
- [x] **CP0-T3** Customer portal plan and tracking files (`PROGRESS_CUSTOMER_PORTAL.md`, `RECON_CUSTOMER_PORTAL.md`, `BLOCKERS_CUSTOMER_PORTAL.md`, `DECISIONS_CUSTOMER_PORTAL.md`)

---

### Phase CP1: Customer Identity and Authentication (MUST)
- [x] **CP1-T1** Customer schema and migration (migration `021_customer_auth.sql`: `customer_accounts`, `customer_auth_identities`, `customer_sessions`, `customer_email_verifications`, `customer_password_resets`)
- [x] **CP1-T2** Local registration/login/session (separate customer auth routes `/api/customer/auth/*`, server-side bcrypt password hashing, session tokens, rate limiting)
- [x] **CP1-T3** Google sign-in verification (Google Identity Services backend token verification, CSRF validation, Google `sub` identity mapping, secure account linking)
- [x] **CP1-T4** Auth security and isolation tests (local signup/login, invalid password, duplicate email, session revocation, rate-limits, customer-vs-staff principal isolation)

---

### Phase CP2: Published Product Catalogue and Customer Addresses (MUST)
- [x] **CP2-T1** Storefront metadata and retail price (`storefront_product_details` table with `slug`, `public_name`, `description`, `image_url`, `retail_price_paise`, `is_published`)
- [x] **CP2-T2** Sellable catalogue and product APIs (`GET /api/storefront/catalog`, `GET /api/storefront/products/:slug`, `GET /api/storefront/requestable-items`, filtering ATP > 0 and excluding blocked/frozen/damaged/expired stock)
- [x] **CP2-T3** Customer addresses and service area (`customer_addresses` table, address CRUD APIs with customer ownership enforcement, service-area validation)
- [x] **CP2-T4** Customer portal app shell and catalogue UI (`apps/customer-portal` React + Vite workspace, customer-facing layout, responsive catalogue, product details, address management)

---

### Phase CP3: Customer Checkout into the Existing WMS (MUST)
- [x] **CP3-T1** Reuse core WMS order creation service (`executeReserveOrder` in `ordersRepo.ts`, Engine 1 coordination, Engine 2 routing, outbox events, order events)
- [x] **CP3-T2** Customer checkout, pricing, reservation and idempotency (`POST /api/customer/orders`, server recalculates prices from `storefront_product_details`, all-or-nothing ATP reservation, idempotent retry)
- [x] **CP3-T3** Customer order link/history/status APIs (`customer_order_links` table, `GET /api/customer/orders`, `GET /api/customer/orders/:ref`, safe public progress timeline projection)
- [x] **CP3-T4** WMS Manager order visibility and checkout tests (customer orders labeled `CUSTOMER_PORTAL` in Manager Orders UI, customer PII masked for floor roles, checkout race tests, idempotency tests)

---

### Phase CP4: Out-of-Stock Item Requests and Replenishment (MUST)
- [x] **CP4-T1** Customer item request schema/APIs (`customer_item_requests`, `customer_item_request_events`, `POST /api/customer/item-requests`, `POST /api/customer/item-requests/suggest`, customer request history)
- [x] **CP4-T2** Manager review and request workflow (`GET /api/internal/customer-item-requests`, `POST /api/internal/customer-item-requests/:ref/review` approve/reject with reason)
- [x] **CP4-T3** Reserve replenishment / PO linking (Manager links request to P9 replenishment floor task or existing PO workflow)
- [x] **CP4-T4** Operator execution and restock confirmation (Operator executes physical replenishment/receiving/putaway via `postLedger()`, request becomes `RESTOCKED` only upon positive sellable ATP)
- [x] **CP4-T5** Customer request UI and tests (customer request timeline, Manager demand queue, Operator demand queue, 0-stock mutation guard tests)

---

### Phase CP5: Complete Customer Portal UX and Notifications (SHOULD)
- [x] **CP5-T1** Complete responsive customer UX (shop, cart, checkout, order history, request history, profile, empty/loading/error states)
- [x] **CP5-T2** Customer notifications or safe polling (customer-scoped status updates without leaking warehouse internal events)

---

### Phase CP6: Security, End-to-End Tests and Release (MUST)
- [x] **CP6-T1** Security and full end-to-end tests (cross-role authorization, price tampering protection, stock race, customer isolation)
- [x] **CP6-T2** Build, regression, audit and ledger verification (all 40+ test suites passing, zero-sum ledger verification, SHA-256 audit chain valid)
- [x] **CP6-T3** Deployment docs and demo script (`DEMO_CUSTOMER_PORTAL.md`, environment configuration guide)
