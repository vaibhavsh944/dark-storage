# Customer Storefront & WMS Integration Demo Guide

This guide walks through running and verifying the **Customer Storefront & Order Portal** integrated with the Dark Storage WMS.

---

## 1. Architecture Overview

- **Customer Storefront:** `apps/customer-portal` running on `http://localhost:5174` (Vite + React).
- **Staff WMS:** `apps/web` running on `http://localhost:5173` (Vite + React).
- **Gateway & Engines:**
  - Gateway: `http://localhost:4000`
  - Engine 1 (Scheduler & Missions): `http://localhost:4001`
  - Engine 2 (Optimizer & Routing): `http://localhost:4002`
  - Engine 3 (Inventory & Authoritative SQLite): `http://localhost:4003`

### Segregation of Duties Invariant
- Customer accounts live strictly in `customer_accounts`, `customer_auth_identities`, and `customer_sessions`.
- Customer sessions are cryptographically separated from staff JWTs. Customer tokens cannot access internal staff endpoints (HTTP 401/403).
- Staff accounts remain in `users` with roles `MANAGER`, `OPERATOR`, `PICKER`, `STAFF`.
- Physical stock changes only happen via `postLedger()` in Engine 3. Customer restock requests create demand signals only.

---

## 2. Prerequisites & Launching Services

### Environment Setup
Copy `.env.example` to `.env` if not already present:
```bash
cp .env.example .env
```
Key configuration items:
- `CUSTOMER_APP_ORIGIN`: `http://localhost:5174`
- `STAFF_APP_ORIGIN`: `http://localhost:5173`
- `GOOGLE_CLIENT_ID`: (Optional for Google Sign-In button; local email/password registration is always available).
- `SERVICE_AREA_PINCODES`: `560001,560002,560025,560034,560095` (or leave empty for all pincodes).

### Running the Services
In terminal 1, run the backend engines, gateway, and staff web app:
```bash
npm run dev
```

In terminal 2, run the customer portal:
```bash
npm run dev:portal
```

Open your browser:
- Customer Storefront: `http://localhost:5174`
- Staff WMS Portal: `http://localhost:5173`

---

## 3. End-to-End Demo Scenarios

### Scenario A: Customer Registration & Address Management
1. Navigate to `http://localhost:5174/register`.
2. Enter:
   - Full Name: `Aarav Sharma`
   - Email: `aarav@example.com`
   - Password: `Password#123`
3. Click **Create Account**. You are automatically signed in with a secure session cookie/bearer token.
4. Go to **Profile & Addresses** (`/profile`).
5. Add a delivery address:
   - Recipient Name: `Aarav Sharma`
   - Address Line 1: `#42, 4th Cross, Koramangala`
   - City: `Bengaluru`, State: `Karnataka`, Postal Code: `560034`
   - Check **Set as default address** and click **Save Address**.

### Scenario B: Browse Sellable Catalogue (Live Available-To-Promise)
1. Navigate to **Shop** (`/`).
2. Notice only **published products with sellable ATP > 0** are shown:
   - Retail price in ₹ (derived from `storefront_product_details.retail_price_paise`, never valuation cost).
   - Stock status is displayed as **In stock** (never revealing internal warehouse bin locations or exact shelf quantities).
3. Click on a product (e.g. `Artisan Coffee Beans`) to view its details.
4. Select quantity and click **Add to Cart**.

### Scenario C: Customer Checkout into Existing WMS
1. Navigate to **Cart** (`/cart`).
2. Verify items, prices, and selected delivery address.
3. Add optional delivery instructions: `Leave with security gate`.
4. Click **Place Order**.
   - The customer portal generates a unique UUIDv4 idempotency key.
   - Gateway verifies customer session and calls Engine 3 `POST /internal/v1/customer/orders`.
   - Engine 3 revalidates server-side retail prices from `storefront_product_details`.
   - Core reservation service `executeReserveOrder` atomically reserves stock and creates order lines and pick mission.
   - An immutable snapshot is stored in `customer_order_links`.
5. You are redirected to `/orders/:orderRef` showing the live status timeline:
   - `PLACED` → `ALLOCATED` → `PICKING` → `PACKED` → `DISPATCHED`.

### Scenario D: Manager View in Staff WMS
1. Open `http://localhost:5173/orders` as Manager (`manager1` / `Warehouse#2026`).
2. Observe the newly created customer order in the orders table.
3. The channel is badged as **`STOREFRONT`**.
4. The customer order seamlessly enters the existing warehouse mission queue and picker assignment workflow.

### Scenario E: Requesting Out-of-Stock Items (Demand Signals)
1. From the customer portal, go to **Request Item** (`/request-item`).
2. Search for an unavailable item or click **Suggest New Product**:
   - Product Name: `Organic Almond Milk`
   - Requested Qty: `2`
   - Target Price: `₹250`
   - Urgency: `MEDIUM`
   - Notes: `Prefer unsweetened`
3. Submit the request. Notice the request is logged under **Item Requests** with status `SUBMITTED`.
4. The request does **not** create inventory or alter stock balances.

### Scenario F: Staff Demand Queue & Replenishment Linking
1. In Staff WMS (`http://localhost:5173`), navigate to **Customer Demand** (`/customer-requests`).
2. Review the submitted restock requests.
3. Click **Review** on the request:
   - Select **Approve** and action `LINK_REPLENISHMENT` or `LINK_PURCHASE_ORDER`.
   - The status updates to `APPROVED` / `REPLENISHING`.
4. Once stock is received and put away to a sellable pick-face bin through standard WMS receiving/putaway, the trigger automatically transitions the customer request to `RESTOCKED`.
5. The customer's request timeline updates automatically via polling.

---

## 4. Verification and Security Assertions

Run the automated integration and security test suites anytime:
```bash
# Run all customer portal tests (Auth, Catalogue, Checkout, Requests, Security & E2E)
npx vitest run tests/integration/customerAuth.test.ts tests/integration/storefrontCatalogue.test.ts tests/integration/customerCheckout.test.ts tests/integration/customerRequests.test.ts tests/integration/customerSecurityE2E.test.ts

# Verify warehouse database integrity (all 13 rules)
npm run verify:integrity

# Verify SHA-256 audit chain and zero-sum double-entry ledger
npx tsx scripts/verify-audit-ledger.ts
```

### Key Security & Privacy Guarantees
- **Customer Privacy:** Picker and Operator screens do not display customer PII (phone number, customer email, credit card details).
- **Price Tampering Immune:** Any client-supplied price is disregarded; prices are calculated strictly server-side.
- **Race Condition Safety:** Concurrent checkouts for the last available unit are resolved by SQLite serial transactions; overselling is impossible.
- **Double-Entry Ledger Integrity:** All inventory mutations require balanced credit/debit entries referencing valid lots and zones.
