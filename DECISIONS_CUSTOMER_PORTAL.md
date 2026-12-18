# DECISIONS_CUSTOMER_PORTAL.md – Architecture & Design Decisions

**Project:** Dark Storage Customer Storefront & Order Portal  
**Date:** 2026-11-23  

---

## Decision 1: Two Separate Frontends, One Authoritative Inventory Ledger
- **Decision:** Build `apps/customer-portal` as an independent React + Vite application. Keep `apps/web` strictly for staff warehouse operations (`MANAGER`, `OPERATOR`, `PICKER`, `STAFF`).
- **Rationale:**
  - Complete separation of UI concerns, brand identity, navigation, and client bundle footprint.
  - Zero risk of staff permissions, warehouse layout 3D viewers, or internal control panels leaking to the retail storefront.
  - Both applications consume the existing Gateway and Engine 3 inventory backend.

---

## Decision 2: Separate Customer Authentication Tables & Principal Types
- **Decision:**
  - Create dedicated customer tables (`customer_accounts`, `customer_auth_identities`, `customer_sessions`).
  - Do **not** add `CUSTOMER` to internal `users.role` enum or `ROLE_PERMISSIONS` map.
  - Gateway middleware distinguishes `staff` vs `customer` principal types.
- **Rationale:**
  - Preserves internal Segregation of Duties.
  - A customer token can never satisfy staff `authMiddleware` or `requirePerm()`.
  - Customer accounts can support multiple identity providers (`LOCAL`, `GOOGLE`) cleanly linked via `customer_auth_identities`.

---

## Decision 3: Storefront Retail Price vs Warehouse Inventory Valuation
- **Decision:**
  - Introduce `storefront_product_details` table with `retail_price_paise` and `is_published`.
  - Do **not** expose or rely on `products.price_paise` as the customer price, as RECON proved `price_paise` is used for warehouse purchase order valuation.
- **Rationale:**
  - Protects internal wholesale cost / margin data from public discovery.
  - Enables Managers to explicitly publish products to the storefront and set retail selling prices.

---

## Decision 4: Reuse Existing WMS Order Reservation Pipeline for Customer Checkout
- **Decision:**
  - Customer checkout invokes the established `executeReserveOrder()` transaction in `ordersRepo.ts` with `order_type = 'CUSTOMER'`.
  - Creates a row in `customer_order_links` mapping `customer_order_ref` to the internal WMS `order_ref`.
- **Rationale:**
  - Single source of truth for inventory reservation, FEFO allocation, and outbox/order events.
  - Customer orders immediately enter the standard Picker mission claiming and dispatch queue without parallel code paths.

---

## Decision 5: Demand Requests as Zero-Inventory Signals
- **Decision:**
  - Customer requests for out-of-stock items or product suggestions (`customer_item_requests`) are demand signals only.
  - Submitting a request never alters inventory balances, creates missions, or writes to `stock_movements`.
  - Restocking occurs solely through real Manager approval and Operator execution (reserve replenishment via `postLedger(REPLENISH)` or PO receiving/putaway).

---

## Decision 6: Safe Polling for Storefront Order & Request Timeline Updates
- **Decision:**
  - Customer storefront order details and item request detail pages use bounded HTTP polling (5 seconds on active order pages) rather than connecting to the internal warehouse WebSocket room.
- **Rationale:**
  - Prevents customer browser sessions from snooping on broadcast warehouse events (e.g. picker assignments, internal bin movements).
  - Eliminates the need for a complex customer-scoped WebSocket pub/sub layer while ensuring sub-5s UI reactivity for order status progression.

---

## Decision 7: Customer PII Isolation & Server-Authoritative Price Computation
- **Decision:**
  - Picker, Operator, and packing staff DTOs do not contain customer recipient addresses, phone numbers, or email addresses.
  - Customer checkout completely ignores any price sent in the checkout payload; prices are loaded directly from `storefront_product_details.retail_price_paise` inside the reservation transaction.
- **Rationale:**
  - Guarantees complete customer data privacy on the warehouse floor.
  - Makes client-side price tampering or discount spoofing mathematically impossible.
